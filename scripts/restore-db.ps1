<#
.SYNOPSIS
  Safe full-fidelity PostgreSQL restore script for GymNiti (Windows PowerShell).
  1. Parses the ACTUAL database name from DATABASE_URL_ADMIN and matches -TargetDb verbatim.
  2. Refuses non-disposable DBs unless ALLOW_PRODUCTION_RESTORE=YES.
  3. Verifies MANDATORY portable SHA-256 checksum against the exact selected archive.
  4. Confirms SELECT current_database() AND empty target (0 public tables) unless ALLOW_NONEMPTY_RESTORE=YES.
  5. Decrypts .age securely into a temp file (always wiped in finally).
#>
param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [Parameter(Mandatory = $true)][string]$TargetDb
)

$ErrorActionPreference = "Stop"

if (-not $env:DATABASE_URL_ADMIN) {
  throw "DATABASE_URL_ADMIN pointing to '$TargetDb' is required."
}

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

$allowProd = ($env:ALLOW_PRODUCTION_RESTORE -eq "YES")
if (-not $allowProd -and $TargetDb -notmatch '(_test|_restore)$') {
  throw "Refusing restore into non-disposable database '$TargetDb'. TargetDb must end with '_test' or '_restore' (or set ALLOW_PRODUCTION_RESTORE=YES during controlled cutover)."
}

if (-not (Test-Path -LiteralPath $DumpFile)) {
  throw "Dump file not found: $DumpFile"
}

# Mandatory portable SHA-256 verification against exact selected archive
$shaFile = "$DumpFile.sha256"
if (-not (Test-Path -LiteralPath $shaFile)) {
  throw "Mandatory checksum file missing: $shaFile. Refusing unverified restore."
}
$expected = ((Get-Content -LiteralPath $shaFile -Raw).Trim() -split '\s+')[0].ToLower()
if ($expected -notmatch '^[0-9a-f]{64}$') {
  throw "Invalid SHA-256 digest format in $shaFile."
}
$actual = (Get-FileHash -LiteralPath $DumpFile -Algorithm SHA256).Hash.ToLower()
if ($expected -ne $actual) {
  throw "SHA-256 checksum mismatch for $DumpFile!"
}
Write-Host "[restore] SHA-256 integrity verified for $(Split-Path -Leaf $DumpFile)."

if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
  throw "psql not found on PATH."
}
if (-not (Get-Command pg_restore -ErrorAction SilentlyContinue)) {
  throw "pg_restore not found on PATH."
}

$connectedDb = (psql "$env:DATABASE_URL_ADMIN" -At -c "SELECT current_database();").Trim()
if ($LASTEXITCODE -ne 0 -or $connectedDb -cne $TargetDb) {
  throw "LIVE DB MISMATCH: connected database is '$connectedDb', expected '$TargetDb'. Aborting."
}

$tableCountRaw = (psql "$env:DATABASE_URL_ADMIN" -At -c "SELECT COUNT(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public';").Trim()
$tableCount = [int]$tableCountRaw
if (($env:ALLOW_NONEMPTY_RESTORE -ne "YES") -and ($tableCount -ne 0)) {
  throw "Target database '$TargetDb' is NOT empty ($tableCount table(s) in schema public). Set ALLOW_NONEMPTY_RESTORE=YES only if intentionally overwriting."
}
Write-Host "[restore] Confirmed current_database()='$connectedDb' (public tables: $tableCount)."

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
    if (Test-Path -LiteralPath $tempDecrypted) { Remove-Item -LiteralPath $tempDecrypted -Force }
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
  if ($tempDecrypted -and (Test-Path -LiteralPath $tempDecrypted)) {
    Remove-Item -LiteralPath $tempDecrypted -Force -ErrorAction SilentlyContinue
  }
}
