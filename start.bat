@echo off
chcp 65001 >nul 2>&1
setlocal EnableDelayedExpansion
title Chat-DeepSeek Local Start
cd /d "%~dp0"

echo CHECK >> deploy-debug.log
if not exist "dist\index.html" (
  node scripts/deploy-ui.mjs startNoBuild
  echo.
  pause
  exit /b 1
)

node scripts/deploy-ui.mjs startHeader
node scripts/serve.mjs
pause
