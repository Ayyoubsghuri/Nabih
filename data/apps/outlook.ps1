# The mail and the calendar of the classic Outlook that is installed on this computer, through Outlook itself (COM). Started by
# server/outlook.ts, which checks every step and asks the user before anything is sent or deleted. ASCII only.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
function Fail([string]$message) { throw $message }

#region attach
function Attach {
    try { return [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') } catch { }
    if (-not (Test-Path 'Registry::HKEY_CLASSES_ROOT\Outlook.Application')) { Fail 'NO OUTLOOK' }
    try { $app = New-Object -ComObject Outlook.Application } catch { Fail 'Outlook did not start: open it once by hand, then ask again' }
    return $app
}
#endregion
function Cut($t, [int]$n) { $s = ([string]$t -replace '[\x00-\x08\x0B-\x1F]+', ' ').Trim(); if ($s.Length -gt $n) { return $s.Substring(0, $n) + '...' }; return $s }
function AddressOf($m) {
    try { if ([string]$m.SenderEmailType -eq 'EX') { $u = $m.Sender.GetExchangeUser(); if ($null -ne $u) { return [string]$u.PrimarySmtpAddress } } } catch { }
    return [string]$m.SenderEmailAddress
}
function FolderOf($ns, [string]$name) {
    $known = @{ inbox = 6; sent = 5; drafts = 16; deleted = 3; outbox = 4; junk = 23 }
    if (-not $name) { return $ns.GetDefaultFolder(6) }
    if ($known.ContainsKey($name.ToLower())) { return $ns.GetDefaultFolder($known[$name.ToLower()]) }
    $todo = New-Object System.Collections.Queue; foreach ($s in $ns.Folders) { $todo.Enqueue($s) }; $seen = 0; $part = $null
    while ($todo.Count -and $seen -lt 400) { $f = $todo.Dequeue(); $seen++; if ([string]$f.Name -eq $name) { return $f }; if ($null -eq $part -and ([string]$f.Name).IndexOf($name, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $part = $f }; foreach ($x in $f.Folders) { $todo.Enqueue($x) } }
    if ($null -ne $part) { return $part }
    Fail "there is no folder '$name' in Outlook"
}
function Brief($m) { return @{ id = [string]$m.EntryID; from = (Cut $m.SenderName 80); address = (AddressOf $m); to = (Cut $m.To 120); subject = (Cut $m.Subject 160); at = ([DateTime]$m.ReceivedTime).ToString('yyyy-MM-dd HH:mm'); unread = [bool]$m.UnRead; files = [int]$m.Attachments.Count } }
function Quote1([string]$t) { return $t.Replace("'", "''").Replace('%', '').Replace('_', '[_]') }
function Work($ask) {
$results = New-Object System.Collections.ArrayList
$app = $null
foreach ($step in @($ask.steps)) {
    $r = @{ do = $step.do; ok = $true }
    try {
        if ($null -eq $app) { $app = Attach; $ns = $app.GetNamespace('MAPI') }
        switch ([string]$step.do) {
            'find' {
                $box = FolderOf $ns ([string]$step.folder); $items = $box.Items; $q = @()
                foreach ($p in @(@('from', @('urn:schemas:httpmail:fromname', 'urn:schemas:httpmail:fromemail')), @('to', @('urn:schemas:httpmail:displayto')), @('subject', @('urn:schemas:httpmail:subject')), @('text', @('urn:schemas:httpmail:subject', 'urn:schemas:httpmail:textdescription')))) { $v = [string]$step.($p[0]); if ($v) { $q += '(' + ((@($p[1]) | ForEach-Object { '"' + $_ + "`" LIKE '%" + (Quote1 $v) + "%'" }) -join ' OR ') + ')' } }
                if ($step.unread) { $q += '"urn:schemas:httpmail:read" = 0' }
                if ($step.since) { $q += '"urn:schemas:httpmail:datereceived" >= ' + "'" + ([DateTime]$step.since).ToUniversalTime().ToString('MM/dd/yyyy HH:mm') + "'" }
                if ($q.Count) { $items = $items.Restrict('@SQL=' + ($q -join ' AND ')) }
                $items.Sort('[ReceivedTime]', $true)
                $r.total = [int]$items.Count; $r.folder = [string]$box.Name; $r.list = New-Object System.Collections.ArrayList
                foreach ($m in $items) { if ($r.list.Count -ge [int]$step.count) { break }; if ([int]$m.Class -ne 43) { continue }; $o = Brief $m; $o.start = Cut $m.Body 160; [void]$r.list.Add($o) }
            }
            'read' { $m = $ns.GetItemFromID([string]$step.id); $r.mail = Brief $m; $r.mail.body = Cut ($m.Body -replace "`r", '' -replace "`n{3,}", "`n`n" -replace "`n", '<<line>>') ([int]$step.room); $r.mail.names = @(foreach ($a in $m.Attachments) { [string]$a.FileName }) }
            'selected' { $x = $app.ActiveExplorer(); $m = $null; $i = $app.ActiveInspector(); if ($null -ne $i -and [int]$i.CurrentItem.Class -eq 43) { $m = $i.CurrentItem } elseif ($null -ne $x -and [int]$x.Selection.Count) { $m = $x.Selection.Item(1) }; if ($null -eq $m -or [int]$m.Class -ne 43) { Fail 'no message is open or selected in Outlook' }; $r.mail = Brief $m }
            'write' {
                if ($step.reply_to) { $old = $ns.GetItemFromID([string]$step.reply_to); $m = $(if ($step.how -eq 'forward') { $old.Forward() } elseif ($step.how -eq 'reply_all') { $old.ReplyAll() } else { $old.Reply() }) } else { $m = $app.CreateItem(0) }
                if ($step.to) { $m.To = [string]$step.to }; if ($step.cc) { $m.CC = [string]$step.cc }; if ($step.subject) { $m.Subject = [string]$step.subject }
                foreach ($f in @($step.files)) { if ($f) { [void]$m.Attachments.Add([string]$f) } }
                # Shown first: Outlook puts the signature of the user then, and it stays below the words.
                $m.Display($false)
                $t = [Net.WebUtility]::HtmlEncode([string]$step.body) -replace "`r", '' -replace "`n", '<br>'; $way = $(if ([regex]::IsMatch([string]$step.body, '[\u0600-\u06FF]')) { ' dir="rtl"' } else { '' }); $html = [string]$m.HTMLBody; $new = "<div$way style=`"font-family:Calibri,Arial;font-size:11pt`">$t</div><br>"
                $at = [regex]::Match($html, '(?i)<body[^>]*>'); if ($at.Success) { $m.HTMLBody = $html.Insert($at.Index + $at.Length, $new) } else { $m.HTMLBody = $new + $html }
                $m.Save(); $r.id = [string]$m.EntryID; $r.to = [string]$m.To; $r.cc = [string]$m.CC; $r.subject = [string]$m.Subject
                if ($r.to -and -not [bool]$m.Recipients.ResolveAll()) { $r.unknown = @(foreach ($x in $m.Recipients) { if (-not [bool]$x.Resolved) { [string]$x.Name } }) -join ', ' }
            }
            'send' { $m = $ns.GetItemFromID([string]$step.id); if ([string]$m.To -ne [string]$step.to) { Fail 'the message was changed meanwhile: it is open in Outlook, the user sends it' }; $m.Send() }
            'mark' { foreach ($id in @($step.ids)) { $m = $ns.GetItemFromID([string]$id); switch ([string]$step.as) { 'read' { $m.UnRead = $false } 'unread' { $m.UnRead = $true } 'flagged' { $m.MarkAsTask(4) } 'unflagged' { $m.ClearTaskFlag() } }; $m.Save() } }
            'move' { $to = FolderOf $ns ([string]$step.folder); foreach ($id in @($step.ids)) { [void]$ns.GetItemFromID([string]$id).Move($to) }; $r.folder = [string]$to.Name }
            'delete' { foreach ($id in @($step.ids)) { $ns.GetItemFromID([string]$id).Delete() } }
            'open' { $ns.GetItemFromID([string]$step.id).Display($false) }
            'calendar' {
                $items = $ns.GetDefaultFolder(9).Items; $items.Sort('[Start]'); $items.IncludeRecurrences = $true
                $a = [DateTime]$step.from; $b = [DateTime]$step.until; $r.list = New-Object System.Collections.ArrayList
                $f = "[Start] < '" + $b.ToString('g', [Globalization.CultureInfo]::CurrentCulture) + "' AND [End] > '" + $a.ToString('g', [Globalization.CultureInfo]::CurrentCulture) + "'"
                foreach ($m in $items.Restrict($f)) { if ($r.list.Count -ge 60) { break }; [void]$r.list.Add(@{ subject = (Cut $m.Subject 160); start = ([DateTime]$m.Start).ToString('yyyy-MM-dd HH:mm'); end = ([DateTime]$m.End).ToString('yyyy-MM-dd HH:mm'); place = (Cut $m.Location 80); all_day = [bool]$m.AllDayEvent }) }
            }
            'add_event' { $m = $app.CreateItem(1); $m.Subject = [string]$step.subject; $m.Start = [DateTime]$step.start; $m.End = [DateTime]$step.end; if ($step.place) { $m.Location = [string]$step.place }; if ($step.body) { $m.Body = [string]$step.body }; $m.ReminderSet = $true; $m.ReminderMinutesBeforeStart = [int]$step.remind; $m.Save(); $r.id = [string]$m.EntryID }
            default { Fail "unknown step $($step.do)" }
        }
    } catch {
        $r.ok = $false
        $e = $_.Exception; while ($null -ne $e.InnerException) { $e = $e.InnerException }
        $r.why = [string]$e.Message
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
