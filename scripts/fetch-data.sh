#!/usr/bin/env bash
# First-run data for a new machine, run by `make up` before anything starts:
#   1. clones (or updates) the law corpus repo into data/law
#   2. downloads the database export (law corpus with its embeddings, seed policies) from Google Drive
#   3. loads it with `make data-import`, but only into an empty database, so it never wipes your data
#
# Everything lands in data/ (gitignored). Delete data/derham-data.tar to download it again.
set -euo pipefail

REPO=git@github.com:derham20/data.git
DRIVE_ID=1CbnVbQU79cm6EZQM9lJC-vL5b5XLbfBi
dir=data
tar=$dir/derham-data.tar
mkdir -p "$dir"

# Each step is skipped once done, so a normal `make up` needs no network.
# 1. The corpus repo is for re-running the scraper; the app doesn't need it, so a missing SSH key only warns.
if [ ! -d "$dir/law/.git" ]; then
  echo "Cloning the law corpus repo into $dir/law..."
  git clone -q --depth 1 "$REPO" "$dir/law" || echo "  ! Couldn't clone $REPO (check your GitHub SSH key). Continuing."
fi

# 2. Only an empty database gets the import. Any query error (no table yet) counts as empty.
docker compose up -d --wait postgres
articles=$(docker compose exec -T postgres psql -U derham -d derham -tAc "SELECT count(*) FROM legal_articles" 2>/dev/null || echo 0)
if [ "${articles:-0}" -gt 0 ]; then
  echo "Database already has $articles law articles: skipping the import."
  exit 0
fi

# 3. Download once (gdown handles Drive's large-file confirmation), then import.
if [ ! -s "$tar" ]; then
  echo "Downloading the data export from Google Drive..."
  uvx gdown "$DRIVE_ID" -O "$tar.part"
  mv "$tar.part" "$tar"
fi
make data-import FILE="$tar" YES=1
