#!/usr/bin/env bash
# Full-fidelity PostgreSQL backup script for GymNiti (Linux / macOS / Oracle Cloud VM).
# Preserves schema ownership, sgm_definer function ownership, column-level GRANTs,
# REVOKE EXECUTE FROM PUBLIC, and FORCE ROW LEVEL SECURITY policies.
# NEVER passes --no-owner or --no-privileges.
# NEVER logs credentials or database URLs.
set -euo pipefail

OUT_DIR="${1:-./backups}"
RETAIN_DAYS="${2:-30}"

if [[ -z "${DATABASE_URL_ADMIN:-}" ]]; then
  echo "[backup] ERROR: DATABASE_URL_ADMIN is required (operator-only direct URL, never -pooler)." >&2
  exit 1
fi

command -v pg_dump >/dev/null 2>&1 || {
  echo "[backup] ERROR: pg_dump not installed." >&2
  exit 1
}

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
DUMP_FILE="${OUT_DIR}/gymniti_${STAMP}.dump"
SHA_FILE="${DUMP_FILE}.sha256"

echo "[backup] Creating full-fidelity backup: ${DUMP_FILE}"
pg_dump --format=custom --no-tablespaces --file="$DUMP_FILE" "$DATABASE_URL_ADMIN"
chmod 600 "$DUMP_FILE"

sha256sum "$DUMP_FILE" > "$SHA_FILE"
chmod 600 "$SHA_FILE"
echo "[backup] SHA-256 recorded: ${SHA_FILE}"

# Optional encryption if age is installed and BACKUP_AGE_RECIPIENT is configured
if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]] && command -v age >/dev/null 2>&1; then
  ENC_FILE="${DUMP_FILE}.age"
  age -r "$BACKUP_AGE_RECIPIENT" -o "$ENC_FILE" "$DUMP_FILE"
  chmod 600 "$ENC_FILE"
  rm -f "$DUMP_FILE"
  echo "[backup] Encrypted backup created: ${ENC_FILE} (plaintext dump removed)"
fi

if [[ "$RETAIN_DAYS" -gt 0 ]]; then
  find "$OUT_DIR" -maxdepth 1 -type f \
    \( -name 'gymniti_*.dump' -o -name 'gymniti_*.dump.sha256' -o -name 'gymniti_*.dump.age' \) \
    -mtime "+${RETAIN_DAYS}" -delete
fi

echo "[backup] Done."
