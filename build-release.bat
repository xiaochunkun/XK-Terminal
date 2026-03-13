@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo   XK-Terminal Release Build
echo ========================================
echo.

cd /d "%~dp0"

echo [1/4] Cleaning Rust build artifacts...
cargo clean
if errorlevel 1 (
    echo ERROR: cargo clean failed
    pause
    exit /b 1
)

echo.
echo [2/4] Installing frontend dependencies...
cd apps\tauri
call npm install
if errorlevel 1 (
    echo ERROR: npm install failed
    pause
    exit /b 1
)

echo.
echo [3/4] Cleaning frontend dist...
if exist dist rmdir /s /q dist

echo.
echo [4/4] Building Tauri release (this may take a few minutes)...
call npx tauri build
if errorlevel 1 (
    echo ERROR: tauri build failed
    pause
    exit /b 1
)

echo.
echo ========================================
echo   Build Complete!
echo   Output: target\release\bundle\msi\
echo ========================================
echo.

cd /d "%~dp0"
dir target\release\bundle\msi\*.msi

pause
