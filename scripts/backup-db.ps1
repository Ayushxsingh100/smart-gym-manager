<#
.SYNOPSIS
  Full-fidelity PostgreSQL backup script for GymNiti (Windows PowerShell).
  Preserves schema ownership, sgm_definer function ownership, column-level GRANTs,
  REVOKE EXECUTE FROM PUBLIC, and FORCE ROW LEVEL SECURITY policies.
  NEVER passes --no-owner or --no-privileges.
  NEVER logs credentials or database URLs.

.EXAMPLE
  $env:DATABASE_URL_ADMIN="postgresql://postgres:<pw>@localhost:5432/smart_gym_manager"
  .\scripts\backup-db.ps1 -OutDir .\backups -RetainDays 30
#>
param(
  [string]$OutDir = ".\backups",
  [int]$RetainDays = 30
)

$ErrorActionPreference = "Stop"

if (-not $env:DATABASE_URL_ADMIN) {
  throw "DATABASE_URL_ADMIN is required (operator-only privileged connection; use Neon DIRECT URL, never -pooler)."
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  throw "pg_dump not found on PATH. Install PostgreSQL 16 client tools first."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dumpFile = Join-Path $OutDir "gymniti_$stamp.dump"
$shaFile = "$dumpFile.sha256"

Write-Host "[backup] Creating full-fidelity backup: $dumpFile"
pg_dump --format=custom --no-tablespaces --file="$dumpFile" "$env:DATABASE_URL_ADMIN"
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

$hash = (Get-FileHash -Path $dumpFile -Algorithm SHA256).Hash.ToLower()
"$hash  $(Split-Path -Leaf $dumpFile)" | Set-Content -Path $shaFile -Encoding ascii
Write-Host "[backup] SHA-256 recorded: $shaFile"

# Optional encryption if `age` is available and BACKUP_AGE_RECIPIENT is set
if ($env:BACKUP_AGE_RECIPIENT -and (Get-Command age -ErrorAction SilentlyContinue)) {
  $encFile = "$dumpFile.age"
  age -r $env:BACKUP_AGE_RECIPIENT -o $encFile $dumpFile
  if ($LASTEXITCODE -ne 0) { throw "age encryption failed" }
  Remove-Item -Path $dumpFile -Force
  Write-Host "[backup] Encrypted backup created: $encFile (plaintext dump removed)"
}

# Retention pruning (only removes old gymniti_*.dump/.sha256/.age files)
if ($RetainDays -gt 0) {
  $cutoff = (Get-Date).AddDays(-$RetainDays)
  Get-ChildItem -Path $OutDir -File | Where-Object {
    $_.Name -match '^gymniti_\d{8}-\d{6}\.(dump|dump\.sha256|dump\.age)$' -and $_.LastWriteTime -lt $cutoff
  } | Remove-Item -Force
}

Write-Host "[backup] Done."
