@echo off
setlocal
cd /d "%~dp0"

if exist "dist\StreamChatOverlay-0.1.0.exe" (
  start "" "dist\StreamChatOverlay-0.1.0.exe"
) else (
  call npm start
)
