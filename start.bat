@echo off
echo [1/3] Starting MongoDB Docker container...
docker start auravibe-mongo >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo Starting new MongoDB container...
    docker run -d --name auravibe-mongo -p 27017:27017 mongo:latest >nul 2>&1
)

echo [2/3] Launching FastAPI Backend on port 5000 in background...
powershell -Command "Start-Process -FilePath 'python' -ArgumentList '-m uvicorn server:app --host 0.0.0.0 --port 5000 --reload' -WorkingDirectory '%~dp0backend' -WindowStyle Hidden"

echo [3/3] Launching React Frontend on port 3000 in background...
powershell -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c npm start' -WorkingDirectory '%~dp0frontend' -WindowStyle Hidden"

echo.
echo All services started in the background (no popup windows)!
echo Web app will be accessible at: http://localhost:3000

