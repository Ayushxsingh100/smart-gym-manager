#!/usr/bin/env bash
# Safe full-fidelity PostgreSQL restore script for GymNiti (Linux / macOS / Oracle Cloud VM).
# 1. Parses the ACTUAL database name from DATABASE_URL_ADMIN.
# 2. Requires it to match <target-db-name> verbatim before running anything.
# 3. Refuses non-disposable databases unless ALLOW_PRODUCTION_RESTORE=YES.
# 4. Verifies SHA-256 checksum and decrypts .age securely into a chmod-600 temp file (always deleted).
# 5. Confirms SELECT current_database() via psql BEFORE bootstrap/restore writes.
set -euo pipefail

DUMP_FILE="${1:-}"
TARGET_DB="${2:-}"

if [[ -z "$DUMP_FILE" || -z "$TARGET_DB" ]]; then
  echo "Usage: $0 <path-to-dump-or-age> <target-db-name>" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL_ADMIN:-}" ]]; then
  echo "[restore] ERROR: DATABASE_URL_ADMIN pointing to '${TARGET_DB}' is required." >&2
  exit 1
fi

# 1. Parse actual database name from DATABASE_URL_ADMIN (strips query string & decodes)
URL_DB="$(node -e "
  const u = new URL(process.env.DATABASE_URL_ADMIN);
  const name = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
  if (!name) process.exit(2);
  console.log(name);
")" || {
  echo "[restore] ERROR: Invalid DATABASE_URL_ADMIN or missing database name." >&2
  exit 1
}

if [[ "$URL_DB" != "$TARGET_DB" ]]; then
  echo "[restore] ERROR: TARGET MISMATCH — DATABASE_URL_ADMIN points to '${URL_DB}', NOT declared target '${TARGET_DB}'. Aborting before bootstrap/restore." >&2
  exit 1
fi

# 2. Enforce disposable target unless explicitly authorized for controlled production cutover
if [[ "${ALLOW_PRODUCTION_RESTORE:-}" != "YES" ]] && [[ ! "$TARGET_DB" =~ (_test|_restore)$ ]]; then
  echo "[restore] ERROR: Refusing restore into non-disposable database '${TARGET_DB}' (must end with _test or _restore)." >&2
  exit 1
fi

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "[restore] ERROR: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

# 3. Verify SHA-256 checksum BEFORE decryption or DB access
if [[ -f "${DUMP_FILE}.sha256" ]]; then
  (cd "$(dirname "$DUMP_FILE")" && sha256sum -c "$(basename "${DUMP_FILE}.sha256")")
  echo "[restore] SHA-256 integrity verified."
fi

# 4. Require tools
command -v psql >/dev/null 2>&1 || { echo "[restore] ERROR: psql not installed." >&2; exit 1; }
command -v pg_restore >/dev/null 2>&1 || { echo "[restore] ERROR: pg_restore not installed." >&2; exit 1; }

# 5. Confirm actual connected database BEFORE writing anything
CONNECTED_DB="$(psql "$DATABASE_URL_ADMIN" -At -c "SELECT current_database();")"
if [[ "$CONNECTED_DB" != "$TARGET_DB" ]]; then
  echo "[restore] ERROR: LIVE DB MISMATCH — current_database() is '${CONNECTED_DB}', expected '${TARGET_DB}'. Aborting." >&2
  exit 1
fi
echo "[restore] Confirmed current_database() = '${CONNECTED_DB}'."

# 6. Securely decrypt .age if needed into a chmod-600 temp file (always wiped on EXIT)
RESTORE_FILE="$DUMP_FILE"
TEMP_DEC=""
cleanup() {
  if [[ -n "$TEMP_DEC" && -f "$TEMP_DEC" ]]; then
    rm -f "$TEMP_DEC"
  fi
}
trap cleanup EXIT

if [[ "$DUMP_FILE" == *.age ]]; then
  if [[ -z "${BACKUP_AGE_IDENTITY:-}" ]]; then
    echo "[restore] ERROR: Encrypted backup requires BACKUP_AGE_IDENTITY." >&2
    exit 1
  fi
  command -v age >/dev/null 2>&1 || { echo "[restore] ERROR: 'age' not installed." >&2; exit 1; }
  TEMP_DEC="$(mktemp -t gymniti_restore_XXXXXX.dump)"
  chmod 600 "$TEMP_DEC"
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$TEMP_DEC" "$DUMP_FILE"
  RESTORE_FILE="$TEMP_DEC"
  echo "[restore] Decrypted archive to temporary file."
fi

echo "[restore] Step 1/4: Bootstrapping least-privilege roles and btree_gist..."
npm run db:bootstrap

echo "[restore] Step 2/4: Restoring full-fidelity archive (preserving owners, grants, RLS)..."
pg_restore --exit-on-error --no-tablespaces --dbname="$DATABASE_URL_ADMIN" "$RESTORE_FILE"

echo "[restore] Step 3/4: Finalizing post-restore schema privileges..."
npm run db:finalize

echo "[restore] Step 4/4: Running provider-independent verification..."
npm run db:verify

echo "[restore] SUCCESS on database '${TARGET_DB}'."
