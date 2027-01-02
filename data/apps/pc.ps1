# Uses the programs of this computer through Windows UI Automation: lists the windows, reads one, clicks, types, presses keys,
# takes its picture. Started by server/windows.ts, which asks the user and decides what is allowed; the steps come in NABIH_STEPS
# (JSON) or line by line (NABIH_STAY), the answer is JSON. ASCII only: Windows PowerShell 5.1 reads this file in the code page of the computer.
# Adapted for Nabih from Agent S, app/windows/scripts/pc-tools/pc.ps1 (https://github.com/simular-ai/Agent-S, Copyright Simular,
# Apache License 2.0, see LICENSE-Apache-2.0.txt). Changed: several steps in one call, elements found again by their own id
# instead of their position, only the window that was agreed, never a password field, answers in JSON.
$ErrorActionPreference = 'Stop'
# Named by their place: else Windows looks through every module of the computer first, which can take many seconds.
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management', 'CimCmdlets') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
Add-Type -AssemblyName WindowsBase, UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
Add-Type -Namespace Nabih -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
// How many places of the lines look different after, in percent: a line that was really drawn is seen at its places.
public static int Seen(int[] before, int[] after, int w, int h, int[] xs, int[] ys, int near) {
    int n = 0, hit = 0;
    for (int i = 0; i < xs.Length; i++) {
        if (xs[i] < 0 || ys[i] < 0 || xs[i] >= w || ys[i] >= h) continue;
        n++; bool is_ = false;
        for (int y = Math.Max(0, ys[i] - near); y <= Math.Min(h - 1, ys[i] + near) && !is_; y++)
            for (int x = Math.Max(0, xs[i] - near); x <= Math.Min(w - 1, xs[i] + near); x++) {
                int a = before[y * w + x], b = after[y * w + x];
                if (Math.Abs((a >> 16 & 255) - (b >> 16 & 255)) + Math.Abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.Abs((a & 255) - (b & 255)) > 40) { is_ = true; break; }
            }
        if (is_) hit++;
    }
    return n == 0 ? 0 : hit * 100 / n;
}
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
public struct Dot { public int X, Y; }
[DllImport("user32.dll")] public static extern bool GetCursorPos(out Dot at);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Dot at);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint what);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint next);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[StructLayout(LayoutKind.Sequential)] public struct Box { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out Box box);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int index);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int most);
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int what, out int value, int size);
'@
# Real pixels for the places, the pointer and the pictures on scaled screens.
[void][Nabih.Native]::SetProcessDPIAware()
$A = [System.Windows.Automation.AutomationElement]
$zero = [UIntPtr]::Zero
$most = 2500

function Fail([string]$message) { throw $message }

# ---- Windows
function ProcessOf([IntPtr]$handle) {
    $id = [uint32]0
    [void][Nabih.Native]::GetWindowThreadProcessId($handle, [ref]$id)
    try { return (Get-Process -Id $id).ProcessName } catch { return '' }
}
function Windows {
    $all = New-Object System.Collections.ArrayList
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $w = $walker.GetFirstChild($A::RootElement)
    while ($null -ne $w) {
        try {
            $c = $w.Current
            $h = [IntPtr]$c.NativeWindowHandle
            if ($h -ne [IntPtr]::Zero -and $c.Name -and -not $c.IsOffscreen -or ($h -ne [IntPtr]::Zero -and $c.Name -and [Nabih.Native]::IsIconic($h))) {
                [void]$all.Add(@{ id = [string]$h.ToInt64(); title = $c.Name; program = (ProcessOf $h); front = ($h -eq [Nabih.Native]::GetForegroundWindow()) })
            }
        } catch { }
        try { $w = $walker.GetNextSibling($w) } catch { $w = $null }
    }
    return , $all
}
# The windows from the front to the back, without those that stay on top (the bar of Windows, the small window of Nabih), the
# hidden ones and the desktop: the first is what the user is doing.
function Under {
    $all = New-Object System.Collections.ArrayList
    $h = [Nabih.Native]::GetTopWindow([IntPtr]::Zero)
    while ($h -ne [IntPtr]::Zero -and $all.Count -lt 12) {
        $style = [Nabih.Native]::GetWindowLong($h, -20)
        $cloaked = 0
        [void][Nabih.Native]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4)
        if ([Nabih.Native]::IsWindowVisible($h) -and -not [Nabih.Native]::IsIconic($h) -and ($style -band 0x080000A8) -eq 0 -and $cloaked -eq 0) {
            # What lies over the screen without being a window for the user: an overlay (clicks go through it, it never takes the cursor), a strip.
            $box = New-Object Nabih.Native+Box
            [void][Nabih.Native]::GetWindowRect($h, [ref]$box)
            $text = New-Object System.Text.StringBuilder 512
            [void][Nabih.Native]::GetWindowText($h, $text, 512)
            $name = ProcessOf $h
            $small = ($box.Right - $box.Left) -lt 120 -or ($box.Bottom - $box.Top) -lt 80
            if ($text.Length -gt 0 -and -not $small -and $name -notmatch '^(TextInputHost|ShellExperienceHost|StartMenuExperienceHost|SearchHost|NVIDIA (Overlay|Share|app)|RTSS|GameBar\w*|Widgets)$' -and -not ($name -eq 'explorer' -and $text.ToString() -eq 'Program Manager')) {
                [void]$all.Add(@{ id = [string]$h.ToInt64(); title = $text.ToString(); program = $name; front = ($h -eq [Nabih.Native]::GetForegroundWindow()) })
            }
        }
        $h = [Nabih.Native]::GetWindow($h, 2)
    }
    return , $all
}
# The programs Nabih itself runs in (its terminal): never controlled, or it could answer its own questions.
function Own {
    $names = New-Object System.Collections.ArrayList
    $id = $PID
    for ($i = 0; $i -lt 12; $i++) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
        if ($null -eq $p) { break }
        [void]$names.Add(($p.Name -replace '\.exe$', ''))
        $id = $p.ParentProcessId
    }
    return , $names
}
function Bring([IntPtr]$h) {
    if ([Nabih.Native]::GetForegroundWindow() -eq $h) { return }
    if ([Nabih.Native]::IsIconic($h)) { [void][Nabih.Native]::ShowWindow($h, 9) }
    # Windows only lets the program in front give its place away; a tap of Alt counts as the user's hand.
    [Nabih.Native]::keybd_event(0x12, 0, 0, $zero); [Nabih.Native]::keybd_event(0x12, 0, 2, $zero)
    [void][Nabih.Native]::SetForegroundWindow($h)
    Start-Sleep -Milliseconds 350
}
# The window itself, or the dialog it opened over itself when that one is in front (3: the window at the root of the owners).
function Top([IntPtr]$h) {
    $front = [Nabih.Native]::GetForegroundWindow()
    if ($front -ne [IntPtr]::Zero -and $front -ne $h -and [Nabih.Native]::GetAncestor($front, 3) -eq $h) { return $front }
    return $h
}
function InFront([IntPtr]$h) {
    $t = Top $h
    Bring $t
    if ([Nabih.Native]::GetForegroundWindow() -ne $t) { Fail 'another window is in front: nothing was typed or clicked' }
    return $t
}
# Open menus and lists are windows of their own, without a title.
function Popups([IntPtr]$h) {
    $found = @()
    $id = [uint32]0
    [void][Nabih.Native]::GetWindowThreadProcessId($h, [ref]$id)
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $w = $walker.GetFirstChild($A::RootElement)
    while ($null -ne $w) {
        try {
            $c = $w.Current
            if ($c.ProcessId -eq $id -and $c.NativeWindowHandle -ne 0 -and -not $c.Name -and -not $c.IsOffscreen) { $found += [IntPtr]$c.NativeWindowHandle }
        } catch { }
        try { $w = $walker.GetNextSibling($w) } catch { $w = $null }
    }
    return , $found
}

# ---- Keys
$vk = @{ ctrl = 0x11; alt = 0x12; shift = 0x10; enter = 0x0D; tab = 0x09; esc = 0x1B; backspace = 0x08; delete = 0x2E
    space = 0x20; up = 0x26; down = 0x28; left = 0x25; right = 0x27; home = 0x24; end = 0x23; pageup = 0x21; pagedown = 0x22; insert = 0x2D
    plus = 0xBB; minus = 0xBD; comma = 0xBC; period = 0xBE; multiply = 0x6A; divide = 0x6F }
# Alone, a digit or a sign is pressed on the number pad: the same on every keyboard (on a French one, the row above gives & and e).
$pad = @{ plus = 0x6B; minus = 0x6D }
for ($i = 0; $i -le 9; $i++) { $pad["$i"] = 0x60 + $i }
for ($i = 1; $i -le 12; $i++) { $vk["f$i"] = 0x6F + $i }
function KeyCode([string]$name) {
    $n = $name.ToLowerInvariant()
    if ($vk.ContainsKey($n)) { return [byte]$vk[$n] }
    if ($n -match '^[a-z0-9]$') { return [byte][char]$n.ToUpperInvariant() }
    Fail "unknown key $name"
}
function Press([string]$combo) {
    $alone = $combo.ToLowerInvariant()
    if ($pad.ContainsKey($alone)) { $codes = @([byte]$pad[$alone]) }
    else { $codes = @($combo.Split('+') | Where-Object { $_ } | ForEach-Object { KeyCode $_ }) }
    foreach ($c in $codes) { [Nabih.Native]::keybd_event($c, 0, 0, $zero) }
    [array]::Reverse($codes)
    foreach ($c in $codes) { [Nabih.Native]::keybd_event($c, 0, 2, $zero) }
    Start-Sleep -Milliseconds 60
}

# ---- What is in a window
$cache = New-Object System.Windows.Automation.CacheRequest
foreach ($p in @($A::NameProperty, $A::ControlTypeProperty, $A::IsEnabledProperty, $A::IsPasswordProperty, $A::IsOffscreenProperty, $A::RuntimeIdProperty, $A::BoundingRectangleProperty, $A::HelpTextProperty)) { $cache.Add($p) }
$cache.Add([System.Windows.Automation.ValuePattern]::Pattern)
$cache.Add([System.Windows.Automation.ValuePattern]::ValueProperty)
$cache.Add([System.Windows.Automation.ValuePattern]::IsReadOnlyProperty)
$toggled = [System.Windows.Automation.TogglePattern]::ToggleStateProperty; $selected = [System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty
$cache.Add($toggled); $cache.Add($selected)
$view = [System.Windows.Automation.Automation]::ControlViewCondition

# Goes through a window in a fixed order; $visit gets each element with its depth and says $true to stop.
function Walk($root, [scriptblock]$visit) {
    $stack = New-Object System.Collections.Stack
    $stack.Push(@($root.GetUpdatedCache($cache), 0))
    $n = 0
    while ($stack.Count -gt 0 -and $n -lt $most) {
        $item = $stack.Pop(); $n++
        if (& $visit $item[0] $item[1]) { return }
        $children = $null
        $pushed = $cache.Push()
        try { $children = $item[0].FindAll([System.Windows.Automation.TreeScope]::Children, $view) } catch { } finally { $cache.Pop() }
        if ($null -ne $children) { for ($i = $children.Count - 1; $i -ge 0; $i--) { $stack.Push(@($children[$i], ($item[1] + 1))) } }
    }
}
function IdOf($element) { return (@($element.GetRuntimeId()) -join '.') }
function ValueOf($element) {
    try { return [string]$element.GetCachedPropertyValue([System.Windows.Automation.ValuePattern]::ValueProperty) } catch { return '' }
}
# Only what says that it can be read and not written; many fields say nothing.
function LockedOf($element) {
    try {
        if ($null -eq $element.GetCachedPattern([System.Windows.Automation.ValuePattern]::Pattern)) { return $false }
        return [bool]$element.GetCachedPropertyValue([System.Windows.Automation.ValuePattern]::IsReadOnlyProperty)
    } catch { return $false }
}
# Ticked or chosen: 1, not: 0; nothing for what cannot be.
function StateOf($e) {
    foreach ($p in $toggled, $selected) {
        $v = $e.GetCachedPropertyValue($p, $true)
        if ($v -is [bool]) { return [int]$v }
        if ($v -is [System.Windows.Automation.ToggleState]) { return [int]([string]$v -eq 'On') }
    }
    return $null
}
function RowOf($e, [int]$depth, [bool]$page) {
    $c = $e.Cached
    $value = ''
    if (-not $c.IsPassword) { $value = ValueOf $e }
    if ($value.Length -gt 20000) { $value = $value.Substring(0, 20000) }
    return @{ id = (IdOf $e); role = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', ''); name = [string]$c.Name; value = $value; depth = $depth
        off = [bool]$c.IsOffscreen; enabled = [bool]$c.IsEnabled; password = [bool]$c.IsPassword; ro = (LockedOf $e); page = $page; on = (StateOf $e)
        h = $(if ($c.BoundingRectangle.IsEmpty) { 0 } else { [int]$c.BoundingRectangle.Height }) }
}
function Look([IntPtr[]]$handles) {
    $list = New-Object System.Collections.ArrayList
    foreach ($h in $handles) { Walk ($A::FromHandle($h)) {
        param($e, $depth)
        try { [void]$list.Add((RowOf $e $depth $false)) } catch { }
        return $false
    } }
    return , $list
}
# The fields of the page a browser shows, asked for directly: a mail that is being written comes after the hundreds of lines of the inbox,
# further than a reading from the top goes.
$isDocument = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document)
$isField = New-Object System.Windows.Automation.OrCondition(@(
        (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)),
        (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::ComboBox))))
function PageFields([IntPtr]$h) {
    $out = @()
    $all = [System.Windows.Automation.TreeScope]::Descendants
    $pushed = $cache.Push()
    try {
        foreach ($d in $A::FromHandle($h).FindAll($all, $isDocument)) {
            if ($d.Cached.IsOffscreen) { continue }
            foreach ($e in $d.FindAll($all, $isField)) { $out += $e }
            break
        }
    } catch { } finally { $cache.Pop() }
    return , $out
}
function Find([IntPtr[]]$handles, [string]$id) {
    $script:found = $null
    if ($web) { foreach ($e in (PageFields $handles[0])) { if ((IdOf $e) -eq $id) { return $e } } }
    foreach ($h in $handles) {
        try { Walk ($A::FromHandle($h)) { param($e, $depth) if ((IdOf $e) -eq $id) { $script:found = $e; return $true } return $false } } catch { }
        if ($null -ne $script:found) { return $script:found }
    }
    Fail 'this element is not in the window any more: read the window again'
}

# ---- Actions
# Nabih's own strip at the edge of the screen (Stop, New): it goes for a moment when what is to be clicked is under it.
$strip = $null; $stripAway = $false
function Clear-Way($x, $y) {
    if ($null -eq $strip -or $stripAway) { return }
    if ($x -lt $strip.x -or $y -lt $strip.y -or $x -gt ($strip.x + $strip.w) -or $y -gt ($strip.y + $strip.h)) { return }
    [void][Nabih.Native]::ShowWindow([IntPtr][int64]$strip.id, 0)
    $script:stripAway = $true
    Start-Sleep -Milliseconds 60
}
function Pointer($element, [bool]$double, [bool]$right) {
    $p = TryPattern $element ([System.Windows.Automation.ScrollItemPattern]::Pattern)
    if ($null -ne $p -and $element.Current.IsOffscreen) { try { $p.ScrollIntoView(); Start-Sleep -Milliseconds 250 } catch { } }
    $r = $element.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -le 0) { Fail 'this element has no place on the screen: nothing was clicked' }
    Clear-Way ($r.X + $r.Width / 2) ($r.Y + $r.Height / 2)
    [void][Nabih.Native]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2))
    Start-Sleep -Milliseconds 60
    $down = 0x02; $up = 0x04
    if ($right) { $down = 0x08; $up = 0x10 }
    $times = 1
    if ($double) { $times = 2 }
    for ($i = 0; $i -lt $times; $i++) { [Nabih.Native]::mouse_event($down, 0, 0, 0, $zero); [Nabih.Native]::mouse_event($up, 0, 0, 0, $zero) }
}
# ---- The mouse over an element, and one element carried onto another
function IntoView($element) {
    $p = TryPattern $element ([System.Windows.Automation.ScrollItemPattern]::Pattern)
    if ($null -ne $p -and $element.Current.IsOffscreen) { try { $p.ScrollIntoView(); Start-Sleep -Milliseconds 300 } catch { } }
}
# A place of an element: its middle, or x and y in percent of it (more than 100 = past it).
function Spot($element, $x, $y) {
    $r = $element.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -le 0) { Fail 'this element has no place on the screen' }
    if ($null -eq $x) { $x = 50 }
    if ($null -eq $y) { $y = 50 }
    $dot = New-Object Nabih.Native+Dot
    $dot.X = [int]($r.X + $r.Width * $x / 100); $dot.Y = [int]($r.Y + $r.Height * $y / 100)
    return $dot
}
# On a slider: the place of a value in percent. The knob does not go over the ends.
function OnSlider($element, [double]$percent) {
    $r = $element.Current.BoundingRectangle
    $dot = New-Object Nabih.Native+Dot
    $edge = [Math]::Min($r.Width, $r.Height) / 2
    if ($r.Height -gt $r.Width) { $dot.X = [int]($r.X + $r.Width / 2); $dot.Y = [int]($r.Bottom - $edge - ($r.Height - 2 * $edge) * $percent / 100) }
    else { $dot.X = [int]($r.X + $edge + ($r.Width - 2 * $edge) * $percent / 100); $dot.Y = [int]($r.Y + $r.Height / 2) }
    return $dot
}
# Never on what another program shows there.
function Mine($dot, [IntPtr[]]$handles) {
    Clear-Way $dot.X $dot.Y
    $under = [Nabih.Native]::GetAncestor([Nabih.Native]::WindowFromPoint($dot), 2)
    if ($handles -notcontains $under) { Fail 'this place is not on the screen, or another window covers it: scroll until all of it is seen' }
}
# Real small moves: a page and a program only notice a mouse that moves.
function Glide($from, $to, [int]$steps, [int]$pause = 15) {
    for ($i = 1; $i -le $steps; $i++) {
        [void][Nabih.Native]::SetCursorPos([int]($from.X + ($to.X - $from.X) * $i / $steps), [int]($from.Y + ($to.Y - $from.Y) * $i / $steps))
        [Nabih.Native]::mouse_event(0x0001, 0, 0, 0, $zero)
        Start-Sleep -Milliseconds $pause
    }
}
function Hover($element, [IntPtr[]]$handles) {
    IntoView $element
    $to = Spot $element $null $null
    Mine $to $handles
    $from = New-Object Nabih.Native+Dot
    $from.X = $to.X - 6; $from.Y = $to.Y - 3
    Glide $from $to 6
}
function Drag([string]$id, [string]$onto, $step, [IntPtr[]]$handles) {
    $e = Find $handles $id
    IntoView $e
    $slider = TryPattern $e ([System.Windows.Automation.RangeValuePattern]::Pattern)
    if ($onto -eq $id -and $null -ne $slider) {
        $v = $slider.Current; $size = $v.Maximum - $v.Minimum
        if ($size -le 0) { Fail 'this slider has no values' }
        $from = OnSlider $e (100 * ($v.Value - $v.Minimum) / $size); $to = OnSlider $e ([double]$step.x)
    } else {
        $t = Find $handles $onto
        IntoView $t
        $from = Spot $e $null $null; $to = Spot $t $step.x $step.y
    }
    Mine $to $handles
    # Several things: each is chosen with Ctrl, then all are carried by the first.
    if (@($step.with).Count -and $step.with) {
        $chosen = @($e) + @(@($step.with) | ForEach-Object { Find $handles ([string]$_) })
        foreach ($x in $chosen) { if ($x.Current.IsOffscreen) { Fail 'not all of these things are on the screen: scroll, or drag them in two times' } }
        for ($i = 0; $i -lt $chosen.Count; $i++) {
            $dot = Spot $chosen[$i] $null $null
            Mine $dot $handles
            if ($i) { [Nabih.Native]::keybd_event(0x11, 0, 0, $zero) }
            try { Tap $dot } finally { if ($i) { [Nabih.Native]::keybd_event(0x11, 0, 2, $zero) } }
            Start-Sleep -Milliseconds 60
        }
        Start-Sleep -Milliseconds 350
    }
    Mine $from $handles
    Carry $from $to ([bool]$step.slow)
}
function Tap($dot) {
    [void][Nabih.Native]::SetCursorPos($dot.X, $dot.Y)
    [Nabih.Native]::mouse_event(0x0001, 0, 0, 0, $zero)
    Start-Sleep -Milliseconds 30
    [Nabih.Native]::mouse_event(0x02, 0, 0, 0, $zero)
    Start-Sleep -Milliseconds 15
    [Nabih.Native]::mouse_event(0x04, 0, 0, 0, $zero)
}
# The button of the mouse is held from one place to the other. Slow: for a program that did not notice the quick one.
function Carry($from, $to, [bool]$slow) {
    $k = 1; if ($slow) { $k = 4 }
    [void][Nabih.Native]::SetCursorPos($from.X, $from.Y)
    Start-Sleep -Milliseconds (30 * $k)
    [Nabih.Native]::mouse_event(0x02, 0, 0, 0, $zero)
    # Whatever happens, the button of the mouse is let go.
    try {
        Start-Sleep -Milliseconds (40 * $k)
        Glide $from $to (10 * $k) 8
        Start-Sleep -Milliseconds (60 * $k)
        Glide $to $to 2 8
    } finally { [Nabih.Native]::mouse_event(0x04, 0, 0, 0, $zero) }
}
# What a part of the screen looks like now, point by point.
function Shot([int]$x, [int]$y, [int]$w, [int]$h) {
    $b = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($b)
    try {
        $g.CopyFromScreen($x, $y, 0, 0, $b.Size)
        $d = $b.LockBits((New-Object System.Drawing.Rectangle(0, 0, $w, $h)), [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $all = New-Object 'int[]' ($w * $h)
        [Runtime.InteropServices.Marshal]::Copy($d.Scan0, $all, 0, $all.Length)
        $b.UnlockBits($d)
        return , $all
    } finally { $g.Dispose(); $b.Dispose() }
}
# A picture put in the program in front, as with Ctrl+V. What was copied before comes back.
function Put-Picture([string]$file, [IntPtr]$h) {
    $kept = Keep
    $i = [System.Drawing.Image]::FromFile($file)
    try { [System.Windows.Forms.Clipboard]::SetImage($i) } finally { $i.Dispose() }
    [void](InFront $h); Press 'ctrl+v'
    Start-Sleep -Milliseconds 900
    try { if ($kept.GetFormats().Length) { [System.Windows.Forms.Clipboard]::SetDataObject($kept, $true, 5, 60) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch { }
}
# Lines drawn with the mouse on an element (a sheet to draw on), or on a place of the screen; the places are in percent of it.
# Gives how much of the lines is really seen after, in percent: a program says nothing when its tool draws nothing.
function Draw($element, $area, $strokes, [IntPtr[]]$handles) {
    if ($null -ne $area) { $element = @{ Current = @{ BoundingRectangle = (New-Object System.Windows.Rect([double]$area.x, [double]$area.y, [double]$area.w, [double]$area.h)) } } }
    else { IntoView $element }
    $all = $element.Current.BoundingRectangle; $screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $left = [Math]::Max([int]$all.X, $screen.X); $top = [Math]::Max([int]$all.Y, $screen.Y)
    $wide = [Math]::Min([int]$all.Right, $screen.Right) - $left; $high = [Math]::Min([int]$all.Bottom, $screen.Bottom) - $top
    $xs = New-Object 'System.Collections.Generic.List[int]'; $ys = New-Object 'System.Collections.Generic.List[int]'
    $start = New-Object Nabih.Native+Dot; $start.X = [int]($all.X + $all.Width / 2); $start.Y = [int]($all.Y + $all.Height / 2)
    Clear-Way $start.X $start.Y
    $old = $null
    if ($wide -gt 0 -and $high -gt 0) { $old = Shot $left $top $wide $high }
    foreach ($stroke in @($strokes)) {
        # A circle stays round on a wide sheet: its places are counted from its middle, in percent of the shorter side.
        if ($null -ne $stroke.cx) {
            $m = Spot $element ([double]$stroke.cx) ([double]$stroke.cy); $b = $element.Current.BoundingRectangle; $u = [Math]::Min($b.Width, $b.Height) / 100
            $dots = @(@($stroke.at) | ForEach-Object { $d = New-Object Nabih.Native+Dot; $d.X = [int]($m.X + $u * $_.x); $d.Y = [int]($m.Y + $u * $_.y); $d })
        } else { $dots = @(@($stroke.at) | ForEach-Object { Spot $element ([double]$_.x) ([double]$_.y) }) }
        if (-not $dots.Count) { continue }
        foreach ($d in $dots) { Mine $d $handles }
        if ($dots.Count -eq 1) { $xs.Add($dots[0].X - $left); $ys.Add($dots[0].Y - $top) }
        [void][Nabih.Native]::SetCursorPos($dots[0].X, $dots[0].Y)
        [Nabih.Native]::mouse_event(0x0001, 0, 0, 0, $zero)
        Start-Sleep -Milliseconds 25
        [Nabih.Native]::mouse_event(0x02, 0, 0, 0, $zero)
        try {
            Start-Sleep -Milliseconds 20
            $n = 0
            for ($i = 1; $i -lt $dots.Count; $i++) {
                $a = $dots[$i - 1]; $b = $dots[$i]
                $parts = [Math]::Max(1, [int]([Math]::Sqrt([Math]::Pow($b.X - $a.X, 2) + [Math]::Pow($b.Y - $a.Y, 2)) / 14))
                for ($j = 1; $j -le $parts; $j++) {
                    $xs.Add([int]($a.X + ($b.X - $a.X) * $j / $parts) - $left); $ys.Add([int]($a.Y + ($b.Y - $a.Y) * $j / $parts) - $top)
                    [void][Nabih.Native]::SetCursorPos([int]($a.X + ($b.X - $a.X) * $j / $parts), [int]($a.Y + ($b.Y - $a.Y) * $j / $parts))
                    [Nabih.Native]::mouse_event(0x0001, 0, 0, 0, $zero)
                    if ((++$n % 3) -eq 0) { Start-Sleep -Milliseconds 1 }
                }
            }
            Start-Sleep -Milliseconds 20
        } finally { [Nabih.Native]::mouse_event(0x04, 0, 0, 0, $zero) }
        Start-Sleep -Milliseconds 20
    }
    if ($null -eq $old) { return -1 }
    # A slow program shows its last line a moment later.
    $seen = 0
    for ($i = 0; $i -lt 4; $i++) {
        Start-Sleep -Milliseconds 200
        $seen = [Nabih.Native]::Seen($old, (Shot $left $top $wide $high), $wide, $high, $xs.ToArray(), $ys.ToArray(), 4)
        if ($seen -ge 90) { break }
    }
    return $seen
}
# The wheel turns what is under the mouse: the mouse goes over the window when it is somewhere else, and back to its place after.
function Wheel([IntPtr]$h, [int]$lines) {
    $was = New-Object Nabih.Native+Dot
    [void][Nabih.Native]::GetCursorPos([ref]$was)
    $over = { param($dot) [Nabih.Native]::GetAncestor([Nabih.Native]::WindowFromPoint($dot), 2) -eq $h }
    $moved = $false
    if (-not (& $over $was)) {
        $r = $A::FromHandle($h).Current.BoundingRectangle
        foreach ($place in @(@(0.5, 0.55), @(0.3, 0.55), @(0.7, 0.55), @(0.5, 0.8), @(0.2, 0.8), @(0.15, 0.4))) {
            $dot = New-Object Nabih.Native+Dot
            $dot.X = [int]($r.X + $r.Width * $place[0]); $dot.Y = [int]($r.Y + $r.Height * $place[1])
            if (& $over $dot) { [void][Nabih.Native]::SetCursorPos($dot.X, $dot.Y); $moved = $true; break }
        }
        if (-not $moved) { Fail 'another window covers this one: nothing was scrolled' }
        Start-Sleep -Milliseconds 80
    }
    [Nabih.Native]::mouse_event(0x0800, 0, 0, (-120 * $lines), $zero)
    if ($moved) { Start-Sleep -Milliseconds 300; [void][Nabih.Native]::SetCursorPos($was.X, $was.Y) }
}
function TryPattern($element, $pattern) { try { return $element.GetCurrentPattern($pattern) } catch { return $null } }
function Click($element, $step) {
    if ($step.double -or $step.right) { Pointer $element ([bool]$step.double) ([bool]$step.right); return }
    # The rows and names of a page (a list of chats) listen to the mouse, not to what Windows calls a choice.
    if ($web -and ([string]$element.Current.ControlType.ProgrammaticName) -match '\.(Text|Group|ListItem|DataItem|Custom|Image)$') { Pointer $element $false $false; return }
    $p = TryPattern $element ([System.Windows.Automation.InvokePattern]::Pattern)
    if ($null -ne $p) { try { $p.Invoke(); return } catch { } }
    $p = TryPattern $element ([System.Windows.Automation.TogglePattern]::Pattern)
    if ($null -ne $p) { try { $p.Toggle(); return } catch { } }
    $p = TryPattern $element ([System.Windows.Automation.SelectionItemPattern]::Pattern)
    if ($null -ne $p) { try { $p.Select(); return } catch { } }
    $p = TryPattern $element ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($null -ne $p) { try { if ([string]$p.Current.ExpandCollapseState -eq 'Collapsed') { $p.Expand() } else { $p.Collapse() }; return } catch { } }
    Pointer $element $false $false
}
# What a field holds, without its spaces; nothing when it does not say.
function HoldsOf($element) {
    $all = $null
    $p = TryPattern $element ([System.Windows.Automation.ValuePattern]::Pattern)
    if ($null -ne $p) { try { $all = [string]$p.Current.Value } catch { } }
    if (-not $all) { $p = TryPattern $element ([System.Windows.Automation.TextPattern]::Pattern); if ($null -ne $p) { try { $all = [string]$p.DocumentRange.GetText(20000) } catch { } } }
    if ($null -eq $all) { return $null }
    return ($all -replace '[\s\u200b-\u200f\ufeff]+', '')
}
# Written in a page, and seen there: some editors drop what comes in. Once more with the mouse, then it is said.
function Write-Seen($id, [IntPtr[]]$handles, [string]$text, [bool]$add) {
    $want = $text -replace '[\s\u200b-\u200f\ufeff]+', ''
    if ($want.Length -gt 60) { $want = $want.Substring(0, 60) }
    for ($try = 1; $try -le 2; $try++) {
        $e = Find $handles $id
        if ($try -eq 2) { Pointer $e $false $false; Start-Sleep -Milliseconds 250 }
        Write-Text $e $text $add
        for ($i = 1; $i -le 6; $i++) {
            $has = $null
            try { $has = HoldsOf (Find $handles $id) } catch { return }
            if ($null -eq $has -or -not $want -or $has.Contains($want)) { return }
            Start-Sleep -Milliseconds 150
        }
        # Something else is there now: writing again could double it.
        if ($add) { break }
    }
    Fail 'the text is NOT in the field: nothing was written or sent. Click the field first, then type again'
}
function Write-Text($element, [string]$text, [bool]$add) {
    $c = $element.Current
    if ($c.IsPassword) { Fail 'this is a field for a password: the user types it' }
    $p = TryPattern $element ([System.Windows.Automation.ValuePattern]::Pattern)
    # In a page the text is pasted: many pages do not notice a text that is put in from outside, and their button to send stays off.
    if (-not $web -and -not $add -and $null -ne $p -and -not $p.Current.IsReadOnly) { try { $p.SetValue($text); return } catch { } }
    try { $element.SetFocus() } catch { Pointer $element $false $false }
    Start-Sleep -Milliseconds 80
    if ($web -and -not $element.Current.HasKeyboardFocus) { Pointer $element $false $false; Start-Sleep -Milliseconds 150 }
    if ($add) { Press 'ctrl+end' } else { Press 'ctrl+a' }
    # Through the clipboard, so that Arabic and signs arrive as they are; what was in it comes back after.
    $before = $null
    try { $before = [System.Windows.Forms.Clipboard]::GetText() } catch { }
    [System.Windows.Forms.Clipboard]::SetText($text)
    Press 'ctrl+v'
    Start-Sleep -Milliseconds 250
    try { if ($before) { [System.Windows.Forms.Clipboard]::SetText($before) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch { }
}
function FocusId { try { return (IdOf $A::FocusedElement) } catch { return '' } }
# What was copied, to put it back after: texts with their look, files, pictures.
function Keep {
    $new = New-Object System.Windows.Forms.DataObject
    try {
        $old = [System.Windows.Forms.Clipboard]::GetDataObject()
        if ($old) { foreach ($f in 'UnicodeText', 'HTML Format', 'Rich Text Format', 'FileDrop', 'Bitmap', 'Preferred DropEffect') { try { if ($old.GetDataPresent($f)) { $d = $old.GetData($f); if ($null -ne $d) { $new.SetData($f, $d) } } } catch { } } }
    } catch { }
    return $new
}
# Writes in a field and nothing else: no Enter, no button. $way: empty, cursor (where it is), above (before what is there), again (in place of it).
function Put-Text([IntPtr[]]$handles, [string]$id, [string]$text, [string]$way) {
    if ((FocusId) -ne $id) {
        $e = Find $handles $id
        if ($e.Current.IsPassword) { Fail 'this is a field for a password: the user types it' }
        try { $e.SetFocus() } catch { }
        Start-Sleep -Milliseconds 200
        if ((FocusId) -ne $id) { Pointer $e $false $false; Start-Sleep -Milliseconds 250 }
    }
    $e = $A::FocusedElement
    if ((IdOf $e) -ne $id) { Fail 'the field did not take the cursor: nothing was written' }
    if ($e.Current.IsPassword) { Fail 'this is a field for a password: the user types it' }
    if ($way -eq 'again') { Press 'ctrl+a' }
    if ($way -eq 'above') { Press 'ctrl+home' }
    $kept = Keep
    [System.Windows.Forms.Clipboard]::SetText(($text -replace "`r?`n", "`r`n"), [System.Windows.Forms.TextDataFormat]::UnicodeText)
    if ((FocusId) -eq $id) { Press 'ctrl+v'; $wrote = $true } else { $wrote = $false }
    Start-Sleep -Milliseconds 450
    try { if ($kept.GetFormats().Length) { [System.Windows.Forms.Clipboard]::SetDataObject($kept, $true, 5, 60) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch { }
    if (-not $wrote) { Fail 'the cursor went elsewhere: nothing was written' }
    $p = TryPattern $e ([System.Windows.Automation.ValuePattern]::Pattern)
    if ($null -eq $p) { return '' }
    $now = [string]$p.Current.Value
    if ($now.Length -gt 20000) { $now = $now.Substring(0, 20000) }
    return $now
}
function Picture([IntPtr]$h, [string]$file, [double]$wide = 1600) {
    $r = $A::FromHandle($h).Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -le 0) { Fail 'this window has no place on the screen' }
    $screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $x = [Math]::Max([int]$r.X, $screen.X); $y = [Math]::Max([int]$r.Y, $screen.Y)
    $w = [Math]::Min([int]($r.X + $r.Width), $screen.X + $screen.Width) - $x
    $t = [Math]::Min([int]($r.Y + $r.Height), $screen.Y + $screen.Height) - $y
    $bitmap = New-Object System.Drawing.Bitmap($w, $t)
    $g = [System.Drawing.Graphics]::FromImage($bitmap)
    $g.CopyFromScreen($x, $y, 0, 0, $bitmap.Size)
    $scale = [Math]::Min(1.0, $wide / [Math]::Max($w, $t))
    $out = New-Object System.Drawing.Bitmap([int]($w * $scale), [int]($t * $scale))
    $g2 = [System.Drawing.Graphics]::FromImage($out)
    $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g2.DrawImage($bitmap, 0, 0, $out.Width, $out.Height)
    $out.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $g2.Dispose(); $bitmap.Dispose(); $out.Dispose()
}

# ---- What plays on the computer, in any program (Windows 10 and later): paused, played, next. Gives how many answered
# Full screen, or out of it: the key is only pressed again while the window is not as it should be.
function Full([IntPtr]$h, [string]$key, [bool]$on) {
    $is = {
        $b = New-Object Nabih.Native+Box
        [void][Nabih.Native]::GetWindowRect($h, [ref]$b)
        $s = [System.Windows.Forms.Screen]::FromHandle($h).Bounds
        return ([Math]::Abs($b.Left - $s.Left) -le 1 -and [Math]::Abs($b.Top - $s.Top) -le 1 -and [Math]::Abs($b.Right - $s.Right) -le 1 -and [Math]::Abs($b.Bottom - $s.Bottom) -le 1)
    }
    for ($i = 0; $i -lt 4; $i++) {
        if ((& $is) -eq $on) { return $true }
        [void](InFront $h)
        Press $key
        for ($j = 0; $j -lt 12 -and (& $is) -ne $on; $j++) { Start-Sleep -Milliseconds 200 }
    }
    return ((& $is) -eq $on)
}
function Media([string]$what, [string]$value) {
    if ($what -eq 'volume') {
        $key = 0xAF; $n = 0
        if ($value -match '^([+-])(\d+)$') { if ($Matches[1] -eq '-') { $key = 0xAE }; $n = [int]$Matches[2] }
        elseif ($value -match '^\d+$') { 1..50 | ForEach-Object { [Nabih.Native]::keybd_event(0xAE, 0, 0, $zero); [Nabih.Native]::keybd_event(0xAE, 0, 2, $zero) }; $n = [int]$value }
        else { return 0 }
        # Each press is two points of a hundred.
        for ($i = 0; $i -lt [Math]::Min(50, [Math]::Round($n / 2)); $i++) { [Nabih.Native]::keybd_event($key, 0, 0, $zero); [Nabih.Native]::keybd_event($key, 0, 2, $zero) }
        return 1
    }
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $as = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $wait = { param($op, $type) $t = $as.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(3000)) { Fail 'Windows did not answer' }; $t.Result }
    $class = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $all = & $wait ($class::RequestAsync()) $class
    $done = 0
    if ($what -eq 'pause') {
        foreach ($s in @($all.GetSessions())) {
            if ([string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Playing' -and (& $wait ($s.TryPauseAsync()) ([bool]))) { $done++ }
        }
        return $done
    }
    $s = $all.GetCurrentSession()
    if ($null -eq $s) { return 0 }
    $op = switch ($what) { 'play' { $s.TryPlayAsync() } 'next' { $s.TrySkipNextAsync() } 'previous' { $s.TrySkipPreviousAsync() } default { return 0 } }
    if (& $wait $op ([bool])) { return 1 }
    return 0
}

# ---- Waiting for what really happens, never longer
# What a window shows, in one text; a clock that ticks is no change.
function SignOf($title, $elements) {
    $b = New-Object System.Text.StringBuilder
    [void]$b.Append($title)
    foreach ($e in $elements) { if ($e.name -notmatch '^[\d:/. ]+$') { [void]$b.Append("|$($e.id);$($e.name);$($e.value);$($e.on);$($e.enabled)") } }
    return $b.ToString()
}
$signs = @{}
# Waits for a window that was not there before, or for another one in front.
function NewWindow([string[]]$before, [string]$front, [int]$ms) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($true) {
        $all = Windows
        if (@($all | Where-Object { $before -notcontains $_.id -or ($_.front -and $_.id -ne $front) }).Count -or $clock.ElapsedMilliseconds -ge $ms) { return , $all }
        Start-Sleep -Milliseconds 100
    }
}
# Waits until a text is in the window, or is not there any more.
function Until([IntPtr[]]$handles, [string]$text, [bool]$gone, [int]$ms) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($true) {
        $script:there = $false
        foreach ($h in $handles) { try { Walk ($A::FromHandle($h)) {
            param($e, $depth)
            $c = $e.Cached
            if ($c.IsOffscreen -or $c.IsPassword) { return $false }
            # A field that holds the word was written by Nabih itself: that is not the answer to it.
            if (([string]$c.Name).IndexOf($text, [StringComparison]::CurrentCultureIgnoreCase) -ge 0) { $script:there = $true; return $true }
            return $false
        } } catch { } }
        if ($script:there -ne $gone) { return 1 }
        if ($clock.ElapsedMilliseconds -ge $ms) { return 0 }
        Start-Sleep -Milliseconds 150
    }
}

# ---- The steps, in order; the first that fails stops the rest
# With NABIH_STAY it stays and takes one request after another (a line of base64 each), so that nothing is loaded again: each answer
# is a line that begins with the mark it was given. It ends with Nabih, when its input is closed.
$out = [Console]::OpenStandardOutput()
function Say([string]$text) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    $out.Write($bytes, 0, $bytes.Length)
    $out.Flush()
}
$stay = [string]$env:NABIH_STAY
if ($stay) { $orders = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()); Say "`n$stay ready`n" }
do {
    if ($stay) {
        $line = $orders.ReadLine()
        if ($null -eq $line) { break }
        $ask = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    } else { $ask = $env:NABIH_STEPS | ConvertFrom-Json }
    $script:strip = $ask.strip; $script:stripAway = $false
    $results = New-Object System.Collections.ArrayList
    $handle = [IntPtr]::Zero
    $program = ''
    if ($ask.window) {
        $handle = [IntPtr][int64]$ask.window
        $program = ProcessOf $handle
    }
    $at = $handle
    foreach ($step in @($ask.steps)) {
        $r = @{ do = $step.do; ok = $true }
        try {
            if (@('windows', 'under', 'wait', 'media') -notcontains $step.do) {
                if ($program -ne $ask.program) { Fail 'this window is not open any more' }
                if ($step.do -eq 'read') { $at = Top $handle } else { $at = InFront $handle }
            }
            $web = $program -match '^(msedge|chrome|firefox|brave|opera|vivaldi)$'
            switch ($step.do) {
                'windows' { if ($step.ms) { $r.windows = (NewWindow @($step.before) ([string]$step.front) ([int]$step.ms)) } else { $r.windows = (Windows) }; $r.own = (Own) }
                'under' { $r.windows = (Under) }
                'full' { $r.count = [int](Full $handle ([string]$step.key) (-not $step.off)) }
                'media' { $r.count = (Media ([string]$step.what) ([string]$step.value)) }
                'look' {
                    Start-Sleep -Milliseconds 250
                    if ($step.file) { try { Picture $at $step.file } catch { } }
                    $r.title = [string]$A::FromHandle($at).Current.Name
                    # A browser only tells the fields of its page once it was asked for them: the first reading wakes it.
                    for ($i = 1; $i -le 8; $i++) {
                        [void](FocusId)
                        $r.elements = (Look @($at))
                        $r.focus = FocusId
                        # A field that a reading to the end did not meet: the browser has not told all of its page yet.
                        $partly = $false
                        if ($web) {
                            $short = $r.elements.Count -lt ($most - 50)
                            $known = @{}
                            foreach ($x in $r.elements) { $known[$x.id] = $true }
                            foreach ($e in (PageFields $at)) { try { if (-not $known[(IdOf $e)]) { [void]$r.elements.Add((RowOf $e 99 $true)); if ($short) { $partly = $true } } } catch { } }
                        }
                        $in = @($r.elements | Where-Object { $_.id -eq $r.focus -and $_.role -ne 'Document' -and $_.role -ne 'Window' -and $_.role -ne 'Pane' }).Count
                        $page = @($r.elements | Where-Object { $_.role -eq 'Document' })
                        $full = $page.Count -and @($r.elements | Where-Object { -not $_.page -and $_.depth -gt $page[0].depth }).Count
                        if (-not $web -or ($in -and $full -and -not $partly) -or ($full -and $i -ge 4)) { break }
                        Start-Sleep -Milliseconds 350
                    }
                }
                'put' { $r.value = [string](Put-Text @($at, $handle) $step.id ([string]$step.text) ([string]$step.way)) }
                'read' {
                    # After an action: until the window has changed and is still again. Nothing changes: not waited for long.
                    if ($step.changes) {
                        $clock = [Diagnostics.Stopwatch]::StartNew()
                        $old = [string]$signs[[string]$handle]; $last = ''
                        while ($clock.ElapsedMilliseconds -lt 3000) {
                            $at = Top $handle
                            $now = SignOf ([string]$A::FromHandle($at).Current.Name) (Look (@($at) + (Popups $handle)))
                            if ($now -eq $last -and (($old -and $now -ne $old) -or $clock.ElapsedMilliseconds -ge 1200)) { break }
                            $last = $now
                            Start-Sleep -Milliseconds 120
                        }
                    }
                    $r.title = [string]$A::FromHandle($at).Current.Name
                    # A browser tells its page only once it was asked: read again until the page is there and says the same twice.
                    $before = -1
                    for ($i = 1; $i -le 6; $i++) {
                        $r.elements = (Look (@($at) + (Popups $handle)))
                        if (-not $web -or ($step.changes -and $old)) { break }
                        $page = @($r.elements | Where-Object { $_.role -eq 'Document' })
                        $count = $r.elements.Count
                        if ($page.Count -and $count -eq $before -and @($r.elements | Where-Object { $_.depth -gt $page[0].depth }).Count) { break }
                        $before = $count
                        Start-Sleep -Milliseconds 300
                    }
                    $sign = SignOf $r.title $r.elements
                    # The fields that are further than the reading goes: where a message is written.
                    if ($web) {
                        $seen = @{}
                        foreach ($x in $r.elements) { $seen[$x.id] = $true }
                        foreach ($e in (PageFields $at)) { try { if (-not $seen[(IdOf $e)]) { [void]$r.elements.Add((RowOf $e 9 $true)) } } catch { } }
                    }
                    $signs[[string]$handle] = $sign
                }
                'click' { Click (Find (@($at, $handle) + (Popups $handle)) $step.id) $step }
                'hover' { $all = @($at, $handle) + (Popups $handle); Hover (Find $all $step.id) $all; Start-Sleep -Milliseconds 400 }
                'drag' { Drag $step.id ([string]$step.onto) $step (@($at, $handle) + (Popups $handle)) }
                'draw' {
                    $own = @($at, $handle) + (Popups $handle)
                    $r.count = [int](Draw $(if ($null -eq $step.area) { Find $own $step.id } else { $null }) $step.area $step.strokes $own)
                }
                'put_picture' { Put-Picture ([string]$step.file) $handle }
                # The whole window in its true size, and where its corner is: a place in the picture is then a place on the screen.
                'grab' {
                    Picture $at $step.file 100000
                    $b = $A::FromHandle($at).Current.BoundingRectangle; $v = [System.Windows.Forms.SystemInformation]::VirtualScreen
                    $r.x = [Math]::Max([int]$b.X, $v.X); $r.y = [Math]::Max([int]$b.Y, $v.Y)
                }
                'spots' {
                    $own = @($at, $handle) + (Popups $handle)
                    $dots = @(@($step.at) | ForEach-Object { $d = New-Object Nabih.Native+Dot; $d.X = [int]$_.x; $d.Y = [int]$_.y; Mine $d $own; $d })
                    if ($step.carry) { Carry $dots[0] $dots[1] $true } else { foreach ($d in $dots) { Tap $d; Start-Sleep -Milliseconds 140 } }
                    # Away from the board: the next picture shows it without the mouse.
                    if ($step.rest) { [void][Nabih.Native]::SetCursorPos([int]$step.rest.x, [int]$step.rest.y) }
                }
                'type' {
                    $e = Find @($at, $handle) $step.id
                    if ($web -and -not $e.Current.IsPassword) { Write-Seen $step.id @($at, $handle) ([string]$step.text) ([bool]$step.add) } else { Write-Text $e ([string]$step.text) ([bool]$step.add) }
                    if ($step.enter) { try { $e.SetFocus() } catch { }; [void](InFront $handle); Press 'enter' }
                }
                'keys' {
                    if ($A::FocusedElement.Current.IsPassword) { Fail 'the cursor is in a field for a password: the user types it' }
                    foreach ($k in @($step.keys)) { [void](InFront $handle); Press $k }
                }
                'scroll' { Wheel $at ([int]$step.lines) }
                'picture' { Picture $at $step.file $(if ($step.small) { 1024 } else { 1600 }) }
                'wait' { if ($step.until -or $step.gone) { $r.count = [int](Until (@((Top $handle), $handle) + (Popups $handle)) ([string]$step.until + [string]$step.gone) ([bool]$step.gone) ([int]$step.ms)) } else { Start-Sleep -Milliseconds ([Math]::Min(30000, [int]$step.ms)) } }
            }
            if (@('click', 'type', 'keys', 'scroll', 'hover', 'drag', 'draw', 'put_picture') -contains $step.do) { Start-Sleep -Milliseconds 150 }
        } catch {
            $r.ok = $false
            $r.why = [string]$_.Exception.Message
        }
        [void]$results.Add($r)
        if (-not $r.ok) { break }
    }
    $json = ConvertTo-Json -InputObject @{ results = $results } -Depth 6 -Compress
    if ($stripAway) { [void][Nabih.Native]::ShowWindow([IntPtr][int64]$strip.id, 4) }
    if ($stay) { Say "`n$stay $json`n" } else { Say $json }
} while ($stay)
