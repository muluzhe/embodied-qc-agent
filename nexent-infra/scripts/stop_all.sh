#!/usr/bin/env bash
# =============================================================================
# stop_all.sh —— 完整停止脚本（含残留进程清理与端口释放校验）
#
# 用法：
#   bash stop_all.sh                # 停止应用 + 基础设施（完全停止）
#   bash stop_all.sh --app-only     # 只停应用（Nexent 5 服务 / 前端 / ops），保留 PG/ES/Redis/MinIO
#   bash stop_all.sh --force        # 先 TERM，8 秒不退则 KILL（默认开启）
#   bash stop_all.sh --quiet        # 精简输出
#
# 与旧版差异：
#   1) 先按 PID 文件杀，再按端口杀，最后按项目进程特征兜底；
#   2) 杀进程组（setsid 启动的服务含 celery 等子进程）；
#   3) 停完逐个校验端口是否真正释放，未释放自动升级 KILL，仍占用则非 0 退出；
#   4) 清理失效 PID 文件，避免下一次启动误判"已在运行"。
# =============================================================================
set -uo pipefail

BASE="${NEXENT_INFRA_BASE:-/home/ma-user/work/nexent-infra}"
NEXENT_ROOT="${NEXENT_ROOT:-/home/ma-user/work/nexent}"
OPS_ROOT="${OPS_ROOT:-/home/ma-user/work/ops-platform}"
SERVICES_DIR="$BASE/services"
LOG_DIR="$BASE/logs"
mkdir -p "$SERVICES_DIR" "$LOG_DIR"

APP_ONLY=0
FORCE=1
QUIET=0
for arg in "$@"; do
  case "$arg" in
    --app-only|--keep-infra) APP_ONLY=1 ;;
    --force) FORCE=1 ;;
    --no-force) FORCE=0 ;;
    --quiet|-q) QUIET=1 ;;
    --help|-h)
      sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "[stop] 未知参数: $arg（--help 查看用法）"; exit 2 ;;
  esac
done

log() { [ "$QUIET" = 1 ] || echo "$@"; }

APP_PORTS=(3000 5010 5011 5012 5013 5014 8001 8765)
INFRA_PORTS=(5434 9210 6379 9010 9011)
TARGET_PORTS=("${APP_PORTS[@]}")
[ "$APP_ONLY" = 0 ] && TARGET_PORTS+=("${INFRA_PORTS[@]}")

MY_PGID=$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')

pids_on_port() {
  local port="$1"
  ss -ltnp 2>/dev/null | grep -E "[:.]${port}[[:space:]]" | grep -oP 'pid=\K[0-9]+' | sort -u
}

kill_tree() {
  local pid="$1" sig="${2:-TERM}"
  [ -d "/proc/$pid" ] || return 0
  local pgid
  pgid=$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')
  # 只对独立会话（setsid 启动，pgid==pid）杀进程组，避免误杀当前脚本所在组
  if [ -n "$pgid" ] && [ "$pgid" = "$pid" ] && [ "$pgid" != "$MY_PGID" ]; then
    kill "-$sig" -- "-$pgid" 2>/dev/null && return 0
  fi
  pkill "-$sig" -P "$pid" 2>/dev/null || true
  kill "-$sig" "$pid" 2>/dev/null || true
}

kill_by_port() {
  local port="$1" name="$2" any=0
  local pids
  pids=$(pids_on_port "$port")
  for p in $pids; do
    any=1
    log "[stop] $name (:$port) -> TERM pid $p"
    kill_tree "$p" TERM
  done
  [ "$any" = 0 ] && log "[stop] $name (:$port) 未运行"
}

kill_pattern() {
  local pattern="$1" label="$2"
  local pids
  pids=$(pgrep -f "$pattern" 2>/dev/null | grep -v -E "^($$|$PPID)$" | sort -u || true)
  for p in $pids; do
    log "[stop] 兜底清理 $label (pid $p)"
    kill_tree "$p" TERM
  done
}

port_busy() { ss -ltn 2>/dev/null | grep -qE "[:.]${1}[[:space:]]"; }

log "========== [1/3] 停止应用服务 =========="
# 1) PID 文件精确杀
for pf in "$SERVICES_DIR"/*.pid; do
  [ -f "$pf" ] || continue
  pid=$(cat "$pf" 2>/dev/null || true)
  if [ -n "${pid:-}" ] && [ -d "/proc/$pid" ]; then
    log "[stop] pidfile $(basename "$pf") -> TERM pid $pid"
    kill_tree "$pid" TERM
  fi
  rm -f "$pf"
done
# 2) 端口杀
kill_by_port 8765 ops-mcp
kill_by_port 8001 ops-api
kill_by_port 3000 nexent-frontend
kill_by_port 5013 nexent-gateway
kill_by_port 5012 nexent-data_process
kill_by_port 5011 nexent-mcp
kill_by_port 5014 nexent-runtime
kill_by_port 5010 nexent-config
# 3) 特征兜底（仅限本项目路径/模块，避免误杀）
kill_pattern "$NEXENT_ROOT/backend/.venv/bin/python -m backend.http." "Nexent backend"
kill_pattern "$NEXENT_ROOT/frontend.*node server.js" "Nexent frontend"
kill_pattern "uvicorn api:app.*8001" "ops API"
kill_pattern "ops-platform/backend.*mcp_server.py" "ops MCP"
kill_pattern "celery.*nexent" "Nexent celery workers"

if [ "$APP_ONLY" = 0 ]; then
  log "========== [2/3] 停止基础设施 =========="
  kill_by_port 9210 elasticsearch
  kill_by_port 9011 minio-console
  kill_by_port 9010 minio
  kill_by_port 5434 postgresql
  kill_by_port 6379 redis
else
  log "========== [2/3] 保留基础设施（--app-only）=========="
fi

log "========== [3/3] 端口释放校验 =========="
sleep 2
BUSY=()
for port in "${TARGET_PORTS[@]}"; do
  if port_busy "$port"; then
    pids=$(pids_on_port "$port")
    for p in $pids; do
      log "[stop] 端口 $port 仍被占用，KILL pid $p"
      kill_tree "$p" KILL
    done
  fi
done

# 再等待最多 10 秒
for i in $(seq 1 20); do
  BUSY=()
  for port in "${TARGET_PORTS[@]}"; do port_busy "$port" && BUSY+=("$port"); done
  [ ${#BUSY[@]} -eq 0 ] && break
  sleep 0.5
done

if [ ${#BUSY[@]} -gt 0 ]; then
  echo "[stop] ✗ 端口仍被占用: ${BUSY[*]}"
  echo "[stop] 占用详情："
  ss -ltnp 2>/dev/null | grep -E "[:.]($(IFS='|'; echo "${BUSY[*]}"))[[:space:]]" || true
  echo "[stop] 如为其他用户进程，请手动确认：sudo ss -ltnp | grep -E '${BUSY[*]}'"
  exit 1
fi

# 清理可能残留的 PID 文件
rm -f "$SERVICES_DIR"/*.pid 2>/dev/null || true
log ""
log "[stop] ✓ 全部目标端口已释放：${TARGET_PORTS[*]}"
[ "$APP_ONLY" = 0 ] && log "[stop] 数据保留在 $BASE/services/ 与 $BASE/data/"
log "[stop] 重新启动：bash $BASE/scripts/start_all.sh"
