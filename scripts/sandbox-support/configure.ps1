param([switch]$IncludeAdminDelete)
$ErrorActionPreference = 'Stop'
$settingsPath = Join-Path $PSScriptRoot 'settings.json'
# No .env files or inherited app credentials are read. Values never appear in arguments/logs.
try {
  $values = [ordered]@{}
  foreach ($name in @('NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','STRIPE_SECRET_KEY')) {
    $secureValue = Read-Host "$name (appicel-test / appicel sandbox only)" -AsSecureString
    try { $values[$name] = [System.Net.NetworkCredential]::new('', $secureValue).Password }
    finally { $secureValue.Dispose() }
  }
  # Filled later by the redacting CLI listener; never ask for an unrelated Dashboard secret.
  $values['STRIPE_WEBHOOK_SECRET'] = ''
  $values['ADMIN_DELETE_KEY'] = ''
  if ($IncludeAdminDelete) {
    $adminSecret = Read-Host 'Test-only ADMIN_DELETE_KEY (16+ characters; choose a new value)' -AsSecureString
    try { $values['ADMIN_DELETE_KEY'] = [System.Net.NetworkCredential]::new('', $adminSecret).Password }
    finally { $adminSecret.Dispose() }
  }
  if (Test-Path -LiteralPath $settingsPath) { throw 'Settings exist; refusing overwrite' }
  # Protect the directory first; this file intentionally lives outside the served project.
  $acl = Get-Acl -LiteralPath $PSScriptRoot
  $acl.SetAccessRuleProtection($true, $false)
  $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
  $acl.SetAccessRule($rule)
  Set-Acl -LiteralPath $PSScriptRoot -AclObject $acl
  $json = $values | ConvertTo-Json
  $stream = [System.IO.File]::Open($settingsPath, [System.IO.FileMode]::CreateNew)
  try { $bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($json); $stream.Write($bytes,0,$bytes.Length) }
  finally { $stream.Dispose() }
  Write-Output 'Saved locally; webhook secret pending. App not started.'
} catch { Write-Output 'FAIL: settings not saved or already exist; values suppressed'; exit 1 }
finally { $values = $null; $json = $null; $bytes = $null }
