#!/usr/bin/env bash
set -uo pipefail

cd "$(dirname "$0")"

if [ -t 1 ]; then
  C_CYAN=$'\033[36m'; C_GREEN=$'\033[32m'; C_RED=$'\033[31m'
  C_YELLOW=$'\033[33m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'; C_NC=$'\033[0m'
else
  C_CYAN=''; C_GREEN=''; C_RED=''; C_YELLOW=''; C_BOLD=''; C_DIM=''; C_NC=''
fi

TOTAL=5
STEP_NO=0
STEP_NAME=''
STEP_START=0
NAMES=(); STATES=(); DURATIONS=()
ZIPNAME=''
START_ALL=$(date +%s)

hr() { printf '%b\n' "${C_DIM}  ────────────────────────────────────────${C_NC}"; }

title() {
  printf '\n%b\n' "${C_CYAN}  ╔══════════════════════════════════════════════╗${C_NC}"
  printf '%b\n' "${C_CYAN}  ║${C_NC} ${C_BOLD}  Chat-DeepSeek  一键部署${C_NC}                    ${C_CYAN}║${C_NC}"
  printf '%b\n' "${C_CYAN}  ║${C_NC} ${C_DIM}  从源码到可用成品，自动完成全部步骤${C_NC}          ${C_CYAN}║${C_NC}"
  printf '%b\n' "${C_CYAN}  ╚══════════════════════════════════════════════╝${C_NC}"
  echo ""
}

begin() {
  STEP_NO=$((STEP_NO+1))
  STEP_NAME="$1"
  STEP_START=$(date +%s)
  printf '\n%b\n' "${C_BOLD}  ▸ [$STEP_NO/$TOTAL] $STEP_NAME${C_NC}"
}

finish() {
  local state="$1" msg="$2"
  local dur=$(( $(date +%s) - STEP_START ))
  NAMES+=("$STEP_NAME"); STATES+=("$state"); DURATIONS+=("${dur}s")
  case "$state" in
    ok)   printf '    %b✓%b %s  %b(%ss)%b\n' "$C_GREEN" "$C_NC" "$msg" "$C_DIM" "$dur" "$C_NC" ;;
    warn) printf '    %b!%b %s  %b(%ss)%b\n' "$C_YELLOW" "$C_NC" "$msg" "$C_DIM" "$dur" "$C_NC" ;;
    fail) printf '    %b✗%b %s  %b(%ss)%b\n' "$C_RED" "$C_NC" "$msg" "$C_DIM" "$dur" "$C_NC" ;;
  esac
}

summary() {
  local total=$(( $(date +%s) - START_ALL ))
  echo ""; hr
  printf '%b\n' "${C_BOLD}  部署汇总${C_NC}"
  hr
  printf '    %-16s %-10s %s\n' '步骤' '状态' '耗时'
  hr
  for i in "${!NAMES[@]}"; do
    case "${STATES[$i]}" in
      ok)   s="${C_GREEN}✓ 完成${C_NC}" ;;
      warn) s="${C_YELLOW}! 警告${C_NC}" ;;
      fail) s="${C_RED}✗ 失败${C_NC}" ;;
    esac
    printf '    %-16s %b %6s\n' "${NAMES[$i]}" "$s" "${DURATIONS[$i]}"
  done
  hr
  printf '    总耗时: %ss\n' "$total"
  echo ""
  printf '    构建产物: %s/dist\n' "$(pwd)"
  [ -n "$ZIPNAME" ] && printf '    分发文件: %s/%s\n' "$(pwd)" "$ZIPNAME"
  echo ""
  printf '    %b使用:%b 解压 zip 双击 index.html，或把 dist 部署到静态服务器\n' "$C_BOLD" "$C_NC"
  printf '    %b注意:%b 首次使用需在设置中填入自己的 API Key\n' "$C_BOLD" "$C_NC"
  printf '    %b发布:%b push 到 GitHub 后由 Auto Release 自动发版，可在 Releases 页查看状态\n' "$C_BOLD" "$C_NC"
  echo ""
}

fail_exit() { finish fail "$1"; summary; exit 1; }

title

begin "检查运行环境"
if ! command -v node >/dev/null 2>&1; then fail_exit "未检测到 Node.js，请先安装 22.12+"; fi
NODE_V=$(node -v)
if ! command -v pnpm >/dev/null 2>&1; then
  printf '    %b· 未检测到 pnpm，正在安装...%b\n' "$C_YELLOW" "$C_NC"
  npm install -g pnpm >/dev/null 2>&1 || fail_exit "pnpm 安装失败"
fi
finish ok "Node.js $NODE_V · pnpm $(pnpm -v)"

begin "安装项目依赖"
pnpm install --frozen-lockfile && finish ok "依赖就绪" || fail_exit "依赖安装失败，请检查网络"

begin "类型检查"
pnpm type && finish ok "TypeScript 类型检查通过" || finish warn "类型检查未通过，继续构建"

begin "构建静态站点"
pnpm build && finish ok "构建完成" || fail_exit "构建失败"

begin "打包分发 zip"
VERSION=$(node -p "require('./package.json').version")
DATESTAMP=$(date +%Y%m%d)
ZIPNAME="chat-deepseek-v${VERSION}-${DATESTAMP}.zip"
node scripts/package.mjs "$ZIPNAME" && finish ok "$ZIPNAME" || fail_exit "zip 打包失败"

summary

if [ -t 0 ]; then
  printf '  在浏览器打开构建结果？[y/N] '
  read -r ans || ans=''
  case "$ans" in
    [yY]*)
      if command -v open >/dev/null 2>&1; then open dist/index.html
      elif command -v xdg-open >/dev/null 2>&1; then xdg-open dist/index.html
      fi ;;
  esac
fi
