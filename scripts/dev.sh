#!/usr/bin/env bash
# 本地 debug 启动脚本（后端 FastAPI + 前端 Vite），两个服务各开一个终端。
#
#   ./scripts/dev.sh api    后端 :8000 —— uvicorn --reload --log-level debug
#   ./scripts/dev.sh web    前端 :5173 —— Vite HMR，/api 代理到 127.0.0.1:8000
#
# 端口写死：8000 与 frontend/vite.config.ts 里的 proxy 目标一致。要改端口得
# 同时改那个文件，否则前端 /api 会静默指向旧后端，看起来像接口坏了。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BOLD=$'\033[1m'; RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; RST=$'\033[0m'
ok()   { printf '%s✓%s %s\n' "$GRN" "$RST" "$*"; }
warn() { printf '%s!%s %s\n' "$YEL" "$RST" "$*"; }
die()  { printf '%s✗%s %s\n' "$RED" "$RST" "$*" >&2; exit 1; }
step() { printf '\n%s== %s ==%s\n' "$BOLD" "$*" "$RST"; }

# 打印文件顶部的注释块（用法说明只维护这一份）。
usage() { awk 'NR>1 { if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print }' "$0"; }

# 端口被占用时回显监听者；Windows netstat 末列是 PID。
# netstat -ano 的本地地址在第 2 列（第 1 列是协议名），ss -ltn 在第 4 列。
# 锚定行尾的 ":端口"，避免把 18000 之类的端口误判成 8000。
port_owner() {
  local port="$1"
  if command -v netstat >/dev/null 2>&1; then
    netstat -ano 2>/dev/null | awk -v p=':'"$port"'$' '$2 ~ p && /LISTEN/ {print $NF; exit}'
  elif command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk -v p=':'"$port"'$' '$4 ~ p {print "(ss)"; exit}'
  fi
}

require_free_port() {
  local port="$1" owner
  owner="$(port_owner "$port" || true)"
  [ -z "$owner" ] || die "端口 $port 已被占用（监听 PID $owner）—— 先停掉它再起"
}

venv_python() {
  if [ -x "$ROOT/.venv/Scripts/python.exe" ]; then
    printf '%s\n' "$ROOT/.venv/Scripts/python.exe"
  elif [ -x "$ROOT/.venv/bin/python" ]; then
    printf '%s\n' "$ROOT/.venv/bin/python"
  else
    die "找不到 .venv —— 先建虚拟环境并装依赖（见 README「本地开发」）"
  fi
}

cmd_api() {
  local py
  py="$(venv_python)"
  [ -f "$ROOT/.env" ] || die "缺 .env —— 先 cp .env.example .env，并在单引号内填 ADMIN_PASSWORD（12–128 字符）"
  require_free_port 8000
  step "后端 http://127.0.0.1:8000 （reload + log-level debug）"
  exec "$py" -m uvicorn skillhub.main:app --env-file .env \
    --host 127.0.0.1 --port 8000 --reload --log-level debug
}

cmd_web() {
  command -v pnpm >/dev/null 2>&1 || die "缺 pnpm —— 前端需要 Node.js 22 + pnpm 10"
  [ -d "$ROOT/frontend/node_modules" ] \
    || die "缺 frontend/node_modules —— 先 cd frontend && pnpm install --frozen-lockfile"
  require_free_port 5173
  if command -v curl >/dev/null 2>&1 \
     && ! curl -s -o /dev/null --max-time 2 http://127.0.0.1:8000/healthz; then
    warn "后端 :8000 没响应 —— 另开一个终端跑 ./scripts/dev.sh api，否则前端所有 /api 都会失败"
  fi
  step "前端 http://127.0.0.1:5173 （HMR，/api → 127.0.0.1:8000）"
  cd "$ROOT/frontend"
  exec pnpm dev --strictPort --port 5173 --host 127.0.0.1
}

case "${1:-}" in
  api) cmd_api ;;
  web) cmd_web ;;
  *)   usage; exit 1 ;;
esac
