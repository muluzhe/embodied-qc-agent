#!/usr/bin/env bash
# Start Nexent backend services natively (config 5010, runtime 5014, mcp 5011/5015,
# data-process 5012, gateway 5013). Requires infrastructure running (start_infra.sh).
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
NEXENT_ROOT=/home/ma-user/work/nexent
source "$BASE/env/nexent.env"
source /home/ma-user/anaconda3/etc/profile.d/conda.sh
conda activate nexent-infra   # provides psql for SQL migrations

export PYTHONPATH="$NEXENT_ROOT:$NEXENT_ROOT/backend${PYTHONPATH:+:$PYTHONPATH}"
PY="$NEXENT_ROOT/backend/.venv/bin/python"
mkdir -p "$LOG_DIR" "$TRAJECTORY_ROOT_DIR" "$SKILLS_PATH" "$MEMORY_PROVIDER_PLUGINS_DIR" \
         "$AGENT_WORKSPACE_ROOT" "$NEXENT_USER_DIR" "$OFFICIAL_AGENTS_PATH"

start_svc() {
  local name="$1" module="$2" port="$3"
  shift 3
  # Running = port responds, or a live process from our own pidfile.
  # (pgrep -f is unsafe here: agent sandbox wrappers embed the module name.)
  local pidfile="$BASE/services/$name.pid"
  local alive=0
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    alive=1
  fi
  if curl -s "http://localhost:$port/health/ready" -o /dev/null 2>/dev/null || [ "$alive" = 1 ]; then
    echo "[backend] $name already running"
    return 0
  fi
  echo "[backend] starting $name..."
  cd "$NEXENT_ROOT"
  setsid nohup env "$@" bash "$NEXENT_ROOT/deploy/common/start-backend.sh" "$PY" -m "backend.http.$module" >> "$LOG_DIR/$name.log" 2>&1 &
  echo $! > "$pidfile"
}

# 1. config service (runs SQL migrations on first start)
start_svc config config_service 5010 NEXENT_SQL_STARTUP_MODE=migrate NEXENT_SQL_SKIP_IF_CURRENT=true
for i in $(seq 1 90); do
  curl -s http://localhost:5010/health/ready -o /dev/null 2>/dev/null && break
  sleep 2
done
curl -s http://localhost:5010/health/ready -o /dev/null 2>/dev/null && echo "[backend] config OK" || echo "[backend] WARNING: config not ready, check $LOG_DIR/config.log"

# 2. runtime service
start_svc runtime runtime_service 5014
# 3. mcp service
start_svc mcp mcp_service 5011
# 4. data process service (spawns its own celery workers)
start_svc data_process data_process_service 5012
# 5. gateway
start_svc gateway gateway_service 5013

for i in $(seq 1 60); do
  curl -s http://localhost:5013/ -o /dev/null 2>/dev/null && break
  sleep 2
done

echo "[backend] status:"
for p in "config:5010" "runtime:5014" "mcp:5011" "data_process:5012" "gateway:5013"; do
  name="${p%%:*}"; port="${p##*:}"
  if curl -s "http://localhost:$port" -o /dev/null 2>/dev/null; then
    echo "  [OK] $name (:$port)"
  else
    echo "  [--] $name (:$port) not responding"
  fi
done
