#!/usr/bin/env bash
set -euo pipefail

# 兼容本地执行与 curl | bash 管道执行
if [ -f "$0" ]; then
  ROOT="$(cd "$(dirname "$0")" && pwd)"
  CMD="${1:-install}"
else
  ROOT="${1:-$HOME/chat-deepseek}"
  CMD="${2:-install}"
  if [ ! -f "$ROOT/package.json" ]; then
    echo "[INFO] 首次运行，克隆仓库到 $ROOT ..."
    mkdir -p "$ROOT"
    git clone --branch main https://github.com/3671656786/chat-deepseek.git "$ROOT"
  fi
fi

cd "$ROOT"
exec node scripts/auto.mjs "$CMD"
