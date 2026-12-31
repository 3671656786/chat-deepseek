@echo off
chcp 65001 >nul 2>&1
setlocal
title Chat-DeepSeek PM2
cd /d "%~dp0"
node scripts/auto.mjs pm2
echo.
pause
