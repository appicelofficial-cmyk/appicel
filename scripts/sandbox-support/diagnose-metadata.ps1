param([Parameter(Mandatory=$true)][string]$SandboxRoot)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$phase = 'metadata-helper-load'
$failed = $false
try {
  . (Join-Path $PSScriptRoot 'sandbox-metadata.ps1')
  $targets = @(@('sandbox-folder',$SandboxRoot,$true),@('settings-file',(Join-Path $SandboxRoot 'settings.json'),$false))
  foreach ($target in $targets) {
    $phase = $target[0] + '-metadata-read'
    $metadata = Get-SandboxMetadata $target[1]
    $phase = $target[0] + '-metadata-classification'
    $reason = Get-SandboxMetadataFailure $metadata $target[2]
    $status = 'PASS'; if ($reason) { $status = 'FAIL'; $failed = $true }
    Write-Output "$status`: $($target[0]) / point=$($metadata.PointClass); owner=$($metadata.OwnerClass); inheritance-protected=$($metadata.InheritanceProtected); inherited-rules=$($metadata.InheritedRules); outside-allow-rules=$($metadata.OutsideAllowRules); deny-rules=$($metadata.DenyRules); unsupported-rules=$($metadata.UnsupportedRules); restricted-acl=$($metadata.RestrictedAcl); directory=$($metadata.Directory); read-only=$($metadata.ReadOnly); offline=$($metadata.Offline); recall-open=$($metadata.RecallOnOpen); recall-data=$($metadata.RecallOnDataAccess); pinned=$($metadata.Pinned); unpinned=$($metadata.Unpinned)"
    if ($reason) { Write-Output "CAUSE: $($target[0]) / $reason" }
    if ($target[2] -and $metadata.PointClass -notin @('regular','cloud-placeholder')) {
      Write-Output 'FAIL: settings-file / parent-link-not-followed'; break
    }
  }
  if ($failed) { exit 1 }
} catch {
  $nativeStage = 'not-started'
  if ('SandboxMetadata.Native' -as [type]) { $nativeStage = [SandboxMetadata.Native]::Stage }
  Write-Output "FAIL: $phase / $nativeStage; category=$($_.CategoryInfo.Category); diagnostic-line=$($_.InvocationInfo.ScriptLineNumber); details-suppressed"; exit 1
}
