@echo off
rem CryptChat launcher: installs dependencies when some are missing, then starts the app.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERR] Node.js is required. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

set "CC_READY=1"
if not exist "node_modules\electron" set "CC_READY="
if not exist "node_modules\koffi" set "CC_READY="
if not defined CC_READY (
  echo [SYS] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERR] npm install failed.
    pause
    exit /b 1
  )
)

call npm start
