# The settings of Windows, changed without opening its Settings: sound, light of the screen, Bluetooth, Wi-Fi, dark mode, background, power.
# Started by server/settings.ts, which checks every step. ASCII only.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
function Fail([string]$message) { throw $message }

#region machine
$script:native = $false
function Native {
    if ($script:native) { return }
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVol { int a(); int b(); int c(); int d(); int SetScalar(float v, Guid g); int e(); int GetScalar(out float v); int f(); int h(); int i(); int j(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, Guid g); int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDev { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IEnum { int a(); int GetDefault(int flow, int role, out IDev d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class EnumObject { }
public static class NabihSet {
    static IVol Vol(bool mic) { IDev d; Marshal.ThrowExceptionForHR(((IEnum)(new EnumObject())).GetDefault(mic ? 1 : 0, 1, out d)); Guid id = typeof(IVol).GUID; object o; Marshal.ThrowExceptionForHR(d.Activate(ref id, 23, IntPtr.Zero, out o)); return (IVol)o; }
    public static int GetVolume() { float v; Marshal.ThrowExceptionForHR(Vol(false).GetScalar(out v)); return (int)Math.Round(v * 100); }
    public static void SetVolume(int p) { Marshal.ThrowExceptionForHR(Vol(false).SetScalar(p / 100f, Guid.Empty)); }
    public static bool GetMute(bool mic) { bool m; Marshal.ThrowExceptionForHR(Vol(mic).GetMute(out m)); return m; }
    public static void SetMute(bool m, bool mic) { Marshal.ThrowExceptionForHR(Vol(mic).SetMute(m, Guid.Empty)); }
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SystemParametersInfo(int a, int b, string c, int d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, string l, int f, int t, out IntPtr r);
    [DllImport("user32.dll")] static extern bool LockWorkStation();
    public static bool Wallpaper(string f) { return SystemParametersInfo(20, 0, f, 3); }
    public static void Tell(string what) { IntPtr r; SendMessageTimeout((IntPtr)0xffff, 0x1A, IntPtr.Zero, what, 2, 1000, out r); }
    public static void Lock() { LockWorkStation(); }
    // Monitors on a cable, through their own little channel.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Phys { public IntPtr h; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string d; }
    delegate bool Each(IntPtr m, IntPtr dc, IntPtr r, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr r, Each e, IntPtr p);
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr m, out uint n);
    [DllImport("dxva2.dll", CharSet = CharSet.Unicode)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr m, uint n, [Out] Phys[] p);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr h, out uint a, out uint c, out uint b);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr h, uint v);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitor(IntPtr h);
    // value -1: only looked at. Gives the light of the first one that answers, or -1.
    public static int Cable(int value, int by) {
        int said = -1; var all = new List<IntPtr>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, dc, r, p) => { all.Add(m); return true; }, IntPtr.Zero);
        foreach (var m in all) { uint n; if (!GetNumberOfPhysicalMonitorsFromHMONITOR(m, out n) || n == 0) continue; var l = new Phys[n]; if (!GetPhysicalMonitorsFromHMONITOR(m, n, l)) continue;
            foreach (var x in l) { uint a, c, b; if (GetMonitorBrightness(x.h, out a, out c, out b) && b > a) { int now = (int)Math.Round(100.0 * (c - a) / (b - a)), to = by != 0 ? Math.Max(0, Math.Min(100, now + by)) : value; if (to >= 0) { if (SetMonitorBrightness(x.h, (uint)(a + (b - a) * to / 100.0))) now = to; } if (said < 0) said = now; } DestroyPhysicalMonitor(x.h); } }
        return said;
    }
}
'@
    $script:native = $true
}
function Get-Vol { Native; return [NabihSet]::GetVolume() }
function Set-Vol([int]$v) { Native; [NabihSet]::SetVolume($v) }
function Get-Muted([bool]$mic) { Native; return [NabihSet]::GetMute($mic) }
function Set-Muted([bool]$m, [bool]$mic) { Native; [NabihSet]::SetMute($m, $mic) }
function Get-Light { try { return [int]@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop)[0].CurrentBrightness } catch { Native; return [NabihSet]::Cable(-1, 0) } }
# The own screen of a laptop, and the monitors on a cable. Gives what it is then, -1: no screen takes it.
function Set-Light([int]$value, [int]$by) {
    $said = -1
    try { $now = [int]@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop)[0].CurrentBrightness; $to = if ($by) { [Math]::Max(0, [Math]::Min(100, $now + $by)) } else { $value }
        foreach ($m in @(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop)) { [void](Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$to }) }; $said = $to } catch { }
    try { Native; $c = [NabihSet]::Cable($(if ($by) { -1 } else { $value }), $by); if ($said -lt 0) { $said = $c } } catch { }
    return $said
}
function Wait-For($job, $type) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $how = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $task = $how.MakeGenericMethod($type).Invoke($null, @($job))
    if (-not $task.Wait(10000)) { Fail 'Windows did not answer' }
    return $task.Result
}
function Radios {
    [void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
    [void][Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime]
    [void](Wait-For ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))
    return @(Wait-For ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]))
}
function Get-Radio([string]$kind) { foreach ($x in @(Radios)) { if ([string]$x.Kind -eq $kind) { return [string]$x.State } }; return '' }
function Set-Radio([string]$kind, [bool]$on) {
    $n = 0
    foreach ($x in @(Radios)) { if ([string]$x.Kind -eq $kind) { $n++; $said = [string](Wait-For ($x.SetStateAsync($(if ($on) { 'On' } else { 'Off' }))) ([Windows.Devices.Radios.RadioAccessStatus])); if ($said -ne 'Allowed') { Fail "Windows does not let programs switch $kind ($said)" } } }
    return $n
}
$theme = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
function Get-Dark { try { return ([int](Get-ItemProperty $theme).AppsUseLightTheme -eq 0) } catch { return $false } }
function Set-Dark([bool]$on) { if (-not (Test-Path $theme)) { [void](New-Item $theme -Force) }; foreach ($n in 'AppsUseLightTheme', 'SystemUsesLightTheme') { [void](New-ItemProperty $theme -Name $n -Value $(if ($on) { 0 } else { 1 }) -PropertyType DWord -Force) }; Native; [NabihSet]::Tell('ImmersiveColorSet') }
function Set-Back([string]$file) { Native; if (-not [NabihSet]::Wallpaper($file)) { Fail 'Windows did not take this picture' } }
function Power([string[]]$with) { $said = & "$env:SystemRoot\System32\powercfg.exe" @with 2>&1; if ($LASTEXITCODE) { Fail "Windows did not take it: $said" } }
function Get-Battery { Add-Type -AssemblyName System.Windows.Forms; $p = [System.Windows.Forms.SystemInformation]::PowerStatus; if ([string]$p.BatteryChargeStatus -match 'NoSystemBattery') { return '' }; return "$([int]($p.BatteryLifePercent * 100))%$(if ([string]$p.PowerLineStatus -eq 'Online') { ', plugged in' } elseif ($p.BatteryLifeRemaining -gt 0) { ", about $([int]($p.BatteryLifeRemaining / 60)) minutes left" })" }
function Show-Page([string]$page) { Start-Process "ms-settings:$page" }
function Lock-Now { Native; [NabihSet]::Lock() }
#endregion

function Work($ask) {
$results = New-Object System.Collections.ArrayList
foreach ($step in @($ask.steps)) {
    $r = @{ do = $step.do; ok = $true }
    try {
        $by = [int]$step.by; $value = [int]$step.value; $on = [bool]$step.on
        switch ([string]$step.do) {
            'state' {
                $l = New-Object System.Collections.ArrayList
                foreach ($x in @(@('volume', { "$(Get-Vol)%$(if (Get-Muted $false) { ' (no sound)' })" }), @('light of the screen', { $n = Get-Light; if ($n -ge 0) { "$n%" } }), @('Bluetooth', { Get-Radio 'Bluetooth' }), @('Wi-Fi', { Get-Radio 'WiFi' }), @('dark mode', { if (Get-Dark) { 'on' } else { 'off' } }), @('battery', { Get-Battery }))) { try { $v = [string](& $x[1]); if ($v) { [void]$l.Add("$($x[0]): $($v.ToLower())") } } catch { } }
                $r.value = $l -join ', '
            }
            'volume' { $to = if ($by) { [Math]::Max(0, [Math]::Min(100, (Get-Vol) + $by)) } else { $value }; Set-Vol $to; if ($to) { Set-Muted $false $false }; $r.value = "$(Get-Vol)%" }
            'mute' { Set-Muted $on $false; $r.value = $(if ($on) { 'no sound' } else { "sound on, $(Get-Vol)%" }) }
            'microphone' { Set-Muted (-not $on) $true; $r.value = $(if ($on) { 'on' } else { 'off' }) }
            'brightness' { $n = Set-Light $value $by; if ($n -lt 0) { Fail 'this screen does not let programs change its light: only its own buttons do' }; $r.value = "$n%" }
            'bluetooth' { if (-not (Set-Radio 'Bluetooth' $on)) { Fail 'this computer shows no Bluetooth' }; $r.value = $(if ($on) { 'on' } else { 'off' }) }
            'wifi' { if (-not (Set-Radio 'WiFi' $on)) { Fail 'this computer shows no Wi-Fi' }; $r.value = $(if ($on) { 'on' } else { 'off' }) }
            'dark_mode' { Set-Dark $on; $r.value = $(if ($on) { 'dark' } else { 'light' }) }
            'wallpaper' { Set-Back ([string]$step.file); $r.value = [IO.Path]::GetFileName([string]$step.file) }
            'screen_off' { foreach ($x in 'monitor-timeout-ac', 'monitor-timeout-dc') { Power @('/change', $x, "$value") }; $r.value = $(if ($value) { "after $value minutes" } else { 'never' }) }
            'sleep_after' { foreach ($x in 'standby-timeout-ac', 'standby-timeout-dc') { Power @('/change', $x, "$value") }; $r.value = $(if ($value) { "after $value minutes" } else { 'never' }) }
            'power_mode' { Power @('/setactive', @{ fast = 'SCHEME_MIN'; balanced = 'SCHEME_BALANCED'; saver = 'SCHEME_MAX' }[[string]$step.mode]); $r.value = [string]$step.mode }
            'lock' { Lock-Now }
            'open_page' { Show-Page ([string]$step.page); $r.value = [string]$step.page }
            default { Fail "unknown step $($step.do)" }
        }
    } catch {
        $r.ok = $false
        $e = $_.Exception; while ($null -ne $e.InnerException) { $e = $e.InnerException }
        $r.why = [string]$e.Message
    }
    [void]$results.Add($r)
}
return ConvertTo-Json -InputObject @{ results = $results } -Depth 5 -Compress
}
$out = [Console]::OpenStandardOutput()
function Say([string]$text) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    $out.Write($bytes, 0, $bytes.Length)
    $out.Flush()
}
# With NABIH_STAY it takes one request after another (a line of base64 each), so that nothing is loaded again: each answer is a line that
# begins with the mark it was given. It ends when its input is closed.
$stay = [string]$env:NABIH_STAY
if (-not $stay) { $json = @(Work ([IO.File]::ReadAllText($env:NABIH_STEPS_FILE, [Text.Encoding]::UTF8) | ConvertFrom-Json))[-1]; Say $json; return }
$orders = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
Say "`n$stay ready`n"
while ($null -ne ($line = $orders.ReadLine())) {
    $json = @(Work ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json))[-1]
    Say "`n$stay $json`n"
    $Error.Clear()
    [GC]::Collect(); [GC]::WaitForPendingFinalizers(); [GC]::Collect()
}
