@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or newer and reopen this file. & pause & exit /b 1)
node -e "require.resolve('express');require.resolve('lucide-static');require.resolve('sharp')" >nul 2>nul
if errorlevel 1 (
  call npm.cmd install
  if errorlevel 1 (pause & exit /b 1)
)
echo Open http://localhost:3020/ in your browser. Press Ctrl+C to stop.
node server.js
if errorlevel 1 pause
