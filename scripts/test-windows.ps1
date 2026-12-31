# Starts Ollama and a model in one of the ways it happens on a computer of a user, and writes down every window that opens.
param([string]$Case)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = (Get-Location).Path; $exe = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"; $env:OX = $exe
Invoke-WebRequest 'https://github.com/ollama/ollama/releases/latest/download/OllamaSetup.exe' -OutFile s.exe
Start-Process .\s.exe '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
for ($i = 0; $i -lt 120; $i++) { try { Invoke-RestMethod http://127.0.0.1:11434/api/version -TimeoutSec 2; break } catch { Start-Sleep 2 } }
'{"model":"qwen2.5:0.5b","stream":false}' | % { Invoke-RestMethod http://127.0.0.1:11434/api/pull -Method Post -Body $_ -TimeoutSec 200 }
'{"source":"qwen2.5:0.5b","destination":"second:latest"}' | % { Invoke-RestMethod http://127.0.0.1:11434/api/copy -Method Post -Body $_ }
$dir = "$env:RUNNER_TEMP\d"; New-Item -ItemType Directory -Force $dir | Out-Null; Set-Content "$dir\gg.txt" 'Q159421 = Said'
npm install --no-save --no-audit --no-fund @lydell/node-pty@1.1.0 2>&1 | Select-Object -Last 1
node cli/install.mjs | Out-Null; $env:Path += ";$env:LOCALAPPDATA\Microsoft\WindowsApps"
if ($Case -ne 'official') { Get-Process 'ollama*','llama*' -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3 }
if ($Case -match 'old') { node -e "require('child_process').spawn(process.env.OX,['serve'],{detached:true,stdio:'ignore',windowsHide:true}).unref()"; Start-Sleep 6 }
Get-CimInstance Win32_Process | ? { $_.Name -match 'ollama|conhost' } | % { "$($_.ProcessId) <- $($_.ParentProcessId) $($_.Name) $($_.CommandLine)" }
$log = "$env:RUNNER_TEMP\w.log"; $stop = "$env:RUNNER_TEMP\w.stop"
$null = Start-Process pwsh "-NoProfile -File `"$root\scripts\watch-windows.ps1`" -Log `"$log`" -Stop `"$stop`"" -WindowStyle Hidden -PassThru
$null = Start-Process pwsh "-NoProfile -File `"$root\scripts\watch-windows.ps1`" -Log `"$log.p`" -Stop `"$stop`" -Processes" -WindowStyle Hidden -PassThru
for ($i = 0; $i -lt 100 -and -not ((Test-Path $log) -and (Test-Path "$log.p")); $i++) { Start-Sleep -Milliseconds 200 }
if ($Case -eq 'desktop') {
  $p = Start-Process "$root\node_modules\electron\dist\electron.exe" "`"$root`"" -PassThru; Start-Sleep 25; Add-Content $log "$(Get-Date -Format HH:mm:ss.f) --- the model starts"
  Invoke-RestMethod http://127.0.0.1:11434/api/generate -Method Post -Body '{"model":"qwen2.5:0.5b","prompt":"hi","stream":false}' -TimeoutSec 90 | Out-Null
} elseif ($Case -eq 'old-alone') {
  foreach ($m in 'qwen2.5:0.5b', 'second') { Add-Content $log "$(Get-Date -Format HH:mm:ss.f) --- $m starts"; Invoke-RestMethod http://127.0.0.1:11434/api/generate -Method Post -Body "{`"model`":`"$m`",`"prompt`":`"hi`",`"stream`":false}" -TimeoutSec 90 | Out-Null; Start-Sleep 3 }
  Get-Process ollama, llama-server -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 1; Add-Content $log "$(Get-Date -Format HH:mm:ss.f) --- Ollama itself starts, the old way"
  node -e "require('child_process').spawn(process.env.OX,['serve'],{detached:true,stdio:'ignore',windowsHide:true}).unref()"; Start-Sleep 12
} else { node scripts/test-windows.mjs $dir $log; if ($LASTEXITCODE) { throw "nabih did not answer" } }
Start-Sleep 3; Set-Content $stop 1; Start-Sleep 2
Write-Host "== RESULT $Case"; Get-Content $log, "$log.p" | Sort-Object | Write-Host; Write-Host '== END'
$serve = Get-CimInstance Win32_Process | ? { $_.Name -eq 'ollama.exe' -and $_.CommandLine -match '\bserve\b' }
$console = Get-CimInstance Win32_Process | ? { $_.Name -match 'conhost|OpenConsole' -and $_.ParentProcessId -in $serve.ProcessId }
Write-Host "RESULT-OLLAMA $($serve.ProcessId) hidden console: $([bool]$console)"
$bad = Select-String -Path $log -Pattern 'WINDOW (CASCADIA|ConsoleWindow|PseudoConsole)'
Get-Process 'ollama*','electron*','llama*' -ErrorAction SilentlyContinue | Stop-Process -Force
# The way of before must open windows (else this test sees nothing); the others none, and Ollama has its hidden console.
if ($Case -eq 'old-alone') { if (-not $bad) { throw 'the test does not see the black windows' } }
elseif ($bad) { throw "$($bad.Count) black windows" }
elseif (-not $console) { throw 'Ollama has no hidden console: it will open black windows' }
exit 0
