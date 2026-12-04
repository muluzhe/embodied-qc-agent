#!/usr/bin/env bash
# Start Nexent frontend (Next.js, port 3000). Requires backend gateway on :5013.
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
NEXENT_ROOT=/home/ma-user/work/nexent
source "$BASE/env/nexent.env"
mkdir -p "$LOG_DIR/web" /home/ma-user/work/nexent-data/project-config

if curl -sf http://localhost:3000 -o /dev/null 2>/dev/null; then
  echo "[frontend] already running on :3000"
  exit 0
fi

cd "$NEXENT_ROOT/frontend"
if [ ! -d .next ]; then
  echo "[frontend] building..."
  npm run build || exit 1
fi

echo "[frontend] starting on :3000"
HTTP_BACKEND=http://localhost:5013 \
WS_BACKEND=ws://localhost:5013 \
RUNTIME_HTTP_BACKEND=http://localhost:5013 \
MINIO_ENDPOINT=http://localhost:9010 \
PROJECT_CONFIG_DIR=/home/ma-user/work/nexent-data/project-config \
NEXENT_AUTH_COOKIE_SECURE=false \
MODEL_ENGINE_ENABLED=false \
WEB_LOG_DIR="$LOG_DIR/web" \
NODE_ENV=production \
setsid nohup node server.js >> "$LOG_DIR/web/frontend.log" 2>&1 &
echo $! > "$BASE/services/frontend.pid"

for i in $(seq 1 60); do
  curl -sf http://localhost:3000 -o /dev/null 2>/dev/null && break
  sleep 2
done
curl -sf http://localhost:3000 -o /dev/null 2>/dev/null && echo "[frontend] OK on http://localhost:3000" || echo "[frontend] WARNING: not responding, check $LOG_DIR/web/frontend.log"
