#!/usr/bin/env bash
# Stop infrastructure services (MinIO, Elasticsearch, Redis, PostgreSQL).
set -uo pipefail
BASE=/home/ma-user/work/nexent-infra
source "$BASE/env/nexent.env"
source /home/ma-user/anaconda3/etc/profile.d/conda.sh
conda activate nexent-infra

for pf in "$BASE/services/minio.pid" "$BASE/services/es.pid"; do
  if [ -f "$pf" ]; then
    kill "$(cat "$pf")" 2>/dev/null && echo "[infra] stopped $(basename "$pf" .pid)"
    rm -f "$pf"
  fi
done
pkill -f "elasticsearch.*9210" 2>/dev/null
pkill -f "minio server" 2>/dev/null
redis-cli -h localhost -p 6379 shutdown nosave 2>/dev/null && echo "[infra] Redis stopped"
pg_ctl -D "$BASE/services/postgresql/data" -m fast -w stop 2>/dev/null && echo "[infra] PostgreSQL stopped"
echo "[infra] done"
