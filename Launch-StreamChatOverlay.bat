@echo off
setlocal
cd /d "%~dp0"

if exist "dist\standalone\JadeUpdater.exe" (
  start "" "dist\standalone\JadeUpdater.exe"
  exit /b 0
)

if exist "dist\StreamChatOverlay.exe" (
  start "" "dist\StreamChatOverlay.exe"
  exit /b 0
)

call npm start
