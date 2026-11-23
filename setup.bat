@echo off
title ASCII Rotoscope Studio - Setup & Launch
cd /d "%~dp0"

echo ============================================
echo  ASCII Rotoscope Studio
echo  Zero-Dependency WebGL 2 Rotoscope
echo ============================================
echo.

:: Check for python
where python >nul 2>&1
if errorlevel 1 (
    where python3 >nul 2>&1
    if errorlevel 1 (
        echo [ERROR] Python not found in PATH.
        echo Please install Python from https://python.org
        echo Then run this script again, OR simply double-click index.html.
        echo.
        pause
        exit /b 1
    )
    set PY=python3
) else (
    set PY=python
)

echo [OK] Python found: %PY%
echo [INFO] Starting local static server on port 8080...
echo [INFO] Folder: %~dp0
echo.

start %PY% -m http.server 8080

:: Wait briefly for the server to bind
timeout /t 2 >nul

echo [INFO] Opening http://localhost:8080/index.html ...
start "" "http://localhost:8080/index.html"

echo.
echo Server is running. Press Ctrl+C in the server window to stop.
echo.
pause