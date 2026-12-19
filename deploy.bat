@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title Chat-DeepSeek 一键部署

echo.
echo  ==========================================
echo   Chat-DeepSeek 一键部署
echo  ==========================================
echo.

cd /d "%~dp0"

node -v >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js
    echo 请先安装 Node.js 22.12 或更高版本: https://nodejs.org/
    echo.
    pause
    exit /b 1
)
for /f "tokens=1 delims=v" %%v in ('node -v') do set NODE_VER=%%v
echo [OK] Node.js !NODE_VER!

pnpm -v >nul 2>nul
if errorlevel 1 (
    echo [安装] 未检测到 pnpm，正在安装...
    npm install -g pnpm
    if errorlevel 1 (
        echo [错误] pnpm 安装失败，请手动执行 npm install -g pnpm 后重试
        echo.
        pause
        exit /b 1
    )
)
for /f %%p in ('pnpm -v') do set PNPM_VER=%%p
echo [OK] pnpm !PNPM_VER!

echo.
echo [1/4] 安装依赖...
call pnpm install --frozen-lockfile
if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络后重试
    echo.
    pause
    exit /b 1
)
echo [OK] 依赖安装完成

echo.
echo [2/4] 类型检查...
call pnpm type
if errorlevel 1 (
    echo [警告] 类型检查未通过，仍继续构建
) else (
    echo [OK] 类型检查通过
)

echo.
echo [3/4] 构建静态站点...
call pnpm build
if errorlevel 1 (
    echo [错误] 构建失败
    echo.
    pause
    exit /b 1
)
echo [OK] 构建完成

echo.
echo [4/4] 打包为 zip...
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set VERSION=%%v
for /f "delims=" %%d in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd"') do set DATESTAMP=%%d
set ZIPNAME=chat-deepseek-v!VERSION!-!DATESTAMP!.zip
node scripts/package.mjs "!ZIPNAME!"
if errorlevel 1 (
    echo [警告] zip 打包失败，但 dist 目录已可直接使用
)

echo.
echo  ==========================================
echo   部署完成！
echo  ==========================================
echo.
echo  构建产物: %cd%\dist
echo  分发文件: %cd%\!ZIPNAME!
echo.
echo  使用方式:
echo   1. 将 dist 目录部署到任意静态服务器
echo   2. 或将 zip 解压后双击 index.html 本地使用
echo   3. 首次使用需在设置中填入自己的 API Key
echo.
set /p OPEN="是否在浏览器打开 index.html? (Y/N): "
if /i "!OPEN!"=="Y" start "" "%cd%\dist\index.html"

echo.
pause
