@echo off
echo =======================================================
echo   STARTING SARATHI BACKEND & FRONTEND SERVERS
echo =======================================================
echo.
echo [1/2] Starting FastAPI Backend on Port 8000...
start "SARATHI Backend (Port 8000)" cmd /k "cd /d "%~dp0backend" && python -u app.py"

timeout /t 2 /nobreak >nul

echo [2/2] Starting Vite Frontend on Port 3000...
start "SARATHI Frontend (Port 3000)" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo.
echo All servers launched in separate terminal windows!
echo - Website: http://localhost:3000
echo - Backend: http://localhost:8000
