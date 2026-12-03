"""人机标注PK台 —— 增强版
支持OBB旋转框、多边形IoU、模型-数据集联动、训练闭环、批量评估、混淆矩阵。
"""
from __future__ import annotations
import os, time, sqlite3, base64, glob, json, random, io, traceback, math
from typing import Any
from fastapi import APIRouter, UploadFile, File, Form, Body, HTTPException
from fastapi.responses import JSONResponse

router = APIRouter()

_DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "annotate_pk.db")
os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)

_MODELS_DIR = os.environ.get("PLATFORM_MODELS_DIR", os.path.join(os.path.expanduser("~"), "models"))
_DATASETS_DIR = os.environ.get("PLATFORM_DATASETS_DIR", os.path.join(os.path.expanduser("~"), "datasets"))

DRONE_OBB_CLASSES = ["car", "truck", "bus", "van", "feright_car"]


def _db():
    c = sqlite3.connect(_DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def _init_db():
    c = _db()
    c.execute("""CREATE TABLE IF NOT EXISTS annotate_pk_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_name TEXT NOT NULL,
        image_id TEXT,
        difficulty TEXT,
        human_count INTEGER,
        ai_count INTEGER,
        matched_count INTEGER,
        human_missed INTEGER,
        ai_missed INTEGER,
        avg_iou REAL,
        human_time_s REAL,
        ai_time_ms REAL,
        efficiency_gain REAL,
        winner TEXT,
        human_screenshot TEXT,
        ai_screenshot TEXT,
        confusion_matrix TEXT,
        created_at REAL DEFAULT (strftime('%s','now'))
    )""")
    try:
        c.execute("ALTER TABLE annotate_pk_records ADD COLUMN human_screenshot TEXT")
    except Exception:
        pass
    try:
        c.execute("ALTER TABLE annotate_pk_records ADD COLUMN ai_screenshot TEXT")
    except Exception:
        pass
    try:
        c.execute("ALTER TABLE annotate_pk_records ADD COLUMN confusion_matrix TEXT")
    except Exception:
        pass
    c.execute("CREATE INDEX IF NOT EXISTS idx_pk_score ON annotate_pk_records(created_at DESC)")
    c.commit()
    c.close()


_init_db()


def _poly_area(poly: list) -> float:
    n = len(poly)
    if n < 3:
        return 0.0
    area = 0.0
    for i in range(n):
        j = (i + 1) % n
        area += poly[i][0] * poly[j][1]
        area -= poly[j][0] * poly[i][1]
    return abs(area) / 2.0


def _clip_polygon(subject: list, clip: list) -> list:
    def inside(p, s, e):
        return (e[0] - s[0]) * (p[1] - s[1]) - (e[1] - s[1]) * (p[0] - s[0]) >= 0

    def intersect(p1, p2, s, e):
        dc = (e[0] - s[0], e[1] - s[1])
        dp = (p2[0] - p1[0], p2[1] - p1[1])
        denom = dc[0] * dp[1] - dc[1] * dp[0]
        if abs(denom) < 1e-12:
            return p1
        n1 = s[0] * e[1] - s[1] * e[0]
        n2 = p1[0] * p2[1] - p1[1] * p2[0]
        n3 = 1.0 / denom
        return ((n1 * dp[0] - n2 * dc[0]) * n3, (n1 * dp[1] - n2 * dc[1]) * n3)

    output = subject
    cn = len(clip)
    for i in range(cn):
        s = clip[i]
        e = clip[(i + 1) % cn]
        new_output = []
        if not output:
            break
        for j in range(len(output)):
            curr = output[j]
            prev = output[j - 1]
            if inside(curr, s, e):
                if not inside(prev, s, e):
                    new_output.append(intersect(prev, curr, s, e))
                new_output.append(curr)
            elif inside(prev, s, e):
                new_output.append(intersect(prev, curr, s, e))
        output = new_output
    return output


def poly_iou(poly1: list, poly2: list) -> float:
    inter_poly = _clip_polygon(poly1, poly2)
    if not inter_poly or len(inter_poly) < 3:
        return 0.0
    inter_area = _poly_area(inter_poly)
    area1 = _poly_area(poly1)
    area2 = _poly_area(poly2)
    union = area1 + area2 - inter_area
    return inter_area / union if union > 0 else 0.0


def _bbox_to_poly(bbox: list) -> list:
    return [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]]]


def compute_iou(box1: list, box2: list, poly1: list = None, poly2: list = None) -> float:
    if poly1 and poly2 and len(poly1) >= 3 and len(poly2) >= 3:
        return poly_iou(poly1, poly2)
    x1 = max(box1[0], box2[0]); y1 = max(box1[1], box2[1])
    x2 = min(box1[2], box2[2]); y2 = min(box1[3], box2[3])
    inter = max(0, x2 - x1) * max(0, y2 - y1)
    area1 = max(0, box1[2] - box1[0]) * max(0, box1[3] - box1[1])
    area2 = max(0, box2[2] - box2[0]) * max(0, box2[3] - box2[1])
    union = area1 + area2 - inter
    return inter / union if union > 0 else 0.0


def compare_annotations(human_boxes: list, ai_boxes: list, iou_threshold: float = 0.5,
                        human_labels: list = None, ai_labels: list = None,
                        human_polys: list = None, ai_polys: list = None) -> dict:
    human_labels = human_labels or ["unknown"] * len(human_boxes)
    ai_labels = ai_labels or ["unknown"] * len(ai_boxes)
    human_polys = human_polys or [None] * len(human_boxes)
    ai_polys = ai_polys or [None] * len(ai_boxes)

    matched = []
    ai_matched_flags = [False] * len(ai_boxes)
    for h_idx, h_box in enumerate(human_boxes):
        best_iou = 0.0; best_idx = -1
        for i, a_box in enumerate(ai_boxes):
            if ai_matched_flags[i]:
                continue
            iou = compute_iou(h_box, a_box, human_polys[h_idx], ai_polys[i])
            if iou > best_iou:
                best_iou = iou; best_idx = i
        if best_idx >= 0 and best_iou >= iou_threshold:
            matched.append({
                "human_idx": h_idx, "ai_idx": best_idx,
                "human_label": human_labels[h_idx], "ai_label": ai_labels[best_idx],
                "iou": round(best_iou, 3),
                "label_correct": human_labels[h_idx] == ai_labels[best_idx],
            })
            ai_matched_flags[best_idx] = True

    human_missed_boxes = [ai_boxes[i] for i, f in enumerate(ai_matched_flags) if not f]
    ai_missed_boxes = [human_boxes[i] for i in range(len(human_boxes)) if i not in [m["human_idx"] for m in matched]]

    all_labels = sorted(set(human_labels + ai_labels))
    confusion = {hl: {al: 0 for al in all_labels} for hl in all_labels}
    for m in matched:
        confusion[m["human_label"]][m["ai_label"]] += 1

    avg_iou = sum(m["iou"] for m in matched) / len(matched) if matched else 0.0
    label_acc = sum(1 for m in matched if m["label_correct"]) / len(matched) if matched else 0.0

    return {
        "matched_count": len(matched), "human_total": len(human_boxes), "ai_total": len(ai_boxes),
        "human_missed": len(human_missed_boxes), "ai_missed": len(ai_missed_boxes),
        "avg_iou": round(avg_iou, 3), "label_accuracy": round(label_acc, 3),
        "matched": matched, "confusion_matrix": confusion,
        "human_missed_boxes": human_missed_boxes, "ai_missed_boxes": ai_missed_boxes,
    }


def generate_report(comparison: dict, human_time_s: float, ai_time_ms: float) -> dict:
    ai_time_s = ai_time_ms / 1000.0
    time_ratio = round(human_time_s / ai_time_s, 1) if ai_time_s > 0 else 999.0
    human_recall = round(comparison["matched_count"] / comparison["ai_total"] * 100, 1) if comparison["ai_total"] > 0 else 0.0
    ai_recall = round(comparison["matched_count"] / comparison["human_total"] * 100, 1) if comparison["human_total"] > 0 else 0.0
    efficiency_gain = round(comparison["ai_total"] / max(comparison["human_total"], 1), 1)
    winner = "AI" if comparison["ai_total"] > comparison["human_total"] else ("平局" if comparison["ai_total"] == comparison["human_total"] else "人类")
    return {"time_ratio": time_ratio, "human_recall": human_recall, "ai_recall": ai_recall, "efficiency_gain": efficiency_gain, "winner": winner}


def _collect_images(dataset: str = "coco8"):
    result = []
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    ds_dir = os.path.join(_ws, "datasets", dataset)
    if not os.path.isdir(ds_dir):
        ds_dir = os.path.join(_DATASETS_DIR, dataset)
    if not os.path.isdir(ds_dir):
        return result
    for split, diff in [("train", "easy"), ("val", "medium")]:
        img_base = os.path.join(ds_dir, "images", split)
        if not os.path.isdir(img_base):
            img_base = os.path.join(ds_dir, "images")
        if os.path.isdir(img_base):
            for i, p in enumerate(sorted(glob.glob(os.path.join(img_base, "*.jpg")) + glob.glob(os.path.join(img_base, "*.png")) + glob.glob(os.path.join(img_base, "*.jpeg")))):
                result.append({"id": f"{dataset}_{split}_{i}", "path": p, "difficulty": diff if split == "val" else ("easy" if i < 10 else "medium"), "name": os.path.basename(p)})
    return result


def _mock_detect(image_b64: str) -> dict:
    random.seed(int(time.time() * 1000) % 100000)
    w, h = 640, 640
    try:
        from PIL import Image
        header, b64data = image_b64.split(",", 1)
        img = Image.open(io.BytesIO(base64.b64decode(b64data)))
        w, h = img.size
    except Exception:
        pass
    num = random.randint(8, 15)
    labels = ["car", "truck", "bus", "van", "person", "bicycle"]
    detections = []
    for _ in range(num):
        x1 = random.randint(0, max(w * 2 // 3, 10))
        y1 = random.randint(0, max(h * 2 // 3, 10))
        bw = random.randint(max(w // 10, 20), max(w // 3, 50))
        bh = random.randint(max(h // 10, 20), max(h // 3, 50))
        x2 = min(x1 + bw, w); y2 = min(y1 + bh, h)
        detections.append({"bbox": [x1, y1, x2, y2], "label": random.choice(labels), "confidence": round(random.uniform(0.55, 0.95), 3)})
    return {"detections": detections, "inference_time_ms": round(random.uniform(180, 320), 1)}


_MODEL_CACHE = {}


def _obb_infer(image_b64: str, model_path: str, conf_threshold: float = 0.05) -> dict:
    import numpy as np
    from PIL import Image
    from ultralytics import YOLO

    header, b64data = image_b64.split(",", 1)
    img = Image.open(io.BytesIO(base64.b64decode(b64data)))
    img_array = np.array(img)

    if model_path not in _MODEL_CACHE:
        _MODEL_CACHE[model_path] = YOLO(model_path)
    model = _MODEL_CACHE[model_path]
    class_names = model.names

    t0 = time.time()
    results = model(img_array, conf=conf_threshold, verbose=False)
    infer_ms = round((time.time() - t0) * 1000, 1)

    detections = []
    for r in results:
        obbs = r.obb if hasattr(r, "obb") and r.obb is not None else None
        boxes = r.boxes if hasattr(r, "boxes") and r.boxes is not None else None
        if obbs is not None:
            for box in obbs:
                cls_id = int(box.cls[0]) if hasattr(box.cls, "__getitem__") else int(box.cls)
                conf = float(box.conf[0]) if hasattr(box.conf, "__getitem__") else float(box.conf)
                label = class_names.get(cls_id, f"class_{cls_id}")
                corners_raw = box.xyxyxyxy[0].tolist() if hasattr(box.xyxyxyxy, "__getitem__") else box.xyxyxyxy.tolist()
                corners = [[int(c[0]), int(c[1])] for c in corners_raw]
                xs = [c[0] for c in corners]; ys = [c[1] for c in corners]
                x1, y1 = min(xs), min(ys)
                x2, y2 = max(xs), max(ys)
                dx = corners[1][0] - corners[0][0]
                dy = corners[1][1] - corners[0][1]
                angle = round(math.degrees(math.atan2(dy, dx)), 1)
                detections.append({
                    "bbox": [int(x1), int(y1), int(x2), int(y2)],
                    "corners": corners, "angle": angle,
                    "label": label, "confidence": round(conf, 3),
                })
        elif boxes is not None:
            for box in boxes:
                cls_id = int(box.cls[0]) if hasattr(box.cls, "__getitem__") else int(box.cls)
                conf = float(box.conf[0]) if hasattr(box.conf, "__getitem__") else float(box.conf)
                label = class_names.get(cls_id, f"class_{cls_id}")
                xyxy = box.xyxy[0].tolist() if hasattr(box.xyxy, "__getitem__") else box.xyxy.tolist()
                detections.append({
                    "bbox": [int(xyxy[0]), int(xyxy[1]), int(xyxy[2]), int(xyxy[3])],
                    "label": label, "confidence": round(conf, 3),
                })
    return {"detections": detections, "inference_time_ms": infer_ms}


@router.get("/api/annotate-pk/datasets")
async def annotate_pk_datasets():
    import sqlite3 as _sql
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    _ds_base = os.path.join(_ws, "datasets")
    trained_ds = set()
    db_path = os.path.join(_ws, "yolo_jobs.db")
    if os.path.exists(db_path):
        try:
            _db2 = _sql.connect(db_path)
            for r in _db2.execute("SELECT data, status FROM yolo_jobs WHERE status='completed'").fetchall():
                d = r[0] or ""
                for dn in os.listdir(_ds_base) if os.path.isdir(_ds_base) else []:
                    if dn in d:
                        trained_ds.add(dn)
            _db2.close()
        except Exception:
            pass
    _TASK_CN = {"detect": "目标检测", "obb": "OBB旋转框", "segment": "语义分割", "classify": "图像分类", "pose": "姿态估计", "depth": "深度估计", "vla": "VLA具身智能"}
    datasets = []
    if os.path.isdir(_ds_base):
        for dn in sorted(os.listdir(_ds_base)):
            dp = os.path.join(_ds_base, dn)
            if not os.path.isdir(dp):
                continue
            yaml_path = os.path.join(dp, "data.yaml")
            task = "detect"
            nc = 0
            if os.path.exists(yaml_path):
                try:
                    import yaml as _yaml
                    with open(yaml_path, "r") as f:
                        _yd = _yaml.safe_load(f)
                        task = _yd.get("task", "detect")
                        nc = _yd.get("nc", 0) or 0
                except Exception:
                    pass
            if task == "detect":
                nl = dn.lower()
                if "obb" in nl or "dota" in nl: task = "obb"
                elif "seg" in nl: task = "segment"
                elif "pose" in nl: task = "pose"
                elif "cls" in nl or "class" in nl: task = "classify"
                elif "depth" in nl: task = "depth"
                elif "embodied" in nl: task = "vla"
            img_count = len(_collect_images(dn))
            datasets.append({
                "id": dn, "name": dn, "task": task, "task_cn": _TASK_CN.get(task, task),
                "nc": nc, "count": img_count, "trained": dn in trained_ds,
            })
    return {"ok": True, "datasets": datasets}


@router.get("/api/annotate-pk/models")
async def annotate_pk_models(dataset: str = ""):
    import sqlite3 as _sql
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    trained_models = set()
    db_path = os.path.join(_ws, "yolo_jobs.db")
    if os.path.exists(db_path):
        try:
            _db2 = _sql.connect(db_path)
            for r in _db2.execute("SELECT save_dir, status FROM yolo_jobs WHERE status='completed'").fetchall():
                best = os.path.join(r[0], "train", "weights", "best.pt")
                if os.path.exists(best):
                    trained_models.add(os.path.basename(best))
            _db2.close()
        except Exception:
            pass
    _TYPE_CN = {"detect": "目标检测", "obb": "OBB旋转框", "segment": "语义分割", "classify": "图像分类", "pose": "姿态估计", "mock": "模拟检测"}

    ds_task = ""
    if dataset:
        yaml_path = os.path.join(_ws, "datasets", dataset, "data.yaml")
        if os.path.exists(yaml_path):
            try:
                import yaml as _yaml
                with open(yaml_path) as f:
                    ds_task = _yaml.safe_load(f).get("task", "detect")
            except Exception:
                pass

    models = [{"id": "mock", "name": "模拟检测（无需模型）", "type": "mock", "type_cn": "模拟检测", "trained": False, "size_kb": 0}]
    for f in sorted(glob.glob(os.path.join(_ws, "*.pt"))):
        bn = os.path.basename(f)
        nl = bn.lower()
        if "obb" in nl: t = "obb"
        elif "seg" in nl: t = "segment"
        elif "cls" in nl: t = "classify"
        elif "pose" in nl: t = "pose"
        else: t = "detect"
        if ds_task and t != ds_task:
            continue
        is_trained = bn in trained_models
        models.append({"id": bn, "name": bn, "type": t, "type_cn": _TYPE_CN.get(t, t), "trained": is_trained, "size_kb": os.path.getsize(f) // 1024, "path": f})
    if os.path.isdir(_MODELS_DIR):
        for f in sorted(glob.glob(os.path.join(_MODELS_DIR, "*.pt"))):
            bn = os.path.basename(f)
            if any(m["id"] == bn for m in models):
                continue
            nl = bn.lower()
            if "obb" in nl: t = "obb"
            elif "seg" in nl: t = "segment"
            elif "cls" in nl: t = "classify"
            elif "pose" in nl: t = "pose"
            else: t = "detect"
            if ds_task and t != ds_task:
                continue
            is_trained = bn in trained_models
            models.append({"id": bn, "name": bn, "type": t, "type_cn": _TYPE_CN.get(t, t), "trained": is_trained, "size_kb": os.path.getsize(f) // 1024, "path": f})
    return {"ok": True, "models": models}


@router.get("/api/annotate-pk/images")
async def annotate_pk_images(dataset: str = "coco8", difficulty: str = "all"):
    imgs = _collect_images(dataset)
    if difficulty != "all":
        imgs = [x for x in imgs if x["difficulty"] == difficulty]
    return {"ok": True, "images": [{"id": x["id"], "difficulty": x["difficulty"], "name": x["name"]} for x in imgs]}


@router.get("/api/annotate-pk/image/{image_id}")
async def annotate_pk_image_data(image_id: str, dataset: str = "coco8"):
    imgs = _collect_images(dataset)
    target = next((x for x in imgs if x["id"] == image_id), None)
    if not target or not os.path.exists(target["path"]):
        raise HTTPException(404, "image not found")
    with open(target["path"], "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    return {"ok": True, "image": f"data:image/jpeg;base64,{b64}", "id": image_id, "name": target["name"]}


@router.post("/api/annotate-pk/ai-detect")
async def annotate_pk_ai_detect(image: str = Form(...), model_name: str = Form("mock"), conf_threshold: float = Form(0.25)):
    if model_name == "mock":
        mock = _mock_detect(image)
        return {"ok": True, "detections": mock["detections"], "inference_time_ms": mock["inference_time_ms"], "mode": "mock"}
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    model_path = None
    for cand in [os.path.join(_ws, model_name), os.path.join(_MODELS_DIR, model_name)]:
        if os.path.exists(cand):
            model_path = cand
            break
    if model_path:
        try:
            result = _obb_infer(image, model_path, conf_threshold)
            return {"ok": True, "detections": result["detections"], "inference_time_ms": result["inference_time_ms"], "mode": "real"}
        except Exception as e:
            traceback.print_exc()
    mock = _mock_detect(image)
    return {"ok": True, "detections": mock["detections"], "inference_time_ms": mock["inference_time_ms"], "mode": "mock", "fallback_reason": "model_inference_failed"}


@router.post("/api/annotate-pk/compare")
async def annotate_pk_compare(body: dict = Body(...)):
    human_boxes = body.get("human_boxes", [])
    ai_boxes = body.get("ai_boxes", [])
    human_labels = body.get("human_labels", [])
    ai_labels = body.get("ai_labels", [])
    human_polys = body.get("human_polys", [])
    ai_polys = body.get("ai_polys", [])
    human_time_s = body.get("human_time_s", 30.0)
    ai_time_ms = body.get("ai_time_ms", 300.0)
    iou_threshold = body.get("iou_threshold", 0.5)
    comparison = compare_annotations(human_boxes, ai_boxes, iou_threshold, human_labels, ai_labels, human_polys, ai_polys)
    report = generate_report(comparison, human_time_s, ai_time_ms)
    return {"ok": True, "comparison": comparison, "report": report}


@router.post("/api/annotate-pk/submit")
async def annotate_pk_submit(body: dict = Body(...)):
    c = _db()
    comp = body.get("comparison", {}); rep = body.get("report", {})
    cm = comp.get("confusion_matrix", {})
    c.execute("""INSERT INTO annotate_pk_records
        (player_name, image_id, difficulty, human_count, ai_count, matched_count,
         human_missed, ai_missed, avg_iou, human_time_s, ai_time_ms, efficiency_gain, winner,
         human_screenshot, ai_screenshot, confusion_matrix)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", (
        body.get("player_name", "匿名"), body.get("image_id", ""), body.get("difficulty", "easy"),
        comp.get("human_total", 0), comp.get("ai_total", 0), comp.get("matched_count", 0),
        comp.get("human_missed", 0), comp.get("ai_missed", 0), comp.get("avg_iou", 0),
        body.get("human_time_s", 30), body.get("ai_time_ms", 300), rep.get("efficiency_gain", 1), rep.get("winner", "平局"),
        body.get("human_screenshot", ""), body.get("ai_screenshot", ""),
        json.dumps(cm, ensure_ascii=False) if cm else "",
    ))
    c.commit(); rid = c.execute("SELECT last_insert_rowid()").fetchone()[0]; c.close()
    return {"ok": True, "id": rid}


@router.get("/api/annotate-pk/history")
async def annotate_pk_history(limit: int = 20):
    c = _db()
    rows = c.execute("SELECT * FROM annotate_pk_records ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    c.close()
    return {"ok": True, "history": [dict(r) for r in rows]}


@router.post("/api/annotate-pk/train")
async def annotate_pk_train(body: dict = Body(...)):
    """从PK台直接发起训练，实现训练→标注闭环。"""
    try:
        from jobs import submit_job
    except Exception:
        return {"ok": False, "error": "训练模块不可用"}
    dataset = body.get("dataset", "")
    model = body.get("model", "yolo26n-obb.pt")
    epochs = int(body.get("epochs", 50))
    batch = int(body.get("batch", 8))
    imgsz = int(body.get("imgsz", 640))
    workers = int(body.get("workers", 8))
    model_name = body.get("model_name", f"{dataset}-finetune")
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    data_yaml = os.path.join(_ws, "datasets", dataset, "data.yaml")
    if not os.path.exists(data_yaml):
        return {"ok": False, "error": f"数据集 {dataset} 的 data.yaml 不存在"}
    try:
        result = submit_job(model, data_yaml, epochs, batch, imgsz, model_name, workers=workers)
        return {"ok": True, "job_id": result.get("job_id"), "pid": result.get("pid")}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@router.post("/api/annotate-pk/batch-eval")
async def annotate_pk_batch_eval(body: dict = Body(...)):
    """批量评估：对整个val集批量跑AI标注，输出整体指标。"""
    dataset = body.get("dataset", "drone-obb-local")
    model_name = body.get("model_name", "mock")
    conf_threshold = float(body.get("conf_threshold", 0.25))
    max_count = int(body.get("max_count", 50))

    imgs = _collect_images(dataset)
    val_imgs = [x for x in imgs if "val" in x["id"]][:max_count]
    if not val_imgs:
        val_imgs = imgs[:max_count]

    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    model_path = None
    if model_name != "mock":
        for cand in [os.path.join(_ws, model_name), os.path.join(_MODELS_DIR, model_name)]:
            if os.path.exists(cand):
                model_path = cand
                break

    results = []
    total_time = 0
    total_dets = 0
    for img_info in val_imgs:
        try:
            with open(img_info["path"], "rb") as f:
                b64 = base64.b64encode(f.read()).decode()
            image_b64 = f"data:image/jpeg;base64,{b64}"
            if model_name == "mock" or not model_path:
                det_result = _mock_detect(image_b64)
            else:
                det_result = _obb_infer(image_b64, model_path, conf_threshold)
            dets = det_result["detections"]
            infer_ms = det_result["inference_time_ms"]
            results.append({
                "image_id": img_info["id"], "name": img_info["name"],
                "count": len(dets), "time_ms": infer_ms,
                "labels": [d["label"] for d in dets],
            })
            total_time += infer_ms
            total_dets += len(dets)
        except Exception as e:
            results.append({"image_id": img_info["id"], "name": img_info["name"], "count": 0, "time_ms": 0, "error": str(e)})

    label_dist = {}
    for r in results:
        for l in r.get("labels", []):
            label_dist[l] = label_dist.get(l, 0) + 1

    return {
        "ok": True,
        "total_images": len(val_imgs),
        "total_detections": total_dets,
        "avg_time_ms": round(total_time / len(val_imgs), 1) if val_imgs else 0,
        "avg_dets_per_img": round(total_dets / len(val_imgs), 1) if val_imgs else 0,
        "label_distribution": label_dist,
        "results": results,
    }
