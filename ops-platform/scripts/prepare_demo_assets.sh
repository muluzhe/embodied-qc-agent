#!/usr/bin/env bash
# 演示资源准备（幂等）—— 让用户克隆后能直接跑通「推理 / 训练 / 标注」等演示。
#
# 目标资源（均放入 workspace/，该目录不入库）：
#   - workspace/yolov8n.pt            预训练检测模型（模型库识别）
#   - workspace/datasets/coco8/       小型检测数据集（含 data.yaml + images/labels）
#
# 用法：
#   ./scripts/prepare_demo_assets.sh                     # 优先用随包资源，其次本地已有，最后联网下载
#   ./scripts/prepare_demo_assets.sh --from-dir DIR      # 从指定离线目录复制（最高优先，适合无外网）
#   API_BASE=http://127.0.0.1:8001 ./scripts/prepare_demo_assets.sh
#
# 离线目录 DIR 内可放：yolov8n.pt、coco8.zip
# 随包资源位于 demo_assets/（yolov8n.pt + coco8.zip，无需外网即可完成准备）
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$ROOT_DIR/workspace"
API_BASE="${API_BASE:-http://127.0.0.1:8001}"
BUNDLED_DIR="$ROOT_DIR/demo_assets"
FROM_DIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --from-dir) FROM_DIR="${2:-}"; shift 2 ;;
    *) shift ;;
  esac
done
# 未显式指定 --from-dir 时，优先使用随包 demo_assets/（离线可用）
if [ -z "$FROM_DIR" ] && [ -d "$BUNDLED_DIR" ]; then
  FROM_DIR="$BUNDLED_DIR"
  echo "[assets] 使用随包离线资源: demo_assets/"
fi

mkdir -p "$WS/datasets"


echo "[assets] 工作区: $WS"

# 确保演示账号口令为展示模式（幂等，便于访客登录）
if [ -f "$ROOT_DIR/scripts/reset_demo_accounts.py" ]; then
  python3 "$ROOT_DIR/scripts/reset_demo_accounts.py" || echo "[assets] 演示账号重置失败（可忽略）"
fi

# ---------- 1) 预训练模型 ----------
MODEL="$WS/yolov8n.pt"
if [ -s "$MODEL" ]; then
  echo "[assets] 模型已存在，跳过: yolov8n.pt"
elif [ -n "$FROM_DIR" ] && [ -s "$FROM_DIR/yolov8n.pt" ]; then
  cp "$FROM_DIR/yolov8n.pt" "$MODEL" && echo "[assets] 已从离线目录复制 yolov8n.pt"
else
  echo "[assets] 下载 yolov8n.pt ...（外网较慢，可用 --from-dir 提供离线文件）"
  curl -fSL --retry 3 --connect-timeout 20 -o "$MODEL" \
    "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n.pt" || { rm -f "$MODEL"; echo "[assets] 模型下载失败（可重试或 --from-dir）"; }
fi

# ---------- 2) 数据集 coco8 ----------
DS="$WS/datasets/coco8"
ds_ready() {
  [ -f "$DS/data.yaml" ] && [ -n "$(ls -A "$DS/images/train" 2>/dev/null)" ] && [ -n "$(ls -A "$DS/images/val" 2>/dev/null)" ]
}
if ds_ready; then
  echo "[assets] 数据集已存在，跳过: coco8"
elif [ -n "$FROM_DIR" ] && [ -s "$FROM_DIR/coco8.zip" ]; then
  echo "[assets] 从离线目录解压 coco8.zip ..."
  python3 - "$FROM_DIR/coco8.zip" "$WS/datasets" <<'PY'
import sys, zipfile, os
from pathlib import Path
z, out = sys.argv[1], Path(sys.argv[2])
with zipfile.ZipFile(z) as f: f.extractall(out)
sys.path.insert(0, str(Path(__file__).resolve().parent))
PY
  PROJECT_ROOT="$ROOT_DIR" python3 - "$DS" <<'PY'
import sys, os
from pathlib import Path
sys.path.insert(0, str(Path(os.environ["PROJECT_ROOT"]) / "backend"))
try:
    from data_market import _flatten_single_wrapper
    _flatten_single_wrapper(Path(sys.argv[1]))
except Exception as e:
    print("[assets] 展平跳过:", e)
PY
else
  echo "[assets] 尝试通过平台市场导入 coco8 ..."
  TOKEN=$(curl -s --noproxy '*' -X POST "$API_BASE/api/auth/login" \
    -H 'Content-Type: application/json' -d '{"username":"admin","password":"123456"}' \
    | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
  if [ -n "$TOKEN" ]; then
    curl -s --noproxy '*' -X POST "$API_BASE/api/market/import" \
      -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
      -d '{"dataset_id":"coco8"}' >/dev/null
    for _ in $(seq 1 60); do
      P=$(curl -s --noproxy '*' "$API_BASE/api/market/import/progress?dataset_id=coco8" -H "Authorization: Bearer $TOKEN")
      S=$(echo "$P" | python3 -c "import sys,json;print(json.load(sys.stdin).get('status',''))" 2>/dev/null)
      [ "$S" = "completed" ] && break
      [ "$S" = "failed" ] && break
      sleep 5
    done
  fi
fi

# ---------- 3) 结果汇总 ----------
echo "[assets] ---- 结果 ----"
[ -s "$MODEL" ] && echo "[assets] 模型  : OK ($(du -h "$MODEL" | cut -f1))" || echo "[assets] 模型  : 缺失"
if ds_ready; then
  echo "[assets] 数据集: OK (train=$(ls "$DS/images/train" | wc -l), val=$(ls "$DS/images/val" | wc -l))"
else
  echo "[assets] 数据集: 缺失（可重试或使用 --from-dir 离线包）"
fi
echo "[assets] 完成后可运行: python scripts/selftest.py"