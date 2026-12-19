@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion
title Chat-DeepSeek Deploy
cd /d "%~dp0"

node scripts/deploy-ui.mjs header

set TOTAL=5
set STEP=0
set ZIPNAME=

rem ---- 1: environment ----
set /a STEP+=1
call :tick
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepEnv
node -v >nul 2>nul
if errorlevel 1 (
  call :fail errNode
  goto :summary
)
for /f "tokens=1 delims=v" %%v in ('node -v') do set NODEV=%%v
pnpm -v >nul 2>nul
if errorlevel 1 (
  node scripts/deploy-ui.mjs info pnpmInstalling
  npm install -g pnpm >nul 2>nul
  if errorlevel 1 (
    call :fail errPnpm
    goto :summary
  )
)
for /f %%p in ('pnpm -v') do set PNPMV=%%p
call :ok envOk 0 !NODEV! !PNPMV!

rem ---- 2: install ----
set /a STEP+=1
call :tick
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepInstall
call pnpm install --frozen-lockfile
if errorlevel 1 (
  call :fail errDeps
  goto :summary
)
call :elapsed_ok depsOk

rem ---- 3: typecheck ----
set /a STEP+=1
call :tick
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepType
call pnpm type
if errorlevel 1 (
  call :elapsed_warn typeWarn
) else (
  call :elapsed_ok typeOk
)

rem ---- 4: build ----
set /a STEP+=1
call :tick
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepBuild
call pnpm build
if errorlevel 1 (
  call :fail errBuild
  goto :summary
)
call :elapsed_ok buildOk

rem ---- 5: package ----
set /a STEP+=1
call :tick
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepZip
for /f "tokens=2 delims= " %%v in ('node scripts/package.mjs') do set ZIPNAME=%%v
if not defined ZIPNAME (
  call :elapsed_warn zipWarn
) else (
  call :ok zipMade !ZIPNAME!
)

:summary
node scripts/deploy-ui.mjs summary %STEP% %TOTAL% "%cd%" "!ZIPNAME!"
echo.
pause
exit /b 0

:tick
for /f "tokens=1-3 delims=:.," %%a in ("%time%") do set /a T0=%%a*3600+%%b*60+%%c
exit /b 0

:elapsed
for /f "tokens=1-3 delims=:.," %%a in ("%time%") do set /a T1=%%a*3600+%%b*60+%%c
set /a ELAPSED=T1-T0
if !ELAPSED! LSS 0 set /a ELAPSED+=86400
exit /b 0

:elapsed_ok
call :elapsed
node scripts/deploy-ui.mjs ok %~1 !ELAPSED!
exit /b 0

:elapsed_warn
call :elapsed
node scripts/deploy-ui.mjs warn %~1 !ELAPSED!
exit /b 0

:fail
call :elapsed
node scripts/deploy-ui.mjs fail %~1 !ELAPSED!
exit /b 0
