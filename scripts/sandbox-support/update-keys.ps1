param([switch]$Clipboard)
# Updates exactly three keys. No .env files are accessed and no network tools run.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$settingsPath = Join-Path $PSScriptRoot 'settings.json'
$tempPath = $null
$values = $null
$json = $null
$original = $null
$bytes = $null
$stage = 'git-exclusion'
function Invoke-OfflineTool([string]$File, [string]$Arguments, [string]$InputText = '', [switch]$CaptureOutput) {
  $info = [System.Diagnostics.ProcessStartInfo]::new()
  $info.FileName = $File
  $info.Arguments = $Arguments
  $info.WorkingDirectory = $PSScriptRoot
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.EnvironmentVariables.Clear()
  foreach ($name in @('SystemRoot','WINDIR','PATH','TEMP','TMP','COMSPEC','PATHEXT','LOCALAPPDATA','APPDATA','USERPROFILE')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $info.EnvironmentVariables[$name] = $value }
  }
  $process = [System.Diagnostics.Process]::new()
  $process.StartInfo = $info
  try {
    [void]$process.Start()
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    $process.StandardInput.Write($InputText)
    $process.StandardInput.Close()
    $process.WaitForExit()
    # Child output, including raw exceptions, is always discarded.
    $output = $stdout.GetAwaiter().GetResult()
    [void]$stderr.GetAwaiter().GetResult()
    if ($CaptureOutput) { return [pscustomobject]@{ExitCode=$process.ExitCode; Output=$output} }
    return $process.ExitCode
  } finally { $process.Dispose() }
}
try {
  # Require ignored AND untracked settings; never modify Git configuration.
  if ((Invoke-OfflineTool 'git' 'check-ignore --quiet -- settings.json') -ne 0) { throw 'git-exclusion-required' }
  if ((Invoke-OfflineTool 'git' 'ls-files --error-unmatch -- settings.json') -ne 1) { throw 'untracked-settings-required' }
  $stage = 'metadata-check'
  . (Join-Path $PSScriptRoot 'sandbox-metadata.ps1')
  # Check parent first, then file, without following either object's reparse point.
  # Local Microsoft cloud placeholders are permitted; path redirects stay blocked.
  foreach ($target in @(@($PSScriptRoot,$true),@($settingsPath,$false))) {
    $metadata = Get-SandboxMetadata $target[0]
    $reason = Get-SandboxMetadataFailure $metadata $target[1]
    if ($reason) { $stage = 'metadata-' + $reason; throw 'metadata-precondition-failed' }
  }
  $stage = 'settings-read'
  $original = [IO.File]::ReadAllBytes($settingsPath)
  $values = [Text.Encoding]::UTF8.GetString($original).TrimStart([char]0xFEFF) | ConvertFrom-Json
  Write-Host 'Supabase: use appicel-test Legacy anon/service_role JWT API keys with their matching roles.'
  Write-Host 'Do not enter a database password or new-format publishable/secret API key.'
  Write-Host 'Stripe: use the appicel sandbox secret API key beginning sk_test_ (not a live, publishable, or webhook key).'
  Write-Host 'All three entries stay hidden. Ctrl+C cancels before saving. Existing other settings are preserved.'
  $validator = Join-Path $PSScriptRoot 'project/update-settings-validate.cjs'
  if ($Clipboard) { . (Join-Path $PSScriptRoot 'sandbox-clipboard.ps1') }
  $stage = 'hidden-input'
  foreach ($name in @('NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','STRIPE_SECRET_KEY')) {
    if ($Clipboard) {
      do {
        $stage = 'clipboard-confirmation'
        Write-Host "$name : copy this key now, then press Enter only. Do not paste into this prompt."
        $confirmation = Read-Host 'Enter to read the clipboard once (Ctrl+C cancels)' -AsSecureString
        try { $confirmed = $confirmation.Length -eq 0 } finally { $confirmation.Dispose() }
        if (-not $confirmed) { Write-Host 'Enter only; clipboard was not read.'; continue }
        $stage = 'clipboard-read'
        $clipboardValue = Get-SandboxClipboardText
        try {
          $stage = 'clipboard-field-validation'
          $fieldJson = @{value=$clipboardValue} | ConvertTo-Json -Compress
          $check = Invoke-OfflineTool 'node' ('"' + $validator + '" --field ' + $name) $fieldJson -CaptureOutput
          if ($check.ExitCode -ne 0) { throw 'field-validation-unavailable' }
          $result = $check.Output | ConvertFrom-Json
          # Only fixed statuses and the independently checked length may be printed.
          if ($result.length -isnot [int] -or $result.length -ne $clipboardValue.Length -or
              $result.valid -isnot [bool] -or
              $result.format -notin @('PASS','FAIL') -or
              $result.project -notin @('PASS','FAIL','BLOCKED','NOT_CHECKED_OFFLINE') -or
              $result.role -notin @('PASS','FAIL','BLOCKED','NOT_APPLICABLE')) { throw 'invalid-validator-response' }
          Write-Host "$name : characters=$($result.length); format=$($result.format); project=$($result.project); role=$($result.role)"
          if ($result.valid) { $values.$name = $clipboardValue }
        } finally {
          $validationStage = $stage
          $stage = 'clipboard-clear'
          try { [void](Clear-SandboxClipboardIfSame $clipboardValue) }
          finally { $clipboardValue = $null; $fieldJson = $null }
          $stage = $validationStage
        }
        if (-not $result.valid) { Write-Host 'Rejected; copy the correct key and retry this item.' }
      } until ($confirmed -and $result.valid)
      continue
    }
    $secureValue = Read-Host $name -AsSecureString
    try { $values.$name = [System.Net.NetworkCredential]::new('', $secureValue).Password }
    finally { if ($null -ne $secureValue) { $secureValue.Dispose() } }
  }
  $stage = 'candidate-validation'
  $json = $values | ConvertTo-Json -Depth 10 -Compress
  if ((Invoke-OfflineTool 'node' ('"' + $validator + '"') $json) -ne 0) { throw 'validation-failed' }
  # Create an empty sibling, apply exactly the existing file ACL, then write secrets.
  $stage = 'protected-temporary-file'
  $tempPath = Join-Path $PSScriptRoot ('.settings-update-' + [guid]::NewGuid().ToString('N') + '.tmp')
  $stream = [IO.File]::Open($tempPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
  $stream.Dispose()
  Set-Acl -LiteralPath $tempPath -AclObject (Get-Acl -LiteralPath $settingsPath)
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes($json + [Environment]::NewLine)
  $stream = [IO.File]::Open($tempPath, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::None)
  try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
  $current = [IO.File]::ReadAllBytes($settingsPath)
  if ([Convert]::ToBase64String($current) -cne [Convert]::ToBase64String($original)) { throw 'concurrent-change' }
  # Atomic same-volume replacement; no plaintext backup is created.
  $stage = 'atomic-replacement'
  [IO.File]::Replace($tempPath, $settingsPath, [NullString]::Value)
  $tempPath = $null
  Write-Output 'PASS: three keys updated; other settings and access restrictions preserved. No connection started.'
} catch {
  Write-Output "FAIL: $stage; original settings preserved; values suppressed."
  exit 1
} finally {
  if ($tempPath -and [IO.File]::Exists($tempPath)) { [IO.File]::Delete($tempPath) }
  $values = $null; $json = $null; $original = $null; $bytes = $null; $current = $null
  $clipboardValue = $null; $fieldJson = $null; $result = $null; $check = $null
}
