#!/usr/bin/env bash
# =============================================================================
# restart_all.sh —— 完全重启脚本（停干净 → 清残留 → 按需重建 → 启动 → 端到端自检）
#
# 用法：
#   bash restart_all.sh                  # 完全重启（应用 + 基础设施）
#   bash restart_all.sh --app-only       # 只重启应用（Nexent 服务/前端/ops），保留数据库等
#   bash restart_all.sh --rebuild        # 重启前重建 ops-platform 前端（修改前端代码后用这个）
#   bash restart_all.sh --rebuild-all    # 同时重建 Nexent 前端与 ops 前端
#   bash restart_all.sh --check          # 只做健康检查，不停止/启动
#   bash restart_all.sh --no-wait        # 不等待，仅发出启动命令
#
# 适用场景：修改代码后页面打不开、端口被占用、服务显示在跑但实际不可用。
# =============================================================================
set -uo pipefail

BASE="${NEXENT_INFRA_BASE:-/home/ma-user/work/nexent-infra}"
ROOT="${PROJECT_ROOT:-/home/ma-user/work}"
NEXENT_ROOT="${NEXENT_ROOT:-$ROOT/nexent}"
OPS_ROOT="${OPS_ROOT:-$ROOT/ops-platform}"
LOG_DIR="$BASE/logs"
mkdir -p "$LOG_DIR"
REPORT="$LOG_DIR/restart-$(date +%Y%m%d-%H%M%S).log"
exec > >(tee -a "$REPORT") 2>&1

APP_ONLY=0
REBUILD=0
REBUILD_NEXENT=0
CHECK_ONLY=0
WAIT=1
for arg in "$@"; do
  case "$arg" in
    --app-only) APP_ONLY=1 ;;
    --rebuild) REBUILD=1 ;;
    --rebuild-all) REBUILD=1; REBUILD_NEXENT=1 ;;
    --check) CHECK_ONLY=1 ;;
    --no-wait) WAIT=0 ;;
    --help|-h) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "[restart] 未知参数: $arg（--help 查看用法）"; exit 2 ;;
  esac
done

step() { echo ""; echo "========== $* =========="; }
ok()   { echo "  [OK]   $*"; }
bad()  { echo "  [FAIL] $*"; }

# ---------- 定位 node/npm（兼容 conda / nvm / 系统安装） ----------
find_tool() {
  local name="$1"; shift
  if command -v "$name" >/dev/null 2>&1; then command -v "$name"; return 0; fi
  local p
  for p in "$@"; do [ -x "$p" ] && { echo "$p"; return 0; }; done
  for p in "$HOME"/anaconda3/bin/"$name" "$HOME"/miniconda3/bin/"$name" /usr/local/bin/"$name" /usr/bin/"$name"; do
    [ -x "$p" ] && { echo "$p"; return 0; }
  done
  return 1
}
NPM_BIN=$(find_tool npm "/modelarts/authoring/notebook-conda/envs/jp4/bin/npm" "$HOME"/.nvm/versions/node/*/bin/npm || true)
NODE_BIN=$(find_tool node "/modelarts/authoring/notebook-conda/envs/jp4/bin/node" "$HOME"/.nvm/versions/node/*/bin/node || true)
if [ -n "$NODE_BIN" ]; then export PATH="$(dirname "$NODE_BIN"):$PATH"; fi

# ---------- 自检函数 ----------
check_one() { # name url expected
  local name="$1" url="$2" expect="${3:-200}" code
  code=$(curl -s -L -m 8 -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || echo 000)
  if [ "$code" = "$expect" ]; then ok "$name ($url) HTTP $code"; return 0; fi
  bad "$name ($url) HTTP $code（期望 $expect）"; return 1
}
check_tcp() { # name port
  local name="$1" port="$2"
  if bash -c "echo > /dev/tcp/127.0.0.1/$port" 2>/dev/null; then ok "$name (:$port TCP)"; return 0; fi
  bad "$name (:$port TCP 不可达)"; return 1
}

verify_all() {
  step "端到端自检"
  local fail=0
  check_one "Nexent 前端" "http://localhost:3000/" 200 || fail=$((fail+1))
  check_one "Nexent config" "http://localhost:5010/health/ready" 200 || fail=$((fail+1))
  check_one "Nexent runtime" "http://localhost:5014/health/ready" 200 || fail=$((fail+1))
  check_tcp "Nexent MCP" 5011 || fail=$((fail+1))
  check_tcp "Nexent data_process" 5012 || fail=$((fail+1))
  check_one "Nexent gateway" "http://localhost:5013/health/ready" 200 || fail=$((fail+1))
  check_one "ops 健康检查" "http://localhost:8001/api/health" 200 || fail=$((fail+1))
  check_one "ops 进化质检台" "http://localhost:8001/qc-evolution" 200 || fail=$((fail+1))
  check_one "ops 质检决策中心" "http://localhost:8001/qc-demo" 200 || fail=$((fail+1))
  check_one "独立演示页" "http://localhost:8001/demo.html" 200 || fail=$((fail+1))

  # 登录 + 运行时接口（含 Nexent 六服务探测）
  local login runtime
  login=$(curl -s -m 8 -X POST http://localhost:8001/api/auth/login \
    -H 'Content-Type: application/json' -d '{"username":"admin","password":"123456"}' 2>/dev/null)
  local token
  token=$(echo "$login" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("token",""))' 2>/dev/null || true)
  if [ -n "$token" ]; then
    ok "ops 登录（admin/123456）"
    runtime=$(curl -s -m 8 http://localhost:8001/api/qc/runtime -H "Authorization: Bearer $token" 2>/dev/null)
    local online
    online=$(echo "$runtime" | python3 -c 'import sys,json;d=json.load(sys.stdin);print("true" if d.get("nexent",{}).get("online") else "false")' 2>/dev/null || echo false)
    if [ "$online" = "true" ]; then ok "Nexent 运行底座六服务在线"; else bad "Nexent 运行底座状态异常"; fail=$((fail+1)); fi
  else
    bad "ops 登录失败（admin/123456）"; fail=$((fail+1))
  fi

  echo ""
  if [ "$fail" = 0 ]; then
    echo "ALL GREEN —— 全部服务与页面可访问"
    echo "  平台入口：http://localhost:8001/qc-demo"
    echo "  进化质检台：http://localhost:8001/qc-evolution"
    echo "  Nexent：http://localhost:3000  (admin@opshub.cn / 123456)"
    echo "  ops：http://localhost:8001      (admin / 123456)"
    echo ""
    echo "  ※ 若通过 Trae/SSH 端口转发访问：服务重启后转发隧道可能失效，"
    echo "    请在端口面板重新连接 3000 / 8001（或重开 ssh -L 隧道）。"
    return 0
  else
    echo "✗ $fail 项检查失败"
    echo ""
    echo "—— 端口占用现状 ——"
    ss -ltnp 2>/dev/null | grep -E ':(3000|5010|5011|5012|5013|5014|8001|8765)[[:space:]]' || true
    echo ""
    echo "—— 最近日志（每项 15 行）——"
    for f in "$LOG_DIR"/api.log "$LOG_DIR"/frontend.log "$LOG_DIR"/gateway.log "$LOG_DIR"/web/frontend.log; do
      [ -f "$f" ] && { echo "### $f"; tail -15 "$f"; echo; }
    done
    echo "完整重启日志：$REPORT"
    return 1
  fi
}

if [ "$CHECK_ONLY" = 1 ]; then
  verify_all
  exit $?
fi

# ---------- 0. 构建（先构建，避免构建失败导致服务已停） ----------
if [ "$REBUILD" = 1 ]; then
  step "重建 ops-platform 前端"
  if [ -z "$NPM_BIN" ]; then bad "未找到 npm，无法构建"; exit 1; fi
  ( cd "$OPS_ROOT/frontend" && "$NPM_BIN" run build ) || { bad "ops 前端构建失败"; exit 1; }
  ok "ops 前端构建完成"
fi
if [ "$REBUILD_NEXENT" = 1 ]; then
  step "重建 Nexent 前端"
  [ -f "$BASE/env/nexent.env" ] && source "$BASE/env/nexent.env"
  if [ -z "$NPM_BIN" ]; then bad "未找到 npm，无法构建"; exit 1; fi
  ( cd "$NEXENT_ROOT/frontend" && rm -rf .next && HTTP_BACKEND=http://localhost:5013 WS_BACKEND=ws://localhost:5013 \
      RUNTIME_HTTP_BACKEND=http://localhost:5013 MINIO_ENDPOINT=http://localhost:9010 \
      PROJECT_CONFIG_DIR="$BASE/../nexent-data/project-config" NEXENT_AUTH_COOKIE_SECURE=false \
      MODEL_ENGINE_ENABLED=false "$NPM_BIN" run build ) || { bad "Nexent 前端构建失败"; exit 1; }
  ok "Nexent 前端构建完成"
fi

# ---------- 1. 完整停止 ----------
step "完整停止（清理残留进程）"
STOP_ARGS=(--force)
[ "$APP_ONLY" = 1 ] && STOP_ARGS+=(--app-only)
if ! bash "$BASE/scripts/stop_all.sh" "${STOP_ARGS[@]}"; then
  echo "[restart] ✗ 停止阶段失败：仍有端口未释放，已终止本次重启"
  echo "  请执行：bash $BASE/scripts/stop_all.sh --force --app-only 查看占用"
  exit 1
fi

# ---------- 2. 启动 ----------
step "启动全部服务"
if ! bash "$BASE/scripts/start_all.sh"; then
  echo "[restart] ✗ 启动阶段有服务未就绪"
  verify_all || true
  exit 1
fi

# ---------- 3. 自检 ----------
if [ "$WAIT" = 1 ]; then
  verify_all
else
  echo "已发出启动命令（--no-wait），稍后用 --check 自检"
fi
