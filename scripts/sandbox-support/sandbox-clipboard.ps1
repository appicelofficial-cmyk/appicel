# Loading this helper does not open or read the clipboard.
if (-not ('SandboxClipboard.Native' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace SandboxClipboard {
 public interface IBackend { void Open(); string ReadText(); void Clear(); void Close(); }
 // Comparison and clearing occur under the same clipboard lock.
 public sealed class Access {
  readonly IBackend backend;
  public Access(IBackend value) { backend=value; }
  public string Read() { backend.Open();try { var text=backend.ReadText();if(text==null)throw new Exception("text-required");return text; }finally{backend.Close();} }
  public bool ClearIfSame(string expected) {
   backend.Open();try { if(!String.Equals(expected,backend.ReadText(),StringComparison.Ordinal))return false;backend.Clear();return true; }finally{backend.Close();}
  }
 }
 public sealed class WindowsBackend : IBackend {
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint format);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr handle);
  public void Open(){if(!OpenClipboard(IntPtr.Zero))throw new Exception("clipboard-unavailable");}
  public void Close(){CloseClipboard();}
  public void Clear(){if(!EmptyClipboard())throw new Exception("clipboard-clear-failed");}
  public string ReadText(){
   if(!IsClipboardFormatAvailable(13))return null;
   var handle=GetClipboardData(13);if(handle==IntPtr.Zero)throw new Exception("clipboard-unavailable");
   var size=GlobalSize(handle).ToUInt64();if(size<2||size>2097152)throw new Exception("clipboard-size-rejected");
   var data=GlobalLock(handle);if(data==IntPtr.Zero)throw new Exception("clipboard-unavailable");
   try{int length=0;while((ulong)(length+1)*2<=size&&Marshal.ReadInt16(data,length*2)!=0)length++;
    if((ulong)(length+1)*2>size)throw new Exception("clipboard-text-invalid");return Marshal.PtrToStringUni(data,length);
   }finally{GlobalUnlock(handle);}
  }
 }
 public static class Native {
  public static string Read(){return new Access(new WindowsBackend()).Read();}
  public static bool ClearIfSame(string expected){return new Access(new WindowsBackend()).ClearIfSame(expected);}
 }
}
'@
}
function Get-SandboxClipboardText { return [SandboxClipboard.Native]::Read() }
function Clear-SandboxClipboardIfSame([string]$Expected) { return [SandboxClipboard.Native]::ClearIfSame($Expected) }
