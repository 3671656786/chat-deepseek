@echo off
chcp 65001 >nul 2>&1
setlocal
title Chat-DeepSeek Auto
cd /d "%~dp0"
node scripts/auto.mjs install
echo.
pause
