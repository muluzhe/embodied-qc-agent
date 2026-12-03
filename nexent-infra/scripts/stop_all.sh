#!/usr/bin/env bash
# Stop the full stack: backend services -> frontend -> ops-platform -> infra.
# Safe to run repeatedly (idempotent). Does NOT delete any data.
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
LOG_DIR=$BASE/logs
mkdir -p "$LOG_DIR"

kill_by_port() {
  local port="$1" name="$2"
  local pids
  pids=$(ss -ltnp 2>/dev/null | grep ":$port " | grep -oP 'pid=\K[0-9]+' | sort -u)
  for p in $pids; do
    kill "$p" 2>/dev/null && echo "[stop] killed $name (pid $p)" && return 0
  done
  echo "[stop] $name not running"
}

kill_by_tree() {
  # kill celery workers etc. spawned by data_process
  local name="$1"
  pkill -f "backend.http.$name" 2>/dev/null && echo "[stop] killed $name tree" || true
}

echo "========== [1/4] Nexent backend =========="
kill_by_port 5013 gateway
kill_by_port 5012 data_process
kill_by_port 5011 mcp
kill_by_port 5014 runtime
kill_by_port 5010 config
sleep 2
kill_by_tree data_process_service 2>/dev/null || true
kill_by_tree mcp_service 2>/dev/null || true

echo "========== [2/4] Nexent frontend (:3000) =========="
kill_by_port 3000 frontend
pkill -f "next start" 2>/dev/null && echo "[stop] killed next" || true

echo "========== [3/4] ops-platform (:8001 :8765) =========="
kill_by_port 8765 ops-mcp
kill_by_port 8001 ops-api
pkill -f "[m]cp_server.py" 2>/dev/null && echo "[stop] killed mcp_server.py" || true
pkill -f "[m]ain.py" 2>/dev/null && echo "[stop] killed ops main" || true

echo "========== [4/4] Infrastructure =========="
kill_by_port 9210 elasticsearch
kill_by_port 9010 minio
kill_by_port 5434 postgresql
kill_by_port 6379 redis
# ES takes a moment to flush; give it a chance
sleep 3
echo ""
echo "All stopped. Data preserved under $BASE/services/. Restart with start_all.sh"
