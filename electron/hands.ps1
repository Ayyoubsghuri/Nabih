# The selected text of the program in front (as Ctrl+C does), and a text written in its place (as Ctrl+V does).
# What the user had copied is put back each time. Orders come on the input, one by line: "take", "put <base64>", and
# "mark <window of Nabih>" (this program is the one the user works in: the next "take" goes back to it), and
# "watch <process of Nabih>" / "rest": in between, each text selected with the mouse in another program is told ("sel <base64>").
$ErrorActionPreference = 'Stop'
# Named by their place: else Windows looks through every module of the computer first, which can take many seconds.
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class Hand {
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  // Windows lets a program put another window in front only just after a key: a key that does nothing is pressed.
  public static bool Front(IntPtr w) {
    for (int i = 0; i < 8 && GetForegroundWindow() != w; i++) {
      if (i > 0) { keybd_event(0xE8, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 2, UIntPtr.Zero); }
      SetForegroundWindow(w); Thread.Sleep(60);
    }
    return GetForegroundWindow() == w;
  }
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [StructLayout(LayoutKind.Sequential)] public struct Pt { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Cur { public int Size, Flags; public IntPtr Shape; public Pt At; }
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref Cur c);
  [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr i, IntPtr name);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  static bool Down(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
  // Over a text: the usual sign, or the own signs of these programs. A window that is moved, or a picture, is no text.
  static bool OnText(uint pid) {
    var c = new Cur(); c.Size = Marshal.SizeOf(typeof(Cur));
    if (!GetCursorInfo(ref c)) return false;
    // Not drawn (a touch screen, a computer used from afar): nothing is known of it.
    if (c.Shape == IntPtr.Zero || (c.Flags & 1) == 0) return true;
    if (c.Shape == LoadCursor(IntPtr.Zero, (IntPtr)32513)) return true;
    foreach (int usual in new int[] { 32512, 32514, 32515, 32516, 32642, 32643, 32644, 32645, 32646, 32648, 32649, 32650 }) if (c.Shape == LoadCursor(IntPtr.Zero, (IntPtr)usual)) return false;
    try { using (var p = Process.GetProcessById((int)pid)) return Array.IndexOf(new string[] { "WINWORD", "EXCEL", "POWERPNT", "OUTLOOK", "Acrobat", "AcroRd32", "soffice.bin" }, p.ProcessName) >= 0; } catch { return false; }
  }
  static bool held, text; static Pt from, last; static int lastUp, due; static bool wanted;
  // The clipboard when the mouse was let go: when it moved since, the user copied the text themselves.
  public static uint Before;
  // Waits for the next order; true when a text was selected before it came.
  public static bool Selected(Task order, uint own) {
    int button = GetSystemMetrics(23) != 0 ? 2 : 1;
    while (!order.Wait(20)) {
      bool now = Down(button); int time = Environment.TickCount;
      if (now != held) {
        held = now;
        var c = new Cur(); c.Size = Marshal.SizeOf(typeof(Cur)); GetCursorInfo(ref c);
        uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        if (now) { from = c.At; text = OnText(pid); wanted = false; continue; }
        bool twice = time - lastUp < GetDoubleClickTime() + 200 && Math.Abs(c.At.X - last.X) < 6 && Math.Abs(c.At.Y - last.Y) < 6;
        bool drawn = Math.Abs(c.At.X - from.X) > 5 || Math.Abs(c.At.Y - from.Y) > 5;
        last = c.At; lastUp = time;
        if (text && pid != own && (drawn || twice || Down(0x10))) { wanted = true; due = time + 350; Before = GetClipboardSequenceNumber(); }
      }
      // A moment later: a third click, or the user's own Ctrl+C, comes first.
      if (wanted && !held && time - due >= 0 && !Down(0x11) && !Down(0x12) && !Down(0x10)) { wanted = false; return true; }
    }
    return false;
  }
  public static string ClassOf(IntPtr w) { var s = new StringBuilder(256); GetClassName(w, s, 256); return s.ToString(); }
  // The keys of the shortcut are still held: they are let go first.
  public static void Free() { foreach (byte k in new byte[] { 0x10, 0xA0, 0xA1, 0x11, 0xA2, 0xA3, 0x12, 0xA4, 0xA5, 0x5B, 0x5C, 0x20 }) if ((GetAsyncKeyState(k) & 0x8000) != 0) keybd_event(k, 0, 2, UIntPtr.Zero); }
  public static void Ctrl(byte key) { keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(key, 0, 0, UIntPtr.Zero); keybd_event(key, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); }
}
'@
$utf8 = New-Object System.Text.UTF8Encoding $false
$script:front = [IntPtr]::Zero
$script:last = ''
$script:mark = [IntPtr]::Zero

# In a console Ctrl+C stops the program that runs: nothing is sent there.
function IsConsole($w) { [Hand]::ClassOf($w) -match '^(ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|PseudoConsoleWindow|mintty|PuTTY|VirtualConsoleClass)$|WezTerm|Alacritty' }
function Keep {
  $new = New-Object System.Windows.Forms.DataObject
  try {
    $old = [System.Windows.Forms.Clipboard]::GetDataObject()
    if ($old) { foreach ($f in 'UnicodeText', 'HTML Format', 'Rich Text Format', 'FileDrop', 'Bitmap', 'Preferred DropEffect') { try { if ($old.GetDataPresent($f)) { $d = $old.GetData($f); if ($null -ne $d) { $new.SetData($f, $d) } } } catch {} } }
  } catch {}
  $new
}
function Back($kept) {
  try { if ($kept.GetFormats().Length) { [System.Windows.Forms.Clipboard]::SetDataObject($kept, $true, 5, 60) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch {}
}

# The selected text of the program in front, '' when there is none. $since: the clipboard before, when the user may have copied it.
function Selection($since) {
  $script:front = [Hand]::GetForegroundWindow()
  if (IsConsole $script:front) { return '' }
  $format = [System.Windows.Forms.TextDataFormat]::UnicodeText
  $n = [Hand]::GetClipboardSequenceNumber()
  if ($null -ne $since -and $n -ne $since) { return [string][System.Windows.Forms.Clipboard]::GetText($format) }
  $kept = Keep
  [Hand]::Free(); Start-Sleep -Milliseconds 30
  [Hand]::Ctrl(0x43)
  for ($i = 0; $i -lt 24 -and [Hand]::GetClipboardSequenceNumber() -eq $n; $i++) { Start-Sleep -Milliseconds 25 }
  # Nothing selected: the clipboard did not move, it stays as it is.
  if ([Hand]::GetClipboardSequenceNumber() -eq $n) { return '' }
  Start-Sleep -Milliseconds 60
  $t = [System.Windows.Forms.Clipboard]::GetText($format)
  Back $kept
  [string]$t
}
function Code($t) { [Convert]::ToBase64String($utf8.GetBytes([string]$t)) }

$orders = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$own = $null
[Console]::Out.WriteLine('ready')
while ($true) {
  $next = $orders.ReadLineAsync()
  while ($null -ne $own -and [Hand]::Selected($next, $own)) {
    try {
      $t = Selection ([Hand]::Before)
      if ($t.Trim() -and $t -ne $script:last) { $script:last = $t; [Console]::Out.WriteLine('sel ' + (Code $t)) }
    } catch {}
  }
  $order = $next.GetAwaiter().GetResult()
  if ($null -eq $order) { break }
  if ($order -like 'watch *') { $own = [uint32]$order.Substring(6); continue }
  if ($order -like 'mark *') {
    $w = [Hand]::GetForegroundWindow()
    if ($w -ne [IntPtr]::Zero -and $w -ne [IntPtr][int64]$order.Substring(5) -and [Hand]::ClassOf($w) -notmatch '^(Shell_\w*TrayWnd|NotifyIconOverflowWindow|TopLevelWindowForOverflowXamlIsland)$') { $script:mark = $w }
    continue
  }
  if ($order -eq 'rest') { $own = $null; continue }
  $out = 'text '
  try {
    if ($order -eq 'take') {
      # The small window was in front and is hidden now: Windows can have put another window there than the one the user worked in.
      $w = $script:mark; $script:mark = [IntPtr]::Zero
      if ($w -ne [IntPtr]::Zero -and [Hand]::IsWindowVisible($w) -and -not [Hand]::IsIconic($w) -and [Hand]::Front($w)) { Start-Sleep -Milliseconds 80 }
      $script:last = Selection $null
      $out = 'text ' + (Code $script:last)
    } elseif ($order -like 'put *') {
      $out = 'no'
      $t = $utf8.GetString([Convert]::FromBase64String($order.Substring(4)))
      if ($script:front -ne [IntPtr]::Zero -and -not (IsConsole $script:front)) {
        if ([Hand]::GetForegroundWindow() -ne $script:front) { [void][Hand]::SetForegroundWindow($script:front); Start-Sleep -Milliseconds 150 }
        if ([Hand]::GetForegroundWindow() -eq $script:front) {
          $kept = Keep
          [System.Windows.Forms.Clipboard]::SetText(($t -replace "`r?`n", "`r`n"), [System.Windows.Forms.TextDataFormat]::UnicodeText)
          [Hand]::Free(); Start-Sleep -Milliseconds 30
          [Hand]::Ctrl(0x56)
          Start-Sleep -Milliseconds 500
          Back $kept
          $out = 'ok'
        }
      }
    }
  } catch { if ($order -like 'put *') { $out = 'no' } }
  [Console]::Out.WriteLine($out)
}
