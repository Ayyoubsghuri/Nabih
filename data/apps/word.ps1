# Works in the documents the user has open in Word, through Word itself (COM). Started by server/wordLive.ts, which checks every step and
# asks the user; the steps come as JSON (on its input, or in a file named by NABIH_STEPS_FILE), the answer is JSON.
# ASCII only: Windows PowerShell 5.1 reads this file in the code page of the computer.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
function Fail([string]$message) { throw $message }

#region attach
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NabihWord {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid, [MarshalAs(UnmanagedType.IDispatch)] out object o);
    // The Word of this very window.
    public static object Of(IntPtr main) {
        IntPtr h = main;
        foreach (string c in new[] { "_WwF", "_WwB", "_WwG" }) { h = FindWindowEx(h, IntPtr.Zero, c, null); if (h == IntPtr.Zero) return null; }
        Guid iid = new Guid("00020400-0000-0000-C000-000000000046");
        object o;
        return AccessibleObjectFromWindow(h, 0xFFFFFFF0, ref iid, out o) == 0 ? o : null;
    }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref RECT r, uint c);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint how);
    // The windows beside each other, from left to right, over the free part of the screen.
    public static void Side(long[] all) {
        RECT r = new RECT(); SystemParametersInfo(0x30, 0, ref r, 0);
        int w = (r.R - r.L) / all.Length;
        for (int i = 0; i < all.Length; i++) { ShowWindow((IntPtr)all[i], 9); SetWindowPos((IntPtr)all[i], IntPtr.Zero, r.L + i * w, r.T, w, r.B - r.T, 0x14); }
    }
}
'@
function Attach([string]$window) {
    $w = [NabihWord]::Of([IntPtr][int64]$window)
    if ($null -eq $w) { Fail 'Word does not let this document be used. If a yellow bar says Protected View, click Enable Editing; else click in the text, then ask again' }
    return $w
}
function SideBySide($all) { [NabihWord]::Side([long[]]$all) }
#endregion

function Bare([string]$name) { return ([IO.Path]::GetFileName($name) -replace '\.(do[ct]\w?|rtf|odt)$', '').Trim() }
function DocOf([string]$name) {
    if (-not $name) { return $doc }
    foreach ($d in $app.Documents) { if ([string]$d.Name -eq $name) { return $d } }
    foreach ($d in $app.Documents) { if ((Bare $d.Name) -eq (Bare $name)) { return $d } }
    Fail "the document '$name' is not open in Word"
}
function Others { $all = New-Object System.Collections.ArrayList; foreach ($d in $app.Documents) { if ([string]$d.FullName -ne [string]$doc.FullName) { try { if ($d.Windows.Item(1).Visible) { [void]$all.Add($d) } } catch { } } }; return , $all }
# The paragraphs as texts, by their number (from 1). A cell of a table is a paragraph too.
function LinesOf($d) {
    $all = New-Object System.Collections.ArrayList
    $parts = ([string]$d.Content.Text).Split([char]13)
    $n = $parts.Length; if ($n -gt 1 -and $parts[$n - 1].Trim([char]7) -eq '') { $n-- }
    for ($i = 0; $i -lt $n; $i++) {
        $cell = $i + 1 -lt $parts.Length -and $parts[$i + 1].Length -gt 0 -and $parts[$i + 1][0] -eq [char]7
        [void]$all.Add(@{ text = ($parts[$i].Trim([char]7) -replace '[\x00-\x08\x0B\x0C\x0E-\x1F]+', ' ').TrimEnd(); cell = $cell })
    }
    return , $all
}
# Lines from..: number, text, level of a heading, in a table or not.
function Shown($d, [int]$from, [int]$most, [int]$letters) {
    $lines = LinesOf $d; $out = New-Object System.Collections.ArrayList; $size = 0; $last = [Math]::Min($lines.Count, $from + $most - 1); $n = $from
    $ps = if ($from -eq 1) { $d.Paragraphs } else { @() }
    $levels = @{}; $i = 0
    foreach ($p in $ps) { $i++; if ($i -gt [Math]::Min($last, 200)) { break }; $v = [int]$p.OutlineLevel; if ($v -lt 10) { $levels[$i] = $v } }
    for (; $n -le $last; $n++) {
        $l = $lines[$n - 1]; if ($l.text -eq '') { continue }
        $o = @{ n = $n; text = $l.text }; if ($l.cell) { $o.cell = $true }; if ($levels.ContainsKey($n)) { $o.level = $levels[$n] }
        [void]$out.Add($o); $size += $l.text.Length
        if ($size -gt $letters) { $n++; break }
    }
    return @{ lines = $out; count = $lines.Count; more = ($n -le $lines.Count) }
}
function Tidy([string]$t) { return ($t -replace '[\s\x00-\x1F]+', ' ').Trim() }
function NumberAt($d, [int]$position) { if ($position -le 0) { return 1 }; return ([string]$d.Range(0, $position).Text).Split([char]13).Length }
# Paragraphs from..to as one piece that keeps its place while other steps change the text around it.
function PieceOf($d, $step) {
    $count = [int]$d.Paragraphs.Count; $a = [int]$step.from; $b = if ($step.to) { [int]$step.to } else { $a }
    if ($a -lt 1 -or $b -lt $a -or $b -gt $count) { Fail "the document $($d.Name) has the paragraphs 1 to $count" }
    $first = $d.Paragraphs.Item($a).Range
    if ($step.sees -and -not (Tidy ([string]$first.Text)).StartsWith((Tidy ([string]$step.sees)))) { Fail "paragraph $a of $($d.Name) is not what it was: the text was changed meanwhile. Read it again" }
    return Held $d ([int]$first.Start) ([int]$d.Paragraphs.Item($b).Range.End)
}
# It is held by its inside: what other steps put just before or just after it does not become a part of it.
function Held($d, [int]$start, [int]$end) { return $d.Range([Math]::Min($start + 1, $end - 1), $end - 1) }
function CursorOf($d) { $c = $d.ActiveWindow.Selection.Range; $p = $d.Range($c.Start, $c.Start).Paragraphs.Item(1).Range; return Held $d ([int]$p.Start) ([int]$p.End) }
function WholeOf($d, $held) { $p = $held.Paragraphs; return $d.Range($p.Item(1).Range.Start, $p.Item([int]$p.Count).Range.End) }
function Color([string]$hex) { $n = [Convert]::ToInt32($hex.TrimStart('#'), 16); return ((($n -band 0xFF) -shl 16) -bor ($n -band 0xFF00) -bor (($n -shr 16) -band 0xFF)) }
$styles = @{ normal = -1; heading1 = -2; heading2 = -3; heading3 = -4; heading4 = -5; title = -63; subtitle = -75; bullet = -49; number = -50; quote = -181 }
# An empty paragraph where the new text goes: at the start, at the end, or after a piece.
function RoomFor($d, $after, [string]$where) {
    if (Tidy ([string]$d.Content.Text)) { } elseif ([int]$d.Paragraphs.Count -le 1) { return $d.Paragraphs.Item(1).Range }
    if ($where -eq 'start') { $d.Content.InsertParagraphBefore(); return $d.Paragraphs.Item(1).Range }
    if ($null -eq $after) { $after = $d.Paragraphs.Item([int]$d.Paragraphs.Count).Range; if (-not (Tidy ([string]$after.Text))) { return $after } }
    $r = $d.Range($after.Start, $after.End)
    $r.InsertParagraphAfter()
    return $r.Paragraphs.Item([int]$r.Paragraphs.Count).Range
}
function PutLine($d, $place, [string]$line, [bool]$fresh) {
    $style = $null
    if ($line -match '^(#{1,4})\s+(.*)$') { $style = "heading$($Matches[1].Length)"; $line = $Matches[2] }
    elseif ($line -match '^[-*\u2022]\s+(.*)$') { $style = 'bullet'; $line = $Matches[1] }
    elseif ($line -match '^\d+[.)]\s+(.*)$' -and $fresh) { $style = 'number'; $line = $Matches[1] }
    elseif ($fresh -and [int]$place.Paragraphs.Item(1).OutlineLevel -lt 10) { $style = 'normal' }
    $strong = $line -match '^\*\*(.+)\*\*$'; if ($strong) { $line = $Matches[1] }
    $line = $line -replace '\*\*', ''
    $t = $d.Range($place.Start, [Math]::Max([int]$place.Start, [int]$place.End - 1))
    $t.Text = $line
    $p = $t.Paragraphs.Item(1).Range
    if ($style) { $p.Style = $styles[$style]; $p.Font.Reset() }
    if ($strong) { $p.Font.Bold = 1; $p.Font.BoldBi = 1 }
    # Arabic runs from right to left.
    if ($line -match '[\u0600-\u06FF]' -and ([regex]::Matches($line, '[\u0600-\u06FF]').Count -gt [regex]::Matches($line, '[A-Za-z]').Count)) { $p.ParagraphFormat.ReadingOrder = 0 }
    return $d.Range($p.Start, $p.End)
}
function PutLines($d, $after, [string]$where, $lines) {
    $place = RoomFor $d $after $where; $n = 0; $start = $null
    foreach ($line in $lines) {
        if ($n) { $place = RoomFor $d $last '' }
        $last = PutLine $d $place ([string]$line) $true
        if ($null -eq $start) { $start = $last }
        $n++
    }
    return @{ count = $n; last = $last }
}
# Every place where a text stands, in the text, the headers and the footers: done one by one.
function EachPlace($d, $in, [string]$find, $case, $whole, [scriptblock]$do) {
    $n = 0; $stories = if ($null -ne $in) { @(, $in) } else { @($d.StoryRanges | ForEach-Object { $_ }) }
    foreach ($s in $stories) {
        $r = $s.Duplicate; $end = $s.Duplicate; $f = $r.Find; $f.ClearFormatting()
        while ($n -lt 5000 -and $f.Execute($find.Replace('^', '^^'), [bool]$case, [bool]$whole, $false, $false, $false, $true, 0)) {
            if ($null -ne $in -and [int]$r.Start -ge [int]$end.End) { break }
            & $do $r; $n++
            $r.Collapse(0)
        }
    }
    return $n
}
function Look($r, $step) {
    $f = $r.Font
    if ($null -ne $step.bold) { $f.Bold = [int][bool]$step.bold; $f.BoldBi = [int][bool]$step.bold }
    if ($null -ne $step.italic) { $f.Italic = [int][bool]$step.italic; $f.ItalicBi = [int][bool]$step.italic }
    if ($null -ne $step.underline) { $f.Underline = [int][bool]$step.underline }
    if ($step.size) { $f.Size = [double]$step.size; $f.SizeBi = [double]$step.size }
    if ($step.font) { $f.Name = [string]$step.font; $f.NameBi = [string]$step.font }
    if ($step.color) { $f.Color = (Color $step.color) }
    if ($step.fill) { $r.Shading.BackgroundPatternColor = (Color $step.fill) }
    if ($step.align) { $r.ParagraphFormat.Alignment = @{ left = 0; center = 1; right = 2; justify = 3 }[[string]$step.align] }
    if ($step.spacing) { $r.ParagraphFormat.LineSpacingRule = $(if ([double]$step.spacing -ge 1.9) { 2 } elseif ([double]$step.spacing -ge 1.3) { 1 } else { 0 }) }
    if ($null -ne $step.rtl) { $r.ParagraphFormat.ReadingOrder = $(if ($step.rtl) { 0 } else { 1 }) }
}
# A piece of one document put into another with its look.
function CopyInto($from, $d, $after, [string]$where, [bool]$page) {
    $place = RoomFor $d $after $where
    if ($page) { $b = $d.Range($place.Start, $place.Start); $b.InsertBreak(7); $place = $d.Paragraphs.Item([int]$d.Paragraphs.Count).Range }
    $t = $d.Range($place.Start, $place.Start); $t.FormattedText = $from.FormattedText
    # The empty paragraph that was made for it.
    try { $rest = $d.Paragraphs.Item([int]$d.Paragraphs.Count).Range; if ([int]$d.Paragraphs.Count -gt 1 -and -not (Tidy ([string]$rest.Text)) -and ($null -eq $after)) { [void]$rest.Delete() } } catch { }
}
function OpenDoc([string]$name) {
    $bare = Bare $name; foreach ($d in $app.Documents) { if ((Bare $d.Name) -eq $bare) { return $d } }
    $files = New-Object System.Collections.ArrayList
    try { foreach ($f in $app.RecentFiles) { [void]$files.Add([IO.Path]::Combine([string]$f.Path, [string]$f.Name)) } } catch { }
    foreach ($d in $app.Documents) { if ([string]$d.Path -and (Test-Path -LiteralPath ([string]$d.Path))) { foreach ($f in [IO.Directory]::GetFiles([string]$d.Path)) { [void]$files.Add($f) } } }
    $files = @($files | Where-Object { $_ -match '\.(do[ct]\w?|rtf|odt)$' -and [IO.Path]::GetFileName($_) -notlike '~$*' })
    $hits = @($files | Where-Object { (Bare $_) -eq $bare } | Select-Object -Unique)
    if (-not $hits.Count) { $hits = @($files | Where-Object { [IO.Path]::GetFileName($_).IndexOf($bare, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -Unique) }
    if (-not $hits.Count) { Fail "no document '$name' beside the open ones or among the last ones used: ask the user to open it" }
    if ($hits.Count -gt 1) { Fail "several files have that name: $(@($hits | Select-Object -First 6 | ForEach-Object { [IO.Path]::GetFileName($_) }) -join ', '). Give the whole name" }
    $was = $app.AutomationSecurity; $app.AutomationSecurity = 3
    try { return $app.Documents.Open($hits[0]) } finally { $app.AutomationSecurity = $was }
}

# One request: its own scope, so that nothing of Word is held once it is answered.
function Work($ask) {
$results = New-Object System.Collections.ArrayList
$window = $null; $app = $null; $doc = $null; $record = $false
$steps = @($ask.steps); $pieces = @{}
for ($k = 0; $k -lt $steps.Count; $k++) {
    $step = $steps[$k]; $r = @{ do = $step.do; ok = $true }
    try {
        if ($null -eq $doc) {
            $window = Attach ([string]$ask.window)
            $app = $window.Application; $doc = $window.Document
            if ($ask.doc -and [string]$doc.Name -ne [string]$ask.doc) { Fail 'another document is open now' }
            # The numbers are those of the text as it is now: found before a step moves them.
            for ($i = 0; $i -lt $steps.Count; $i++) {
                $s = $steps[$i]
                try { if ($s.from) { $pieces["$i"] = PieceOf (DocOf ([string]$s.doc)) $s } } catch { if ($_.Exception.Message -match 'meanwhile') { throw } }
                try { if ([string]$s.at -eq 'cursor') { $pieces["$i at"] = CursorOf (DocOf ([string]$(if ($s.do -eq 'copy_to') { $s.to_doc } else { $s.doc }))) } } catch { }
                try { if ([string]$s.at -match '^\d+$' -and [int]$s.at -gt 0) { $pieces["$i at"] = PieceOf (DocOf ([string]$(if ($s.do -eq 'copy_to') { $s.to_doc } else { $s.doc }))) @{ from = [int]$s.at; sees = $s.at_sees } } } catch { if ($_.Exception.Message -match 'meanwhile') { throw } }
            }
            if (@($steps | Where-Object { $_.do -notmatch '^(look|read|copy|show|side_by_side|save|close_doc|open_doc)$' }).Count) { try { $app.UndoRecord.StartCustomRecord('Nabih'); $record = $true } catch { } }
        }
        $d = if ($step.do -eq 'open_doc') { $doc } else { DocOf ([string]$step.doc) }
        $piece = $pieces["$k"]; if ($step.from -and $null -eq $piece) { $piece = PieceOf $d $step }
        if ($null -ne $piece) { $piece = WholeOf $d $piece }
        $where = [string]$step.at; $after = $pieces["$k at"]; $end = $null; $away = if ($step.do -eq 'copy_to' -and $step.to_doc -ne 'new') { DocOf ([string]$step.to_doc) } else { $d }
        if ($where -match '^\d+$') { if ([int]$where -eq 0) { $where = 'start' } elseif ($null -eq $after) { $after = PieceOf $away @{ from = [int]$where } }; if ($null -ne $after) { $after = WholeOf $away $after } }
        elseif ($where -eq 'cursor') { if ($null -eq $after) { $after = CursorOf $away }; $after = WholeOf $away $after }
        if ($step.do -notmatch '^(look|read|copy|show|side_by_side|save|close_doc|open_doc|compare|copy_to|join)$' -and [int]$d.ProtectionType -ne -1) { Fail "$($d.Name) is protected against changes" }
        switch ([string]$step.do) {
            'look' {
                $r.doc = [string]$doc.Name; $r.readonly = [bool]$doc.ReadOnly
                $r.shown = Shown $doc 1 ([int]$step.lines) ([int]$step.letters)
                $r.tables = [int]$doc.Tables.Count
                $sel = $window.Selection.Range; $r.cursor = NumberAt $doc ([int]$sel.Start)
                if ([int]$sel.End -gt [int]$sel.Start) { $r.selection = Tidy ([string]$sel.Text); if ($r.selection.Length -gt 1500) { $r.selection = $r.selection.Substring(0, 1500) }; $r.selected = @($r.cursor, (NumberAt $doc ([int]$sel.End - 1))) }
                $r.left = $(try { [double]$window.Left } catch { 0 })
                $r.docs = New-Object System.Collections.ArrayList
                foreach ($o in (Others)) {
                    $one = @{ name = [string]$o.Name; left = $(try { [double]$o.Windows.Item(1).Left } catch { 0 }) }
                    if ($r.docs.Count -lt 5) { try { $one.shown = Shown $o 1 ([int][Math]::Ceiling([int]$step.lines / 4)) ([int]([int]$step.letters / 4)) } catch { } }
                    [void]$r.docs.Add($one)
                }
            }
            'read' { $r.shown = Shown $d ([Math]::Max(1, [int]$step.from)) $(if ($step.to) { [int]$step.to - [Math]::Max(1, [int]$step.from) + 1 } else { 5000 }) ([int]$step.letters) }
            'copy' {
                # As it is on the disk when nothing was changed since, else as it is now: Word opens both.
                $file = [string]$step.file
                if ($d.Saved -and [string]$d.Path -and (Test-Path -LiteralPath ([string]$d.FullName))) { $file += [IO.Path]::GetExtension([string]$d.FullName); Copy-Item -LiteralPath ([string]$d.FullName) -Destination $file }
                else { $file += '.xml'; [IO.File]::WriteAllText($file, [string]$d.Content.WordOpenXML, (New-Object Text.UTF8Encoding $false)) }
                $r.name = $file
            }
            'write' { $m = PutLines $d $after $where @($step.lines); $r.count = $m.count; $end = $m.last }
            'rewrite' {
                $new = @($step.lines); $old = [int]$piece.Paragraphs.Count; $last = $null
                for ($i = 0; $i -lt $new.Count; $i++) {
                    if ($i -lt $old) { $last = PutLine $d $piece.Paragraphs.Item($i + 1).Range ([string]$new[$i]) $false }
                    else { $last = PutLine $d (RoomFor $d $last '') ([string]$new[$i]) $true }
                }
                for ($i = $old; $i -gt $new.Count; $i--) { $gone = $d.Range($piece.Paragraphs.Item($i).Range.Start, $piece.Paragraphs.Item($i).Range.End); [void]$gone.Delete() }
                $r.count = $new.Count
            }
            'replace' {
                $list = if ($step.everywhere) { @($doc) + @((Others) | ForEach-Object { $_ }) } elseif ($step.docs) { @($step.docs | ForEach-Object { DocOf ([string]$_) }) } else { @($d) }
                $r.count = 0; $told = @(); $text = [string]$step.value
                foreach ($x in $list) { if ([int]$x.ProtectionType -ne -1) { $told += "$($x.Name): protected"; continue }; $n = EachPlace $x $null ([string]$step.find) $step.case $step.whole { param($p) $p.Text = $text }; $r.count += $n; $told += "$($x.Name): $n" }
                if (-not $r.count) { Fail "'$($step.find)' stands nowhere ($($told -join ', '))" }
                $r.name = $told -join ', '
            }
            'format' {
                $named = $step.style; $in = if ($null -ne $piece) { $piece } else { $d.Content }
                if ($step.find) { $r.count = EachPlace $d $(if ($null -ne $piece) { $piece } else { $null }) ([string]$step.find) $step.case $step.whole { param($p) Look $p $step }; if (-not $r.count) { Fail "'$($step.find)' stands nowhere there" } }
                else { if ($named) { $in.Style = $styles[[string]$named] }; Look $in $step }
            }
            'delete' { [void]$piece.Delete() }
            'table' {
                $rows = @($step.values); $wide = 0; foreach ($l in $rows) { $wide = [Math]::Max($wide, @($l).Count) }
                $place = RoomFor $d $after $where; $next = RoomFor $d $place ''; $end = Held $d ([int]$next.Start) ([int]$next.End)
                $t = $d.Range($place.Start, [Math]::Max([int]$place.Start, [int]$place.End - 1))
                $t.Text = @($rows | ForEach-Object { $l = @($_); $cells = @(); for ($j = 0; $j -lt $wide; $j++) { $cells += if ($j -lt $l.Count) { ([string]$l[$j]) -replace '[\t\r\n]+', ' ' } else { '' } }; $cells -join "`t" }) -join "`r"
                $table = $t.ConvertToTable("`t", $rows.Count, $wide)
                $table.Borders.Enable = 1
                $table.Rows.Item(1).Range.Font.Bold = 1; $table.Rows.Item(1).Range.Font.BoldBi = 1; $table.Rows.Item(1).HeadingFormat = -1
                if ((@($rows | ForEach-Object { $_ }) -join ' ') -match '[\u0600-\u06FF]') { $table.TableDirection = 0 }
                $r.name = "$($rows.Count) rows, $wide columns"
            }
            'picture' {
                $place = RoomFor $d $after $where; $next = RoomFor $d $place ''; $end = Held $d ([int]$next.Start) ([int]$next.End)
                $b = $d.InlineShapes.AddPicture([string]$step.file, $false, $true, $d.Range($place.Start, $place.Start))
                $page = $d.PageSetup; $wide = [double]$page.PageWidth - [double]$page.LeftMargin - [double]$page.RightMargin
                $b.LockAspectRatio = -1
                if ($wide -gt 0 -and [double]$b.Width -gt $wide * 0.9) { $high = [double]$b.Height * $wide * 0.9 / [double]$b.Width; $b.Width = $wide * 0.9; $b.Height = $high }
                $r.name = 'picture'
            }
            'comment' { [void]$d.Comments.Add($piece, [string]$step.text) }
            'copy_to' {
                $src = if ($null -ne $piece) { $piece } else { $d.Content }
                $to = if ($step.to_doc -eq 'new') { $app.Documents.Add() } else { DocOf ([string]$step.to_doc) }
                if ([int]$to.ProtectionType -ne -1) { Fail "$($to.Name) is protected against changes" }
                if ([string]$to.FullName -eq [string]$d.FullName -and $null -eq $piece) { Fail 'copy_to needs to_doc: the other document' }
                CopyInto $src $to $after $where ([bool]$step.page -and $step.to_doc -ne 'new')
                $r.name = [string]$to.Name; if ($step.to_doc -eq 'new') { $r.made = $r.name }
            }
            'join' {
                $list = if ($step.docs) { @($step.docs | ForEach-Object { DocOf ([string]$_) }) } else { @($doc) + @((Others) | ForEach-Object { $_ }) }
                if ($list.Count -lt 2) { Fail 'join needs two documents or more that are open' }
                $to = $app.Documents.Add(); $n = 0
                foreach ($x in $list) { CopyInto $x.Content $to $null 'end' ([bool]($n -and $step.page -ne $false)); $n++ }
                $r.name = "$n documents ($(@($list | ForEach-Object { [string]$_.Name }) -join ', ')) in $($to.Name)"; $r.made = [string]$to.Name
            }
            'compare' {
                $other = DocOf ([string]$step.to_doc)
                if ([string]$other.FullName -eq [string]$d.FullName) { Fail 'compare needs to_doc: the second document' }
                $c = $app.CompareDocuments($d, $other, 2, 1); $list = New-Object System.Collections.ArrayList
                foreach ($v in $c.Revisions) {
                    if ($list.Count -ge 60) { break }
                    $kind = switch ([int]$v.Type) { 1 { 'new' } 2 { 'gone' } default { '' } }
                    $text = Tidy ([string]$v.Range.Text); if ($kind -and $text) { if ($text.Length -gt 200) { $text = $text.Substring(0, 200) + '...' }; [void]$list.Add("$($kind): $text") }
                }
                $r.count = [int]$c.Revisions.Count; $r.changed = @($list); $r.name = "$($r.count) differences, shown in $($c.Name)"; $r.made = [string]$c.Name
            }
            'open_doc' { $o = OpenDoc ([string]$step.name); $r.name = [string]$o.Name; $r.made = $r.name }
            'show' { [void]$d.Activate(); if ($null -ne $piece) { [void]$piece.Select() } }
            'side_by_side' {
                $list = if ($step.docs) { @($step.docs | ForEach-Object { DocOf ([string]$_) }) } else { @($doc) + @((Others) | ForEach-Object { $_ }) }
                $list = @($list | Select-Object -First 4); if ($list.Count -lt 2) { Fail 'only one document is open' }
                SideBySide @($list | ForEach-Object { [long]$_.Windows.Item(1).Hwnd }); $r.name = @($list | ForEach-Object { [string]$_.Name }) -join ' | '
            }
            'save' {
                if (-not [string]$d.Path) { Fail "$($d.Name) has no place on the disk yet: the user presses Ctrl+S and chooses one" }
                if ($d.ReadOnly) { Fail "$($d.Name) is open to be read only" }
                $d.Save(); $r.name = [string]$d.Name
            }
            'close_doc' {
                if (-not $d.Saved) { Fail "$($d.Name) has changes that are not saved: it is not closed. Save it first if the user wants that" }
                $r.name = [string]$d.Name; $d.Close(0)
            }
            default { Fail "unknown step $($step.do)" }
        }
        # The next text for the same place comes after this one, not before it.
        if ($null -ne $end -and $where -match '^(\d+|cursor)$') {
            $e2 = $end.Paragraphs.Item(1).Range
            for ($i = $k + 1; $i -lt $steps.Count; $i++) { if ([string]$steps[$i].at -eq $where -and [string]$steps[$i].doc -eq [string]$step.doc -and $steps[$i].do -ne 'copy_to') { $pieces["$i at"] = Held $d ([int]$e2.Start) ([int]$e2.End) } }
        }
    } catch {
        $r.ok = $false
        $e = $_.Exception; while ($null -ne $e.InnerException) { $e = $e.InnerException }
        $r.why = [string]$e.Message
        if (@(-2146777998, -2147418111, -2147417846) -contains $e.HResult) { $r.why = 'Word is busy: a window of Word is open. Close it, then ask again' }
    }
    [void]$results.Add($r)
    if (-not $r.ok) { break }
}
if ($record) { try { $app.UndoRecord.EndCustomRecord() } catch { } }
return ConvertTo-Json -InputObject @{ results = $results } -Depth 8 -Compress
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
