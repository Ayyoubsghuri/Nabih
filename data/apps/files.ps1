# What folder the Explorer shows, what is selected there, and the recycle bin. Started by server/foldersLive.ts, which does the renaming and
# the moving itself, checks every path and asks the user before anything goes to the recycle bin. ASCII only.
$ErrorActionPreference = 'Stop'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') { try { Import-Module "$PSHOME\Modules\$m\$m.psd1" -ErrorAction Stop } catch { } }
function Fail([string]$message) { throw $message }

#region attach
function Attach { return (New-Object -ComObject Shell.Application) }
function Known { return @{ desktop = [Environment]::GetFolderPath('Desktop'); documents = [Environment]::GetFolderPath('MyDocuments'); pictures = [Environment]::GetFolderPath('MyPictures'); music = [Environment]::GetFolderPath('MyMusic'); videos = [Environment]::GetFolderPath('MyVideos'); home = [Environment]::GetFolderPath('UserProfile'); downloads = $(try { (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').'{374DE290-123F-4565-9164-39C4925E467B}' } catch { '' }) } }
function Recycle([string]$path, [bool]$folder) {
    Add-Type -AssemblyName Microsoft.VisualBasic
    $root = [IO.Path]::GetPathRoot($path)
    # A stick and a network disk have no recycle bin: Windows would delete for good.
    if ($path.StartsWith('\\') -or (New-Object IO.DriveInfo $root).DriveType -ne 'Fixed') { Fail "the disk $root has no recycle bin, so nothing is deleted from there" }
    if ($folder) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, 'OnlyErrorDialogs', 'SendToRecycleBin') }
}
#endregion
# The tab of this window that is in front: its name is the beginning of the title. Two with one name: the one where something is selected.
function TabOf($shell, [string]$window, [string]$title) {
    $all = @(); foreach ($w in $shell.Windows()) { try { if ($null -ne $w -and [string][int64]$w.HWND -eq $window -and $null -ne $w.Document.Folder) { $all += $w } } catch { } }
    if (-not $all.Count) { return $null }
    if ($all.Count -eq 1) { return $all[0] }
    $fit = @($all | Where-Object { $n = [string]$_.LocationName; $n -and $title.StartsWith($n, [StringComparison]::OrdinalIgnoreCase) } | Sort-Object { -([string]$_.LocationName).Length })
    if ($fit.Count) { $fit = @($fit | Where-Object { ([string]$_.LocationName).Length -eq ([string]$fit[0].LocationName).Length }) } else { $fit = $all }
    if (@($fit | ForEach-Object { [string]$_.Document.Folder.Self.Path } | Sort-Object -Unique).Count -gt 1) {
        $with = @($fit | Where-Object { [int]$_.Document.SelectedItems().Count -gt 0 }); if ($with.Count -eq 1) { return $with[0] }
        Fail 'this window has several tabs and it is not clear which one is meant: close the others or select the files, then ask again'
    }
    return $fit[0]
}

function Work($ask) {
$results = New-Object System.Collections.ArrayList
foreach ($step in @($ask.steps)) {
    $r = @{ do = $step.do; ok = $true }
    try {
        switch ([string]$step.do) {
            'look' {
                $shell = Attach; $r.known = Known
                $t = if ($ask.window) { TabOf $shell ([string]$ask.window) ([string]$ask.title) } else { $null }
                if ($null -ne $t) { $r.path = [string]$t.Document.Folder.Self.Path; $r.selected = @(foreach ($x in $t.Document.SelectedItems()) { [string]$x.Path }) }
            }
            'select' {
                $t = TabOf (Attach) ([string]$ask.window) ([string]$ask.title); $n = 0
                if ($null -eq $t) { Fail 'the window is closed' }
                try { $t.Document.Refresh() } catch { }
                foreach ($p in @($step.paths)) { $item = $t.Document.Folder.ParseName([IO.Path]::GetFileName([string]$p)); if ($null -ne $item) { $t.Document.SelectItem($item, $(if ($n) { 1 } else { 1 + 4 + 8 + 16 })); $n++ } }
                $r.count = $n
            }
            'go' { $t = if ($ask.window) { TabOf (Attach) ([string]$ask.window) ([string]$ask.title) } else { $null }; if ($null -ne $t) { $t.Navigate([string]$step.path) } else { (Attach).Open([string]$step.path) } }
            'recycle' { $r.gone = @(); foreach ($p in @($step.paths)) { $d = [IO.Directory]::Exists([string]$p); if (-not $d -and -not [IO.File]::Exists([string]$p)) { Fail "$([IO.Path]::GetFileName([string]$p)) is not there any more" }; Recycle ([string]$p) $d; $r.gone += [string]$p } }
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
return ConvertTo-Json -InputObject @{ results = $results } -Depth 6 -Compress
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
