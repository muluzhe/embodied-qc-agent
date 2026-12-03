#!/usr/bin/env bash
# Stop Nexent backend services via pidfiles (pkill -f is unsafe here:
# agent sandbox wrappers embed module names in their command lines).
set -uo pipefail
BASE=/home/ma-user/work/nexent-infra

for name in config runtime mcp data_process gateway; do
  pidfile="$BASE/services/$name.pid"
  if [ -f "$pidfile" ]; then
    pid=$(cat "$pidfile")
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null
      echo "[backend] stopped $name (pid $pid)"
    fi
    rm -f "$pidfile"
  fi
done
# Kill any remaining real service processes (exclude sandbox wrappers by checking exe).
for pid in $(pgrep -f "backend.http.(config|runtime|mcp|data_process|gateway)_service" 2>/dev/null); do
  exe=$(readlink -f /proc/$pid/exe 2>/dev/null)
  case "$exe" in
    *python*) kill "$pid" 2>/dev/null && echo "[backend] killed stray $pid" ;;
  esac
done
sleep 2
for pid in $(pgrep -f "data_process.worker|celery" 2>/dev/null); do
  exe=$(readlink -f /proc/$pid/exe 2>/dev/null)
  case "$exe" in
    *python*) kill -9 "$pid" 2>/dev/null ;;
  esac
done
echo "[backend] stopped"
