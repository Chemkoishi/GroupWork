@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0runtime\node.exe" (
  "%~dp0runtime\node.exe" server/main.mjs --open
  if errorlevel 1 pause
  exit /b
)
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 or newer from https://nodejs.org/
  pause
  exit /b 1
)
node.exe server/main.mjs --open
if errorlevel 1 pause
