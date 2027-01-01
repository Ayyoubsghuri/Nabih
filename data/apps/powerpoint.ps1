# Works in the presentation the user has open in PowerPoint, through PowerPoint itself (COM). Started by server/slidesLive.ts, which checks
# every step and asks the user; the steps come as JSON (on its input, or in a file named by NABIH_STEPS_FILE), the answer is JSON.
# ASCII only: Windows PowerShell 5.1 reads this file in the code page of the computer.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
function Fail([string]$message) { throw $message }

#region attach
function Attach([string]$window) {
    try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application') } catch { Fail 'PowerPoint does not let itself be used this way' }
    return $app
}
#endregion
function WindowOf($app, [string]$window) {
    $all = @(); foreach ($w in $app.Windows) { $all += $w }
    foreach ($w in $all) { try { if ([string][int64]$w.HWND -eq $window) { return $w } } catch { } }
    if ([int]$app.SlideShowWindows.Count) { Fail 'a slide show is running: press Esc to end it, then ask again' }
    if (-not $all.Count) { Fail 'PowerPoint does not let this presentation be used. If a yellow bar says Protected View, click Enable Editing, then ask again' }
    if ($all.Count -eq 1) { return $all[0] }
    return $app.ActiveWindow
}
function Color([string]$hex) { $n = [Convert]::ToInt32($hex.TrimStart('#'), 16); return ((($n -band 0xFF) -shl 16) -bor ($n -band 0xFF00) -bor (($n -shr 16) -band 0xFF)) }
function Tidy([string]$t) { return ($t -replace '[\x00-\x08\x0C\x0E-\x1F]+', ' ' -replace '[\r\v]', "`n").Trim() }
function IsArabic([string]$t) { return ([regex]::Matches($t, '[\u0600-\u06FF]').Count -gt [regex]::Matches($t, '[A-Za-z]').Count) }
function HasText($s) { try { return ([int]$s.HasTextFrame -ne 0) } catch { return $false } }
function KindOf($s) {
    $type = [int]$s.Type
    if ($type -eq 14) { $p = [int]$s.PlaceholderFormat.Type; if ($p -eq 1 -or $p -eq 3 -or $p -eq 5) { return 'title' }; if ([int]$s.HasTable) { return 'table' }; if ([int]$s.HasChart) { return 'chart' }; if ($p -eq 13 -or $p -eq 14 -or $p -eq 15 -or $p -eq 16) { return 'footer' }; try { if ([int]$s.PlaceholderFormat.ContainedType -eq 13) { return 'picture' } } catch { }; return 'body' }
    if ($type -eq 6) { return 'group' }
    if ([int]$s.HasTable) { return 'table' }
    if ([int]$s.HasChart) { return 'chart' }
    if ($type -eq 13 -or $type -eq 11) { return 'picture' }
    if ($type -eq 9) { return 'line' }
    if ($type -eq 16) { return 'media' }
    if ($type -eq 24 -or $type -eq 15) { return 'smartart' }
    if ($type -eq 17) { return 'text' }
    return 'other'
}
function RowsOf($s) { $t = $s.Table; $rows = @(); for ($i = 1; $i -le [int]$t.Rows.Count; $i++) { $l = @(); for ($j = 1; $j -le [int]$t.Columns.Count; $j++) { $l += (Tidy ([string]$t.Cell($i, $j).Shape.TextFrame.TextRange.Text)) }; $rows += , $l }; return , $rows }
function One($s, [string]$ref, [double]$w, [double]$h) {
    $o = @{ ref = $ref; kind = (KindOf $s); at = @([int](100 * $s.Left / $w), [int](100 * $s.Top / $h), [int](100 * $s.Width / $w), [int](100 * $s.Height / $h)) }
    if ($o.kind -eq 'table') { $o.rows = RowsOf $s }
    elseif (HasText $s) { $r = $s.TextFrame.TextRange; $o.text = Tidy ([string]$r.Text); if ($o.text) { $z = [double]$r.Font.Size; if ($z -gt 0) { $o.size = $z } } }
    return $o
}
function Shapes($slide, [double]$w, [double]$h) {
    $out = New-Object System.Collections.ArrayList
    for ($i = 1; $i -le [Math]::Min(60, [int]$slide.Shapes.Count); $i++) {
        $s = $slide.Shapes.Item($i); $o = One $s "$i" $w $h
        if ($o.kind -eq 'footer') { continue }
        [void]$out.Add($o)
        if ($o.kind -eq 'group') { for ($j = 1; $j -le [Math]::Min(30, [int]$s.GroupItems.Count); $j++) { [void]$out.Add((One $s.GroupItems.Item($j) "$i.$j" $w $h)) } }
    }
    return , $out
}
function ShapeOf($slide, [string]$ref) {
    $p = $ref.Split('.'); $i = [int]$p[0]
    if ($i -lt 1 -or $i -gt [int]$slide.Shapes.Count) { Fail "slide $($slide.SlideIndex) has no [$ref]" }
    $s = $slide.Shapes.Item($i)
    if ($p.Length -gt 1) { if ([int]$s.Type -ne 6 -or [int]$p[1] -gt [int]$s.GroupItems.Count) { Fail "slide $($slide.SlideIndex) has no [$ref]" }; $s = $s.GroupItems.Item([int]$p[1]) }
    return $s
}
function PutLines($s, $lines) {
    if (-not (HasText $s)) { Fail 'nothing can be written in it' }
    $text = @($lines | ForEach-Object { [string]$_ }) -join "`r"
    $s.TextFrame.TextRange.Text = $text
    if (IsArabic $text) { $f = $s.TextFrame.TextRange.ParagraphFormat; $f.TextDirection = 2; if ([int]$f.Alignment -eq 1) { $f.Alignment = 3 } }
}
function Look($r, $step) {
    $f = $r.Font
    if ($null -ne $step.bold) { $f.Bold = $(if ($step.bold) { -1 } else { 0 }) }
    if ($null -ne $step.italic) { $f.Italic = $(if ($step.italic) { -1 } else { 0 }) }
    if ($null -ne $step.underline) { $f.Underline = $(if ($step.underline) { -1 } else { 0 }) }
    if ($step.size) { $f.Size = [double]$step.size }
    # Each piece from its own size: a big word stays bigger than the others.
    if ($step.grow) { foreach ($x in $r.Runs()) { $x.Font.Size = [Math]::Max(6, [Math]::Min(300, [double]$x.Font.Size + [double]$step.grow)) } }
    if ($step.font) { $f.Name = [string]$step.font }
    if ($step.color) { $f.Color.RGB = (Color $step.color) }
    if ($step.align) { $r.ParagraphFormat.Alignment = @{ left = 1; center = 2; right = 3; justify = 4 }[[string]$step.align] }
    if ($null -ne $step.rtl) { $r.ParagraphFormat.TextDirection = $(if ($step.rtl) { 2 } else { 1 }) }
}
# Every text of a shape: its own, those of a group, the cells of a table.
function Texts($s) {
    $type = [int]$s.Type
    if ($type -eq 6) { for ($j = 1; $j -le [int]$s.GroupItems.Count; $j++) { Texts $s.GroupItems.Item($j) } }
    elseif ([int]$s.HasTable) { for ($i = 1; $i -le [int]$s.Table.Rows.Count; $i++) { for ($j = 1; $j -le [int]$s.Table.Columns.Count; $j++) { $s.Table.Cell($i, $j).Shape } } }
    elseif (HasText $s) { $s }
}
function Put-At($s, $step, [double]$w, [double]$h) {
    if (($null -ne $step.w) -xor ($null -ne $step.h)) { } elseif ($null -ne $step.w) { try { $s.LockAspectRatio = 0 } catch { } }
    if ($null -ne $step.w) { $s.Width = [Math]::Max(1, $w * [double]$step.w / 100) }
    if ($null -ne $step.h) { $s.Height = [Math]::Max(1, $h * [double]$step.h / 100) }
    if ($null -ne $step.x) { $s.Left = $w * [double]$step.x / 100 }
    if ($null -ne $step.y) { $s.Top = $h * [double]$step.y / 100 }
}
$layouts = @{ title = 1; content = 2; two = 3; title_only = 11; blank = 12; section = 33 }

function Work($ask) {
$results = New-Object System.Collections.ArrayList
$app = $null; $pres = $null; $window = $null
$steps = @($ask.steps); $slides = @{}; $things = @{}; $afters = @{}; $chain = @{}
for ($k = 0; $k -lt $steps.Count; $k++) {
    $step = $steps[$k]; $r = @{ do = $step.do; ok = $true }
    try {
        if ($null -eq $pres) {
            $app = Attach ([string]$ask.window)
            if ($step.do -eq 'end_show') { foreach ($x in @($app.SlideShowWindows)) { $x.View.Exit() }; [void]$results.Add($r); continue }
            $window = WindowOf $app ([string]$ask.window); $pres = $window.Presentation
            if ($ask.doc -and [string]$pres.Name -ne [string]$ask.doc) { Fail 'another presentation is open now' }
            $w = [double]$pres.PageSetup.SlideWidth; $h = [double]$pres.PageSetup.SlideHeight; $count = [int]$pres.Slides.Count
            # The numbers are those of the slides as they are now: found before a step moves them.
            for ($i = 0; $i -lt $steps.Count; $i++) {
                $s = $steps[$i]
                if ($s.slide) { if ([int]$s.slide -gt $count) { Fail "there are the slides 1 to $count" }; $slides["$i"] = $pres.Slides.Item([int]$s.slide); if ($s.shape) { $things["$i"] = ShapeOf $slides["$i"] ([string]$s.shape) } }
                if ($null -ne $s.after -and [int]$s.after -gt 0) { if ([int]$s.after -gt $count) { Fail "there are the slides 1 to $count" }; $afters["$i"] = $pres.Slides.Item([int]$s.after) }
            }
            if (@($steps | Where-Object { $_.do -notmatch '^(look|copy|go|show|end_show|save)$' }).Count) {
                if ([int]$pres.ReadOnly -and -not [string]$pres.Path) { Fail "$($pres.Name) is open to be read only" }
                try { $app.StartNewUndoEntry() } catch { }
            }
        }
        $slide = $slides["$k"]; $thing = $things["$k"]
        switch ([string]$step.do) {
            'look' {
                $r.doc = [string]$pres.Name; $r.readonly = [bool][int]$pres.ReadOnly
                try { $r.current = [int]$window.View.Slide.SlideIndex } catch { $r.current = 1 }
                $r.slides = New-Object System.Collections.ArrayList
                for ($i = 1; $i -le [Math]::Min(150, [int]$pres.Slides.Count); $i++) {
                    $x = $pres.Slides.Item($i); $one = @{ n = $i; shapes = (Shapes $x $w $h) }
                    try { $one.layout = [string]$x.CustomLayout.Name } catch { }
                    try { if ([int]$x.HasNotesPage) { $t = Tidy ([string]$x.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text); if ($t) { $one.notes = $t } } } catch { }
                    [void]$r.slides.Add($one)
                }
                try {
                    $sel = $window.Selection; $type = [int]$sel.Type
                    if ($type -ge 2) {
                        $ids = @(); foreach ($x in $sel.ShapeRange) { $ids += [int]$x.Id }
                        $r.selected = @(); $now = $pres.Slides.Item($r.current)
                        for ($i = 1; $i -le [int]$now.Shapes.Count; $i++) { if ($ids -contains [int]$now.Shapes.Item($i).Id) { $r.selected += "$i" } }
                        if ($type -eq 3) { $r.selection = Tidy ([string]$sel.TextRange.Text) }
                    }
                } catch { }
            }
            'copy' { $file = [string]$step.file + '.pptx'; $pres.SaveCopyAs($file); $r.name = $file }
            'text' { PutLines $thing @($step.lines) }
            'cell' {
                if (-not [int]$thing.HasTable) { Fail 'this is not a table' }
                if ([int]$step.row -lt 1 -or [int]$step.col -lt 1 -or [int]$step.row -gt [int]$thing.Table.Rows.Count -or [int]$step.col -gt [int]$thing.Table.Columns.Count) { Fail "the table has $([int]$thing.Table.Rows.Count) rows and $([int]$thing.Table.Columns.Count) columns" }
                $thing.Table.Cell([int]$step.row, [int]$step.col).Shape.TextFrame.TextRange.Text = [string]$step.text
            }
            'format' {
                $list = if ($null -ne $thing) { @(Texts $thing) } else { $in = if ($step.everywhere) { @($pres.Slides | ForEach-Object { $_ }) } else { @($slide) }; @($in | ForEach-Object { foreach ($x in $_.Shapes) { Texts $x } }) }
                $r.count = 0
                foreach ($x in $list) { if ([string]$x.TextFrame.TextRange.Text) { Look $x.TextFrame.TextRange $step; $r.count++ } }
                if ($step.fill) { if ($null -eq $thing) { Fail 'fill needs shape; for the whole slide: background' }; foreach ($x in $(if ($list.Count) { $list } else { @($thing) })) { $x.Fill.Visible = -1; $x.Fill.Solid(); $x.Fill.ForeColor.RGB = (Color $step.fill) } }
                elseif (-not $r.count) { Fail 'there is no text in it' }
            }
            'place' { Put-At $thing $step $w $h }
            'replace' {
                $r.count = 0; $find = [string]$step.find
                foreach ($x in $pres.Slides) { foreach ($y in $x.Shapes) { foreach ($z in @(Texts $y)) {
                    $t = $z.TextFrame.TextRange; $from = 0
                    # One after the other, behind the last one: the new word may hold the old one.
                    while ($r.count -lt 5000) { $hit = $t.Replace($find, [string]$step.value, $from, 0, 0); if ($null -eq $hit) { break }; $from = [int]$hit.Start + ([string]$step.value).Length - 1; $r.count++; if ($from -ge [int]$t.Length) { break } }
                } } }
                if (-not $r.count) { Fail "'$find' stands nowhere" }
            }
            'add_slide' {
                $at = if ([int]$step.after -eq 0 -and -not $chain["$k"]) { 1 } else { [int]$afters["$k"].SlideIndex + 1 }
                $new = $pres.Slides.Add($at, $layouts[[string]$step.layout])
                # It looks like its neighbour, when that one has another design.
                try { if ($null -ne $afters["$k"]) { $new.Design = $afters["$k"].Design } } catch { }
                if ($step.title) { if ([int]$new.Shapes.HasTitle) { PutLines $new.Shapes.Title @([string]$step.title) } else { $b = $new.Shapes.AddTextbox(1, $w * 0.06, $h * 0.05, $w * 0.88, $h * 0.14); PutLines $b @([string]$step.title); $b.TextFrame.TextRange.Font.Size = 32; $b.TextFrame.TextRange.Font.Bold = -1 } }
                $lines = @($step.lines)
                if ($lines.Count) {
                    $bodies = @(); foreach ($p in $new.Shapes.Placeholders) { if (@(2, 4, 6, 7) -contains [int]$p.PlaceholderFormat.Type) { $bodies += $p } }
                    if ($bodies.Count -ge 2 -and $lines.Count -ge 2) { $half = [int][Math]::Ceiling($lines.Count / 2); PutLines $bodies[0] $lines[0..($half - 1)]; PutLines $bodies[1] $lines[$half..($lines.Count - 1)] }
                    elseif ($bodies.Count) { PutLines $bodies[0] $lines }
                    else { $b = $new.Shapes.AddTextbox(1, $w * 0.06, $h * 0.25, $w * 0.88, $h * 0.6); PutLines $b $lines; $b.TextFrame.TextRange.Font.Size = 20 }
                }
                # Those that come after the same slide stay in their order.
                for ($i = $k + 1; $i -lt $steps.Count; $i++) { if ($steps[$i].do -eq 'add_slide' -and [string]$steps[$i].after -eq [string]$step.after) { $afters["$i"] = $new; $chain["$i"] = $true } }
                try { $window.View.GotoSlide([int]$new.SlideIndex) } catch { }
                $r.name = "slide $([int]$new.SlideIndex)"
            }
            'add_text' {
                $b = $slide.Shapes.AddTextbox(1, $w * 0.1, $h * 0.4, $w * 0.8, $h * 0.15); PutLines $b @($step.lines)
                $b.TextFrame.TextRange.Font.Size = $(if ($step.size) { [double]$step.size } else { 20 })
                if ($step.color) { $b.TextFrame.TextRange.Font.Color.RGB = (Color $step.color) }; if ($null -ne $step.bold) { $b.TextFrame.TextRange.Font.Bold = $(if ($step.bold) { -1 } else { 0 }) }
                Put-At $b $step $w $h
            }
            'table' {
                $rows = @($step.values); $wide = 0; foreach ($l in $rows) { $wide = [Math]::Max($wide, @($l).Count) }
                $b = $slide.Shapes.AddTable($rows.Count, $wide, $w * 0.08, $h * 0.28, $w * 0.84, [Math]::Min($h * 0.6, 28 * $rows.Count))
                for ($i = 0; $i -lt $rows.Count; $i++) { $l = @($rows[$i]); for ($j = 0; $j -lt $l.Count; $j++) { $c = $b.Table.Cell($i + 1, $j + 1).Shape.TextFrame.TextRange; $c.Text = [string]$l[$j]; $c.Font.Size = $(if ($rows.Count -gt 12) { 10 } elseif ($rows.Count -gt 7) { 12 } else { 16 }) } }
                Put-At $b $step $w $h
                $r.name = "$($rows.Count) rows, $wide columns"
            }
            'picture' {
                $b = $slide.Shapes.AddPicture([string]$step.file, 0, -1, 0, 0)
                $b.LockAspectRatio = -1
                if ($null -eq $step.w -and $null -eq $step.h) { if ($b.Width / $b.Height -gt ($w * 0.6) / ($h * 0.6)) { $b.Width = $w * 0.6 } else { $b.Height = $h * 0.6 }; $b.Left = ($w - $b.Width) / 2; $b.Top = ($h - $b.Height) / 2 + $h * 0.06 }
                Put-At $b $step $w $h
            }
            'background' { foreach ($x in $(if ($step.everywhere) { @($pres.Slides | ForEach-Object { $_ }) } else { @($slide) })) { $x.FollowMasterBackground = 0; $x.Background.Fill.Solid(); $x.Background.Fill.ForeColor.RGB = (Color $step.color) } }
            'notes' { $slide.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = ([string]$step.text -replace "`n", "`r") }
            'duplicate' { $d = $slide.Duplicate(); $r.name = "slide $([int]$d.Item(1).SlideIndex)" }
            'move_slide' {
                $from = [int]$slide.SlideIndex; $to = if ([int]$step.after -eq 0) { 1 } else { [int]$afters["$k"].SlideIndex + 1 }
                if ($to -gt $from) { $to-- }
                if ($to -ne $from) { $slide.MoveTo($to) }
                $r.name = "slide $to"
            }
            'delete_slide' { if ([int]$pres.Slides.Count -le 1) { Fail 'the last slide is not deleted' }; $slide.Delete() }
            'delete' { $thing.Delete() }
            'go' { if (-not $step.quiet) { $window.View.GotoSlide([int]$slide.SlideIndex) } }
            'show' { $x = $pres.SlideShowSettings; $v = $x.Run(); if ([int]$slide.SlideIndex -gt 1) { $v.View.GotoSlide([int]$slide.SlideIndex) } }
            'end_show' { foreach ($x in @($app.SlideShowWindows)) { $x.View.Exit() } }
            'save' {
                if (-not [string]$pres.Path) { Fail "$($pres.Name) has no place on the disk yet: the user presses Ctrl+S and chooses one" }
                if ([int]$pres.ReadOnly) { Fail "$($pres.Name) is open to be read only" }
                $pres.Save(); $r.name = [string]$pres.Name
            }
            default { Fail "unknown step $($step.do)" }
        }
    } catch {
        $r.ok = $false
        $e = $_.Exception; while ($null -ne $e.InnerException) { $e = $e.InnerException }
        $r.why = [string]$e.Message
        if (@(-2146777998, -2147418111, -2147417846) -contains $e.HResult) { $r.why = 'PowerPoint is busy: a window of PowerPoint is open. Close it, then ask again' }
    }
    [void]$results.Add($r)
    if (-not $r.ok) { break }
}
return ConvertTo-Json -InputObject @{ results = $results } -Depth 10 -Compress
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
