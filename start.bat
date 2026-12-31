@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Nabih
if not exist node_modules (
  echo [Nabih] First launch: installing dependencies...
  call npm install
)
rem Open the browser a few seconds after the server starts.
start "" /b cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:3000"
call npm run dev
pause
