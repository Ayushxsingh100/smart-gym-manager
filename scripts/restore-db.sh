#!/usr/bin/env bash
# Safe full-fidelity PostgreSQL restore script for GymNiti (Linux / macOS / Oracle Cloud VM).
# ALWAYS requires a disposable target database name ending in _test or _restore unless
# ALLOW_PRODUCTION_RESTORE=YES is explicitly set during a controlled cutover.
# Runs: db:bootstrap -> pg_restore (keeping owners/grants/RLS) -> db:finalize -> db:verify.
set -euo pipefail

DUMP_FILE="${1:-}"
TARGET_DB="${2:-}"

if [[ -z "$DUMP_FILE" || -z "$TARGET_DB" ]]; then
  echo "Usage: $0 <path-to-dump> <target-db-name>" >&2
  exit 1
fi

if [[ "${ALLOW_PRODUCTION_RESTORE:-}" != "YES" ]] && [[ ! "$TARGET_DB" =~ (_test|_restore)$ ]]; then
  echo "[restore] ERROR: Refusing restore into '${TARGET_DB}' (must end with _test or _restore)." >&2
  exit 1
fi

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "[restore] ERROR: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL_ADMIN:-}" ]]; then
  echo "[restore] ERROR: DATABASE_URL_ADMIN pointing to '${TARGET_DB}' is required." >&2
  exit 1
fi

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  sha256sum -c "${DUMP_FILE}.sha256"
  echo "[restore] SHA-256 integrity verified."
fi

echo "[restore] Step 1/4: Bootstrapping least-privilege roles and btree_gist..."
npm run db:bootstrap

echo "[restore] Step 2/4: Restoring full-fidelity archive (preserving owners, grants, RLS)..."
pg_restore --exit-on-error --no-tablespaces --dbname="$DATABASE_URL_ADMIN" "$DUMP_FILE"

echo "[restore] Step 3/4: Finalizing post-restore schema privileges..."
npm run db:finalize

echo "[restore] Step 4/4: Running provider-independent verification..."
npm run db:verify

echo "[restore] SUCCESS on database '${TARGET_DB}'."
