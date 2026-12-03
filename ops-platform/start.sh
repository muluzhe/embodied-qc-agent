#!/usr/bin/env bash
# 平台启动脚本 —— 自动识别加速卡类型（NPU / GPU）后启动服务。
#
# 用法：
#   ./start.sh              # 默认端口 8001，自动识别设备
#   API_PORT=8080 ./start.sh
#   ACCEL_BACKEND=metax ./start.sh     # 强制指定后端（部署环境锁定用）
#   ACCEL_ENV=production ./start.sh    # 生产模式：无加速卡时不使用模拟数据
#
# 可选环境变量：
#   ACCEL_BACKEND   auto | ascend | metax | nvidia   强制指定设备后端（优先级最高）
#   ACCEL_SHOW_VENDOR  1 时接口返回真实厂商型号（默认 0，页面不展示厂商型号）
#   ACCEL_DEVICE_INDEX 训练/推理使用的设备序号（默认 0）
#
# 展示/评审模式：初始管理员口令默认 123456（可用 PLATFORM_INITIAL_ADMIN_PASSWORD 覆盖）。
# 对外生产部署务必设置 PLATFORM_INITIAL_ADMIN_PASSWORD 并登录后修改口令。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

API_PORT="${API_PORT:-8001}"
HOST="${HOST:-0.0.0.0}"
export PLATFORM_INITIAL_ADMIN_PASSWORD="${PLATFORM_INITIAL_ADMIN_PASSWORD:-123456}"

cd "$ROOT_DIR"

# ---------- 1. 前端产物 ----------
if [ ! -d "$FRONTEND_DIR/dist" ]; then
  echo "[start] 未发现前端构建产物，开始构建…"
  if command -v npm >/dev/null 2>&1; then
    (cd "$FRONTEND_DIR" && npm install --no-audit --no-fund && npm run build)
  else
    echo "[start] 未安装 npm，跳过前端构建（后端 API 仍可用）"
  fi
fi

# ---------- 2. 设备识别信息 ----------
echo "[start] 设备识别中…"
cd "$BACKEND_DIR"
python3 - <<'PY' || true
import sys, os
sys.path.insert(0, os.getcwd())
try:
    from accel import registry
    info = registry.info()
    a = info["active"]
    print(f"[start] 检测到可用设备: {len([d for d in info['detected'] if d.get('available')])} 类")
    print(f"[start] 当前生效: {a['label']} | 采集方式: {a.get('transport')} | 工具链 {a.get('toolkit_version') or '-'} | 驱动 {a.get('driver_version') or '-'}")
    caps = {k: v for k, v in a["capabilities"].items() if not v}
    if caps:
        print(f"[start] 按设备能力关闭的功能: {list(caps.keys())}")
except Exception as e:
    print(f"[start] 设备识别失败（服务仍会启动并回退到模拟数据）: {e}")
PY

# ---------- 3. 端口占用检查（避免重复启动报错）----------
if command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | grep -q ":${API_PORT}[[:space:]]"; then
  echo "[start] 端口 ${API_PORT} 已被占用。若为上一次次启动的实例，请先停止后重试："
  echo "        pkill -f 'uvicorn api:app' && pkill -f 'yolo_runner.py serve'"
  echo "        然后重新执行 ./start.sh"
  exit 1
fi

# ---------- 4. 启动服务 ----------
echo "[start] 启动服务: http://${HOST}:${API_PORT}"
exec python3 -m uvicorn api:app --host "$HOST" --port "$API_PORT" --app-dir "$BACKEND_DIR"
