@echo off
setlocal
cd /d "%~dp0"

powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:5173/ | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "MONOLITH Dev Server" /min cmd /c npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
  powershell -NoProfile -Command "$end=(Get-Date).AddSeconds(30); do { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:5173/ | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 300 } } while ((Get-Date) -lt $end); exit 1"
  if errorlevel 1 (
    echo The dev server did not start. Check the server window for details.
    pause
    exit /b 1
  )
)
start "" "http://127.0.0.1:5173/"
