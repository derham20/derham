#!/usr/bin/env bash
# Runs ON the server: pulls the branch, applies migrations, rebuilds and restarts (docs/DEPLOY.md).
# `make deploy` on a laptop runs it over SSH and pipes it a GitHub token on stdin for the pull: the repo is private,
# and the token is only ever in this process's environment, never written to the server.
set -euo pipefail
cd "$(dirname "$0")/.."

IFS= read -r GIT_TOKEN || true
export GIT_TOKEN
askpass=$(mktemp)
trap 'rm -f "$askpass"' EXIT
printf '#!/bin/sh\necho "$GIT_TOKEN"\n' > "$askpass"
chmod 700 "$askpass"

echo "== pulling $(git rev-parse --abbrev-ref HEAD)"
GIT_ASKPASS="$askpass" GIT_TERMINAL_PROMPT=0 git pull --ff-only

echo "== migrations"
docker compose up -d --wait postgres
for migration in apps/server/sql/migrations/*.sql; do
  docker compose exec -T postgres psql -U derham -d derham -q -v ON_ERROR_STOP=1 < "$migration"
done

echo "== rebuilding"
docker compose up -d --build
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
