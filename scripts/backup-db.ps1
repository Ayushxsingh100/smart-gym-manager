<#
.SYNOPSIS
  Full-fidelity PostgreSQL backup script for GymNiti (Windows PowerShell).
  Preserves schema ownership, sgm_definer function ownership, column-level GRANTs,
  REVOKE EXECUTE FROM PUBLIC, and FORCE ROW LEVEL SECURITY policies.
  Fails safely if encryption is requested (BACKUP_REQUIRE_ENCRYPTION=true or
  BACKUP_AGE_RECIPIENT set) and `age` is unavailable.
#>
param(
  [string]$OutDir = ".\backups",
  [int]$RetainDays = 30
)

$ErrorActionPreference = "Stop"

if (-not $env:DATABASE_URL_ADMIN) {
  throw "DATABASE_URL_ADMIN is required (operator-only direct URL, never -pooler)."
}

$requireEnc = ($env:BACKUP_REQUIRE_ENCRYPTION -eq "true") -or [bool]$env:BACKUP_AGE_RECIPIENT
if ($requireEnc) {
  if (-not $env:BACKUP_AGE_RECIPIENT) {
    throw "BACKUP_REQUIRE_ENCRYPTION=true requires BACKUP_AGE_RECIPIENT to be set."
  }
  if (-not (Get-Command age -ErrorAction SilentlyContinue)) {
    throw "Encryption requested (BACKUP_AGE_RECIPIENT/BACKUP_REQUIRE_ENCRYPTION) but 'age' is not installed. Refusing plaintext fallback."
  }
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  throw "pg_dump not found on PATH. Install PostgreSQL 16 client tools first."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dumpFile = Join-Path $OutDir "gymniti_$stamp.dump"
$finalFile = $dumpFile

try {
  Write-Host "[backup] Creating full-fidelity backup..."
  pg_dump --format=custom --no-tablespaces --file="$dumpFile" "$env:DATABASE_URL_ADMIN"
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

  if ($requireEnc) {
    $encFile = "$dumpFile.age"
    age -r $env:BACKUP_AGE_RECIPIENT -o $encFile $dumpFile
    if ($LASTEXITCODE -ne 0) { throw "age encryption failed with exit code $LASTEXITCODE" }
    Remove-Item -Path $dumpFile -Force
    $finalFile = $encFile
    Write-Host "[backup] Encrypted backup created: $encFile (plaintext dump removed)"
  }

  $shaFile = "$finalFile.sha256"
  $hash = (Get-FileHash -Path $finalFile -Algorithm SHA256).Hash.ToLower()
  "$hash  $(Split-Path -Leaf $finalFile)" | Set-Content -Path $shaFile -Encoding ascii
  Write-Host "[backup] SHA-256 recorded: $shaFile"
} catch {
  if (Test-Path $dumpFile) { Remove-Item -Path $dumpFile -Force -ErrorAction SilentlyContinue }
  throw
}

if ($RetainDays -gt 0) {
  $cutoff = (Get-Date).AddDays(-$RetainDays)
  Get-ChildItem -Path $OutDir -File | Where-Object {
    $_.Name -match '^gymniti_\d{8}-\d{6}\.(dump|dump\.sha256|dump\.age|dump\.age\.sha256)$' -and $_.LastWriteTime -lt $cutoff
  } | Remove-Item -Force
}

Write-Host "[backup] Done."
