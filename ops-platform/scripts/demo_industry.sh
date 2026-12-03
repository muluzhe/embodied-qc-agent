#!/usr/bin/env bash
# 工业视觉全链路演示（分拣 / 缺陷检测场景）—— 依次走通「数据集→增强→训练→推理→导出」。
#
# 前置：平台已启动（默认 http://127.0.0.1:8001），演示资源已准备：
#   ./scripts/prepare_demo_assets.sh
#
# 用法：./scripts/demo_industry.sh
set -uo pipefail

B="${API_BASE:-http://127.0.0.1:8001}"
ADMIN_USER="${ADMIN_USER:-admin}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-123456}"
CURL=(curl -s --noproxy '*')

echo "== 工业视觉全链路演示 @ $B =="

TOKEN=$("${CURL[@]}" -X POST "$B/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASSWORD\"}" \
  | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
if [ -z "$TOKEN" ]; then
  echo "[demo] 登录失败：请先运行 scripts/reset_demo_accounts.py"; exit 1
fi
AUTH=(-H "Authorization: Bearer $TOKEN")

echo
echo "── 1) 数据集管理（导入 / 类别 / 每类分布统计）──"
"${CURL[@]}" "$B/api/datasets" "${AUTH[@]}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('  数据集:', [x.get('id') or x.get('name') for x in d])"
DS=$("${CURL[@]}" "$B/api/datasets" "${AUTH[@]}" | python3 -c "import sys,json;d=json.load(sys.stdin);print((d[0].get('id') or '') if d else '')" 2>/dev/null)
if [ -n "$DS" ]; then
  "${CURL[@]}" "$B/api/datasets/$DS/stats" "${AUTH[@]}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin);print('  统计:', d.get('total_images'), '图 /', d.get('total_instances'), '标注 /', d.get('class_count'), '类 | splits:', d.get('splits'))" 2>/dev/null || true
fi

echo
echo "── 2) 数据增强（工业场景：去反光 / 高斯噪声 / 仿射，实时预览）──"
"${CURL[@]}" -X POST "$B/api/convert/visualize" "${AUTH[@]}" -H 'Content-Type: application/json' \
  -d '{"type":"augment","strategies":["despecular","gauss_noise","affine","brightness"],"count":2}' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('  预览样本数:', len(d.get('results',[])), '策略:', d.get('strategies'))"

echo
echo "── 3) 模型训练（提交作业，指标可视化见 /jobs）──"
MODEL=$("${CURL[@]}" "$B/api/models" "${AUTH[@]}" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d[0].get('name','') if d else 'yolov8n.pt')" 2>/dev/null)
"${CURL[@]}" -X POST "$B/api/jobs/submit" "${AUTH[@]}" -H 'Content-Type: application/json' \
  -d "{\"model\":\"${MODEL:-yolov8n.pt}\",\"data\":\"${DS:-coco8}\",\"epochs\":1,\"batch\":4,\"imgsz\":320,\"model_name\":\"demo_industry\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('  作业:', d.get('job_id'), '(NPU 不兼容时自动回退 CPU)')"

echo
echo "── 4) 部署推理（单张 + 批量图片 → 检测框/类别/置信度/缺陷等级/抓取位姿）──"
IMG_DIR="$(dirname "$0")/../workspace/datasets/coco8/images/val"
IMG=$(ls "$IMG_DIR"/*.jpg 2>/dev/null | head -1)
# 推理请求（带一次重试：训练作业初始化期与推理并发可能瞬时资源竞争）
_infer_single() {
  "${CURL[@]}" -X POST "$B/api/yolo/infer" "${AUTH[@]}" -H 'Content-Type: application/json' \
    -d "{\"model\":\"${MODEL:-yolov8n.pt}\",\"image_source\":\"$IMG\",\"conf\":0.25,\"imgsz\":640}"
}
RES=$(_infer_single)
if ! echo "$RES" | python3 -c "import sys,json;sys.exit(0 if json.load(sys.stdin).get('ok') else 1)" 2>/dev/null; then
  echo "  设备忙（训练作业并发），10 秒后重试单张推理..."
  sleep 10
  RES=$(_infer_single)
fi
echo "$RES" | python3 -c "import sys,json;d=json.load(sys.stdin);print('  单张: 检出', d.get('num_boxes'), '框 | 缺陷等级:', d.get('defect_level'), '| device:', d.get('device'), '| 记录ID:', d.get('record_id'))"

# 批量推理：取验证集前 4 张一起上传（带一次重试）
IMGS=()
while IFS= read -r f; do IMGS+=("$f"); [ "${#IMGS[@]}" -ge 4 ] && break; done < <(ls "$IMG_DIR"/*.jpg 2>/dev/null)
if [ "${#IMGS[@]}" -ge 2 ]; then
  BATCH_ARGS=()
  for f in "${IMGS[@]}"; do BATCH_ARGS+=(-F "files=@$f"); done
  _infer_batch() {
    "${CURL[@]}" -X POST "$B/api/yolo/infer/batch" "${AUTH[@]}" \
      -F "conf=0.25" -F "imgsz=640" -F "model=${MODEL:-yolov8n.pt}" "${BATCH_ARGS[@]}"
  }
  BRES=$(_infer_batch)
  if ! echo "$BRES" | python3 -c "import sys,json;sys.exit(0 if json.load(sys.stdin).get('ok') else 1)" 2>/dev/null; then
    echo "  设备忙，10 秒后重试批量推理..."
    sleep 10
    BRES=$(_infer_batch)
  fi
  echo "$BRES" | python3 -c "import sys,json;d=json.load(sys.stdin);rs=d.get('results',[]);print('  批量:', d.get('num_images'), '张 /', d.get('total_boxes'), '框 | 平均', d.get('avg_inference_ms'), 'ms | 逐图等级:', [r.get('defect_level') for r in rs])"
else
  echo "  批量: 跳过（验证集图片不足 2 张）"
fi

echo
echo "── 5) 结果导出（推理记录 → CSV / Excel / JSON）──"
"${CURL[@]}" -o /dev/null -w "  导出推理结果 CSV  HTTP=%{http_code}\n" \
  "$B/api/export/inference?fmt=csv" "${AUTH[@]}"
"${CURL[@]}" -o /dev/null -w "  导出推理结果 Excel HTTP=%{http_code}\n" \
  "$B/api/export/inference?fmt=xlsx" "${AUTH[@]}"
"${CURL[@]}" "$B/api/inference/records?limit=5" "${AUTH[@]}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('  推理记录:', d.get('total'), '条（含缺陷等级与抓取位姿，可随时导出）')"

echo
echo "── 6) 工业缺陷检测场景（NEU-DET 钢材表面缺陷，6 类）──"
NEU_DIR="$(cd "$(dirname "$0")/.." && pwd)/workspace/datasets/neu-det"
if [ ! -f "$NEU_DIR/data.yaml" ] && [ "${IMPORT_NEU_DET:-0}" = "1" ]; then
  echo "  本地无 NEU-DET，从数据市场云端导入（约 55MB，视网络等待）..."
  "${CURL[@]}" -X POST "$B/api/market/import" "${AUTH[@]}" -H 'Content-Type: application/json' \
    -d '{"dataset_id":"neu-det"}' >/dev/null
  for _ in $(seq 1 120); do
    S=$("${CURL[@]}" "$B/api/market/import/progress?dataset_id=neu-det" "${AUTH[@]}" \
      | python3 -c "import sys,json;print(json.load(sys.stdin).get('status',''))" 2>/dev/null)
    { [ "$S" = "completed" ] || [ "$S" = "failed" ]; } && break
    sleep 5
  done
fi
if [ -f "$NEU_DIR/data.yaml" ]; then
  "${CURL[@]}" "$B/api/datasets/neu-det/stats" "${AUTH[@]}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin);print('  数据集: NEU-DET', d.get('total_images'), '图 /', d.get('class_count'), '类缺陷 | splits:', [(s['split'], s['images']) for s in d.get('splits',[])])" 2>/dev/null || true
  "${CURL[@]}" -X POST "$B/api/jobs/submit" "${AUTH[@]}" -H 'Content-Type: application/json' \
    -d "{\"model\":\"${MODEL:-yolov8n.pt}\",\"data\":\"neu-det\",\"epochs\":1,\"batch\":4,\"imgsz\":320,\"model_name\":\"demo_neu_det\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin);print('  缺陷检测训练作业:', d.get('job_id'), '（训练钢材表面缺陷专用模型，指标可视化见 /jobs）')"
else
  echo "  NEU-DET 未就绪：可在平台「数据市场」一键云端导入（约 55MB），"
  echo "  或设 IMPORT_NEU_DET=1 重新运行本脚本自动导入后演示缺陷专用模型训练"
fi

echo
echo "[demo] 完成。可在浏览器打开平台查看功能页面（数据集 / 数据增强 / 训练 / 推理 / 结果导出 / 数据市场）。"
