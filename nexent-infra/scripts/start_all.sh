#!/usr/bin/env bash
# One-click start for the full embodied-QC project stack.
# Order: infra (PG/ES/Redis/MinIO) -> Nexent backend -> Nexent frontend
#        -> ops-platform (API + MCP) -> health summary.
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
LOG_DIR=$BASE/logs
mkdir -p "$LOG_DIR"

echo "========== [1/4] Infrastructure =========="
bash "$BASE/scripts/start_infra.sh" 2>&1 | grep -E "\[infra\]" | tail -8

echo "========== [2/4] Nexent backend (5 services) =========="
bash "$BASE/scripts/start_backend.sh" 2>&1 | grep -E "\[backend\]" | tail -8

echo "========== [3/4] Nexent frontend (:3000) =========="
if curl -s -m 3 http://localhost:3000 -o /dev/null 2>/dev/null; then
  echo "[frontend] already running"
else
  bash "$BASE/scripts/start_frontend.sh" 2>&1 | tail -3
fi

echo "========== [4/4] ops-platform (API :8001 + MCP :8765) =========="
bash "$BASE/scripts/start_ops.sh" 2>&1 | grep -E "\[ops\]" | tail -4

echo ""
echo "========== Health Summary =========="
declare -A CHECKS=(
  [PostgreSQL]="bash -c 'echo > /dev/tcp/localhost/5434'"
  [Elasticsearch]="curl -s -m 3 http://localhost:9210 -o /dev/null"
  [Redis]="bash -c 'echo > /dev/tcp/localhost/6379'"
  [MinIO]="curl -s -m 3 http://localhost:9010 -o /dev/null"
  [Nexent-config]="curl -s -m 3 http://localhost:5010/health/ready -o /dev/null"
  [Nexent-runtime]="curl -s -m 3 http://localhost:5014/health/ready -o /dev/null"
  [Nexent-mcp]="curl -s -m 3 http://localhost:5011 -o /dev/null"
  [Nexent-data_process]="curl -s -m 3 http://localhost:5012 -o /dev/null"
  [Nexent-gateway]="curl -s -m 3 http://localhost:5013 -o /dev/null"
  [Nexent-frontend]="curl -s -m 3 http://localhost:3000 -o /dev/null"
  [ops-API]="curl -s -m 3 http://localhost:8001/api/health -o /dev/null"
  [ops-MCP]="curl -s -m 3 -X POST http://localhost:8765/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-03-26\",\"capabilities\":{},\"clientInfo\":{\"name\":\"probe\",\"version\":\"1.0\"}}}' -o /dev/null"
)
# Cold-start services (runtime/mcp/data_process) may take 30-90s to bind ports.
# Retry each check up to 120s so we wait for real readiness instead of racing.
wait_for() {
  local name="$1" cmd="$2" tries=24 i=0
  while [ $i -lt $tries ]; do
    if eval "$cmd" 2>/dev/null; then return 0; fi
    i=$((i+1)); sleep 5
  done
  return 1
}
FAIL=0
for name in PostgreSQL Elasticsearch Redis MinIO Nexent-config Nexent-runtime Nexent-mcp Nexent-data_process Nexent-gateway Nexent-frontend ops-API ops-MCP; do
  if wait_for "$name" "${CHECKS[$name]}"; then
    printf "  [OK]   %s\n" "$name"
  else
    printf "  [FAIL] %s\n" "$name"
    FAIL=$((FAIL+1))
  fi
done
echo ""
if [ "$FAIL" = 0 ]; then
  echo "ALL SERVICES UP"
  echo "  Nexent UI:      http://localhost:3000  (admin@opshub.cn / OpsAgent@2026)"
  echo "  ops-platform:   http://localhost:8001  (agent entry: /agent-assistant)"
  echo "  MCP endpoint:   http://localhost:8765/mcp"
else
  echo "$FAIL service(s) failed - check $LOG_DIR/"
  exit 1
fi
