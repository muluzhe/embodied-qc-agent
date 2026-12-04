#!/usr/bin/env bash
# Start local model services on Ascend 910B4 via vLLM-Ascend:
#   - Qwen3-8B (chat LLM) on :8000
#   - bge-m3 (embedding) on :8001
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
source "$BASE/env/nexent.env"
# Clean polluted LD_LIBRARY_PATH (some preinstalled agent tools ship an old libstdc++), then add
# CANN runtime paths and the conda env's newer libstdc++ (system one lacks CXXABI_1.3.15).
unset LD_LIBRARY_PATH LD_PRELOAD
source /usr/local/Ascend/ascend-toolkit/set_env.sh 2>/dev/null || true
export LD_LIBRARY_PATH="/home/ma-user/anaconda3/envs/python-3.11.10/lib:${LD_LIBRARY_PATH:-}"
export VLLM_LOGGING_LEVEL=INFO
VENV="$BASE/venvs/vllm-ascend"
mkdir -p "$LOG_DIR/models"

# ---------- Qwen3-8B chat model on :8000 ----------
if ! curl -s http://localhost:8000/v1/models -o /dev/null 2>/dev/null; then
  echo "[models] starting Qwen3-8B on :8000"
  setsid nohup "$VENV/bin/vllm" serve /home/ma-user/work/models/Qwen3-8B \
    --served-model-name qwen3-8b \
    --port 8000 \
    --max-model-len 16384 \
    --gpu-memory-utilization 0.55 \
    --enable-auto-tool-choice \
    --tool-call-parser hermes \
    --reasoning-parser qwen3 \
    --trust-remote-code \
    >> "$LOG_DIR/models/qwen3-8b.log" 2>&1 &
  echo $! > "$BASE/services/qwen3.pid"
else
  echo "[models] Qwen3-8B already running"
fi

# ---------- bge-m3 embedding model on :8002 (8001 is used by ops-platform) ----------
if ! curl -s http://localhost:8002/v1/models -o /dev/null 2>/dev/null; then
  echo "[models] starting bge-m3 on :8002"
  setsid nohup "$VENV/bin/vllm" serve /home/ma-user/work/models/bge-m3 \
    --task embed \
    --served-model-name bge-m3 \
    --port 8002 \
    --max-model-len 8192 \
    --gpu-memory-utilization 0.15 \
    --trust-remote-code \
    >> "$LOG_DIR/models/bge-m3.log" 2>&1 &
  echo $! > "$BASE/services/bge-m3.pid"
else
  echo "[models] bge-m3 already running"
fi

echo "[models] waiting for services..."
for i in $(seq 1 120); do
  ok1=0; ok2=0
  curl -s http://localhost:8000/v1/models -o /dev/null 2>/dev/null && ok1=1
  curl -s http://localhost:8002/v1/models -o /dev/null 2>/dev/null && ok2=1
  [ "$ok1" = 1 ] && [ "$ok2" = 1 ] && break
  sleep 5
done
[ "$ok1" = 1 ] && echo "[models] Qwen3-8B OK on :8000" || echo "[models] WARNING: Qwen3-8B not ready, check $LOG_DIR/models/qwen3-8b.log"
[ "$ok2" = 1 ] && echo "[models] bge-m3 OK on :8002" || echo "[models] WARNING: bge-m3 not ready, check $LOG_DIR/models/bge-m3.log"
