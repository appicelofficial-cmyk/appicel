param([switch]$DiagnoseOnly)
# Explicit manual entry point. No startup/listener/settings update is performed.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$sandbox = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../.local-stripe-sandbox'))
$settingsFile = Join-Path $sandbox 'settings.json'
$idsFile = Join-Path $sandbox 'checkout-session-ids.json'
function ConvertTo-CheckoutInput([object]$Key,[object]$Ids) {
 if($Key -isnot [string] -or $Ids -isnot [Array]){throw 'invalid-input-structure'}
 foreach($id in $Ids){if($id -isnot [string]){throw 'invalid-id-type'}}
 # Copy into native typed values: Windows PowerShell pipeline PSObject metadata
 # must not turn an array into a JSON object with value/Count properties.
 return (@{key=[string]$Key;ids=[string[]]$Ids} | ConvertTo-Json -Depth 4 -Compress)
}
function Invoke-PrivateChild([string]$File,[string]$Arguments,[string]$InputText='') {
 $info = [Diagnostics.ProcessStartInfo]::new()
 $info.FileName=$File; $info.Arguments=$Arguments; $info.WorkingDirectory=$sandbox
 $info.UseShellExecute=$false; $info.CreateNoWindow=$true
 $info.RedirectStandardInput=$true; $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true
 $info.StandardOutputEncoding=[Text.Encoding]::UTF8
 $info.EnvironmentVariables.Clear()
 foreach($name in @('SystemRoot','WINDIR','PATH','TEMP','TMP','COMSPEC','PATHEXT','LOCALAPPDATA','APPDATA','USERPROFILE')) {
  $value=[Environment]::GetEnvironmentVariable($name)
  if($value){$info.EnvironmentVariables[$name]=$value}
 }
 $child=[Diagnostics.Process]::new(); $child.StartInfo=$info
 try {
  [void]$child.Start(); $stdout=$child.StandardOutput.ReadToEndAsync(); $stderr=$child.StandardError.ReadToEndAsync()
  $bytes=[Text.UTF8Encoding]::new($false,$true).GetBytes($InputText)
  $child.StandardInput.BaseStream.Write($bytes,0,$bytes.Length)
  $child.StandardInput.BaseStream.Flush()
  $child.StandardInput.Close(); $child.WaitForExit()
  $output=$stdout.GetAwaiter().GetResult(); [void]$stderr.GetAwaiter().GetResult()
  return [pscustomobject]@{Code=$child.ExitCode;Output=$output}
 }finally{$child.Dispose()}
}
$stage='file_protection'
try {
 # Reuse the existing ACL, cloud availability and no-redirect protections.
 . (Join-Path $PSScriptRoot 'sandbox-metadata.ps1')
 foreach($target in @(@($sandbox,$true),@($settingsFile,$false),@($idsFile,$false))){
  $metadata=Get-SandboxMetadata $target[0]
  if(Get-SandboxMetadataFailure $metadata $target[1]){throw 'protected-local-file-required'}
 }
 if($DiagnoseOnly){Write-Output ($stage+' PASS')}
 $stage='git_exclusion'
 foreach($file in @('settings.json','checkout-session-ids.json')){
  if((Invoke-PrivateChild 'git' ('check-ignore --quiet -- '+$file)).Code -ne 0){throw 'ignored-file-required'}
  if((Invoke-PrivateChild 'git' ('ls-files --error-unmatch -- '+$file)).Code -ne 1){throw 'untracked-file-required'}
 }
 if($DiagnoseOnly){Write-Output ($stage+' PASS')}
 $stage='settings_json'
 $settings=[IO.File]::ReadAllText($settingsFile,[Text.Encoding]::UTF8) | ConvertFrom-Json
 if($DiagnoseOnly){Write-Output ($stage+' PASS')}
 $stage='ids_json'
 $ids=[IO.File]::ReadAllText($idsFile,[Text.Encoding]::UTF8) | ConvertFrom-Json
 if($DiagnoseOnly){Write-Output ($stage+' PASS')}
 $stage='stdin_serialization'
 $inputJson=ConvertTo-CheckoutInput $settings.STRIPE_SECRET_KEY $ids
 if($DiagnoseOnly){Write-Output ($stage+' PASS')}
 $settings=$null
 $stage='child_validation'
 $tool=Join-Path $PSScriptRoot 'inspect-checkout-sessions.cjs'
 $arguments='"'+$tool+'"'
 if($DiagnoseOnly){$arguments+=' --diagnose'}
 $result=Invoke-PrivateChild 'node' $arguments $inputJson
 $inputJson=$null; $ids=$null
 # The Node program emits only its allowlisted summaries; raw stderr is discarded.
 foreach($line in ($result.Output -split "`r?`n")){
  if($line.Trim()){
   if($DiagnoseOnly){
    if($line -notmatch '^(stdin_size|stdin_utf8|stdin_bom_absent|json_parse|json_structure|ids_array|ids_count|ids_unique|ids_format|key_format) (PASS|FAIL)$'){throw 'invalid-diagnostic'}
    Write-Output $line;continue
   }
   $row=$line | ConvertFrom-Json
   if(@($row.PSObject.Properties.Name).Count -ne 6){throw 'invalid-tool-output'}
   $row | Select-Object number,status,payment_status,livemode,created_at,expires_at | ConvertTo-Json -Compress
  }
 }
 if($result.Code -ne 0){exit 1}
}catch{
 if($DiagnoseOnly){Write-Output ($stage+' FAIL');exit 1}
 Write-Output '{"number":0,"status":"local_precondition_or_configuration_error","payment_status":null,"livemode":null,"created_at":null,"expires_at":null}'
 exit 1
}
