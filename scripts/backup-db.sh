#!/usr/bin/env bash
# Full-fidelity PostgreSQL backup script for GymNiti (Linux / macOS / Oracle Cloud VM).
# - LF line endings enforced via .gitattributes.
# - Restrictive umask 077 so dumps, temp files, and checksums are owner-only (0600).
# - Writes PORTABLE filename-only SHA-256 checksum records (safe after moving/relocating archives).
# - Fails safely if encryption is requested and `age` is unavailable (never writes plaintext fallback).
set -euo pipefail
umask 077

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

# Portable filename-only SHA-256 record (works regardless of relative/absolute/relocated paths)
FINAL_NAME="$(basename "$FINAL_FILE")"
SHA_FILE="${FINAL_FILE}.sha256"
(cd "$(dirname "$FINAL_FILE")" && sha256sum "$FINAL_NAME" > "$(basename "$SHA_FILE")")
chmod 600 "$SHA_FILE"
echo "[backup] Portable SHA-256 recorded: ${SHA_FILE}"

if [[ "$RETAIN_DAYS" -gt 0 ]]; then
  find "$OUT_DIR" -maxdepth 1 -type f \
    \( -name 'gymniti_*.dump' -o -name 'gymniti_*.dump.sha256' -o -name 'gymniti_*.dump.age' -o -name 'gymniti_*.dump.age.sha256' \) \
    -mtime "+${RETAIN_DAYS}" -delete
fi

echo "[backup] Done."
