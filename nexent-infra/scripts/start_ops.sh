#!/usr/bin/env bash
# Start ops-platform: FastAPI backend (:8001) + FastMCP server (:8765).
set -uo pipefail

OPS=/home/ma-user/work/ops-platform
BASE=/home/ma-user/work/nexent-infra
mkdir -p "$BASE/logs/ops"

source "$OPS/.venv/bin/activate"
export LANG=C.UTF-8 LC_ALL=C.UTF-8
export PLATFORM_INITIAL_ADMIN_PASSWORD="${PLATFORM_INITIAL_ADMIN_PASSWORD:-OpsPlatform@2026}"
export PLATFORM_WORKSPACE="$OPS/workspace"
# 本体演化闭环（confirm_proposal 写操作）双重授权
export PLATFORM_ALLOW_MUTATING=1
export PLATFORM_MUTATING_CONFIRMATION=I_UNDERSTAND_MUTATING_TOOLS_RUN_SUBPROCESS
mkdir -p "$PLATFORM_WORKSPACE"

# ---------- API backend on :8001 ----------
if ! curl -s http://localhost:8001/api/health -o /dev/null 2>/dev/null; then
  echo "[ops] starting API on :8001"
  cd "$OPS"
  setsid nohup "$OPS/.venv/bin/python" -m uvicorn api:app --host 0.0.0.0 --port 8001 --app-dir "$OPS/backend" \
    > "$BASE/logs/ops/api.log" 2>&1 &
  echo $! > "$BASE/services/ops-api.pid"
else
  echo "[ops] API already running"
fi

# ---------- MCP server on :8765 ----------
if ! curl -s http://localhost:8765/mcp -o /dev/null 2>/dev/null; then
  echo "[ops] starting MCP server on :8765"
  cd "$OPS/backend"
  setsid nohup "$OPS/.venv/bin/python" mcp_server.py \
    > "$BASE/logs/ops/mcp.log" 2>&1 &
  echo $! > "$BASE/services/ops-mcp.pid"
else
  echo "[ops] MCP already running"
fi

for i in $(seq 1 60); do
  ok1=0; ok2=0
  curl -s http://localhost:8001/api/health -o /dev/null 2>/dev/null && ok1=1
  curl -s -X POST http://localhost:8765/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"probe","version":"1.0"}}}' -o /dev/null 2>/dev/null && ok2=1
  [ "$ok1" = 1 ] && [ "$ok2" = 1 ] && break
  sleep 2
done
[ "$ok1" = 1 ] && echo "[ops] API OK on :8001" || echo "[ops] WARNING: API not ready, check $BASE/logs/ops/api.log"
[ "$ok2" = 1 ] && echo "[ops] MCP OK on :8765" || echo "[ops] WARNING: MCP not ready, check $BASE/logs/ops/mcp.log"
