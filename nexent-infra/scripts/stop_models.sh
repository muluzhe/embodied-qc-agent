#!/usr/bin/env bash
# Stop local vLLM model services.
set -uo pipefail
pkill -f "vllm serve" 2>/dev/null
sleep 3
pkill -9 -f "vllm" 2>/dev/null
echo "[models] stopped"
