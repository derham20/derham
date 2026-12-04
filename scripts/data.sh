#!/usr/bin/env bash
# Moves a Derham setup to another machine in one file: the database (law corpus with its embeddings, policies,
# accounts, contracts, chats) and the uploaded files. No API calls: the embeddings travel with the data.
#
#   bash scripts/data.sh export derham-data.tar
#   bash scripts/data.sh import derham-data.tar   # replaces this machine's database; YES=1 skips the question
#
# Needs only Docker: pg_dump runs in the postgres container, the files are copied by the server image.
set -euo pipefail

cmd=${1:-}
file=${2:-derham-data.tar}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

dc() { docker compose "$@"; }

case "$cmd" in
export)
  dc up -d --wait postgres rustfs
  dc build server
  echo "Saving the database..."
  dc exec -T postgres pg_dump -U derham -d derham -Fc > "$work/db.dump"
  echo "Saving the uploaded files..."
  dc run --rm -T --no-deps -e PYTHONPATH=/app/src server python -m app.core.storage_archive export > "$work/files.tar"
  tar -cf "$file" -C "$work" db.dump files.tar
  echo ""
  echo "  Wrote $file ($(du -h "$file" | cut -f1))."
  echo "  On the other machine, put it in the repo folder and run: make data-import FILE=$(basename "$file")"
  ;;

import)
  [ -f "$file" ] || { echo "No file at $file. Usage: make data-import FILE=path/to/derham-data.tar"; exit 1; }
  if [ "${YES:-}" != "1" ]; then
    [ -t 0 ] || { echo "This replaces the database. Run it in a terminal, or with YES=1."; exit 1; }
    read -r -p "This replaces the Derham database on this machine with $file. Continue? [y/N] " answer
    [[ "$answer" =~ ^[Yy] ]] || { echo "Nothing changed."; exit 1; }
  fi
  tar -xf "$file" -C "$work" db.dump files.tar

  dc up -d --wait postgres rustfs
  dc stop server  # frees its connections, so the database can be dropped
  echo "Loading the database (the search index is rebuilt, about a minute)..."
  dc exec -T postgres psql -U derham -d postgres -q -v ON_ERROR_STOP=1 \
    -c 'DROP DATABASE IF EXISTS derham WITH (FORCE)' -c 'CREATE DATABASE derham OWNER derham'
  dc exec -T postgres pg_restore -U derham -d derham --no-owner --exit-on-error < "$work/db.dump"
  # A dump from before a schema change gets it here. Each migration is safe to run on data that already has it.
  for migration in apps/server/sql/migrations/*.sql; do
    [ -f "$migration" ] || continue
    echo "Applying $(basename "$migration")..."
    dc exec -T postgres psql -U derham -d derham -q -v ON_ERROR_STOP=1 < "$migration"
  done

  echo "Loading the uploaded files..."
  dc build server
  dc run --rm -T --no-deps -e PYTHONPATH=/app/src server python -m app.core.storage_archive import < "$work/files.tar"

  dc up --build -d
  echo ""
  echo "  Done. App: http://localhost:3001  API: http://localhost:8000/docs"
  echo "  Sign in with an account from the other machine (the demo one: demo@derham.dz / password123)."
  ;;

*)
  echo "Usage: bash scripts/data.sh export|import [file]"
  exit 1
  ;;
esac
