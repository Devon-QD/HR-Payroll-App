#!/bin/sh
# HR & Payroll app production entrypoint.
# Runs Prisma migrations once under a flock so concurrent app starts cannot race.
set -eu

UPLOADS_DIR="${UPLOADS_DIR:-/app/uploads}"
MIGRATE_LOCK="${UPLOADS_DIR}/.migrate.lock"
SKIP_MIGRATE="${SKIP_MIGRATE:-false}"

mkdir -p "$UPLOADS_DIR"

run_migrate_once() {
  echo "Running prisma migrate deploy..."
  if [ -x ./node_modules/.bin/prisma ]; then
    ./node_modules/.bin/prisma migrate deploy
  else
    npx prisma migrate deploy
  fi
  echo "Migrations complete."
  # Brand-new install: organisation + default administrator (no-op otherwise).
  node /app/deploy/first-run/first-run.mjs
}

# flock re-exec path (dash-safe: lock by file path, no FD > 9).
if [ "${1:-}" = "--migrate-only" ]; then
  run_migrate_once
  exit 0
fi

wait_for_database() {
  echo "Waiting for database..."
  i=0
  while [ "$i" -lt 60 ]; do
    if node /app/deploy/wait-for-db.mjs; then
      echo "Database is ready."
      return 0
    fi
    i=$((i + 1))
    sleep 2
  done
  echo "Database did not become ready in time." >&2
  exit 1
}

run_migrations() {
  if [ "$SKIP_MIGRATE" = "true" ]; then
    echo "SKIP_MIGRATE=true - skipping prisma migrate deploy."
    return 0
  fi

  echo "Acquiring migrate lock and applying migrations..."
  flock -x "$MIGRATE_LOCK" /app/deploy/docker-entrypoint.sh --migrate-only
}

wait_for_database
run_migrations

export HOSTNAME="${HOSTNAME:-0.0.0.0}"
export PORT="${PORT:-3000}"

echo "Starting the HR & Payroll app on ${HOSTNAME}:${PORT}..."
exec node server.js
