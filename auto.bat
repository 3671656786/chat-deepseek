@echo off
chcp 65001 >nul 2>&1
setlocal
title Chat-DeepSeek Auto
cd /d "%~dp0"
echo [INFO] Refreshing auto update script...
curl -fsSL "https://raw.githubusercontent.com/3671656786/chat-deepseek/main/scripts/auto.mjs?ts=%RANDOM%" -o "scripts\auto.mjs.tmp" 2>nul
if exist "scripts\auto.mjs.tmp" (
  move /Y "scripts\auto.mjs.tmp" "scripts\auto.mjs" >nul 2>&1
  echo [OK] Auto update script refreshed
)
node scripts/auto.mjs install
echo.
pause
