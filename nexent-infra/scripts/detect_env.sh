#!/usr/bin/env bash
# Environment detection: probe platform capabilities and emit a profile
# that start_all.sh / deploy scripts can adapt to.
# Usage: bash detect_env.sh [--json]
set -uo pipefail

# ---- probes ----
OS_ID=$(grep -oP '(?<=^ID=).*' /etc/os-release 2>/dev/null | tr -d '"' || echo unknown)
OS_VER=$(grep -oP '(?<=^VERSION_ID=).*' /etc/os-release 2>/dev/null | tr -d '"' || echo unknown)
ARCH=$(uname -m)
KERNEL=$(uname -r)
IS_ROOT=$([ "$(id -u)" = 0 ] && echo yes || echo no)
HAS_DOCKER=no; docker info >/dev/null 2>&1 && HAS_DOCKER=yes
HAS_DOCKER_COMPOSE=no
docker compose version >/dev/null 2>&1 && HAS_DOCKER_COMPOSE=yes
command -v docker-compose >/dev/null 2>&1 && HAS_DOCKER_COMPOSE=yes
HAS_NPU=no; [ -x /usr/local/Ascend/driver/version.info ] && HAS_NPU=yes
npu-smi info >/dev/null 2>&1 && HAS_NPU=yes
CANN_VER=$(cat /usr/local/Ascend/ascend-toolkit/latest/version.cfg 2>/dev/null | grep -oP 'Version=\K.*' || echo none)
HAS_GPU=no; command -v nvidia-smi >/dev/null 2>&1 && HAS_GPU=yes
HAS_PROXY=no
curl -s -m 3 --proxy "${HTTP_PROXY:-http://proxy-notebook.modelarts.com:8083}" -o /dev/null -w '' https://pypi.org 2>/dev/null && HAS_PROXY=proxy_ok
[ -n "${HTTP_PROXY:-}" ] && HAS_PROXY=proxy_env
# direct internet?
curl -s -m 5 -o /dev/null https://pypi.org 2>/dev/null && NET=direct || NET=proxied_or_offline
HAS_PY3=$(python3 --version 2>/dev/null || echo none)
HAS_CONDA=no; [ -d "$HOME/anaconda3" ] && HAS_CONDA=yes
MEM_GB=$(free -g 2>/dev/null | awk '/^Mem:/{print $2}')
DISK_GB=$(df -BG /home 2>/dev/null | awk 'NR==2{print $4}' | tr -d G)

# ---- profile decision ----
if [ "$HAS_NPU" = yes ]; then PROFILE=ascend-npu
elif [ "$HAS_GPU" = yes ]; then PROFILE=cuda-gpu
else PROFILE=cpu-generic
fi
if [ "$HAS_DOCKER" = yes ] && [ "$HAS_DOCKER_COMPOSE" = yes ]; then
  RUNTIME_MODE=docker-compose
elif [ "$IS_ROOT" = yes ]; then
  RUNTIME_MODE=native-root
else
  RUNTIME_MODE=native-nonroot
fi

# ---- output ----
if [ "${1:-}" = "--json" ]; then
  cat <<EOF
{
  "profile": "$PROFILE",
  "runtime_mode": "$RUNTIME_MODE",
  "os": "$OS_ID $OS_VER ($ARCH, kernel $KERNEL)",
  "npu": "$HAS_NPU", "cann": "$CANN_VER", "gpu": "$HAS_GPU",
  "docker": "$HAS_DOCKER", "docker_compose": "$HAS_DOCKER_COMPOSE",
  "is_root": "$IS_ROOT", "conda": "$HAS_CONDA",
  "python": "$HAS_PY3", "network": "$NET", "proxy": "$HAS_PROXY",
  "mem_gb": "$MEM_GB", "disk_free_gb": "$DISK_GB"
}
EOF
else
  echo "==================== Environment Profile ===================="
  printf "  profile        : %s\n" "$PROFILE"
  printf "  runtime mode   : %s\n" "$RUNTIME_MODE"
  printf "  OS             : %s %s (%s)\n" "$OS_ID" "$OS_VER" "$ARCH"
  printf "  NPU / CANN     : %s / %s\n" "$HAS_NPU" "$CANN_VER"
  printf "  GPU            : %s\n" "$HAS_GPU"
  printf "  Docker         : %s (compose: %s)\n" "$HAS_DOCKER" "$HAS_DOCKER_COMPOSE"
  printf "  root           : %s   conda: %s\n" "$IS_ROOT" "$HAS_CONDA"
  printf "  python         : %s\n" "$HAS_PY3"
  printf "  network        : %s (proxy: %s)\n" "$NET" "$HAS_PROXY"
  printf "  mem / disk     : %s GB / %s GB free\n" "$MEM_GB" "$DISK_GB"
  echo "-------------------------------------------------------------"
  case "$RUNTIME_MODE" in
    docker-compose) echo "  >> 建议路径: docker compose up -f nexent-infra/docker/docker-compose.yml -d" ;;
    native-root)    echo "  >> 建议路径: bash nexent-infra/scripts/start_all.sh (原生部署，有root)" ;;
    native-nonroot) echo "  >> 建议路径: bash nexent-infra/scripts/start_all.sh (原生部署，无root——需先跑 setup_native.sh 安装依赖)" ;;
  esac
  echo "============================================================="
fi
