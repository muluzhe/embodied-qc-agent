#!/usr/bin/env bash
# =============================================================================
# deploy_all.sh —— 一键部署脚本（多部署方式 + 环境自检 + 依赖安装 + 初始化 + 启动自检）
#
# 支持三种部署方式：
#   native   原生部署（当前昇腾服务器方式）：Python venv + Node 构建 + 本机服务
#   docker   Docker Compose 部署：Nexent 官方镜像 + ops-platform 源码构建
#   external 外部 Nexent 模式：只部署 ops-platform，连接已有 Nexent 网关
#
# 用法：
#   bash deploy_all.sh                          # 自动识别平台与部署方式
#   bash deploy_all.sh --mode native            # 强制原生
#   bash deploy_all.sh --mode docker            # 强制 Docker Compose
#   bash deploy_all.sh --mode external --nexent-url http://10.0.0.8:5013
#   bash deploy_all.sh --mode native --skip-build --no-start   # 只准备环境
#   bash deploy_all.sh --dry-run                # 只打印计划，不动环境
#
# 常用参数：
#   --skip-deps       跳过 Python / Node 依赖安装
#   --skip-build      跳过前端构建
#   --no-start        准备完成后不启动
#   --with-nexent     原生模式下一并准备 Nexent 后端 venv 与前端依赖
#   --yes             非交互（默认）
# =============================================================================
set -uo pipefail

ROOT="${PROJECT_ROOT:-/home/ma-user/work}"
BASE="${NEXENT_INFRA_BASE:-$ROOT/nexent-infra}"
OPS_ROOT="${OPS_ROOT:-$ROOT/ops-platform}"
NEXENT_ROOT="${NEXENT_ROOT:-$ROOT/nexent}"
DATA_ROOT="${EMBODIED_QC_DATA:-$ROOT/embodied-qc/data}"
ENV_FILE="$BASE/env/nexent.env"
ENV_EXAMPLE="$BASE/env/nexent.env.example"
LOG_DIR="$BASE/logs"
mkdir -p "$LOG_DIR"

MODE=auto
SKIP_DEPS=0
SKIP_BUILD=0
NO_START=0
WITH_NEXENT=0
DRY_RUN=0
NEXENT_URL="${NEXENT_GATEWAY_URL:-}"
for arg in "$@"; do
  case "$arg" in
    --mode=*) MODE="${arg#*=}" ;;
    --mode) shift; MODE="${1:-auto}" ;;
    --nexent-url=*) NEXENT_URL="${arg#*=}" ;;
    --nexent-url) shift; NEXENT_URL="${1:-}" ;;
    --skip-deps) SKIP_DEPS=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    --no-start) NO_START=1 ;;
    --with-nexent) WITH_NEXENT=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) : ;;
    --help|-h) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "[deploy] 未知参数: $arg（--help 查看用法）"; exit 2 ;;
  esac
done

step() { echo ""; echo "========== $* =========="; }
ok()   { echo "  [OK]   $*"; }
warn() { echo "  [WARN] $*"; }
die()  { echo "  [FAIL] $*"; exit 1; }
run()  { if [ "$DRY_RUN" = 1 ]; then echo "  [dry-run] $*"; else eval "$*"; fi; }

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
PY_BIN=$(find_tool python3 "/modelarts/authoring/notebook-conda/envs/jp4/bin/python3" || true)
NPM_BIN=$(find_tool npm "/modelarts/authoring/notebook-conda/envs/jp4/bin/npm" || true)
NODE_BIN=$(find_tool node "/modelarts/authoring/notebook-conda/envs/jp4/bin/node" || true)
[ -n "$NODE_BIN" ] && export PATH="$(dirname "$NODE_BIN"):$PATH"

step "0. 环境探测"
DETECT_JSON=""
if [ -f "$BASE/scripts/detect_env.sh" ]; then
  DETECT_JSON=$(bash "$BASE/scripts/detect_env.sh" --json 2>/dev/null || true)
fi
PROFILE=$(echo "$DETECT_JSON" | "$PY_BIN" -c 'import sys,json;print(json.load(sys.stdin).get("profile","unknown"))' 2>/dev/null || echo unknown)
RUNTIME_MODE=$(echo "$DETECT_JSON" | "$PY_BIN" -c 'import sys,json;print(json.load(sys.stdin).get("runtime_mode","unknown"))' 2>/dev/null || echo unknown)
OS_DESC=$(echo "$DETECT_JSON" | "$PY_BIN" -c 'import sys,json;print(json.load(sys.stdin).get("os","unknown"))' 2>/dev/null || echo unknown)
echo "  平台画像 : $PROFILE"
echo "  运行模式 : $RUNTIME_MODE"
echo "  系统信息 : $OS_DESC"
echo "  Python   : ${PY_BIN:-未找到}"
echo "  Node/npm : ${NODE_BIN:-未找到} / ${NPM_BIN:-未找到}"

if [ "$MODE" = "auto" ]; then
  case "$RUNTIME_MODE" in
    docker-compose) MODE=docker ;;
    native-root|native-nonroot) MODE=native ;;
    *) MODE=native ;;
  esac
fi
case "$MODE" in native|docker|external) ;; *) die "--mode 仅支持 native / docker / external / auto" ;; esac
echo "  部署方式 : $MODE"

step "1. 前置检查"
[ -d "$OPS_ROOT" ] || die "找不到 ops-platform：$OPS_ROOT"
[ -d "$DATA_ROOT" ] || warn "找不到数据目录：$DATA_ROOT（首次启动前需初始化）"
if [ "$MODE" != "external" ] && [ "$MODE" != "docker" ]; then
  [ -d "$NEXENT_ROOT" ] || die "找不到 Nexent 源码：$NEXENT_ROOT（可设置 NEXENT_ROOT，或改用 --mode docker）"
fi
if [ "$MODE" = "docker" ]; then
  command -v docker >/dev/null 2>&1 || die "未安装 Docker"
  docker info >/dev/null 2>&1 || die "Docker 守护进程不可用（无权限或未启动）"
  docker compose version >/dev/null 2>&1 || die "缺少 docker compose 插件"
fi
if [ "$MODE" = "external" ] && [ -z "$NEXENT_URL" ]; then
  warn "外部模式未提供 --nexent-url，将使用 NEXENT_GATEWAY_URL 环境变量"
fi
if [ "$SKIP_DEPS" = 0 ] && [ "$MODE" = "native" ]; then
  [ -n "$PY_BIN" ] || die "未找到 python3"
  [ -n "$NPM_BIN" ] || die "未找到 npm（Node.js 未安装？）"
  "$PY_BIN" -c 'import sys; assert sys.version_info >= (3,10), "需要 Python >= 3.10"' 2>/dev/null || die "Python 版本过低（需 >=3.10）"
  "$NODE_BIN" -e 'const v=process.versions.node.split(".").map(Number); if(v[0]<18) process.exit(1)' 2>/dev/null || die "Node 版本过低（需 >=18）"
fi
ok "前置检查通过"

step "2. 生成/校验环境配置"
if [ ! -f "$ENV_FILE" ]; then
  [ -f "$ENV_EXAMPLE" ] || die "缺少 $ENV_EXAMPLE，无法生成 nexent.env"
  if [ "$DRY_RUN" = 1 ]; then
    echo "  [dry-run] cp $ENV_EXAMPLE $ENV_FILE"
  else
    cp "$ENV_EXAMPLE" "$ENV_FILE"
    # 自动生成随机密钥，避免模板默认值直接上线
    gen_secret() { openssl rand -hex 24 2>/dev/null || "$PY_BIN" -c 'import secrets;print(secrets.token_hex(24))'; }
    for key in GATEWAY_SIGNING_SECRET JWT_SECRET ELASTIC_PASSWORD NEXENT_POSTGRES_PASSWORD MINIO_ROOT_PASSWORD MINIO_ACCESS_KEY MINIO_SECRET_KEY; do
      val=$(gen_secret)
      sed -i "s|^export ${key}=.*|export ${key}=${val}|" "$ENV_FILE"
    done
    # 统一管理员密码，保证首次登录可用（与平台一致：123456）
    sed -i 's|^export NEXENT_SUPER_ADMIN_PASSWORD=.*|export NEXENT_SUPER_ADMIN_PASSWORD=123456|' "$ENV_FILE"
    sed -i 's|^export MINIO_ROOT_USER=.*|export MINIO_ROOT_USER=nexent|' "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    ok "已生成 $ENV_FILE（随机密钥已生成，请按需填写代理/模型配置）"
  fi
else
  ok "环境配置已存在：$ENV_FILE"
  if grep -q "CHANGE_ME" "$ENV_FILE"; then
    warn "检测到 CHANGE_ME 占位符，请检查 $ENV_FILE"
  fi
fi

step "3. 安装依赖与构建"
if [ "$MODE" = "native" ]; then
  # --- ops-platform Python venv ---
  if [ "$SKIP_DEPS" = 0 ]; then
    if [ ! -x "$OPS_ROOT/.venv/bin/python" ]; then
      echo "  创建 ops-platform venv…"
      run "$PY_BIN -m venv $OPS_ROOT/.venv"
    else
      ok "ops-platform venv 已存在"
    fi
    if [ -f "$OPS_ROOT/backend/requirements.txt" ]; then
      run "$OPS_ROOT/.venv/bin/pip install -q -r $OPS_ROOT/backend/requirements.txt"
      ok "ops-platform Python 依赖已安装"
    fi
    # --- ops-platform 前端依赖 ---
    if [ ! -d "$OPS_ROOT/frontend/node_modules" ]; then
      if [ -f "$OPS_ROOT/frontend/package-lock.json" ]; then
        run "cd $OPS_ROOT/frontend && $NPM_BIN ci --no-audit --no-fund"
      else
        run "cd $OPS_ROOT/frontend && $NPM_BIN install --no-audit --no-fund"
      fi
      ok "ops-platform 前端依赖已安装"
    else
      ok "ops-platform node_modules 已存在"
    fi
  fi
  # --- 构建 ops 前端（不构建会继续提供旧页面） ---
  if [ "$SKIP_BUILD" = 0 ] && [ -n "$NPM_BIN" ]; then
    run "cd $OPS_ROOT/frontend && $NPM_BIN run build"
    ok "ops-platform 前端构建完成"
  fi
  # --- Nexent 依赖（可选） ---
  if [ "$WITH_NEXENT" = 1 ]; then
    if [ -f "$NEXENT_ROOT/backend/requirements.txt" ] && [ ! -x "$NEXENT_ROOT/backend/.venv/bin/python" ]; then
      run "$PY_BIN -m venv $NEXENT_ROOT/backend/.venv && $NEXENT_ROOT/backend/.venv/bin/pip install -q -r $NEXENT_ROOT/backend/requirements.txt"
      ok "Nexent 后端依赖已安装"
    fi
    if [ -d "$NEXENT_ROOT/frontend" ] && [ ! -d "$NEXENT_ROOT/frontend/node_modules" ] && [ -n "$NPM_BIN" ]; then
      run "cd $NEXENT_ROOT/frontend && $NPM_BIN install --no-audit --no-fund"
      ok "Nexent 前端依赖已安装"
    fi
  fi
fi

step "4. 初始化数据"
if [ -d "$DATA_ROOT/episodes" ] && [ -n "$(ls -A "$DATA_ROOT/episodes" 2>/dev/null)" ]; then
  ok "示教数据已存在（$(ls "$DATA_ROOT/episodes" | wc -l) 个文件）"
else
  if [ -x "$ROOT/embodied-qc/scripts/gen_dataset.py" ] || [ -f "$ROOT/embodied-qc/scripts/gen_dataset.py" ]; then
    run "cd $ROOT/embodied-qc && $PY_BIN scripts/gen_dataset.py"
    ok "示教数据已生成"
  else
    warn "未找到数据生成脚本，跳过（请手动准备 $DATA_ROOT）"
  fi
fi

step "5. 启动"
if [ "$NO_START" = 1 ]; then
  warn "--no-start：跳过启动"
elif [ "$MODE" = "docker" ]; then
  COMPOSE_FILE="$BASE/docker/docker-compose.yml"
  [ -f "$COMPOSE_FILE" ] || die "找不到 $COMPOSE_FILE"
  run "docker compose --env-file $ENV_FILE -f $COMPOSE_FILE up -d --build"
  echo "  等待服务就绪（最多 180s）…"
  for i in $(seq 1 60); do
    curl -s -m 3 http://localhost:8001/api/health -o /dev/null 2>/dev/null && break
    sleep 3
  done
  bash "$BASE/scripts/restart_all.sh" --check || true
elif [ "$MODE" = "external" ]; then
  [ -n "$NEXENT_URL" ] && export NEXENT_GATEWAY_URL="$NEXENT_URL"
  run "bash $BASE/scripts/start_ops.sh"
  sleep 2
  curl -s -m 5 http://localhost:8001/api/health -o /dev/null 2>/dev/null && ok "ops-platform 已启动（外部 Nexent 模式）" || warn "ops-platform 未就绪，请查看 logs/ops/api.log"
else
  run "bash $BASE/scripts/restart_all.sh"
fi

step "部署完成"
if [ "$DRY_RUN" = 1 ]; then
  echo "  （dry-run 未做任何修改）"
else
  echo "  平台入口：http://localhost:8001/qc-demo"
  echo "  进化质检台：http://localhost:8001/qc-evolution"
  echo "  Nexent：http://localhost:3000 （admin@opshub.cn / 123456）"
  echo "  ops：http://localhost:8001 （admin / 123456）"
  echo "  详细日志：$LOG_DIR/"
fi
