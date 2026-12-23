<#
.SYNOPSIS
  Safe full-fidelity PostgreSQL restore script for GymNiti (Windows PowerShell).
  ALWAYS requires a disposable target database name ending in _test or _restore.
  Runs: db:bootstrap -> pg_restore (keeping owners/grants/RLS) -> db:finalize -> db:verify.
#>
param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [Parameter(Mandatory = $true)][string]$TargetDb
)

$ErrorActionPreference = "Stop"

if ($TargetDb -notmatch '(_test|_restore)$') {
  throw "Refusing restore into '$TargetDb'. TargetDb must end with '_test' or '_restore' for safety."
}
if (-not (Test-Path $DumpFile)) {
  throw "Dump file not found: $DumpFile"
}
if (-not $env:DATABASE_URL_ADMIN) {
  throw "DATABASE_URL_ADMIN pointing to '$TargetDb' is required."
}
if (-not (Get-Command pg_restore -ErrorAction SilentlyContinue)) {
  throw "pg_restore not found on PATH."
}

$shaFile = "$DumpFile.sha256"
if (Test-Path $shaFile) {
  $expected = ((Get-Content $shaFile -Raw).Trim() -split '\s+')[0].ToLower()
  $actual = (Get-FileHash -Path $DumpFile -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) {
    throw "SHA-256 checksum mismatch for $DumpFile!"
  }
  Write-Host "[restore] SHA-256 integrity verified."
}

Write-Host "[restore] Step 1/4: Bootstrapping least-privilege roles and btree_gist..."
npm run db:bootstrap
if ($LASTEXITCODE -ne 0) { throw "db:bootstrap failed" }

Write-Host "[restore] Step 2/4: Restoring full-fidelity archive (preserving owners, grants, RLS)..."
pg_restore --exit-on-error --no-tablespaces --dbname="$env:DATABASE_URL_ADMIN" "$DumpFile"
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed" }

Write-Host "[restore] Step 3/4: Finalizing post-restore schema privileges..."
npm run db:finalize
if ($LASTEXITCODE -ne 0) { throw "db:finalize failed" }

Write-Host "[restore] Step 4/4: Running provider-independent verification..."
npm run db:verify
if ($LASTEXITCODE -ne 0) { throw "db:verify failed" }

Write-Host "[restore] SUCCESS on disposable database '$TargetDb'."
