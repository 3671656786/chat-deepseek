@echo off
chcp 65001 >nul 2>&1
setlocal EnableDelayedExpansion
title Chat-DeepSeek Deploy
cd /d "%~dp0"

set LOG=deploy-debug.log
echo START %DATE% %TIME% > "%LOG%"

echo HEADER >> "%LOG%"
node scripts/deploy-ui.mjs header

set TOTAL=5
set STEP=0
set ZIPNAME=

echo STEP1 >> "%LOG%"
set /a STEP+=1
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepEnv
where node >nul 2>nul
if errorlevel 1 (
  echo NODE_MISSING >> "%LOG%"
  node scripts/deploy-ui.mjs fail errNode
  goto SUMMARY
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo PNPM_INSTALL >> "%LOG%"
  node scripts/deploy-ui.mjs info pnpmInstalling
  npm install -g pnpm
  if errorlevel 1 (
    echo PNPM_FAIL >> "%LOG%"
    node scripts/deploy-ui.mjs fail errPnpm
    goto SUMMARY
  )
)
for /f "delims=v" %%v in ('node -v') do set NODEV=%%v
for /f %%p in ('pnpm -v') do set PNPMV=%%p
echo ENV_OK >> "%LOG%"
node scripts/deploy-ui.mjs ok envOk 0 !NODEV! !PNPMV!

echo STEP2 >> "%LOG%"
set /a STEP+=1
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepInstall
call pnpm install --frozen-lockfile
if errorlevel 1 (
  echo DEPS_FAIL >> "%LOG%"
  node scripts/deploy-ui.mjs fail errDeps
  goto SUMMARY
)
echo DEPS_OK >> "%LOG%"
node scripts/deploy-ui.mjs ok depsOk

echo STEP3 >> "%LOG%"
set /a STEP+=1
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepType
call pnpm type
if errorlevel 1 (
  echo TYPE_FAIL >> "%LOG%"
  node scripts/deploy-ui.mjs warn typeWarn
) else (
  echo TYPE_OK >> "%LOG%"
  node scripts/deploy-ui.mjs ok typeOk
)

echo STEP4 >> "%LOG%"
set /a STEP+=1
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepBuild
call pnpm build
if errorlevel 1 (
  echo BUILD_FAIL >> "%LOG%"
  node scripts/deploy-ui.mjs fail errBuild
  goto SUMMARY
)
echo BUILD_OK >> "%LOG%"
node scripts/deploy-ui.mjs ok buildOk

echo STEP5 >> "%LOG%"
set /a STEP+=1
node scripts/deploy-ui.mjs step %STEP% %TOTAL% stepZip
for /f "tokens=2 delims= " %%v in ('node scripts/package.mjs') do set ZIPNAME=%%v
if not defined ZIPNAME (
  echo ZIP_WARN >> "%LOG%"
  node scripts/deploy-ui.mjs warn zipWarn
) else (
  echo ZIP_OK >> "%LOG%"
  node scripts/deploy-ui.mjs ok zipMade !ZIPNAME!
)

:SUMMARY
echo SUMMARY >> "%LOG%"
node scripts/deploy-ui.mjs summary %STEP% %TOTAL% "%cd%" "!ZIPNAME!"
node scripts/deploy-ui.mjs launch
set "ANS="
set /p "ANS="
if /i "!ANS!"=="y" (
  start "Chat-DeepSeek Local" cmd /k "node scripts/serve.mjs"
  start "" http://localhost:4173
  node scripts/deploy-ui.mjs launched
)
echo DONE >> "%LOG%"
echo.
pause
