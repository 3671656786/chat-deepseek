#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo ""
echo "=========================================="
echo "  Chat-DeepSeek 一键部署"
echo "=========================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 22.12 或更高版本: https://nodejs.org/"
  exit 1
fi
echo "[OK] Node.js $(node -v)"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[安装] 未检测到 pnpm，正在安装..."
  npm install -g pnpm
fi
echo "[OK] pnpm $(pnpm -v)"

echo ""
echo "[1/4] 安装依赖..."
pnpm install --frozen-lockfile
echo "[OK] 依赖安装完成"

echo ""
echo "[2/4] 类型检查..."
if pnpm type; then echo "[OK] 类型检查通过"; else echo "[警告] 类型检查未通过，仍继续构建"; fi

echo ""
echo "[3/4] 构建静态站点..."
pnpm build
echo "[OK] 构建完成"

echo ""
echo "[4/4] 打包为 zip..."
VERSION=$(node -p "require('./package.json').version")
DATESTAMP=$(date +%Y%m%d)
ZIPNAME="chat-deepseek-v${VERSION}-${DATESTAMP}.zip"
node scripts/package.mjs "$ZIPNAME"

echo ""
echo "=========================================="
echo "  部署完成！"
echo "=========================================="
echo ""
echo "  构建产物: $(pwd)/dist"
echo "  分发文件: $(pwd)/${ZIPNAME:-（未打包）}"
echo ""
echo "  使用方式:"
echo "   1. 将 dist 目录部署到任意静态服务器"
echo "   2. 或将 zip 解压后双击 index.html 本地使用"
echo "   3. 首次使用需在设置中填入自己的 API Key"
echo ""
