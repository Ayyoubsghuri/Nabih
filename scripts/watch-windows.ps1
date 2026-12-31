# Writes down every window that appears while a program works (a black window that flashes is a bug).
param([string]$Log, [string]$Stop, [switch]$Processes)
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static List<string> All() { var r = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) { var c = new StringBuilder(200); var t = new StringBuilder(200); uint p; GetClassName(h, c, 200); GetWindowText(h, t, 200); GetWindowThreadProcessId(h, out p); r.Add(h + "|" + c + "|" + p + "|" + t); } return true; }, IntPtr.Zero); return r; }
}
'@
$seen = @{}; $ps = @{}
[W]::All() | ForEach-Object { $seen[$_.Split('|')[0]] = 1 }
Get-CimInstance Win32_Process | ForEach-Object { $ps[[int]$_.ProcessId] = $_ }
Set-Content $Log 'watching'
if ($Processes) {
  # Apart: it is slow, and a window can be there for a moment only.
  while (-not (Test-Path $Stop)) {
    Get-CimInstance Win32_Process | ForEach-Object { if (-not $ps[[int]$_.ProcessId]) { $ps[[int]$_.ProcessId] = $_; Add-Content $Log "$(Get-Date -Format HH:mm:ss.f)  process $($_.ProcessId) <- $($_.ParentProcessId) $($_.Name) $("$($_.CommandLine)".PadRight(170).Substring(0,170).Trim())" } }
  }
  exit
}
while (-not (Test-Path $Stop)) {
  foreach ($w in [W]::All()) {
    $k = $w.Split('|')
    if (-not $seen[$k[0]]) { $seen[$k[0]] = 1; Add-Content $Log "$(Get-Date -Format HH:mm:ss.f) WINDOW $($k[1]) | process $($k[2]) $((Get-Process -Id $k[2] -ErrorAction SilentlyContinue).ProcessName) | $($k[3])" }
  }
  Start-Sleep -Milliseconds 5
}
