#!/usr/bin/env bash
#
# 主仓库 → 镜像仓库 同步脚本
# ================================
#
# 本项目采用「主仓库 + 镜像仓库」双托管模式：
#
#   主仓库（Primary）: https://www.gitlink.org.cn/muluzhe/ops-platform
#   镜像仓库（Mirror）: https://atomgit.com/muluzhe/ops-platform
#
# 由于 AtomGit 的原生「仓库镜像」功能仅支持以 GitHub / Gitee 作为同步源，
# 无法直接从 GitLink 拉取，因此使用本脚本完成单向同步。
#
# 用法：
#   ./scripts/sync-mirror.sh              # 同步当前分支与所有标签
#   ./scripts/sync-mirror.sh --dry-run    # 只显示将要执行的操作
#   ./scripts/sync-mirror.sh --tags-only  # 只同步标签
#
set -euo pipefail

cd "$(dirname "$0")/.."

# ---------- 可配置项（可用环境变量覆盖）----------
MAIN_REMOTE="${MAIN_REMOTE:-origin}"        # 主仓库 remote 名
MIRROR_REMOTE="${MIRROR_REMOTE:-atomgit}"   # 镜像仓库 remote 名
BRANCH="${BRANCH:-main}"                    # 本地分支
MAIN_BRANCH="${MAIN_BRANCH:-master}"        # 主仓库上的目标分支（GitLink 默认 master）
MIRROR_BRANCH="${MIRROR_BRANCH:-main}"      # 镜像仓库上的目标分支（AtomGit 默认 main）

DRY_RUN=0
TAGS_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --dry-run)   DRY_RUN=1 ;;
    --tags-only) TAGS_ONLY=1 ;;
    -h|--help)   sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数: $arg" >&2; exit 2 ;;
  esac
done

run() {
  if [ "$DRY_RUN" = "1" ]; then
    echo "  [dry-run] $*"
  else
    echo "  $ $*"
    "$@"
  fi
}

# ---------- 前置检查 ----------
echo "==> 检查 remote 配置"
for r in "$MAIN_REMOTE" "$MIRROR_REMOTE"; do
  if ! git remote get-url "$r" >/dev/null 2>&1; then
    echo "错误：未找到 remote「$r」，请先执行：" >&2
    echo "  git remote add $r <仓库地址>" >&2
    exit 1
  fi
  printf "  %-8s %s\n" "$r" "$(git remote get-url "$r")"
done

if ! git rev-parse --verify "$BRANCH" >/dev/null 2>&1; then
  echo "错误：本地不存在分支「$BRANCH」" >&2
  exit 1
fi

# ---------- 工作区检查 ----------
if [ -n "$(git status --porcelain)" ]; then
  echo
  echo "警告：工作区有未提交的改动，本次只同步已提交的内容。"
  git status --short | sed 's/^/  /'
fi

echo
echo "==> 同步内容"
printf "  本地 %s (%s) → 主仓库 %s/%s\n" "$BRANCH" "$(git rev-parse --short "$BRANCH")" "$MAIN_REMOTE" "$MAIN_BRANCH"
printf "  本地 %s (%s) → 镜像仓库 %s/%s\n" "$BRANCH" "$(git rev-parse --short "$BRANCH")" "$MIRROR_REMOTE" "$MIRROR_BRANCH"

# ---------- 同步分支 ----------
if [ "$TAGS_ONLY" = "0" ]; then
  echo
  echo "==> 推送主仓库"
  run git push "$MAIN_REMOTE" "$BRANCH:$MAIN_BRANCH"

  echo
  echo "==> 推送镜像仓库"
  run git push "$MIRROR_REMOTE" "$BRANCH:$MIRROR_BRANCH"
fi

# ---------- 同步标签 ----------
echo
echo "==> 同步标签"
run git push "$MAIN_REMOTE" --tags
run git push "$MIRROR_REMOTE" --tags

# ---------- 结果校验 ----------
if [ "$DRY_RUN" = "0" ]; then
  echo
  echo "==> 一致性校验"
  LOCAL_SHA="$(git rev-parse "$BRANCH")"
  MAIN_SHA="$(git ls-remote "$MAIN_REMOTE" "refs/heads/$MAIN_BRANCH" 2>/dev/null | cut -f1)"
  MIRROR_SHA="$(git ls-remote "$MIRROR_REMOTE" "refs/heads/$MIRROR_BRANCH" 2>/dev/null | cut -f1)"
  printf "  本地       %s\n" "${LOCAL_SHA:0:10}"
  printf "  主仓库     %s %s\n" "${MAIN_SHA:0:10}" \
    "$([ "$MAIN_SHA" = "$LOCAL_SHA" ] && echo '✓' || echo '✗ 不一致')"
  printf "  镜像仓库   %s %s\n" "${MIRROR_SHA:0:10}" \
    "$([ "$MIRROR_SHA" = "$LOCAL_SHA" ] && echo '✓' || echo '✗ 不一致')"

  if [ "$MAIN_SHA" = "$LOCAL_SHA" ] && [ "$MIRROR_SHA" = "$LOCAL_SHA" ]; then
    echo
    echo "同步完成：三个仓库已一致。"
  else
    echo
    echo "同步完成，但存在不一致，请检查上面的输出。" >&2
    exit 1
  fi
else
  echo
  echo "（dry-run 模式，未实际推送）"
fi
