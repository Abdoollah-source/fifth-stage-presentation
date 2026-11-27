@echo off
setlocal
cd /d "%~dp0"

powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:5173/ | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "MONOLITH Presentation Server" /min cmd /c npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
  powershell -NoProfile -Command "$end=(Get-Date).AddSeconds(30); do { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:5173/ | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 300 } } while ((Get-Date) -lt $end); exit 1"
  if errorlevel 1 (
    echo The presentation server did not start. Check that another server is not using port 5173.
    pause
    exit /b 1
  )
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --kiosk "http://127.0.0.1:5173/?presentation=1" --edge-kiosk-type=fullscreen
) else if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --kiosk "http://127.0.0.1:5173/?presentation=1" --edge-kiosk-type=fullscreen
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --kiosk "http://127.0.0.1:5173/?presentation=1"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --kiosk "http://127.0.0.1:5173/?presentation=1"
) else (
  echo Microsoft Edge or Google Chrome is required for full-screen presentation mode.
  pause
  exit /b 1
)
