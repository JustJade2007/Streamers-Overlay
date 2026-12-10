@echo off
setlocal
cd /d "%~dp0"

if exist "dist\StreamChatOverlay-0.1.1.exe" (
  start "" "dist\StreamChatOverlay-0.1.1.exe"
  exit /b 0
)

for %%f in ("dist\StreamChatOverlay-*.exe") do (
  start "" "%%~ff"
  exit /b 0
)

call npm start
