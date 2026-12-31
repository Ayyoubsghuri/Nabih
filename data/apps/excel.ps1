# Works in the workbook the user has open in Excel, through Excel itself (COM). Started by server/excelLive.ts, which checks every step
# and asks the user; the steps come as JSON (on its input, or in a file named by NABIH_STEPS_FILE), the answer is JSON. Saves or closes only by a step that server/excelLive.ts lets pass when the user asks for it.
# ASCII only: Windows PowerShell 5.1 reads this file in the code page of the computer.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
# Excel wants its own language for numbers and formulas: English, whatever the one of the computer.
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
$none = [Type]::Missing
function Fail([string]$message) { throw $message }

#region attach
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NabihExcel {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid, [MarshalAs(UnmanagedType.IDispatch)] out object o);
    // The Excel of this very window, also when several are open.
    public static object Of(IntPtr main) {
        IntPtr desk = FindWindowEx(main, IntPtr.Zero, "XLDESK", null), sheet = desk == IntPtr.Zero ? IntPtr.Zero : FindWindowEx(desk, IntPtr.Zero, "EXCEL7", null);
        if (sheet == IntPtr.Zero) return null;
        Guid iid = new Guid("00020400-0000-0000-C000-000000000046");
        object o;
        return AccessibleObjectFromWindow(sheet, 0xFFFFFFF0, ref iid, out o) == 0 ? o : null;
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
function SideBySide($all) { [NabihExcel]::Side([long[]]$all) }
function Attach([string]$window) {
    $w = [NabihExcel]::Of([IntPtr][int64]$window)
    if ($null -eq $w) { Fail 'Excel does not let this workbook be used. If a yellow bar says Protected View, click Enable Editing; else click in a cell, then ask again' }
    return $w
}
#endregion

function SheetIn($in, [string]$name) {
    foreach ($s in $in.Worksheets) { if (([string]$s.Name).Trim() -eq $name.Trim()) { return $s } }
    return $null
}
function SheetOf($step) {
    $in = if ($step.book) { BookOf ([string]$step.book) } else { $book }
    if (-not $step.sheet) { return $in.ActiveSheet }
    $s = SheetIn $in ([string]$step.sheet)
    if ($null -eq $s) { Fail "there is no sheet '$($step.sheet)' in $($in.Name)" }
    return $s
}
# The other workbooks that are open, the ones the user can see.
function Others {
    $all = New-Object System.Collections.ArrayList
    foreach ($b in $xl.Workbooks) {
        if ([string]$b.Name -eq [string]$book.Name) { continue }
        try { if (-not $b.Windows.Item(1).Visible) { continue } } catch { continue }
        [void]$all.Add($b)
    }
    return , $all
}
function BookOf([string]$name) {
    if ($name -eq [string]$book.Name) { return $book }
    $bare = $name -replace '\.xl\w+$', ''
    foreach ($b in (Others)) { if ([string]$b.Name -eq $name -or ([string]$b.Name -replace '\.xl\w+$', '') -eq $bare) { return $b } }
    Fail "the workbook '$name' is not open in this Excel: open it, then ask again"
}
# Where a table goes: the cell that is asked, else the top of an empty sheet, else under what the sheet holds. Nothing is written over by itself.
function PlaceIn($target, $step, $from) {
    if ($step.to) { return $target.Range([string]$step.to).Resize(1, 1) }
    $used = $target.UsedRange
    if ($xl.WorksheetFunction.CountA($used) -eq 0) { return $target.Range('A1') }
    return $target.Range("A$([int]$used.Row + [int]$used.Rows.Count + 1)")
}
function RangeOf($sheet, $step) {
    # The comma: else PowerShell takes the range apart and gives its cells one by one.
    if ($step.range) { return , $sheet.Range([string]$step.range) }
    return , $sheet.UsedRange
}
function Plain($v) {
    if ($null -eq $v) { return '' }
    if ($v -is [DateTime]) { if ($v.TimeOfDay.Ticks) { return $v.ToString('yyyy-MM-dd HH:mm') } return $v.ToString('yyyy-MM-dd') }
    if ($v -is [int] -and $v -le -2146826200) {
        switch ($v) { -2146826281 { return '#DIV/0!' } -2146826246 { return '#N/A' } -2146826259 { return '#NAME?' } -2146826265 { return '#REF!' } -2146826273 { return '#VALUE!' } -2146826252 { return '#NUM!' } default { return '#ERROR' } }
    }
    if ($v -is [string]) { if ($v.Length -gt 200) { return $v.Substring(0, 200) } return $v }
    if ($v -is [bool]) { return $v }
    return [double]$v
}
# The cells of a range as rows; one cell comes alone from Excel, more come as a table.
function Rows($got, [int]$rows, [int]$cols) {
    $all = New-Object System.Collections.ArrayList
    if ($got -isnot [Array]) { [void]$all.Add(@(, (Plain $got))); return , $all }
    $r0 = $got.GetLowerBound(0); $c0 = $got.GetLowerBound(1)
    for ($i = 0; $i -lt $rows; $i++) {
        $row = New-Object System.Collections.ArrayList
        for ($j = 0; $j -lt $cols; $j++) { [void]$row.Add((Plain $got.GetValue(($r0 + $i), ($c0 + $j)))) }
        [void]$all.Add($row)
    }
    return , $all
}
function Cells($range, [int]$mostRows, [int]$mostCols) {
    $rows = [Math]::Min([int]$range.Rows.Count, $mostRows); $cols = [Math]::Min([int]$range.Columns.Count, $mostCols)
    $part = $range.Resize($rows, $cols)
    return @{ row = [int]$range.Row; col = [int]$range.Column; rows = [int]$range.Rows.Count; cols = [int]$range.Columns.Count
        values = (Rows $part.Value(10) $rows $cols); formulas = (Rows $part.Formula $rows $cols) }
}
function Color([string]$hex) {
    $n = [Convert]::ToInt32($hex.TrimStart('#'), 16)
    return ((($n -band 0xFF) -shl 16) -bor ($n -band 0xFF00) -bor (($n -shr 16) -band 0xFF))
}
function SetFormula($range, $what) {
    # Formula2 does not add @ to the new functions; an older Excel only has Formula.
    try { $range.Formula2 = $what } catch { $first = $_; try { $range.Formula = $what } catch { throw $first } }
}
function ColumnIn($range, [string]$letter) {
    $c = [int]$range.Worksheet.Range("$($letter)1").Column - [int]$range.Column + 1
    if ($c -lt 1 -or $c -gt $range.Columns.Count) { Fail "column $letter is not in the range" }
    return $c
}

# The whole rows of the range where one column holds the value: coloured as by hand, so that they keep it when they are sorted.
function FillRows($to, $step, $value) {
    $top = [int]$to.Row; $used = $to.Worksheet.UsedRange
    $n = [Math]::Min([int]$to.Rows.Count, [int]$used.Row + [int]$used.Rows.Count - $top)
    if ($n -lt 1) { Fail 'the range is empty' }
    $all = Rows $to.Columns.Item((ColumnIn $to ([string]$step.column))).Resize($n, 1).Value2 $n 1
    $cells = New-Object System.Collections.ArrayList
    foreach ($row in $all) { [void]$cells.Add($row[0]) }
    $text = { param($v) ([string]$v).Replace([string][char]0xA0, ' ').Trim() }
    $number = $value -is [double]; $want = & $text $value; $seen = @{}
    if ($step.when -eq 'duplicate') { foreach ($v in $cells) { $k = & $text $v; if ($k) { $seen[$k] = 1 + [int]$seen[$k] } } }
    $hits = New-Object System.Collections.ArrayList
    foreach ($loose in $false, $true) {
        for ($i = 0; $i -lt $n; $i++) {
            $v = $cells[$i]; $k = & $text $v
            if (-not $k) { continue }
            $is = $false
            $same = if ($number -and $v -is [ValueType]) { [double]$v -eq $value } else { $k -eq $want }
            switch ([string]$step.when) {
                'greater' { $is = $number -and $v -is [ValueType] -and $v -isnot [bool] -and [double]$v -gt $value }
                'less' { $is = $number -and $v -is [ValueType] -and $v -isnot [bool] -and [double]$v -lt $value }
                'different' { $is = -not $same -and ($top + $i) -ne [int]$used.Row }
                'duplicate' { $is = $seen[$k] -gt 1 }
                default { $is = if ($loose) { -not $number -and $k.IndexOf($want, [StringComparison]::OrdinalIgnoreCase) -ge 0 } else { $same } }
            }
            if ($is) { [void]$hits.Add($i) }
        }
        # Nothing holds just that: the cells that have it inside a longer text.
        if ($hits.Count -or $step.when -ne 'equal') { break }
    }
    if (-not $hits.Count) { Fail "no row has that in column $($step.column): look at the cells again" }
    $c = Color $step.fill; $w = [int]$to.Columns.Count
    # Rows that follow each other are coloured in one go.
    for ($i = 0; $i -lt $hits.Count; $i++) {
        $from = $hits[$i]
        while ($i + 1 -lt $hits.Count -and $hits[$i + 1] -eq $hits[$i] + 1) { $i++ }
        $to.Rows.Item($from + 1).Resize($hits[$i] - $from + 1, $w).Interior.Color = $c
    }
    return $hits.Count
}

# ---- match: each name gets its value from another table.
# The same name written a little otherwise (accents and forms of Arabic letters, signs, spaces) is the same name.
function NameKey($v) {
    if ($null -eq $v) { return '' }
    if ($v -is [double] -or $v -is [int]) { return ([double]$v).ToString('R') }
    $t = ([string]$v).Normalize([Text.NormalizationForm]::FormKC).ToLowerInvariant()
    $t = $t -replace '[\u064B-\u0652\u0640]', '' -replace '[\u0623\u0625\u0622]', ([string][char]0x627) -replace '\u0649', ([string][char]0x64A) -replace '\u0629', ([string][char]0x647)
    return ($t -replace '[^\p{L}\p{N}]+', ' ').Trim()
}
# The cells of a range by their place, whole (nothing is cut), one cell alone too.
function Raw($range) {
    $got = $range.Value2; $n = [int]$range.Rows.Count; $w = [int]$range.Columns.Count
    $all = New-Object 'object[,]' ($n + 1), ($w + 1)
    if ($got -isnot [Array]) { $all[1, 1] = $got } else { for ($i = 1; $i -le $n; $i++) { for ($j = 1; $j -le $w; $j++) { $all[$i, $j] = $got.GetValue($i, $j) } } }
    return , $all
}
# A column said by its title or by its letter: its place in the range, and the row of the titles when the title was found.
function ColumnBy($cells, $range, [string]$said) {
    $n = [int]$range.Rows.Count; $w = [int]$range.Columns.Count; $want = NameKey $said
    if ($want) { foreach ($loose in $false, $true) { for ($i = 1; $i -le [Math]::Min(5, $n); $i++) { for ($j = 1; $j -le $w; $j++) {
        $k = NameKey $cells[$i, $j]
        if ($k -eq $want -or ($loose -and $want.Length -gt 2 -and $k.Length -lt 60 -and (" $k ").Contains(" $want "))) { return @($j, $i) }
    } } } }
    if ($said -match '^\$?([A-Za-z]{1,3})\$?\d*$') { $j = [int]$range.Worksheet.Range("$($Matches[1].ToUpper())1").Column - [int]$range.Column + 1; if ($j -ge 1 -and $j -le $w) { return @($j, 0) } }
    return @(0, 0)
}
function Titles($cells, $range) {
    $all = @(); $w = [int]$range.Columns.Count
    for ($i = 1; $i -le [Math]::Min(5, [int]$range.Rows.Count); $i++) { $all = @(); for ($j = 1; $j -le $w; $j++) { if ([string]$cells[$i, $j]) { $all += [string]$cells[$i, $j] } }; if ($all.Count -gt 1) { break } }
    return ($all | Select-Object -First 25) -join ', '
}
function MatchIn($sheet, $step, [bool]$dry) {
    $r = @{ count = 0 }
    $from = RangeOf $sheet $step; $cells = Raw $from; $n = [int]$from.Rows.Count
    $k = ColumnBy $cells $from ([string]$step.key); $v = ColumnBy $cells $from ([string]$step.column)
    if (-not $k[0]) { Fail "there is no column '$($step.key)' in sheet $($sheet.Name) of $($sheet.Parent.Name). Its titles: $(Titles $cells $from)" }
    if (-not $v[0]) { Fail "there is no column '$($step.column)' in sheet $($sheet.Name) of $($sheet.Parent.Name). Its titles: $(Titles $cells $from)" }
    $kc = $k[0]; $vc = $v[0]; $head = [Math]::Max($k[1], $v[1])
    if (-not $head) { for ($i = 1; $i -le [Math]::Min(5, $n); $i++) { if ([string]$cells[$i, $kc] -and [string]$cells[$i, $vc]) { $head = $i; break } } }
    if (-not $head) { Fail 'the first rows of these columns are empty' }
    $title = [string]$cells[$head, $vc]; if ($step.title) { $title = [string]$step.title }
    $keyTitle = NameKey $cells[$head, $kc]
    # name -> the row that has its value
    $has = @{}; $said = @{}; $twice = New-Object System.Collections.ArrayList
    for ($i = $head + 1; $i -le $n; $i++) {
        $name = NameKey $cells[$i, $kc]
        if (-not $name -or [string]$cells[$i, $vc] -eq '') { continue }
        if ($has.ContainsKey($name)) { if ([string]$cells[$has[$name], $vc] -ne [string]$cells[$i, $vc] -and -not $twice.Contains($said[$name])) { [void]$twice.Add($said[$name]) }; continue }
        $has[$name] = $i; $said[$name] = [string]$cells[$i, $kc]
    }
    if (-not $has.Count) { Fail "column '$title' holds no value beside a name" }
    $in = if ($step.to_book) { BookOf ([string]$step.to_book) } else { $book }
    $targets = New-Object System.Collections.ArrayList
    if ($step.to_sheet) { $t = SheetIn $in ([string]$step.to_sheet); if ($null -eq $t) { Fail "there is no sheet '$($step.to_sheet)' in $($in.Name)" }; [void]$targets.Add($t) }
    else { foreach ($t in $in.Worksheets) { if ([int]$t.Visible -eq -1 -and -not ([string]$in.Name -eq [string]$sheet.Parent.Name -and [string]$t.Name -eq [string]$sheet.Name)) { [void]$targets.Add($t) } } }
    if (-not $targets.Count) { Fail 'match needs to_book or to_sheet: where the names are that get the values' }
    $plan = New-Object System.Collections.ArrayList; $missing = New-Object System.Collections.ArrayList; $seen = New-Object System.Collections.ArrayList; $used = @{}; $closed = New-Object System.Collections.ArrayList
    foreach ($t in $targets) {
        $to = $t.UsedRange; $c = Raw $to; $h = [int]$to.Rows.Count; $w = [int]$to.Columns.Count
        # Its column of names: the one that is said, or the one with the same title, or the one that holds most of the names.
        $kt = 0; $top = 0
        foreach ($s in @([string]$step.to_key, $keyTitle)) { if ($s -and -not $kt) { $x = ColumnBy $c $to $s; if ($x[0]) { $kt = $x[0]; $top = $x[1] } } }
        $best = 0; $most = 0; $mine = 0
        for ($j = 1; $j -le $w; $j++) { $hits = 0; for ($i = 1; $i -le $h; $i++) { if ($has.ContainsKey((NameKey $c[$i, $j]))) { $hits++ } }; if ($j -eq $kt) { $mine = $hits }; if ($hits -gt $most) { $most = $hits; $best = $j } }
        if (-not $mine -and $most) { $kt = $best; $top = 0 }
        # No such column: a sheet for each name, the name of the sheet says it (cut at 31 letters by Excel).
        $byName = ''
        if (-not $most) {
            $name = NameKey $t.Name
            if ($has.ContainsKey($name)) { $byName = $name } else { foreach ($x in $has.Keys) { if (([string]$t.Name).Length -ge 28 -and $x.StartsWith($name)) { $byName = $x; break } } }
            if (-not $byName) { if ($seen.Count -lt 60) { [void]$seen.Add([string]$t.Name) }; continue }
        }
        if ($t.ProtectContents) { [void]$closed.Add([string]$t.Name); continue }
        if (-not $top) { for ($i = 1; $i -le [Math]::Min(5, $h); $i++) { $full = 0; for ($j = 1; $j -le $w; $j++) { if ([string]$c[$i, $j]) { $full++ } }; if ($full -ge [Math]::Min(2, $w)) { $top = $i; break } } }
        if ($top -and $kt -and -not $byName -and $has.ContainsKey((NameKey $c[$top, $kt]))) { $top = 0 }
        # Where the values go: the column that has this title already, else the first free one after the table.
        $place = 0; $end = 0
        for ($j = 1; $j -le $w; $j++) { if ($top -and (NameKey $c[$top, $j]) -eq (NameKey $title)) { $place = $j }; for ($i = 1; $i -le $h; $i++) { if ([string]$c[$i, $j]) { $end = $j; break } } }
        $new = -not $place; if ($new) { $place = $end + 1 }
        $rows = @{}
        for ($i = $top + 1; $i -le [Math]::Max($h, $top + 1); $i++) {
            if ($byName) { $any = $h -le $top -or $end -eq 0; if (-not $any) { for ($j = 1; $j -le $w; $j++) { if ([string]$c[$i, $j]) { $any = $true; break } } }; if ($any) { $rows[$i] = $has[$byName]; $used[$byName] = 1 }; continue }
            $name = NameKey $c[$i, $kt]
            if (-not $name) { continue }
            if ($has.ContainsKey($name)) { $rows[$i] = $has[$name]; $used[$name] = 1; if (-not $new -and [string]$c[$i, $place] -and [string]$c[$i, $place] -ne [string]$cells[$has[$name], $vc]) { $r.count++ } }
            elseif ($missing.Count -lt 60) { [void]$missing.Add(([string]$c[$i, $kt])) }
        }
        if ($byName -and -not $new) { foreach ($i in $rows.Keys) { if ($i -le $h -and [string]$c[$i, $place] -and [string]$c[$i, $place] -ne [string]$cells[$rows[$i], $vc]) { $r.count++ } } }
        if ($rows.Count) { [void]$plan.Add(@{ sheet = $t; row = [int]$to.Row; col = [int]$to.Column + $place - 1; top = $top; rows = $rows; new = $new; beside = ($place -gt 1); h = [Math]::Max($h, $top + 1) }) }
    }
    if ($dry) { return $r }
    if ($closed.Count) { Fail "these sheets are protected, nothing was written: $(@($closed | Select-Object -First 5) -join ', ')" }
    if (-not $plan.Count) { Fail "none of the names of column '$($cells[$head, $kc])' was found there. The names are like: $(@($said.Values | Select-Object -First 5) -join ', '). There: $(@(@($missing) + @($seen) | Select-Object -First 8) -join ', '). Choose another key column" }
    $r.count = 0; $first = $null; $xl.ScreenUpdating = $false
    try {
        foreach ($p in $plan) {
            $t = $p.sheet; $list = @($p.rows.Keys | Sort-Object)
            $at = { param($i, $left) $t.Range('A1').Offset($p.row + $i - 2, $p.col - 1 - $left) }
            if ($p.new) {
                # The look of the column beside it, then the numbers as they are written where they come from.
                if ($p.beside) { [void](& $at 1 1).Resize($p.h, 1).Copy(); [void](& $at 1 0).Resize($p.h, 1).PasteSpecial(-4122) }
                (& $at 1 0).ColumnWidth = $from.Columns.Item($vc).ColumnWidth
                if ($p.top) { SetFormula (& $at $p.top 0) $title }
            }
            # A new column goes in at once; in one that is there, only the cells of the names are touched.
            $count = $list[-1] - $list[0] + 1; $table = New-Object 'object[,]' $count, 1
            if ($p.new) { $look = $from.Columns.Item($vc).Rows.Item($p.rows[$list[0]]).NumberFormat; if ($look) { (& $at $list[0] 0).Resize($count, 1).NumberFormat = $look } }
            foreach ($i in $list) {
                $x = $cells[$p.rows[$i], $vc]
                # A text stays a text: 0612, =x
                if ($x -is [int]) { $x = Plain $x } elseif ($x -is [string] -and $x -match '^[\d=+\-@.]') { $x = "'$x" }
                if ($p.new) { $table[($i - $list[0]), 0] = $x } else { SetFormula (& $at $i 0) $x }
                $r.count++
            }
            if ($p.new) { if ($count -eq 1) { SetFormula (& $at $list[0] 0) $table[0, 0] } else { SetFormula (& $at $list[0] 0).Resize($count, 1) $table } }
            if ($null -eq $first) { $first = $p; $r.range = "$($t.Name)!$([string](& $at $list[0] 0).Address($false, $false))"; $r.cells = Cells (& $at ([Math]::Max(1, $p.top)) 0).Resize([Math]::Min(5, $p.h), 1) 5 1 }
        }
    } finally { try { $xl.CutCopyMode = 0 } catch { }; $xl.ScreenUpdating = $true }
    $r.name = "'$title' written for $($r.count) rows in $($plan.Count) sheet(s) of $($in.Name)"
    $r.missing = @(@($missing) + @($seen) | Select-Object -First 30)
    $r.twice = @($twice | Select-Object -First 20)
    return $r
}

# The table of a sheet: its cells, and the row of its titles (the first one with two cells or more).
function TableOf($sheet) {
    $to = $sheet.UsedRange; $c = Raw $to; $h = [int]$to.Rows.Count; $w = [int]$to.Columns.Count; $top = 0
    for ($i = 1; $i -le [Math]::Min(6, $h) -and -not $top; $i++) { $full = 0; for ($j = 1; $j -le $w; $j++) { if ([string]$c[$i, $j]) { $full++ } }; if ($full -ge [Math]::Min(2, $w) -and $full -gt 0) { $top = $i } }
    return @{ sheet = $sheet; range = $to; cells = $c; h = $h; w = $w; top = $top }
}
function AsText($x) { if ($x -is [int]) { return Plain $x } if ($x -is [string] -and $x -match '^[\d=+\-@.]') { return "'$x" } return $x }
# Several tables under each other in one sheet: the columns with the same title come together.
function GatherIn($step) {
    $in = if ($step.to_book -eq 'new') { $null } elseif ($step.to_book) { BookOf ([string]$step.to_book) } else { $book }
    $name = if ($step.to_sheet) { [string]$step.to_sheet } else { 'All' }
    $from = New-Object System.Collections.ArrayList
    $wanted = @($step.books | Where-Object { $_ }); $books = New-Object System.Collections.ArrayList
    if ($wanted.Count) { foreach ($b in $wanted) { [void]$books.Add((BookOf ([string]$b))) } } else { [void]$books.Add($book); foreach ($b in (Others)) { [void]$books.Add($b) } }
    foreach ($b in $books) {
        $all = if ($step.every -or $books.Count -eq 1) { @($b.Worksheets | ForEach-Object { $_ }) } elseif ($step.sheet) { @(SheetIn $b ([string]$step.sheet)) } else { @($b.ActiveSheet) }
        foreach ($s in $all) {
            if ($null -eq $s) { Fail "there is no sheet '$($step.sheet)' in $($b.Name)" }
            if ([int]$s.Visible -ne -1 -or ($null -ne $in -and [string]$b.Name -eq [string]$in.Name -and ([string]$s.Name).Trim() -eq $name)) { continue }
            $t = TableOf $s
            if ($t.top -and $t.h -gt $t.top) { [void]$from.Add($t) }
        }
    }
    if ($from.Count -lt 2) { Fail 'gather needs two tables or more: other open workbooks, or every = true for all the sheets' }
    $titles = New-Object System.Collections.ArrayList; $place = @{}; $total = 0
    foreach ($t in $from) {
        $t.map = @{}; $mine = @{}
        for ($j = 1; $j -le $t.w; $j++) {
            $title = [string]$t.cells[$t.top, $j]; $k = NameKey $title
            if (-not $k) { $any = $false; for ($i = $t.top + 1; $i -le $t.h -and -not $any; $i++) { if ([string]$t.cells[$i, $j]) { $any = $true } }; if (-not $any) { continue }; $k = "column $j"; $title = "Column $j" }
            # Two columns with one title in the same table stay two.
            $n = 2; $base = $k; while ($mine.ContainsKey($k)) { $k = "$base ($n)"; $n++ }
            $mine[$k] = 1
            if (-not $place.ContainsKey($k)) { [void]$titles.Add(@{ text = $title; t = $t; col = $j }); $place[$k] = $titles.Count }
            $t.map[$j] = $place[$k]
        }
        $total += $t.h - $t.top
    }
    $extra = [int][bool]$step.source; $w = $titles.Count + $extra
    if (($total + 1) * $w -gt 400000) { Fail 'too many cells to put together in one go' }
    $table = New-Object 'object[,]' ($total + 1), $w
    if ($extra) { $table[0, 0] = if ($step.title) { [string]$step.title } else { 'Source' } }
    for ($j = 0; $j -lt $titles.Count; $j++) { $table[0, ($j + $extra)] = AsText $titles[$j].text }
    $at = 0; $told = @()
    foreach ($t in $from) {
        $first = $at; $label = if ($books.Count -gt 1) { ([string]$t.sheet.Parent.Name) -replace '\.xl\w+$', '' } else { [string]$t.sheet.Name }
        if ($books.Count -gt 1 -and $step.every) { $label = "$label - $($t.sheet.Name)" }
        for ($i = $t.top + 1; $i -le $t.h; $i++) {
            $any = $false; foreach ($j in $t.map.Keys) { if ([string]$t.cells[$i, $j]) { $any = $true; break } }
            if (-not $any) { continue }
            $at++; if ($extra) { $table[$at, 0] = AsText $label }
            foreach ($j in $t.map.Keys) { $table[$at, ($t.map[$j] - 1 + $extra)] = AsText $t.cells[$i, $j] }
        }
        $told += "$label ($($at - $first))"
    }
    $new = $null
    if ($null -eq $in) { $in = $xl.Workbooks.Add(); $target = $in.Worksheets.Item(1); $target.Name = $name }
    else {
        $target = SheetIn $in $name
        if ($null -eq $target) { $target = $new = $in.Worksheets.Add($none, $in.Worksheets.Item($in.Worksheets.Count)); $target.Name = $name }
        elseif ([int]$xl.WorksheetFunction.CountA($target.UsedRange) -gt 0) { Fail "the sheet '$name' of $($in.Name) holds something already: give another to_sheet" }
    }
    $xl.ScreenUpdating = $false
    try {
        $target.DisplayRightToLeft = [bool]$from[0].sheet.DisplayRightToLeft
        for ($j = 0; $j -lt $titles.Count; $j++) {
            $o = $titles[$j]; $src = $o.t.range.Columns.Item($o.col); $col = $target.Range('A1').Offset(0, $j + $extra)
            [void]$src.Rows.Item($o.t.top).Copy(); [void]$col.PasteSpecial(-4122)
            if ($at) { $look = $src.Rows.Item($o.t.top + 1).NumberFormat; if ($look) { $col.Offset(1, 0).Resize($at, 1).NumberFormat = $look } }
            $col.ColumnWidth = $src.ColumnWidth
        }
        SetFormula $target.Range('A1').Resize($total + 1, $w) $table
        if ($extra) { [void]$target.Range('B1').Copy(); [void]$target.Range('A1').PasteSpecial(-4122); [void]$target.Range('A1').Resize($at + 1, 1).Columns.AutoFit() }
    } catch { $why = $_; if ($null -ne $new) { $xl.DisplayAlerts = $false; try { [void]$new.Delete() } catch { } finally { $xl.DisplayAlerts = $true } }; throw $why }
    finally { try { $xl.CutCopyMode = 0 } catch { }; $xl.ScreenUpdating = $true; try { [void]$book.Activate() } catch { } }
    return @{ count = $at; name = "$at rows of $($from.Count) tables in $($in.Name), sheet $($name): $(@($told | Select-Object -First 40) -join ', ')"; range = [string]$target.Range('A1').Resize($at + 1, $w).Address($false, $false); cells = (Cells $target.Range('A1').Resize([Math]::Min(4, $at + 1), $w) 4 16) }
}
# Two tables, name by name: what is only in one, and the cells that differ. Coloured in the second one when a colour is given.
function CompareIn($sheet, $step) {
    $a = TableOf $sheet
    $in = if ($step.to_book) { BookOf ([string]$step.to_book) } else { $book }
    $other = if ($step.to_sheet) { SheetIn $in ([string]$step.to_sheet) } else { $in.ActiveSheet }
    if ($null -eq $other) { Fail "there is no sheet '$($step.to_sheet)' in $($in.Name)" }
    if ([string]$in.Name -eq [string]$sheet.Parent.Name -and [string]$other.Name -eq [string]$sheet.Name) { Fail 'compare needs two tables: give to_book or to_sheet for the second one' }
    $b = TableOf $other
    if (-not $a.top -or -not $b.top) { Fail 'one of the two sheets holds no table' }
    $ka = 0; $kb = 0
    if ($step.key) { $ka = (ColumnBy $a.cells $a.range ([string]$step.key))[0]; $kb = (ColumnBy $b.cells $b.range ([string]$(if ($step.to_key) { $step.to_key } else { $step.key })))[0] }
    $both = @(); for ($i = 1; $i -le $a.w; $i++) { $k = NameKey $a.cells[$a.top, $i]; if ($k) { for ($j = 1; $j -le $b.w; $j++) { if ((NameKey $b.cells[$b.top, $j]) -eq $k) { $both += , @($i, $j); break } } } }
    $rowsOf = { param($t, $c) $m = @{}; for ($i = $t.top + 1; $i -le $t.h; $i++) { $k = NameKey $t.cells[$i, $c]; if ($k -and -not $m.ContainsKey($k)) { $m[$k] = $i } }; return $m }
    if (-not $ka -or -not $kb) {
        # Not said: the column with this title in both that tells the most rows apart and is found in both.
        $most = 0
        foreach ($p in $both) { $x = & $rowsOf $a $p[0]; $y = & $rowsOf $b $p[1]; $n = 0; foreach ($k in $x.Keys) { if ($y.ContainsKey($k)) { $n++ } }; if ($n -gt $most) { $most = $n; $ka = $p[0]; $kb = $p[1] } }
    }
    if (-not $ka -or -not $kb) { Fail "no column of names is the same in both. Titles there: $(Titles $a.cells $a.range). And: $(Titles $b.cells $b.range)" }
    $x = & $rowsOf $a $ka; $y = & $rowsOf $b $kb
    $changed = New-Object System.Collections.ArrayList; $n = 0; $onlyA = @(); $onlyB = @()
    $xl.ScreenUpdating = $false
    try {
        for ($i = $a.top + 1; $i -le $a.h; $i++) {
            $k = NameKey $a.cells[$i, $ka]
            if (-not $k -or $x[$k] -ne $i) { continue }
            if (-not $y.ContainsKey($k)) { $onlyA += [string]$a.cells[$i, $ka]; continue }
            foreach ($p in $both) {
                if ($p[0] -eq $ka) { continue }
                $u = $a.cells[$i, $p[0]]; $v = $b.cells[$y[$k], $p[1]]
                $same = if ($u -is [double] -and $v -is [double]) { [Math]::Abs($u - $v) -le 1e-9 * [Math]::Max(1, [Math]::Abs($u)) } else { ([string]$u).Trim() -eq ([string]$v).Trim() }
                if ($same) { continue }
                $n++
                if ($changed.Count -lt 60) { $line = "$([string]$a.cells[$i, $ka]) / $([string]$a.cells[$a.top, $p[0]]): $(Plain $u) -> $(Plain $v)"; [void]$changed.Add($line) }
                if ($step.fill) { $other.Range('A1').Offset([int]$b.range.Row + $y[$k] - 2, [int]$b.range.Column + $p[1] - 2).Interior.Color = (Color $step.fill) }
            }
        }
        for ($i = $b.top + 1; $i -le $b.h; $i++) {
            $k = NameKey $b.cells[$i, $kb]
            if (-not $k -or $y[$k] -ne $i -or $x.ContainsKey($k)) { continue }
            $onlyB += [string]$b.cells[$i, $kb]
            if ($step.fill) { $b.range.Rows.Item($i).Interior.Color = (Color $step.fill) }
        }
    } finally { $xl.ScreenUpdating = $true }
    return @{ count = $n; name = "$n cells differ; $($onlyA.Count) only in $($sheet.Parent.Name) $($sheet.Name); $($onlyB.Count) only in $($in.Name) $($other.Name)"; changed = @($changed); first = @($onlyA | Select-Object -First 60); second = @($onlyB | Select-Object -First 60) }
}
# A workbook by its name: beside the ones that are open, or among the last ones used. Its macros do not run.
function OpenBook([string]$name) {
    $bare = [IO.Path]::GetFileName($name) -replace '\.(xl\w+|csv)$', ''
    foreach ($b in $xl.Workbooks) { if (([string]$b.Name -replace '\.\w+$', '') -eq $bare) { return $b } }
    $files = New-Object System.Collections.ArrayList
    try { foreach ($f in $xl.RecentFiles) { [void]$files.Add([string]$f.Path) } } catch { }
    foreach ($b in $xl.Workbooks) { if ([string]$b.Path -and (Test-Path -LiteralPath ([string]$b.Path))) { foreach ($f in [IO.Directory]::GetFiles([string]$b.Path)) { [void]$files.Add($f) } } }
    $hits = @($files | Where-Object { $_ -match '\.(xl\w+|csv)$' -and [IO.Path]::GetFileName($_) -notlike '~$*' -and [IO.Path]::GetFileNameWithoutExtension($_) -eq $bare } | Select-Object -Unique)
    if (-not $hits.Count) { $hits = @($files | Where-Object { $_ -match '\.(xl\w+|csv)$' -and [IO.Path]::GetFileName($_) -notlike '~$*' -and [IO.Path]::GetFileName($_).IndexOf($bare, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -Unique) }
    if (-not $hits.Count) { Fail "no workbook '$name' beside the open ones or among the last ones used: ask the user to open it" }
    if ($hits.Count -gt 1) { Fail "several files have that name: $(@($hits | Select-Object -First 6 | ForEach-Object { [IO.Path]::GetFileName($_) }) -join ', '). Give the whole name" }
    $was = $xl.AutomationSecurity; $xl.AutomationSecurity = 3
    try { return $xl.Workbooks.Open($hits[0], 0) } finally { $xl.AutomationSecurity = $was }
}

# One request: its own scope, so that nothing of Excel is held once it is answered (else Excel would stay in memory after the user closes it).
function Work($ask) {
$results = New-Object System.Collections.ArrayList
$window = $null; $xl = $null; $book = $null
foreach ($step in @($ask.steps)) {
    $r = @{ do = $step.do; ok = $true }
    try {
        if ($null -eq $book) {
            $window = Attach ([string]$ask.window)
            $xl = $window.Application
            $book = $window.Parent
            if ($ask.book -and [string]$book.Name -ne [string]$ask.book) { Fail 'another workbook is open now' }
        }
        if ($step.do -ne 'look') { $sheet = SheetOf $step }
        switch ([string]$step.do) {
            'look' {
                $r.book = [string]$book.Name
                $r.readonly = [bool]$book.ReadOnly
                $r.active = [string]$book.ActiveSheet.Name
                $r.sheets = New-Object System.Collections.ArrayList
                foreach ($s in $book.Worksheets) {
                    $names = @()
                    foreach ($t in $s.ListObjects) { $names += ('{0} {1}' -f $t.Name, $t.Range.Address($false, $false)) }
                    [void]$r.sheets.Add(@{ name = [string]$s.Name; used = [string]$s.UsedRange.Address($false, $false); locked = [bool]$s.ProtectContents; hidden = ([int]$s.Visible -ne -1); tables = @($names) })
                }
                try { $r.selection = [string]$xl.Selection.Address($false, $false) } catch { $r.selection = '' }
                $r.left = $(try { [double]$book.Windows.Item(1).Left } catch { 0 })
                $r.books = New-Object System.Collections.ArrayList
                foreach ($b in (Others)) {
                    $in = @()
                    foreach ($s in $b.Worksheets) { $in += @{ name = [string]$s.Name; used = [string]$s.UsedRange.Address($false, $false) } }
                    $one = @{ name = [string]$b.Name; sheets = @($in); active = [string]$b.ActiveSheet.Name; left = $(try { [double]$b.Windows.Item(1).Left } catch { 0 }) }
                    # Its first rows: a request about two workbooks cannot be understood from their names.
                    if ($r.books.Count -lt 4) { try { $one.cells = Cells $b.ActiveSheet.UsedRange 5 ([int]$step.cols) } catch { } }
                    [void]$r.books.Add($one)
                }
                $r.cells = Cells $book.ActiveSheet.UsedRange ([int]$step.rows) ([int]$step.cols)
            }
            'read' { $r.cells = Cells (RangeOf $sheet $step) ([int]$step.rows) ([int]$step.cols) }
            'count' { $r.count = [int]$xl.WorksheetFunction.CountA((RangeOf $sheet $step)) }
            'copy' { $(if ($step.of) { BookOf ([string]$step.of) } else { $book }).SaveCopyAs([string]$step.file) }
            # What is already in the cells a copy would take: nothing is changed here.
            'room' {
                $r.count = 0
                if ($step.to -and $step.to_book -ne 'new') {
                    $target = SheetIn $(if ($step.to_book) { BookOf ([string]$step.to_book) } else { $book }) ([string]$step.to_sheet)
                    if ($null -ne $target) {
                        $from = RangeOf $sheet $step
                        $r.count = [int]$xl.WorksheetFunction.CountA((PlaceIn $target $step $from).Resize([int]$from.Rows.Count, [int]$from.Columns.Count))
                    }
                }
            }
            'copy_to' {
                $home1 = $sheet.Parent
                $in = if ($step.to_book -eq 'new') { $xl.Workbooks.Add() } elseif ($step.to_book) { BookOf ([string]$step.to_book) } else { $book }
                $away = [string]$in.Name -ne [string]$home1.Name
                $from = RangeOf $sheet $step
                # Whole columns: only as far as they are used.
                $last = [int]$sheet.UsedRange.Row + [int]$sheet.UsedRange.Rows.Count - 1
                if ([int]$from.Row + [int]$from.Rows.Count - 1 -gt $last) { $from = $from.Resize([Math]::Max(1, $last - [int]$from.Row + 1), [int]$from.Columns.Count) }
                $full = [int]$xl.WorksheetFunction.CountA($from)
                if ($full -eq 0) { Fail 'the cells to copy are empty' }
                $name = if ($step.to_sheet) { [string]$step.to_sheet } else { [string]$sheet.Name }
                $target = if ($step.to_book -eq 'new') { $in.Worksheets.Item(1) } else { SheetIn $in $name }
                $new = $null
                if ($null -eq $target) { $target = $new = $in.Worksheets.Add($none, $in.Worksheets.Item($in.Worksheets.Count)) }
                try {
                    if ($null -ne $new -or $step.to_book -eq 'new') { $target.Name = $name; $target.DisplayRightToLeft = [bool]$sheet.DisplayRightToLeft }
                    if (-not $away -and [string]$target.Name -eq [string]$sheet.Name -and -not $step.to) { Fail 'copy_to needs to_sheet: the name of the other sheet' }
                    $place = PlaceIn $target $step $from
                    $h = [int]$from.Rows.Count; $w = [int]$from.Columns.Count
                    [void]$from.Copy($place)
                    $there = $place.Resize($h, $w)
                    # A formula that looks elsewhere (another sheet, the other workbook) would be broken or tied to it: its result is kept.
                    if ($from.HasFormula -ne $false) {
                        $loose = $away -or $step.results -eq $true -or ($h * $w) -gt 20000
                        if (-not $loose) {
                            $a = Rows $from.Value2 $h $w; $b = Rows $there.Value2 $h $w
                            for ($i = 0; $i -lt $h -and -not $loose; $i++) { for ($j = 0; $j -lt $w; $j++) { if ([string]$a[$i][$j] -ne [string]$b[$i][$j]) { $loose = $true; break } } }
                        }
                        if ($loose) { [void]$from.Copy(); [void]$place.PasteSpecial(-4163) }
                    }
                    if (-not $sheet.FilterMode -and [int]$xl.WorksheetFunction.CountA($there) -lt $full) { Fail 'some cells did not arrive' }
                    if ($null -ne $new -or $step.to_book -eq 'new' -or [int]$place.Row -eq 1) { for ($j = 1; $j -le $w; $j++) { $target.Columns.Item([int]$place.Column + $j - 1).ColumnWidth = $from.Columns.Item($j).ColumnWidth } }
                } catch {
                    $why = $_
                    if ($null -ne $new) { $xl.DisplayAlerts = $false; try { [void]$new.Delete() } catch { } finally { $xl.DisplayAlerts = $true } }
                    throw $why
                } finally { try { $xl.CutCopyMode = 0 } catch { }; try { [void]$book.Activate() } catch { } }
                $r.name = "$($in.Name), sheet $($target.Name)"
                $r.range = [string]$there.Address($false, $false)
                $r.cells = Cells $there 4 12
            }
            { $_ -eq 'match' -or $_ -eq 'match_room' } {
                $m = MatchIn $sheet $step ($step.do -eq 'match_room')
                foreach ($k in @($m.Keys)) { $r[$k] = $m[$k] }
            }
            'compute' {
                $v = $sheet.Evaluate([string]$step.formula)
                if ($v -is [Array]) { $x = @(); foreach ($i in $v) { if ($x.Count -lt 60) { $x += (Plain $i) } }; $r.value = $x }
                else {
                    try { if ($null -ne $v -and $v -isnot [ValueType] -and $v -isnot [string]) { $v = $v.Value2 } } catch { }
                    if ($v -is [Array]) { $x = @(); foreach ($i in $v) { if ($x.Count -lt 60) { $x += (Plain $i) } }; $r.value = $x } else { $r.value = Plain $v }
                }
            }
            'write' {
                $rows = @($step.values); $wide = 0
                foreach ($line in $rows) { $wide = [Math]::Max($wide, @($line).Count) }
                $table = New-Object 'object[,]' $rows.Count, $wide
                for ($i = 0; $i -lt $rows.Count; $i++) { $line = @($rows[$i]); for ($j = 0; $j -lt $line.Count; $j++) { $table[$i, $j] = $line[$j] } }
                $to = (RangeOf $sheet $step).Resize(1, 1).Resize($rows.Count, $wide)
                if ($rows.Count -eq 1 -and $wide -eq 1) { SetFormula $to $table[0, 0] } else { SetFormula $to $table }
                $r.range = [string]$to.Address($false, $false)
                $r.cells = Cells $to 6 12
            }
            'formula' {
                $to = RangeOf $sheet $step
                SetFormula $to ([string]$step.formula)
                $r.range = [string]$to.Address($false, $false)
                $r.cells = Cells $to 6 12
            }
            'format' {
                $to = RangeOf $sheet $step
                if ($null -ne $step.bold) { $to.Font.Bold = [bool]$step.bold }
                if ($null -ne $step.italic) { $to.Font.Italic = [bool]$step.italic }
                if ($step.size) { $to.Font.Size = [double]$step.size }
                if ($step.color) { $to.Font.Color = (Color $step.color) }
                if ($step.fill) { $to.Interior.Color = (Color $step.fill) }
                if ($step.number) { $to.NumberFormat = [string]$step.number }
                if ($step.align) { $to.HorizontalAlignment = @{ left = -4131; center = -4108; right = -4152 }[[string]$step.align] }
                if ($null -ne $step.wrap) { $to.WrapText = [bool]$step.wrap }
                if ($null -ne $step.border) { 
                    if (-not $step.border) { $to.Borders.LineStyle = -4142 }
                    else {
                        # Black (or the colour asked) and thin: a table with pale lines would look the same as before.
                        $to.Borders.LineStyle = 1; $to.Borders.Weight = 2
                        $to.Borders.Color = $(if ($step.line) { Color $step.line } else { 0 })
                        if ([string]$to.Borders.LineStyle -eq '-4142') { throw 'Excel did not put the borders' }
                    }
                }
                if ($step.width) { $to.ColumnWidth = [double]$step.width }
                if ($step.fit) { [void]$to.Columns.AutoFit() }
            }
            'highlight' {
                $to = RangeOf $sheet $step
                # A number as a number: written as text it would be read in the language of the computer (3,5).
                $value = [string]$step.value; $n = 0.0
                if ([double]::TryParse($value, 'Float', [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { $value = $n }
                if ($step.column) { $r.count = [int](FillRows $to $step $value); $r.range = [string]$to.Address($false, $false) }
                elseif ($step.when -eq 'duplicate') { $rule = $to.FormatConditions.AddUniqueValues(); $rule.DupeUnique = 1 }
                else { $rule = $to.FormatConditions.Add(1, @{ greater = 5; less = 6; equal = 3; different = 4 }[[string]$step.when], $value) }
                if (-not $step.column) { $rule.Interior.Color = (Color $step.fill) }
            }
            'sort' {
                $to = RangeOf $sheet $step
                $by = $to.Columns.Item((ColumnIn $to ([string]$step.column)))
                $order = 1; if ($step.down) { $order = 2 }
                $head = 1; if ($step.header -eq $false) { $head = 2 }
                [void]$to.Sort($by, $order, $none, $none, $none, $none, $none, $head)
            }
            'filter' {
                $to = RangeOf $sheet $step
                if (-not $step.column) { if ($sheet.AutoFilterMode) { $sheet.AutoFilterMode = $false } }
                else { [void]$to.AutoFilter((ColumnIn $to ([string]$step.column)), [string]$step.value) }
            }
            'table' { $t = $sheet.ListObjects.Add(1, (RangeOf $sheet $step), $none, 1); $r.name = [string]$t.Name }
            'chart' {
                $from = RangeOf $sheet $step
                $kind = @{ column = 51; bar = 57; line = 4; pie = 5; area = 1; scatter = -4169 }[[string]$step.kind]
                if ($null -eq $kind) { $kind = 51 }
                $used = $sheet.UsedRange
                $left = [double]$used.Left + [double]$used.Width + 20
                $shape = $sheet.Shapes.AddChart2(-1, $kind, $left, [double]$from.Top, 480, 288)
                $shape.Chart.SetSourceData($from)
                if ($step.title) { $shape.Chart.HasTitle = $true; $shape.Chart.ChartTitle.Text = [string]$step.title }
                $r.name = [string]$shape.Name
            }
            'replace' { [void](RangeOf $sheet $step).Replace([string]$step.find, [string]$step.value, 2, 1, $false) }
            'clear' { [void](RangeOf $sheet $step).ClearContents() }
            'insert' { $to = RangeOf $sheet $step; if ($step.columns) { [void]$to.EntireColumn.Insert() } else { [void]$to.EntireRow.Insert() } }
            'delete' { $to = RangeOf $sheet $step; if ($step.columns) { [void]$to.EntireColumn.Delete() } else { [void]$to.EntireRow.Delete() } }
            'gather' { $m = GatherIn $step; foreach ($k in @($m.Keys)) { $r[$k] = $m[$k] } }
            'compare' { $m = CompareIn $sheet $step; foreach ($k in @($m.Keys)) { $r[$k] = $m[$k] } }
            'open_book' { $b = OpenBook ([string]$step.name); $r.name = [string]$b.Name; $r.cells = Cells $b.ActiveSheet.UsedRange 5 16; try { [void]$book.Activate() } catch { } }
            'side_by_side' {
                $all = @(); $names = @($step.books | Where-Object { $_ })
                $list = if ($names.Count) { @($names | ForEach-Object { BookOf ([string]$_) }) } else { @($book) + @((Others) | ForEach-Object { $_ }) }
                foreach ($b in @($list | Select-Object -First 4)) { $all += [long]$b.Windows.Item(1).Hwnd }
                if ($all.Count -lt 2) { Fail 'only one workbook is open' }
                SideBySide $all
                $r.name = @($list | Select-Object -First 4 | ForEach-Object { [string]$_.Name }) -join ' | '
            }
            'save' {
                $b = $sheet.Parent
                if (-not [string]$b.Path) { Fail "$($b.Name) has no place on the disk yet: the user presses Ctrl+S and chooses one" }
                if ($b.ReadOnly) { Fail "$($b.Name) is open to be read only" }
                $b.Save(); $r.name = [string]$b.Name
            }
            'close_book' {
                $b = $sheet.Parent
                if (-not $b.Saved) { Fail "$($b.Name) has changes that are not saved: it is not closed. Save it first if the user wants that" }
                $r.name = [string]$b.Name; [void]$b.Close($false)
            }
            'add_sheet' {
                $home2 = $sheet.Parent
                $last = $home2.Worksheets.Item($home2.Worksheets.Count)
                $new = $home2.Worksheets.Add($none, $last)
                if ($step.name) { $new.Name = [string]$step.name }
                $r.name = [string]$new.Name
            }
            'split' {
                # One sheet for each value of a column, with the title row, the look and the widths. The first sheet stays as it is.
                $to = RangeOf $sheet $step
                $c = ColumnIn $to ([string]$step.column)
                $n = [int]$to.Rows.Count; $w = [int]$to.Columns.Count
                if ($sheet.FilterMode) { Fail 'a filter hides rows, they would be lost: take the filter off first (step filter without column)' }
                if ($n -lt 2) { Fail 'there is no row under the titles' }
                $values = $to.Columns.Item($c).Value2
                $groups = New-Object System.Collections.Specialized.OrderedDictionary ([StringComparer]::OrdinalIgnoreCase)
                $before = ''
                for ($i = 2; $i -le $n; $i++) {
                    $v = $values.GetValue($i, 1)
                    $key = ([string]$v).Trim()
                    if ($key -eq '') {
                        if ($xl.WorksheetFunction.CountA($to.Rows.Item($i)) -eq 0) { continue }
                        # Joined cells: only the first one holds the value.
                        if ($before -ne '' -and $to.Rows.Item($i).Columns.Item($c).MergeCells -eq $true) { $key = $before } else { $key = '(empty)' }
                    }
                    $before = $key
                    if (-not $groups.Contains($key)) { [void]$groups.Add($key, (New-Object System.Collections.ArrayList)) }
                    [void]$groups[$key].Add($i)
                }
                if ($groups.Count -lt 2) { Fail "column $($step.column) holds one value only: choose another column" }
                if ($groups.Count -gt 150) { Fail "column $($step.column) holds $($groups.Count) different values, too many sheets (150 at most)" }
                $taken = @{}; $free = @{}
                $home2 = $sheet.Parent
                foreach ($s in $home2.Worksheets) {
                    $low = ([string]$s.Name).ToLower(); $taken[$low] = 1
                    # An empty sheet with the right name is filled, not doubled.
                    if ($s.Visible -eq -1 -and [string]$s.Name -ne [string]$sheet.Name -and -not $s.ProtectContents -and $xl.WorksheetFunction.CountA($s.UsedRange) -eq 0) { $free[$low] = $s }
                }
                $made = New-Object System.Collections.ArrayList; $told = New-Object System.Collections.ArrayList; $moved = 0
                $xl.ScreenUpdating = $false
                try {
                    foreach ($key in @($groups.Keys)) {
                        $base = ($key -replace '[\[\]:*?/\\]', ' ' -replace '\s+', ' ').Trim().Trim("'").Trim()
                        if ($base -eq '' -or $base -eq 'History') { $base = "Sheet $base".Trim() }
                        $name = $base; $k = 2; $new = $null
                        for (;;) {
                            if ($name.Length -gt 31) { $name = $name.Substring(0, 31).Trim() }
                            if ($free.ContainsKey($name.ToLower())) { $new = $free[$name.ToLower()]; $free.Remove($name.ToLower()); break }
                            if (-not $taken.ContainsKey($name.ToLower())) { break }
                            $end = " ($k)"; $k++
                            $name = $base.Substring(0, [Math]::Min($base.Length, 31 - $end.Length)).Trim() + $end
                        }
                        $taken[$name.ToLower()] = 1
                        if ($null -eq $new) { $new = $home2.Worksheets.Add($none, $home2.Worksheets.Item($home2.Worksheets.Count)); [void]$made.Add($new); $new.Name = $name }
                        $new.DisplayRightToLeft = [bool]$sheet.DisplayRightToLeft
                        $rows = @(1) + @($groups[$key]); $at = 1; $i = 0; $full = 0
                        while ($i -lt $rows.Count) {
                            $j = $i; while ($j + 1 -lt $rows.Count -and $rows[$j + 1] -eq $rows[$j] + 1) { $j++ }
                            $part = $to.Rows.Item($rows[$i]).Resize($j - $i + 1, $w)
                            $place = $new.Range("A$at")
                            [void]$part.Copy($place)
                            $full += [int]$xl.WorksheetFunction.CountA($part)
                            # A formula would point to other cells there: its result is kept.
                            if ($part.HasFormula -ne $false) { [void]$part.Copy(); [void]$place.PasteSpecial(-4163) }
                            $at += $j - $i + 1; $i = $j + 1
                        }
                        if ([int]$xl.WorksheetFunction.CountA($new.Range('A1').Resize($at - 1, $w)) -lt $full) { throw 'some cells did not arrive in the new sheets, so they were taken away again' }
                        for ($j = 1; $j -le $w; $j++) { $new.Columns.Item($j).ColumnWidth = $to.Columns.Item($j).ColumnWidth }
                        $moved += $rows.Count - 1
                        if ($told.Count -lt 40) { [void]$told.Add("$name ($($rows.Count - 1))") }
                    }
                } catch {
                    $xl.DisplayAlerts = $false
                    try { foreach ($s in $made) { try { [void]$s.Delete() } catch { } } } finally { $xl.DisplayAlerts = $true }
                    throw
                } finally {
                    try { $xl.CutCopyMode = 0 } catch { }
                    try { [void]$sheet.Activate() } catch { }
                    $xl.ScreenUpdating = $true
                }
                $r.count = $moved
                $r.name = "$($groups.Count) sheets, $moved rows: $($told -join ', ')"
            }
            'rename_sheet' { $sheet.Name = [string]$step.name }
            'delete_sheet' { $xl.DisplayAlerts = $false; try { [void]$sheet.Delete() } finally { $xl.DisplayAlerts = $true } }
            'show' { [void]$sheet.Activate(); [void](RangeOf $sheet $step).Select() }
            default { Fail "unknown step $($step.do)" }
        }
    } catch {
        $r.ok = $false
        $e = $_.Exception
        while ($null -ne $e.InnerException) { $e = $e.InnerException }
        $r.why = [string]$e.Message
        if ($e.HResult -eq -2146827284 -or $r.why -match '0x800A03EC') { $r.why = 'Excel refused it: the formula is not written right, the range does not fit, or the sheet is protected' }
        if (@(-2146777998, -2147418111, -2147417846) -contains $e.HResult) { $r.why = 'Excel is busy: a cell is being written or a window of Excel is open. Press Enter or Esc in Excel, then ask again' }
    }
    [void]$results.Add($r)
    if (-not $r.ok) { break }
}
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
