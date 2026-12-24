#!/usr/bin/env bash
# Full-fidelity PostgreSQL backup script for GymNiti (Linux / macOS / Oracle Cloud VM).
# Preserves schema ownership, sgm_definer function ownership, column-level GRANTs,
# REVOKE EXECUTE FROM PUBLIC, and FORCE ROW LEVEL SECURITY policies.
# Fails safely if encryption is requested (BACKUP_REQUIRE_ENCRYPTION=true or
# BACKUP_AGE_RECIPIENT set) and `age` is unavailable.
set -euo pipefail

OUT_DIR="${1:-./backups}"
RETAIN_DAYS="${2:-30}"

if [[ -z "${DATABASE_URL_ADMIN:-}" ]]; then
  echo "[backup] ERROR: DATABASE_URL_ADMIN is required (operator-only direct URL, never -pooler)." >&2
  exit 1
fi

REQUIRE_ENC="false"
if [[ "${BACKUP_REQUIRE_ENCRYPTION:-false}" == "true" || -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
  REQUIRE_ENC="true"
  if [[ -z "${BACKUP_AGE_RECIPIENT:-}" ]]; then
    echo "[backup] ERROR: BACKUP_REQUIRE_ENCRYPTION=true requires BACKUP_AGE_RECIPIENT." >&2
    exit 1
  fi
  if ! command -v age >/dev/null 2>&1; then
    echo "[backup] ERROR: Encryption requested but 'age' is not installed. Refusing plaintext fallback." >&2
    exit 1
  fi
fi

command -v pg_dump >/dev/null 2>&1 || {
  echo "[backup] ERROR: pg_dump not installed." >&2
  exit 1
}

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
DUMP_FILE="${OUT_DIR}/gymniti_${STAMP}.dump"
FINAL_FILE="$DUMP_FILE"

cleanup() {
  if [[ "$REQUIRE_ENC" == "true" && -f "$DUMP_FILE" ]]; then
    rm -f "$DUMP_FILE"
  fi
}
trap cleanup EXIT

echo "[backup] Creating full-fidelity backup..."
pg_dump --format=custom --no-tablespaces --file="$DUMP_FILE" "$DATABASE_URL_ADMIN"
chmod 600 "$DUMP_FILE"

if [[ "$REQUIRE_ENC" == "true" ]]; then
  ENC_FILE="${DUMP_FILE}.age"
  age -r "$BACKUP_AGE_RECIPIENT" -o "$ENC_FILE" "$DUMP_FILE"
  chmod 600 "$ENC_FILE"
  rm -f "$DUMP_FILE"
  FINAL_FILE="$ENC_FILE"
  echo "[backup] Encrypted backup created: ${ENC_FILE} (plaintext dump removed)"
fi

SHA_FILE="${FINAL_FILE}.sha256"
sha256sum "$FINAL_FILE" > "$SHA_FILE"
chmod 600 "$SHA_FILE"
echo "[backup] SHA-256 recorded: ${SHA_FILE}"

if [[ "$RETAIN_DAYS" -gt 0 ]]; then
  find "$OUT_DIR" -maxdepth 1 -type f \
    \( -name 'gymniti_*.dump' -o -name 'gymniti_*.dump.sha256' -o -name 'gymniti_*.dump.age' -o -name 'gymniti_*.dump.age.sha256' \) \
    -mtime "+${RETAIN_DAYS}" -delete
fi

echo "[backup] Done."
