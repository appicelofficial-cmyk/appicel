#Requires -Version 5.1
param([switch]$CheckInput)
$ErrorActionPreference = 'Stop'

# Use the existing, reviewed fixed-production worker. No saved passwords or
# dotenv files are read. Its backup directory remains outside Git and OneDrive.
$backupWorkspace = Join-Path $env:USERPROFILE 'OneDrive\Desktop\appicel'
$backupWorker = Join-Path $backupWorkspace 'scripts\backup-production-db.cjs'
$backupExpectedHash = '16678EB1BB29C1F6204B9D576CF9E532824AB61498BD0DCBAE8ABBF7E6AC0157'
if ((Get-FileHash -LiteralPath $backupWorker -Algorithm SHA256).Hash -cne $backupExpectedHash) {
  throw 'Backup worker changed. Review it before entering a password.'
}
$backupBin = Join-Path $env:USERPROFILE 'Downloads\postgresql-17.11-5-windows-x64-binaries\pgsql\bin'
$backupCa = Join-Path $env:USERPROFILE 'Downloads\prod-ca-2021.crt'
foreach ($backupRequired in @($backupCa,(Join-Path $backupBin 'psql.exe'),(Join-Path $backupBin 'pg_dump.exe'),(Join-Path $backupBin 'pg_dumpall.exe'),(Join-Path $backupBin 'pg_restore.exe'))) {
  if (-not (Test-Path -LiteralPath $backupRequired -PathType Leaf)) {throw 'Required backup tool or CA is missing.'}
}

$backupStart = New-Object System.Diagnostics.ProcessStartInfo
$backupStart.FileName = (Get-Command node -ErrorAction Stop).Source
$backupStart.WorkingDirectory = $backupWorkspace
$backupOperation = '--create'
if ($CheckInput) {$backupOperation = '--check-input'}
$backupStart.Arguments = '"' + $backupWorker + '" ' + $backupOperation + ' --bin "' + $backupBin + '" --ca "' + $backupCa + '"'
$backupStart.UseShellExecute = $false
$backupStart.RedirectStandardInput = $true
# The worker uses Windows PowerShell 5.1 for ACLs. Avoid inherited PS7 modules;
# this affects only the child process, not the user's permanent settings.
$backupStart.EnvironmentVariables['PSModulePath'] = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'

if ($CheckInput) {
  $backupConfirmation = 'BACKUP vrtykwkzihmrqfgucewr'
  $backupDummy = 'local-input-check-17! ' + [char]0x65E5 + [char]0x672C + [char]0x8A9E
  $backupSecure = ConvertTo-SecureString $backupDummy -AsPlainText -Force
} else {
  $backupConfirmation = Read-Host 'Type BACKUP vrtykwkzihmrqfgucewr'
  if ($backupConfirmation -cne 'BACKUP vrtykwkzihmrqfgucewr') {throw 'Production confirmation did not match.'}
  $backupSecure = Read-Host 'Production DB password (hidden)' -AsSecureString
}

$backupChild = $null; $backupPtr = [IntPtr]::Zero; $backupBytes = $null
try {
  $backupPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupSecure)
  $backupBytes = [Text.Encoding]::UTF8.GetBytes($backupConfirmation + [char]10 + [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPtr))
  $backupChild = [Diagnostics.Process]::Start($backupStart)
  $backupChild.StandardInput.BaseStream.Write($backupBytes, 0, $backupBytes.Length)
  $backupChild.StandardInput.Close()
  [Array]::Clear($backupBytes, 0, $backupBytes.Length)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr)
  $backupPtr = [IntPtr]::Zero
  $backupChild.WaitForExit()
  if ($backupChild.ExitCode -ne 0) {throw 'Backup failed. No completed backup has been confirmed.'}
} finally {
  if ($backupBytes) {[Array]::Clear($backupBytes, 0, $backupBytes.Length)}
  if ($backupPtr -ne [IntPtr]::Zero) {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr)}
  $backupSecure.Dispose()
  if ($backupChild) {$backupChild.Dispose()}
}
