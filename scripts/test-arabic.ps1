# Arabic as each kind of window of Windows draws it: pictures, and what each window says it is.
$ErrorActionPreference = 'Continue'
$root = (Get-Location).Path; $to = "$root\arabic"; New-Item -ItemType Directory -Force $to | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}'
function Shot($name) {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $p = New-Object Drawing.Bitmap $b.Width, $b.Height
  $g = [Drawing.Graphics]::FromImage($p); $g.CopyFromScreen(0, 0, 0, 0, $p.Size); $p.Save("$to\$name.png")
  # A small copy in the log, for who cannot download the pictures.
  $s = New-Object Drawing.Bitmap $p, ([int]($b.Width)), ([int]($b.Height)); $m = New-Object IO.MemoryStream
  $s.Save($m, [Drawing.Imaging.ImageFormat]::Jpeg); $t = [Convert]::ToBase64String($m.ToArray())
  for ($i = 0; $i -lt $t.Length; $i += 4000) { Write-Host "PIC $name $($t.Substring($i, [Math]::Min(4000, $t.Length - $i)))" }
  $g.Dispose(); $p.Dispose(); $s.Dispose()
}
$node = (Get-Command node).Source; $bad = @()
function Try-Window($name, $exe, $list) {
  Write-Host "== $name $exe"
  try { Start-Process $exe $list -ErrorAction Stop } catch { Write-Host "not started: $_"; return }
  Start-Sleep 9; Shot $name; if (Test-Path "$to\$name.json") { Get-Content "$to\$name.json" } else { Write-Host 'no answer' }
  # Only the old Terminal puts Arabic in order by itself.
  $says = if (Test-Path "$to\$name.json") { (Get-Content "$to\$name.json" -Raw | ConvertFrom-Json).said.ordersArabic }
  if ($says -ne ($name -eq 'wt-1.18.10301.0')) { $script:bad += "$name`: ordersArabic is '$says'" }
  Start-Sleep 7
  Get-Process WindowsTerminal, OpenConsole -ErrorAction SilentlyContinue | Stop-Process -Force
}
Write-Host "Windows $([Environment]::OSVersion.Version) conhost $((Get-Item $env:SystemRoot\System32\conhost.exe).VersionInfo.ProductVersion)"
function Script($n) { Set-Content "$env:RUNNER_TEMP\$n.cmd" "@chcp 65001 >nul`r`n@`"$node`" `"$root\scripts\arabic-window.mjs`" `"$to\$n.json`""; "$env:RUNNER_TEMP\$n.cmd" }
Try-Window 'conhost' "$env:SystemRoot\System32\conhost.exe" "cmd.exe /c $(Script 'conhost')"
foreach ($v in '1.18.10301.0', '1.23.12811.0') {
  $dir = "$env:RUNNER_TEMP\wt$v"
  try {
    Invoke-WebRequest "https://github.com/microsoft/terminal/releases/download/v$v/Microsoft.WindowsTerminal_${v}_x64.zip" -OutFile "$dir.zip" -ErrorAction Stop
    Expand-Archive "$dir.zip" $dir; $wt = (Get-ChildItem $dir -Recurse -Filter WindowsTerminal.exe | Select-Object -First 1).FullName
    New-Item "$(Split-Path $wt)\.portable" -Force | Out-Null
  } catch { Write-Host "$v : $_"; continue }
  Try-Window "wt-$v" $wt "cmd.exe /c $(Script "wt-$v")"
}
if ($bad) { throw ($bad -join '; ') }
