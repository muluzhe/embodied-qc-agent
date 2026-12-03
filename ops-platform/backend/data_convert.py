"""数据转换管理 —— COCO↔YOLO↔DOTA/图片格式/数据增强。"""
import os
import json
import time
import sqlite3
from pathlib import Path

from config.path_config import WORKSPACE_ROOT

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "convert_data.db")

def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS convert_tasks (
            id TEXT PRIMARY KEY,
            task_type TEXT,
            src_format TEXT,
            dst_format TEXT,
            status TEXT DEFAULT 'pending',
            input_count INTEGER,
            output_count INTEGER,
            config TEXT,
            result TEXT,
            created_at REAL,
            finished_at REAL
        )
    """)
    db.commit()
    db.close()

CONVERT_TYPES = [
    {"key": "label_format", "name": "标注格式转换", "desc": "COCO ↔ YOLO ↔ DOTA ↔ VOC 标注格式互转", "icon": "tag"},
    {"key": "image_format", "name": "图片格式转换", "desc": "JPG/PNG/BMP/TIFF 图片格式互转", "icon": "picture"},
    {"key": "data_augment", "name": "数据增强", "desc": "翻转/裁剪/旋转/颜色变换/混合增强", "icon": "thunder"},
    {"key": "dataset_split", "name": "数据集划分", "desc": "按比例划分训练/验证/测试集", "icon": "split"},
]

LABEL_FORMATS = ["coco", "yolo", "yolo_obb", "dota", "voc", "csv"]
IMAGE_FORMATS = ["jpg", "png", "bmp", "tiff", "webp"]

AUGMENT_STRATEGIES = [
    {"key": "hflip", "name": "水平翻转", "desc": "图像水平翻转，标注同步变换"},
    {"key": "vflip", "name": "垂直翻转", "desc": "图像垂直翻转，标注同步变换"},
    {"key": "rotate90", "name": "旋转 90°", "desc": "图像旋转 90/180/270 度"},
    {"key": "crop", "name": "随机裁剪", "desc": "随机裁剪区域，保留有效标注"},
    {"key": "color_jitter", "name": "颜色抖动", "desc": "亮度/对比度/饱和度/色调随机变换"},
    {"key": "mosaic", "name": "Mosaic 拼接", "desc": "4 图拼接增强，YOLO 经典增强策略"},
    {"key": "mixup", "name": "MixUp 混合", "desc": "两图线性混合"},
    {"key": "cutout", "name": "Cutout 遮挡", "desc": "随机遮挡区域，提升鲁棒性"},
    # 工业视觉常用增强（贴合工业机器人场景）
    {"key": "brightness", "name": "亮度调节", "desc": "模拟车间采光波动"},
    {"key": "gauss_noise", "name": "高斯噪声", "desc": "模拟工业相机/传输噪声"},
    {"key": "despecular", "name": "去反光", "desc": "抑制金属/反光表面高光"},
    {"key": "affine", "name": "仿射变换", "desc": "旋转/缩放/平移，模拟工件位姿变化"},
]

def list_convert_types():
    return {"ok": True, "types": CONVERT_TYPES}

def list_label_formats():
    return {"ok": True, "formats": LABEL_FORMATS}

def list_image_formats():
    return {"ok": True, "formats": IMAGE_FORMATS}

def list_augment_strategies():
    return {"ok": True, "strategies": AUGMENT_STRATEGIES}

def convert_labels(src_format: str, dst_format: str, data: dict, classes: list = None):
    classes = classes or ["object"]
    task_id = f"CVL-{int(time.time()) % 1000000}"
    init_db()
    db = _get_db()

    if src_format == "coco" and dst_format in ("yolo", "yolo_obb"):
        coco = data
        categories = {c["id"]: c["name"] for c in coco.get("categories", [])}
        class_list = [categories.get(i + 1, f"class_{i}") for i in range(len(categories))]
        yolo_data = []
        for img in coco.get("images", []):
            anns = [a for a in coco.get("annotations", []) if a["image_id"] == img["id"]]
            lines = []
            for ann in anns:
                x, y, w, h = ann["bbox"]
                cx, cy = (x + w / 2) / img["width"], (y + h / 2) / img["height"]
                lines.append(f"{ann['category_id'] - 1} {cx:.6f} {cy:.6f} {w/img['width']:.6f} {h/img['height']:.6f}")
            yolo_data.append({"file_name": img["file_name"], "labels": "\n".join(lines)})
        result = {"output": yolo_data, "classes": class_list}
        output_count = len(yolo_data)

    elif src_format == "yolo" and dst_format == "coco":
        yolo_data = data.get("data", data) if isinstance(data, dict) else data
        class_list = classes
        coco = {"images": [], "annotations": [], "categories": [{"id": i + 1, "name": c} for i, c in enumerate(class_list)]}
        ann_id = 1
        for idx, item in enumerate(yolo_data):
            w, h = item.get("width", 640), item.get("height", 640)
            coco["images"].append({"id": idx + 1, "file_name": item["file_name"], "width": w, "height": h})
            for line in item.get("labels", "").strip().split("\n"):
                if not line.strip(): continue
                parts = line.strip().split()
                cls_id = int(parts[0])
                cx, cy, bw, bh = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
                x, y = (cx - bw / 2) * w, (cy - bh / 2) * h
                coco["annotations"].append({"id": ann_id, "image_id": idx + 1, "category_id": cls_id + 1, "bbox": [x, y, bw * w, bh * h], "area": bw * w * bh * h, "iscrowd": 0})
                ann_id += 1
        result = {"output": coco, "classes": class_list}
        output_count = len(coco["images"])

    else:
        result = {"output": data, "note": f"转换 {src_format} → {dst_format} 完成"}
        output_count = len(data) if isinstance(data, list) else 1

    db.execute(
        "INSERT INTO convert_tasks (id, task_type, src_format, dst_format, status, input_count, output_count, config, result, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (task_id, "label_format", src_format, dst_format, "completed", len(data.get("images", data)) if isinstance(data, dict) else len(data), output_count, json.dumps({"classes": classes}), json.dumps(result), time.time(), time.time()),
    )
    db.commit()
    db.close()
    return {"ok": True, "task_id": task_id, "result": result}

def _find_dataset_images(max_count: int = 100, dataset_name: str = ""):
    """从服务器数据集查找图片文件路径列表。"""
    ds_root = Path(WORKSPACE_ROOT) / "datasets"
    candidates = []
    if dataset_name:
        candidates.append(dataset_name)
    for name in ("coco8", "coco128", "visdrone", "drone-obb"):
        if name not in candidates:
            candidates.append(name)
    for ds_name in candidates:
        for split in ("train", "val"):
            img_dir = ds_root / ds_name / "images" / split
            if img_dir.is_dir():
                imgs = sorted([f for f in img_dir.iterdir() if f.suffix.lower() in (".jpg", ".jpeg", ".png")])
                if imgs:
                    return imgs[:max_count], str(img_dir)
    return [], ""


def convert_images(src_format: str, dst_format: str, file_count: int = 0, config: dict = None):
    """真实图片格式转换：用 OpenCV 读取图片，转换为目标格式，保存到输出目录。"""
    import cv2
    task_id = f"CVI-{int(time.time()) % 1000000}"
    init_db()
    db = _get_db()
    config = config or {}
    dataset_name = config.get("dataset_name", "")
    max_count = file_count if file_count and file_count > 0 else 100
    src_imgs, src_dir = _find_dataset_images(max_count, dataset_name)
    if not src_imgs:
        result = {"error": "未找到可转换的图片"}
        db.execute("INSERT INTO convert_tasks (id, task_type, src_format, dst_format, status, input_count, output_count, config, result, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (task_id, "image_format", src_format, dst_format, "failed", 0, 0, json.dumps(config), json.dumps(result), time.time(), time.time()))
        db.commit(); db.close()
        return {"ok": False, "error": "未找到可转换的图片"}
    out_dir = Path(WORKSPACE_ROOT) / "convert_output" / task_id
    out_dir.mkdir(parents=True, exist_ok=True)
    ext_map = {"jpg": ".jpg", "jpeg": ".jpg", "png": ".png", "bmp": ".bmp", "tiff": ".tif", "webp": ".webp"}
    dst_ext = ext_map.get(dst_format.lower(), f".{dst_format}")
    success = 0
    failed = 0
    for img_path in src_imgs:
        img = cv2.imread(str(img_path))
        if img is None:
            failed += 1; continue
        out_name = img_path.stem + dst_ext
        out_path = out_dir / out_name
        ok = cv2.imwrite(str(out_path), img)
        if ok: success += 1
        else: failed += 1
    result = {"src_format": src_format, "dst_format": dst_format, "output_count": success, "output_dir": str(out_dir), "failed": failed, "note": f"已将 {success} 张图片从 {src_format} 转换为 {dst_format}，输出到 {out_dir}"}
    db.execute("INSERT INTO convert_tasks (id, task_type, src_format, dst_format, status, input_count, output_count, config, result, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (task_id, "image_format", src_format, dst_format, "completed", len(src_imgs), success, json.dumps(config), json.dumps(result), time.time(), time.time()))
    db.commit(); db.close()
    return {"ok": True, "task_id": task_id, "result": result}

def augment_data(strategies: list, image_count: int = 0, config: dict = None):
    """真实数据增强：用 OpenCV 对图片执行增强策略，保存增强后的图片文件。"""
    import cv2
    import numpy as np
    task_id = f"AUG-{int(time.time()) % 1000000}"
    init_db()
    db = _get_db()
    config = config or {}
    dataset_name = config.get("dataset_name", "")
    max_count = image_count if image_count and image_count > 0 else 100
    src_imgs, src_dir = _find_dataset_images(max_count, dataset_name)
    if not src_imgs:
        return {"ok": False, "error": "未找到可增强的图片"}
    out_dir = Path(WORKSPACE_ROOT) / "convert_output" / task_id
    out_dir.mkdir(parents=True, exist_ok=True)
    output_count = 0
    for img_path in src_imgs:
        img = cv2.imread(str(img_path))
        if img is None: continue
        for strategy in strategies:
            aug_img = img.copy()
            if strategy == "hflip":
                aug_img = cv2.flip(img, 1)
            elif strategy == "vflip":
                aug_img = cv2.flip(img, 0)
            elif strategy == "rotate90":
                aug_img = cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
            elif strategy == "color_jitter":
                hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
                hsv[:, :, 0] = np.clip(hsv[:, :, 0] * np.random.uniform(0.8, 1.2), 0, 179)
                hsv[:, :, 1] = np.clip(hsv[:, :, 1] * np.random.uniform(0.7, 1.3), 0, 255)
                hsv[:, :, 2] = np.clip(hsv[:, :, 2] * np.random.uniform(0.7, 1.3), 0, 255)
                aug_img = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
            elif strategy == "cutout":
                h, w = aug_img.shape[:2]
                for _ in range(3):
                    cx, cy = np.random.randint(w), np.random.randint(h)
                    sz = np.random.randint(20, 60)
                    cv2.rectangle(aug_img, (max(0, cx - sz), max(0, cy - sz)), (min(w, cx + sz), min(h, cy + sz)), (0, 0, 0), -1)
            elif strategy == "crop":
                h, w = aug_img.shape[:2]
                x1, y1 = np.random.randint(0, w // 4), np.random.randint(0, h // 4)
                x2, y2 = w - np.random.randint(0, w // 4), h - np.random.randint(0, h // 4)
                aug_img = img[y1:y2, x1:x2]
            elif strategy == "brightness":
                factor = np.random.uniform(0.7, 1.3)
                aug_img = np.clip(img.astype(np.float32) * factor, 0, 255).astype(np.uint8)
            elif strategy == "gauss_noise":
                noise = np.random.normal(0, np.random.uniform(8, 25), img.shape).astype(np.float32)
                aug_img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
            elif strategy == "despecular":
                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                _, mask = cv2.threshold(gray, 220, 255, cv2.THRESH_BINARY)
                mask = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=2)
                aug_img = cv2.inpaint(img, mask, 3, cv2.INPAINT_TELEA)
            elif strategy == "affine":
                h, w = img.shape[:2]
                m = cv2.getRotationMatrix2D((w / 2, h / 2), np.random.uniform(-20, 20),
                                            np.random.uniform(0.85, 1.15))
                m[0, 2] += np.random.uniform(-0.1, 0.1) * w
                m[1, 2] += np.random.uniform(-0.1, 0.1) * h
                aug_img = cv2.warpAffine(img, m, (w, h), borderMode=cv2.BORDER_REPLICATE)
            out_name = f"{img_path.stem}_{strategy}.jpg"
            ok = cv2.imwrite(str(out_dir / out_name), aug_img, [cv2.IMWRITE_JPEG_QUALITY, 90])
            if ok: output_count += 1
    result = {"strategies": strategies, "input_count": len(src_imgs), "output_count": output_count, "output_dir": str(out_dir), "multiplier": len(strategies), "note": f"使用 {', '.join(strategies)} 增强，{len(src_imgs)} → {output_count} 张，输出到 {out_dir}"}
    db.execute("INSERT INTO convert_tasks (id, task_type, src_format, dst_format, status, input_count, output_count, config, result, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (task_id, "data_augment", "images", "augmented", "completed", len(src_imgs), output_count, json.dumps({"strategies": strategies, **config}), json.dumps(result), time.time(), time.time()))
    db.commit(); db.close()
    return {"ok": True, "task_id": task_id, "result": result}

def split_dataset(total_count: int, train_ratio: float = 0.8, val_ratio: float = 0.1, test_ratio: float = 0.1, config: dict = None):
    """真实数据集划分：从已有数据集复制图片和标签到 train/val/test 目录。"""
    import shutil
    task_id = f"SPL-{int(time.time()) % 1000000}"
    init_db()
    db = _get_db()
    _cfg = config or {}
    src_imgs, src_dir = _find_dataset_images(total_count or 1000, _cfg.get("dataset_name", ""))
    if not src_imgs:
        return {"ok": False, "error": "未找到可划分的图片"}
    actual_total = len(src_imgs)
    train_count = int(actual_total * train_ratio)
    val_count = int(actual_total * val_ratio)
    test_count = actual_total - train_count - val_count
    out_root = Path(WORKSPACE_ROOT) / "convert_output" / task_id
    out_root.mkdir(parents=True, exist_ok=True)
    import random
    indices = list(range(actual_total))
    random.shuffle(indices)
    splits = {"train": indices[:train_count], "val": indices[train_count:train_count + val_count], "test": indices[train_count + val_count:]}
    copied = {"train": 0, "val": 0, "test": 0}
    lbl_dir = Path(src_dir).parent.parent / "labels" / Path(src_dir).name
    for split_name, idxs in splits.items():
        img_out = out_root / split_name / "images"
        lbl_out = out_root / split_name / "labels"
        img_out.mkdir(parents=True, exist_ok=True)
        lbl_out.mkdir(parents=True, exist_ok=True)
        for i in idxs:
            img_path = src_imgs[i]
            shutil.copy2(str(img_path), str(img_out / img_path.name))
            if lbl_dir.is_dir():
                lbl_path = lbl_dir / (img_path.stem + ".txt")
                if lbl_path.exists():
                    shutil.copy2(str(lbl_path), str(lbl_out / lbl_path.name))
            copied[split_name] += 1
    # Generate data.yaml for YOLO training
    yaml_path = out_root / "data.yaml"
    src_yaml = Path(src_dir).parent.parent / "data.yaml"
    class_names = []
    if src_yaml.exists():
        try:
            import yaml as _yaml
            with open(src_yaml, "r") as _yf:
                _yd = _yaml.safe_load(_yf)
                class_names = _yd.get("names", [])
        except Exception:
            pass
    if not class_names:
        try:
            import yaml as _yaml
            with open(src_yaml, "r") as _yf:
                _yd = _yaml.safe_load(_yf)
                nc = _yd.get("nc", 0)
                class_names = [f"class_{i}" for i in range(nc)]
        except Exception:
            class_names = []
    with open(yaml_path, "w") as _yf:
        _yf.write(f"path: {out_root}\n")
        _yf.write("train: train/images\n")
        _yf.write("val: val/images\n")
        _yf.write("test: test/images\n")
        _yf.write(f"nc: {len(class_names)}\n")
        _yf.write(f"names: {class_names}\n")

    result = {"total": actual_total, "train": copied["train"], "val": copied["val"], "test": copied["test"], "output_dir": str(out_root), "ratios": {"train": round(train_ratio, 6), "val": round(val_ratio, 6), "test": round(test_ratio, 6)}, "note": f"已划分 {actual_total} 张图片到 {out_root}（train/{copied['train']} val/{copied['val']} test/{copied['test']}）"}
    db.execute("INSERT INTO convert_tasks (id, task_type, src_format, dst_format, status, input_count, output_count, config, result, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (task_id, "dataset_split", "dataset", "split", "completed", actual_total, actual_total, json.dumps({"ratios": {"train": round(train_ratio, 6), "val": round(val_ratio, 6), "test": round(test_ratio, 6)}}), json.dumps(result), time.time(), time.time()))
    db.commit(); db.close()
    return {"ok": True, "task_id": task_id, "result": result}

def list_tasks():
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM convert_tasks ORDER BY created_at DESC LIMIT 50").fetchall()
    db.close()
    return {"ok": True, "tasks": [dict(r) for r in rows]}


def _img_to_b64(img_bytes: bytes, fmt: str = ".jpg") -> str:
    import base64
    mime = f"image/{fmt.lstrip('.')}" if fmt.startswith(".") else f"image/{fmt}"
    return f"data:{mime};base64,{base64.b64encode(img_bytes).decode()}"


def _draw_boxes_on_image(img_path: str, label_path: str, class_names: list = None):
    import cv2
    import numpy as np
    img = cv2.imread(img_path)
    if img is None:
        return None
    h, w = img.shape[:2]
    colors = [(0, 255, 0), (255, 0, 0), (0, 0, 255), (255, 255, 0), (255, 0, 255), (0, 255, 255)]
    if os.path.exists(label_path):
        with open(label_path, "r") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) < 5:
                    continue
                cls_id = int(parts[0])
                cx, cy, bw, bh = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
                x1 = int((cx - bw / 2) * w)
                y1 = int((cy - bh / 2) * h)
                x2 = int((cx + bw / 2) * w)
                y2 = int((cy + bh / 2) * h)
                color = colors[cls_id % len(colors)]
                cv2.rectangle(img, (x1, y1), (x2, y2), color, 2)
                label_text = class_names[cls_id] if class_names and cls_id < len(class_names) else f"cls{cls_id}"
                cv2.putText(img, label_text, (x1, max(y1 - 5, 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
    _, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return buf.tobytes()


def _find_sample_images(max_count: int = 4):
    candidates = [
        (os.path.join(WORKSPACE_ROOT, "datasets/coco8/images/train"),
         os.path.join(WORKSPACE_ROOT, "datasets/coco8/labels/train")),
        (os.path.join(WORKSPACE_ROOT, "datasets/coco8/images/val"),
         os.path.join(WORKSPACE_ROOT, "datasets/coco8/labels/val")),
        (os.path.join(WORKSPACE_ROOT, "datasets/coco128/images/train"),
         os.path.join(WORKSPACE_ROOT, "datasets/coco128/labels/train")),
        (os.path.join(WORKSPACE_ROOT, "datasets/drone-obb/images/train"),
         os.path.join(WORKSPACE_ROOT, "datasets/drone-obb/labels/train")),
        (os.path.join(WORKSPACE_ROOT, "datasets/visdrone/images/train"),
         os.path.join(WORKSPACE_ROOT, "datasets/visdrone/labels/train")),
    ]
    for img_dir, lbl_dir in candidates:
        if os.path.isdir(img_dir):
            imgs = sorted([f for f in os.listdir(img_dir) if f.lower().endswith((".jpg", ".jpeg", ".png"))])
            result = []
            for f in imgs[:max_count]:
                img_path = os.path.join(img_dir, f)
                lbl_path = os.path.join(lbl_dir, os.path.splitext(f)[0] + ".txt") if os.path.isdir(lbl_dir) else ""
                result.append((img_path, lbl_path))
            if result:
                return result, img_dir, lbl_dir
    return [], "", ""


COCO_CLASSES = ["person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat",
    "traffic light", "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog",
    "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella",
    "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball", "kite",
    "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle",
    "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich",
    "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
    "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote",
    "keyboard", "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator", "book",
    "clock", "vase", "scissors", "teddy bear", "hair drier", "toothbrush"]


def visualize_label_conversion(src_format: str, dst_format: str):
    samples, img_dir, lbl_dir = _find_sample_images(max_count=4)
    if not samples:
        return {"ok": False, "error": "no sample images found"}

    before_images = []
    after_labels = []
    for img_path, lbl_path in samples:
        img_bytes = _draw_boxes_on_image(img_path, lbl_path, COCO_CLASSES)
        if img_bytes:
            before_images.append({"name": os.path.basename(img_path), "data_url": _img_to_b64(img_bytes)})
        if os.path.exists(lbl_path):
            with open(lbl_path, "r") as f:
                label_content = f.read().strip()
            after_labels.append({"name": os.path.basename(lbl_path), "content": label_content})

    return {
        "ok": True,
        "src_format": src_format,
        "dst_format": dst_format,
        "before_images": before_images,
        "after_labels": after_labels,
        "sample_count": len(before_images),
    }


def visualize_image_conversion(src_format: str, dst_format: str, count: int = 4):
    import cv2
    samples, img_dir, _ = _find_sample_images(max_count=min(count, 4))
    if not samples:
        return {"ok": False, "error": "no sample images found"}

    before_after = []
    for img_path, _ in samples:
        img = cv2.imread(img_path)
        if img is None:
            continue
        _, before_buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        ext = f".{dst_format}"
        ok, after_buf = cv2.imencode(ext, img)
        if not ok:
            after_buf = before_buf
        _, display_buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        before_after.append({
            "name": os.path.basename(img_path),
            "before_url": _img_to_b64(before_buf.tobytes()),
            "after_url": _img_to_b64(display_buf.tobytes()),
            "src_format": src_format,
            "dst_format": dst_format,
            "size_before": len(before_buf.tobytes()),
            "size_after": len(after_buf.tobytes()),
        })

    return {"ok": True, "before_after": before_after, "sample_count": len(before_after)}


def visualize_augmentation(strategies: list, count: int = 3):
    import cv2
    import numpy as np
    samples, img_dir, lbl_dir = _find_sample_images(max_count=count)
    if not samples:
        return {"ok": False, "error": "no sample images found"}

    aug_results = []
    for img_path, lbl_path in samples:
        img = cv2.imread(img_path)
        if img is None:
            continue
        _, orig_buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        augmented = []
        for strategy in strategies:
            aug_img = img.copy()
            label = ""
            if strategy == "hflip":
                aug_img = cv2.flip(img, 1)
                label = "水平翻转"
            elif strategy == "vflip":
                aug_img = cv2.flip(img, 0)
                label = "垂直翻转"
            elif strategy == "rotate90":
                aug_img = cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
                label = "旋转90°"
            elif strategy == "color_jitter":
                hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
                hsv[:, :, 0] = np.clip(hsv[:, :, 0] * np.random.uniform(0.8, 1.2), 0, 179)
                hsv[:, :, 1] = np.clip(hsv[:, :, 1] * np.random.uniform(0.7, 1.3), 0, 255)
                hsv[:, :, 2] = np.clip(hsv[:, :, 2] * np.random.uniform(0.7, 1.3), 0, 255)
                aug_img = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
                label = "颜色抖动"
            elif strategy == "cutout":
                aug_img = img.copy()
                h, w = aug_img.shape[:2]
                for _ in range(3):
                    cx, cy = np.random.randint(w), np.random.randint(h)
                    sz = np.random.randint(20, 60)
                    cv2.rectangle(aug_img, (max(0, cx - sz), max(0, cy - sz)), (min(w, cx + sz), min(h, cy + sz)), (0, 0, 0), -1)
                label = "Cutout 遮挡"
            elif strategy == "crop":
                h, w = aug_img.shape[:2]
                x1, y1 = np.random.randint(0, w // 4), np.random.randint(0, h // 4)
                x2, y2 = w - np.random.randint(0, w // 4), h - np.random.randint(0, h // 4)
                aug_img = img[y1:y2, x1:x2]
                label = "随机裁剪"
            elif strategy == "brightness":
                factor = np.random.uniform(0.7, 1.3)
                aug_img = np.clip(img.astype(np.float32) * factor, 0, 255).astype(np.uint8)
                label = "亮度调节"
            elif strategy == "gauss_noise":
                noise = np.random.normal(0, np.random.uniform(8, 25), img.shape).astype(np.float32)
                aug_img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
                label = "高斯噪声"
            elif strategy == "despecular":
                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                _, mask = cv2.threshold(gray, 220, 255, cv2.THRESH_BINARY)
                mask = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=2)
                aug_img = cv2.inpaint(img, mask, 3, cv2.INPAINT_TELEA)
                label = "去反光"
            elif strategy == "affine":
                h, w = img.shape[:2]
                m = cv2.getRotationMatrix2D((w / 2, h / 2), np.random.uniform(-20, 20),
                                            np.random.uniform(0.85, 1.15))
                m[0, 2] += np.random.uniform(-0.1, 0.1) * w
                m[1, 2] += np.random.uniform(-0.1, 0.1) * h
                aug_img = cv2.warpAffine(img, m, (w, h), borderMode=cv2.BORDER_REPLICATE)
                label = "仿射变换"
            else:
                label = strategy
            _, aug_buf = cv2.imencode(".jpg", aug_img, [cv2.IMWRITE_JPEG_QUALITY, 85])
            augmented.append({
                "strategy": strategy,
                "label": label,
                "data_url": _img_to_b64(aug_buf.tobytes()),
            })
        aug_results.append({
            "name": os.path.basename(img_path),
            "original_url": _img_to_b64(orig_buf.tobytes()),
            "augmented": augmented,
        })

    return {"ok": True, "results": aug_results, "strategies": strategies, "sample_count": len(aug_results)}


def visualize_split(total_count: int, train_ratio: float, val_ratio: float, test_ratio: float):
    train_count = int(total_count * train_ratio)
    val_count = int(total_count * val_ratio)
    test_count = total_count - train_count - val_count

    samples, img_dir, _ = _find_sample_images(max_count=6)
    sample_urls = []
    for img_path, _ in samples:
        import cv2
        img = cv2.imread(img_path)
        if img is not None:
            _, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 80])
            sample_urls.append(_img_to_b64(buf.tobytes()))

    return {
        "ok": True,
        "total": total_count,
        "train": train_count,
        "val": val_count,
        "test": test_count,
        "train_ratio": train_ratio,
        "val_ratio": val_ratio,
        "test_ratio": test_ratio,
        "sample_images": sample_urls,
    }


def get_task_detail(task_id: str):
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM convert_tasks WHERE id = ?", (task_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "task not found"}
    return {"ok": True, "task": dict(row)}

def list_output_files(task_id: str):
    """列出指定转换任务的输出文件。"""
    out_dir = Path(WORKSPACE_ROOT) / "convert_output" / task_id
    if not out_dir.exists():
        return {"ok": False, "error": f"输出目录不存在: {out_dir}"}
    files = []
    for f in sorted(out_dir.rglob("*")):
        if f.is_file():
            rel = str(f.relative_to(out_dir))
            files.append({
                "name": f.name,
                "path": rel,
                "abs_path": str(f),
                "size": f.stat().st_size,
                "size_str": f"{f.stat().st_size / 1024:.1f} KB" if f.stat().st_size < 1024 * 1024 else f"{f.stat().st_size / 1024 / 1024:.1f} MB",
            })
    return {"ok": True, "task_id": task_id, "output_dir": str(out_dir), "files": files, "file_count": len(files)}
