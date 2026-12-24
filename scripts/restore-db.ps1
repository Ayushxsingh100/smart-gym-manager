<#
.SYNOPSIS
  Safe full-fidelity PostgreSQL restore script for GymNiti (Windows PowerShell).
  1. Parses the ACTUAL database name from DATABASE_URL_ADMIN.
  2. Requires it to match -TargetDb verbatim before running anything.
  3. Refuses non-disposable databases unless ALLOW_PRODUCTION_RESTORE=YES.
  4. Verifies SHA-256 checksum and decrypts .age securely into a temp file (always deleted).
  5. Confirms SELECT current_database() via psql BEFORE bootstrap/restore writes.
#>
param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [Parameter(Mandatory = $true)][string]$TargetDb
)

$ErrorActionPreference = "Stop"

if (-not $env:DATABASE_URL_ADMIN) {
  throw "DATABASE_URL_ADMIN pointing to '$TargetDb' is required."
}

# 1. Parse actual database name from DATABASE_URL_ADMIN
try {
  $uri = [System.Uri]$env:DATABASE_URL_ADMIN
  $urlDb = [System.Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
} catch {
  throw "Invalid DATABASE_URL_ADMIN format."
}
if (-not $urlDb) {
  throw "DATABASE_URL_ADMIN does not specify a target database name."
}
if ($urlDb -cne $TargetDb) {
  throw "TARGET MISMATCH: DATABASE_URL_ADMIN points to '$urlDb', NOT declared target '$TargetDb'. Aborting before bootstrap/restore."
}

# 2. Enforce disposable target unless explicitly authorized for production cutover
$allowProd = ($env:ALLOW_PRODUCTION_RESTORE -eq "YES")
if (-not $allowProd -and $TargetDb -notmatch '(_test|_restore)$') {
  throw "Refusing restore into non-disposable database '$TargetDb'. TargetDb must end with '_test' or '_restore' (or set ALLOW_PRODUCTION_RESTORE=YES during controlled cutover)."
}

if (-not (Test-Path $DumpFile)) {
  throw "Dump file not found: $DumpFile"
}

# 3. Verify SHA-256 checksum BEFORE decryption or DB access
$shaFile = "$DumpFile.sha256"
if (Test-Path $shaFile) {
  $expected = ((Get-Content $shaFile -Raw).Trim() -split '\s+')[0].ToLower()
  $actual = (Get-FileHash -Path $DumpFile -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) {
    throw "SHA-256 checksum mismatch for $DumpFile!"
  }
  Write-Host "[restore] SHA-256 integrity verified."
}

# 4. Require tools before starting
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
  throw "psql not found on PATH."
}
if (-not (Get-Command pg_restore -ErrorAction SilentlyContinue)) {
  throw "pg_restore not found on PATH."
}

# 5. Confirm actual connected database via SELECT current_database() BEFORE writing anything
$connectedDb = (psql "$env:DATABASE_URL_ADMIN" -At -c "SELECT current_database();").Trim()
if ($LASTEXITCODE -ne 0 -or $connectedDb -cne $TargetDb) {
  throw "LIVE DB MISMATCH: connected database is '$connectedDb', expected '$TargetDb'. Aborting."
}
Write-Host "[restore] Confirmed current_database() = '$connectedDb'."

# 6. Securely decrypt .age if needed into temporary file (always wiped in finally)
$restoreFile = $DumpFile
$tempDecrypted = $null
if ($DumpFile.EndsWith('.age')) {
  if (-not $env:BACKUP_AGE_IDENTITY) {
    throw "Encrypted backup requires BACKUP_AGE_IDENTITY pointing to the age private key file."
  }
  if (-not (Get-Command age -ErrorAction SilentlyContinue)) {
    throw "'age' is not installed. Cannot decrypt $DumpFile."
  }
  $tempDecrypted = Join-Path ([System.IO.Path]::GetTempPath()) ("gymniti_restore_" + [guid]::NewGuid().ToString("N") + ".dump")
  age -d -i $env:BACKUP_AGE_IDENTITY -o $tempDecrypted $DumpFile
  if ($LASTEXITCODE -ne 0) {
    if (Test-Path $tempDecrypted) { Remove-Item -Path $tempDecrypted -Force }
    throw "age decryption failed."
  }
  $restoreFile = $tempDecrypted
  Write-Host "[restore] Decrypted archive to temporary file."
}

try {
  Write-Host "[restore] Step 1/4: Bootstrapping least-privilege roles and btree_gist..."
  npm run db:bootstrap
  if ($LASTEXITCODE -ne 0) { throw "db:bootstrap failed" }

  Write-Host "[restore] Step 2/4: Restoring full-fidelity archive (preserving owners, grants, RLS)..."
  pg_restore --exit-on-error --no-tablespaces --dbname="$env:DATABASE_URL_ADMIN" "$restoreFile"
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed" }

  Write-Host "[restore] Step 3/4: Finalizing post-restore schema privileges..."
  npm run db:finalize
  if ($LASTEXITCODE -ne 0) { throw "db:finalize failed" }

  Write-Host "[restore] Step 4/4: Running provider-independent verification..."
  npm run db:verify
  if ($LASTEXITCODE -ne 0) { throw "db:verify failed" }

  Write-Host "[restore] SUCCESS on database '$TargetDb'."
} finally {
  if ($tempDecrypted -and (Test-Path $tempDecrypted)) {
    Remove-Item -Path $tempDecrypted -Force -ErrorAction SilentlyContinue
  }
}
