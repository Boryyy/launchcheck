@echo off
cd /d "%~dp0"
curl.exe -fsS -o NUL http://127.0.0.1:4178/ 2>NUL
if errorlevel 1 (
  echo Starting Launchcheck...
  start "Launchcheck server" /min node server.js
  timeout /t 3 /nobreak >NUL
)
start "" http://127.0.0.1:4178/
