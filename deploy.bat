@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title Chat-DeepSeek 一键部署
cd /d "%~dp0"

set TOTAL=6
set STEPNO=0
set ZIPNAME=

echo.
echo   ============================================================
echo      Chat-DeepSeek  一键部署
echo      从源码到可用成品，自动完成全部步骤
echo   ============================================================
echo.

call :begin "检查运行环境"
node -v >nul 2>nul
if errorlevel 1 call :fail "未检测到 Node.js，请先安装 22.12 或更高版本"
for /f "delims=v" %%v in ('node -v') do set NODEV=%%v

pnpm -v >nul 2>nul
if errorlevel 1 (
  echo       - 未检测到 pnpm，正在安装...
  npm install -g pnpm >nul 2>nul
  if errorlevel 1 call :fail "pnpm 安装失败，请手动执行 npm install -g pnpm"
)
for /f %%p in ('pnpm -v') do set PNPMV=%%p
call :ok "Node.js !NODEV!  /  pnpm !PNPMV!"

call :begin "安装项目依赖"
call pnpm install --frozen-lockfile
if errorlevel 1 call :fail "依赖安装失败，请检查网络后重试"
call :ok "依赖就绪"

call :begin "类型检查"
call pnpm type
if errorlevel 1 (
  call :warn "类型检查未通过，仍继续构建"
) else (
  call :ok "TypeScript 类型检查通过"
)

call :begin "构建静态站点"
call pnpm build
if errorlevel 1 call :fail "构建失败"
call :ok "构建完成"

call :begin "打包分发 zip"
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set VERSION=%%v
for /f "delims=" %%d in ('node -e "console.log(new Date().toISOString().slice(0,10).replace(/-/g,''))"') do set DATESTAMP=%%d
set ZIPNAME=chat-deepseek-v!VERSION!-!DATESTAMP!.zip
node scripts/package.mjs "!ZIPNAME!"
if errorlevel 1 (
  call :warn "zip 打包失败，但 dist 目录已可直接使用"
  set ZIPNAME=
) else (
  call :ok "!ZIPNAME!"
)

call :summary

set /p OPEN="  在浏览器打开构建结果？[Y/N]: "
if /i "!OPEN!"=="Y" start "" "%cd%\dist\index.html"
echo.
pause
exit /b 0

:begin
set /a STEPNO+=1
set "S%STEPNO%_NAME=%~1"
for /f %%t in ('node -e "console.log(Math.floor(Date.now()/1000))"') do set "S%STEPNO%_START=%%t"
echo.
echo   [%STEPNO%/%TOTAL%] %~1
exit /b 0

:stamp
for /f %%t in ('node -e "console.log(Math.floor(Date.now()/1000))"') do set "NOW=%%t"
set /a DUR=NOW-S%STEPNO%_START
set "S%STEPNO%_DUR=!DUR!s"
exit /b 0

:ok
call :stamp
set "S%STEPNO%_STATE=OK"
echo       [OK] %~1  (!DUR!s^)
exit /b 0

:warn
call :stamp
set "S%STEPNO%_STATE=WARN"
echo       [!] %~1  (!DUR!s^)
exit /b 0

:fail
call :stamp
set "S%STEPNO%_STATE=FAIL"
echo       [X] %~1  (!DUR!s^)
call :summary
echo.
pause
exit /b 1

:summary
echo.
echo   ------------------------------------------------------------
echo     部署汇总
echo   ------------------------------------------------------------
for /l %%i in (1,1,%STEPNO%) do (
  if "!S%%i_STATE!"=="OK" set ST=[OK]
  if "!S%%i_STATE!"=="WARN" set ST=[!]
  if "!S%%i_STATE!"=="FAIL" set ST=[X]
  echo    %%i. !S%%i_NAME!  !ST!  !S%%i_DUR!
)
echo   ------------------------------------------------------------
echo.
echo      构建产物: %cd%\dist
if defined ZIPNAME echo      分发文件: %cd%\!ZIPNAME!
echo.
echo      使用: 解压 zip 双击 index.html，或把 dist 部署到静态服务器
echo      注意: 首次使用需在设置中填入自己的 API Key
echo      发布: push 到 GitHub 后由 Auto Release 自动发版，可在 Releases 页查看状态
echo.
exit /b 0
