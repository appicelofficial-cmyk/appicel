# Metadata handles only: no file data, link targets, or account names are emitted.
if (-not ('SandboxMetadata.Native' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace SandboxMetadata {
 public sealed class Record { public uint Attributes; public uint Tag; public byte[] Security; }
 public static class Native {
  public static string Stage = "not-started";
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern SafeFileHandle CreateFileW(string p,uint a,uint s,IntPtr sa,uint c,uint f,IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,byte[] b,uint n);
  [DllImport("advapi32.dll")]
  static extern uint GetSecurityInfo(SafeFileHandle h,int type,uint info,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr sd);
  [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr sd);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
  public static Record Read(string path) {
   Stage="metadata-handle-open";
   // READ_CONTROL | FILE_READ_ATTRIBUTES; OPEN_REPARSE_POINT prevents following links.
   using(var h=CreateFileW(path,0x20080,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
    if(h.IsInvalid) throw new Exception("metadata-unavailable");
    Stage="attributes-and-tag";var b=new byte[8];
    if(!GetFileInformationByHandleEx(h,9,b,8))throw new Exception("metadata-unavailable");
    Stage="security-descriptor";IntPtr o,g,d,s,sd;
    if(GetSecurityInfo(h,1,5,out o,out g,out d,out s,out sd)!=0)throw new Exception("acl-unavailable");
    try { var bytes=new byte[GetSecurityDescriptorLength(sd)];Marshal.Copy(sd,bytes,0,bytes.Length);
     Stage="metadata-read-complete";return new Record { Attributes=BitConverter.ToUInt32(b,0),Tag=BitConverter.ToUInt32(b,4),Security=bytes };
    } finally { LocalFree(sd); }
   }
  }
 }
}
'@
}
function Get-SandboxPointClass([uint32]$Attributes, [uint32]$Tag) {
  if (($Attributes -band 0x400) -eq 0) { return 'regular' }
  # Known Microsoft cloud-placeholder tags only. Other reparse handlers stay blocked.
  if (($Tag -band [uint32]4294905855) -eq [uint32]2415919130) { return 'cloud-placeholder' }
  if ($Tag -band 0x20000000) { return 'path-redirecting-link' }
  return 'unsupported-reparse-point'
}
function Get-SandboxMetadata([string]$Path) {
  $raw = [SandboxMetadata.Native]::Read($Path)
  $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($raw.Security,0)
  $current = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $allowed = @($current,'S-1-5-18','S-1-5-32-544')
  $owner = 'other'
  if ($descriptor.Owner) {
    if ($descriptor.Owner.Value -eq $current) { $owner = 'current-user' }
    elseif ($descriptor.Owner.Value -eq 'S-1-5-18') { $owner = 'system' }
    elseif ($descriptor.Owner.Value -eq 'S-1-5-32-544') { $owner = 'administrators' }
  }
  $outside = 0; $inherited = 0; $deny = 0; $unsupported = 0
  $hasDacl = $null -ne $descriptor.DiscretionaryAcl
  if ($hasDacl) { foreach ($ace in $descriptor.DiscretionaryAcl) {
    if ([int]$ace.AceFlags -band [int][Security.AccessControl.AceFlags]::Inherited) { $inherited++ }
    if ($ace.AceType -eq [Security.AccessControl.AceType]::AccessAllowed) {
      if ($allowed -notcontains $ace.SecurityIdentifier.Value) { $outside++ }
    } elseif ($ace.AceType -eq [Security.AccessControl.AceType]::AccessDenied) { $deny++ }
    else { $unsupported++ }
  } }
  [pscustomobject]@{
    PointClass = Get-SandboxPointClass $raw.Attributes $raw.Tag
    Directory = [bool]($raw.Attributes -band 0x10)
    ReadOnly = [bool]($raw.Attributes -band 1)
    Offline = [bool]($raw.Attributes -band 0x1000)
    RecallOnOpen = [bool]($raw.Attributes -band 0x40000)
    RecallOnDataAccess = [bool]($raw.Attributes -band 0x400000)
    Pinned = [bool]($raw.Attributes -band 0x80000)
    Unpinned = [bool]($raw.Attributes -band 0x100000)
    OwnerClass = $owner
    InheritanceProtected = [bool]([int]$descriptor.ControlFlags -band [int][Security.AccessControl.ControlFlags]::DiscretionaryAclProtected)
    InheritedRules = $inherited
    OutsideAllowRules = $outside
    DenyRules = $deny
    UnsupportedRules = $unsupported
    RestrictedAcl = [bool]($hasDacl -and $outside -eq 0 -and $unsupported -eq 0)
  }
}
function Get-SandboxMetadataFailure($Metadata, [bool]$ExpectDirectory) {
  if ($Metadata.PointClass -notin @('regular','cloud-placeholder')) { return $Metadata.PointClass }
  if ($Metadata.Directory -ne $ExpectDirectory) { return 'unexpected-object-type' }
  if ($Metadata.Offline -or $Metadata.RecallOnOpen -or $Metadata.RecallOnDataAccess) { return 'local-availability-required' }
  if (-not $Metadata.RestrictedAcl) { return 'restricted-acl-required' }
  if (-not $ExpectDirectory -and $Metadata.ReadOnly) { return 'writable-file-required' }
  return $null
}
