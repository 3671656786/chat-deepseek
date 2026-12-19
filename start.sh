#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f dist/index.html ]; then
  echo "  [X] 未找到构建产物 dist/index.html，请先运行 deploy.sh 构建"
  exit 1
fi

echo ""
echo "  ============================================================"
echo "     Chat-DeepSeek  本地启动"
echo "     服务地址: http://localhost:4173"
echo "     按 Ctrl+C 停止服务"
echo "  ============================================================"
echo ""

exec node scripts/serve.mjs
