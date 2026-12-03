#!/usr/bin/env bash
# Start infrastructure services (PostgreSQL, Elasticsearch, Redis, MinIO) natively.
# No root required. Run: bash /home/ma-user/work/nexent-infra/scripts/start_infra.sh
set -uo pipefail

BASE=/home/ma-user/work/nexent-infra
source "$BASE/env/nexent.env"
source /home/ma-user/anaconda3/etc/profile.d/conda.sh
conda activate nexent-infra
# zh_CN.UTF-8 is not installed on this image; use available C.UTF-8
export LANG=C.UTF-8 LC_ALL=C.UTF-8

mkdir -p "$BASE/logs" "$BASE/services/postgresql" "$BASE/services/redis" "$BASE/services/minio" \
         "$BASE/services/nltk_data" "$NLTK_DATA" 2>/dev/null

# ---------- PostgreSQL 15 (port 5434) ----------
export PGDATA="$BASE/services/postgresql/data"
if [ ! -f "$PGDATA/PG_VERSION" ]; then
  echo "[infra] initdb PostgreSQL..."
  echo "$NEXENT_POSTGRES_PASSWORD" > "$BASE/services/postgresql/pwfile"
  initdb -D "$PGDATA" -U "$POSTGRES_USER" --pwfile="$BASE/services/postgresql/pwfile" -A scram-sha-256 -E UTF8 --no-locale > "$BASE/logs/initdb.log" 2>&1
fi
if ! pg_isready -h localhost -p 5434 >/dev/null 2>&1; then
  echo "[infra] starting PostgreSQL on :5434"
  pg_ctl -D "$PGDATA" -l "$BASE/logs/postgresql.log" -o "-p 5434" -w start
fi
if ! PGPASSWORD="$NEXENT_POSTGRES_PASSWORD" psql -h localhost -p 5434 -U "$POSTGRES_USER" -d postgres -Atqc "SELECT 1 FROM pg_database WHERE datname='nexent'" | grep -q 1; then
  echo "[infra] creating database nexent"
  PGPASSWORD="$NEXENT_POSTGRES_PASSWORD" createdb -h localhost -p 5434 -U "$POSTGRES_USER" nexent
fi

# ---------- Elasticsearch 8.17.4 (port 9210) ----------
ES_HOME="$BASE/services/elasticsearch-8.17.4"
if [ ! -d "$ES_HOME" ]; then
  echo "[infra] extracting Elasticsearch..."
  tar -xzf "$BASE/downloads/elasticsearch-8.17.4-linux-aarch64.tar.gz" -C "$BASE/services/"
fi
if ! curl -s -u "elastic:$ELASTIC_PASSWORD" http://localhost:9210/ -o /dev/null 2>/dev/null; then
  if ! curl -s http://localhost:9210/ -o /dev/null 2>/dev/null; then
    echo "[infra] starting Elasticsearch on :9210"
    mkdir -p "$BASE/services/es-data" "$BASE/services/es-logs"
    if [ ! -f "$ES_HOME/config/elasticsearch.yml.nexent" ]; then
      cp "$ES_HOME/config/elasticsearch.yml" "$ES_HOME/config/elasticsearch.yml.orig"
      cat > "$ES_HOME/config/elasticsearch.yml" <<EOF
cluster.name: nexent
node.name: es01
path.data: $BASE/services/es-data
path.logs: $BASE/services/es-logs
network.host: 127.0.0.1
http.port: 9210
discovery.type: single-node
xpack.security.enabled: true
xpack.security.http.ssl.enabled: false
xpack.security.transport.ssl.enabled: false
bootstrap.memory_lock: false
cluster.routing.allocation.disk.watermark.low: 85%
cluster.routing.allocation.disk.watermark.high: 90%
cluster.routing.allocation.disk.watermark.flood_stage: 95%
EOF
      touch "$ES_HOME/config/elasticsearch.yml.nexent"
    fi
    if [ ! -f "$ES_HOME/config/elasticsearch.keystore" ]; then
      echo "$ELASTIC_PASSWORD" | "$ES_HOME/bin/elasticsearch-keystore" add -x -f bootstrap.password
    fi
    ES_JAVA_OPTS="$ES_JAVA_OPTS" setsid nohup "$ES_HOME/bin/elasticsearch" > "$BASE/logs/elasticsearch-stdout.log" 2>&1 &
    echo $! > "$BASE/services/es.pid"
    echo "[infra] waiting for Elasticsearch..."
    for i in $(seq 1 60); do
      if curl -s -u "elastic:$ELASTIC_PASSWORD" http://localhost:9210/ -o /dev/null 2>/dev/null; then break; fi
      sleep 2
    done
  fi
fi
if curl -s -u "elastic:$ELASTIC_PASSWORD" http://localhost:9210/ -o /dev/null 2>/dev/null; then
  echo "[infra] Elasticsearch OK"
else
  echo "[infra] WARNING: Elasticsearch auth check failed, check logs"
fi

# ---------- Redis (port 6379) ----------
if ! redis-cli -h localhost -p 6379 ping 2>/dev/null | grep -q PONG; then
  echo "[infra] starting Redis on :6379"
  redis-server --port 6379 --daemonize yes --dir "$BASE/services/redis" \
    --appendonly yes --appendfsync everysec --save "900 1" --save "300 10" --save "60 10000" \
    --maxmemory-policy allkeys-lru --logfile "$BASE/logs/redis.log"
fi
redis-cli -h localhost -p 6379 ping 2>/dev/null | grep -q PONG && echo "[infra] Redis OK"

# ---------- MinIO (ports 9010/9011) ----------
if ! curl -s http://localhost:9010/minio/health/live -o /dev/null 2>/dev/null; then
  echo "[infra] starting MinIO on :9010"
  MINIO_ROOT_USER="$MINIO_ROOT_USER" MINIO_ROOT_PASSWORD="$MINIO_ROOT_PASSWORD" \
    setsid nohup "$BASE/downloads/minio" server "$BASE/services/minio" --address ":9010" --console-address ":9011" \
    > "$BASE/logs/minio.log" 2>&1 &
  echo $! > "$BASE/services/minio.pid"
  for i in $(seq 1 30); do
    curl -s http://localhost:9010/minio/health/live -o /dev/null 2>/dev/null && break
    sleep 2
  done
fi
if curl -s http://localhost:9010/minio/health/live -o /dev/null 2>/dev/null; then
  echo "[infra] MinIO OK, configuring users and bucket..."
  MC="$BASE/downloads/mc"
  "$MC" alias set local http://localhost:9010 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1
  "$MC" admin user info local "$MINIO_ACCESS_KEY" >/dev/null 2>&1 || \
    "$MC" admin user add local "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY"
  "$MC" admin policy attach local readwrite --user="$MINIO_ACCESS_KEY" >/dev/null 2>&1
  "$MC" stat "local/$MINIO_DEFAULT_BUCKET" >/dev/null 2>&1 || "$MC" mb "local/$MINIO_DEFAULT_BUCKET"
  "$MC" anonymous set download "local/$MINIO_DEFAULT_BUCKET" >/dev/null 2>&1
  "$MC" ilm rule ls "local/$MINIO_DEFAULT_BUCKET" 2>/dev/null | grep -q "preview/" || \
    "$MC" ilm rule add "local/$MINIO_DEFAULT_BUCKET" --prefix "preview/" --expire-days 7 >/dev/null 2>&1
  echo "[infra] MinIO configured"
fi

# ---------- NLTK data for unstructured ----------
if [ ! -f "$NLTK_DATA/punkt" ] && [ ! -d "$NLTK_DATA/tokenizers/punkt" ]; then
  echo "[infra] downloading NLTK punkt data..."
  /home/ma-user/work/nexent/backend/.venv/bin/python - <<'PYEOF' 2>/dev/null || echo "[infra] NLTK download skipped"
import nltk, os
os.environ.setdefault("NLTK_DATA", "/home/ma-user/work/nexent-infra/services/nltk_data")
for pkg in ["punkt", "punkt_tab", "averaged_perceptron_tagger", "averaged_perceptron_tagger_eng"]:
    try:
        nltk.download(pkg, quiet=True)
    except Exception as e:
        print("skip", pkg, e)
PYEOF
fi

echo "[infra] all infrastructure services started"
