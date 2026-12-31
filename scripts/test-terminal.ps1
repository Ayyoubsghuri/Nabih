# Installs the Setup just built, then uses "nabih" in cmd like a user would, with a stand-in for the model.
param([switch]$Source)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if ($Source) { node cli/install.mjs }
else {
  $programs = "$env:LOCALAPPDATA\Programs"
  Start-Process (Get-Item release/Nabih-Setup-*.exe).FullName -ArgumentList '/S' -Wait
  if (-not (Test-Path "$programs\Nabih\Nabih.exe")) { throw 'Nabih is not in its folder' }
  foreach ($d in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
    if (-not (Test-Path "$d\Nabih.lnk")) { throw "the shortcut in $d has the wrong name" }
  }
}
foreach ($n in 'nabih') { if (-not (Test-Path "$env:LOCALAPPDATA\Microsoft\WindowsApps\$n.cmd")) { throw "$n.cmd was not installed" } }
Get-Content "$env:LOCALAPPDATA\Microsoft\WindowsApps\nabih.cmd"
if (-not $Source) { Get-ItemProperty 'HKCU:\Software\Classes\Directory\Background\shell\Nabih\command' | Format-List '(default)' }
$env:Path += ";$env:LOCALAPPDATA\Microsoft\WindowsApps"

$dir = Join-Path $env:RUNNER_TEMP 'my work ملفات'
New-Item -ItemType Directory -Force $dir | Out-Null
Set-Content "$dir\notes.txt" 'hello 2024'
Set-Content "$dir\تقرير.txt" 'مرحبا' -Encoding utf8
Set-Content "$dir\data.csv" "service,budget`nArchives,90`nTransport,45"
$plan = Join-Path $env:RUNNER_TEMP 'plan.json'
'{"calls":[]}' | Set-Content $plan
$env:OLLAMA_HOST = 'http://127.0.0.1:11499'
$fake = Start-Process node -ArgumentList 'scripts/fake-ollama.mjs', "`"$plan`"" -PassThru -WindowStyle Hidden
Start-Sleep 2
function Ask($text, $calls, $extra = '') {
  @{ calls = $calls } | ConvertTo-Json -Depth 9 | Set-Content $plan -Encoding utf8
  Push-Location $dir
  $out = '' | cmd /d /c "nabih --fast $extra `"$text`"" | Out-String
  Pop-Location
  Write-Host "----- $text`n$out"
  return $out
}
try {
  $v = (cmd /d /c 'nabih --version' | Out-String).Trim()
  if ($v -ne (node -p "require('./package.json').version")) { throw "version: $v" }

  Ask 'organize these files by type' @(@{ name = 'organize_files'; arguments = @{ by = 'type' } }) '--yes' | Out-Null
  if (-not (Test-Path "$dir\Text\تقرير.txt")) { throw 'the files were not organized' }
  Ask 'undo it' @(@{ name = 'undo_changes'; arguments = @{} }) | Out-Null
  if (-not (Test-Path "$dir\notes.txt") -or (Test-Path "$dir\Text")) { throw 'undo did not put the folder back' }

  $o = Ask 'convert all the csv files to pdf' @(@{ name = 'convert_files'; arguments = @{ pattern = '*.csv'; to = 'pdf' } })
  if (-not (Test-Path "$dir\data.pdf")) { throw 'no PDF was made' }
  if ($o -notmatch 'تم') { throw 'the Arabic of the answer is garbled' }
  # An Excel file that claims 17 billion cells must not stop Nabih (the reference is looked for in every file).
  node scripts/stray-sheet.mjs "$dir\liste.xlsx" "$dir\gg.docx"
  $o = Ask 'tell me using data file who is Q777777' @()
  if ($o -match 'stopped|terminated' -or $o -notmatch 'data\.csv') { throw 'a gigantic sheet stops Nabih' }
  $o = Ask 'read liste.xlsx who is Q777777' @()
  if ($o -notmatch 'Search in files' -or $o -notmatch 'CIN = Q777777') { throw 'the gigantic sheet was not read' }
  # A Word table of 10,000 lines: the person asked for is on line 9,421.
  $o = Ask 'tell me using gg file who is Q159421' @()
  if ($o -match 'could not be read' -or $o -notmatch 'Nom = Person 9421') { throw 'the long Word file was not read' }
  $o = Ask 'tell me using gg file who is K700002' @()
  if ($o -notmatch 'Nom = Tazi; CIN = K700002; Telephone = 0661000002' -or $o -match 'Alami') { throw 'the persons of the forms are mixed' }
  Remove-Item "$dir\liste.xlsx", "$dir\gg.docx"
  Ask 'run the command dir' @(@{ name = 'run_command'; arguments = @{ command = 'echo x> made.txt' } }) '--yes' | Out-Null
  if (-not (Test-Path "$dir\made.txt")) { throw 'the command did not run' }
  $o = Ask 'delete the txt files' @(@{ name = 'delete_files'; arguments = @{ pattern = '*.txt' } }) '--yes'
  if (-not (Test-Path "$dir\notes.txt")) { throw 'files were deleted without a yes' }

  # A request for later: Windows has it, what it starts does the work, and it can be removed.
  $o = Ask 'every day at 7 convert the csv files to html' @(@{ name = 'schedule_task'; arguments = @{ action = 'create'; request = 'convert the csv files to html'; every = 'day'; time = '07:00' } }) '--yes'
  $task = Get-ScheduledTask -TaskPath '\Nabih\' -ErrorAction SilentlyContinue
  if (-not $task) { throw 'the request was not scheduled' }
  $task.Actions | Format-List Execute, Arguments | Out-String | Write-Host
  if ($task.Triggers[0].StartBoundary -notmatch 'T07:00') { throw "wrong time: $($task.Triggers[0].StartBoundary)" }
  @{ calls = @(@{ name = 'convert_files'; arguments = @{ pattern = '*.csv'; to = 'html' } }) } | ConvertTo-Json -Depth 9 | Set-Content $plan -Encoding utf8
  # -Wait would also wait for the browser that shows the result.
  $p = Start-Process $task.Actions[0].Execute $task.Actions[0].Arguments -PassThru -NoNewWindow -WorkingDirectory $env:SystemRoot
  if (-not $p.WaitForExit(90000)) { throw 'the scheduled request does not end' }
  if (-not (Test-Path "$dir\data.html")) { throw 'the scheduled request did not do its work' }
  Ask 'remove the scheduled task' @(@{ name = 'schedule_task'; arguments = @{ action = 'delete'; id = 'all' } }) | Out-Null
  if (Get-ScheduledTask -TaskPath '\Nabih\' -ErrorAction SilentlyContinue) { throw 'the scheduled request is still there' }

  # Other programs: the list, Python (Nabih installs its own the first time), and the window of a program.
  $o = Ask 'which program can edit a video' @(@{ name = 'find_app'; arguments = @{ need = 'edit video' } })
  if ($o -notmatch 'kdenlive') { throw 'the list of programs does not work' }
  $o = Ask 'use python to add 40 and 2' @(@{ name = 'run_python'; arguments = @{ code = "import sys, pandas`nprint('sum', 40 + 2, sys.platform)" } }) '--yes'
  if ($o -notmatch 'sum 42 win32') { throw 'Python does not work' }
  $o = Ask 'use the window of notepad' @(@{ name = 'control_windows'; arguments = @{ steps = @(@{ do = 'open'; what = 'notepad' }, @{ do = 'read' }) } }) '--yes'
  if ($o -match 'ERROR' -or $o -notmatch '(?i)notepad') { throw 'the window of a program is not used' }
  Stop-Process -Name notepad -ErrorAction SilentlyContinue

  # The voices of Windows (without a yes, those of Pocket TTS are not installed).
  $o = Ask 'read this aloud: good morning' @(@{ name = 'speak'; arguments = @{ text = 'Good morning. This is Nabih.'; language = 'en'; play = $false; filename = 'hello' } })
  if (Test-Path "$dir\hello.wav") { Write-Host "voice: $((Get-Item "$dir\hello.wav").Length) bytes" }
  elseif ($o -notmatch 'has no English') { throw 'reading aloud does not work' }

  # A model in a .gguf file, by its path between quotes marks and accents, then chosen.
  node scripts/fake-gguf.mjs "$dir\Modèle été Q4.gguf"
  Push-Location $dir
  $o = '' | cmd /d /c "nabih `"$dir\Modèle été Q4.gguf`"" | Out-String
  Pop-Location
  Write-Host $o
  if ($o -notmatch 'The model is added' -or $o -notmatch 'modele-ete-q4:gguf') { throw 'the GGUF model was not added' }
  Remove-Item "$dir\Modèle été Q4.gguf", "$env:USERPROFILE\.nabih*.json" -ErrorAction SilentlyContinue

  # The keyboard, in a real console window.
  npm install --no-save --no-audit --no-fund @lydell/node-pty@1.1.0
  node scripts/test-console.mjs "$dir" "$plan"
  if ($LASTEXITCODE) { throw 'the conversation in a console failed' }
  Start-Sleep 4
  if (Get-Process Nabih, electron -ErrorAction SilentlyContinue) { throw 'the engine is still running' }
  Write-Host 'nabih in cmd: all right'
} finally {
  Stop-Process $fake -ErrorAction SilentlyContinue
}
