#!/usr/bin/env bash
set -euo pipefail

RAW_BASE="https://raw.githubusercontent.com/3671656786/chat-deepseek/main"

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
  # 关键：管道执行时先强制刷新核心更新脚本，否则本地旧版 auto.mjs 会跳过自身更新形成死循环
  echo "[INFO] 刷新自动更新脚本 ..."
  if curl -fsSL "${RAW_BASE}/scripts/auto.mjs?ts=$(date +%s)" -o "$ROOT/scripts/auto.mjs.tmp" 2>/dev/null; then
    mv -f "$ROOT/scripts/auto.mjs.tmp" "$ROOT/scripts/auto.mjs"
    echo "[OK] 自动更新脚本已刷新为最新版"
  else
    rm -f "$ROOT/scripts/auto.mjs.tmp"
    echo "[WARN] 刷新脚本失败，回退使用本地版本"
  fi
fi

cd "$ROOT"
exec node scripts/auto.mjs "$CMD"
