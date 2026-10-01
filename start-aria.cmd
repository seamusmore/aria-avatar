@echo off
setlocal
if not exist "%~dp0app\node_modules\electron\dist\electron.exe" (
  echo Run npm install in the app directory first.
  pause
  exit /b 1
)
start "" "%~dp0app\node_modules\electron\dist\electron.exe" "%~dp0app"
