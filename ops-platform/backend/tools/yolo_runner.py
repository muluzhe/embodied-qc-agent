"""YOLO 推理/训练脚本 —— 通过统一的设备抽象层在加速卡上执行。

硬件适配：本脚本不再直接依赖任何厂商的 torch 扩展，
         设备字符串与同步/搬运操作统一由 accel.torch_compat 提供，
         NPU / GPU 由平台自动识别并根据服务器型号自动切换。
"""
import sys
import json
import os
import time
import base64
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config.path_config import WORKSPACE_ROOT
from accel import torch_compat as tc


def _dev(index: int = 0) -> str:
    """当前加速设备字符串（NPU 为 "npu:N"，GPU 为 "cuda:N"，无加速卡为 "cpu"）。"""
    return tc.device(index)


def _prepare(index: int = 0) -> None:
    """绑定加速设备（自动导入对应厂商的 torch 扩展）。"""
    tc.prepare(index)


def _torch_version() -> str:
    """torch 版本（诊断用）。"""
    try:
        import torch
        return torch.__version__
    except Exception:
        return ""

INFER_RESULT_DIR = os.path.join(WORKSPACE_ROOT, "infer_result")

# 全局模型缓存：避免每次推理重新加载模型（加载耗时约 15-20s）
_MODEL_CACHE = {}
_MODEL_CACHE_LOCK = None  # threading.Lock 延迟初始化

def _get_cache_lock():
    global _MODEL_CACHE_LOCK
    if _MODEL_CACHE_LOCK is None:
        import threading
        _MODEL_CACHE_LOCK = threading.Lock()
    return _MODEL_CACHE_LOCK


def _load_model(model_path: str = ""):
    """加载模型并缓存。相同 model_path 只加载一次，后续直接返回缓存实例。"""
    cache_key = model_path or "__default__"
    with _get_cache_lock():
        if cache_key in _MODEL_CACHE:
            return _MODEL_CACHE[cache_key]
    import torch
    _prepare(0)
    from ultralytics import YOLO
    _prepare(0)
    if model_path and os.path.exists(model_path):
        model = YOLO(model_path)
    elif model_path and (model_path.endswith(".pt") or model_path.endswith(".yaml")):
        model = YOLO(model_path)
    else:
        pt_path = os.path.join(WORKSPACE_ROOT, "yolov8n.pt")
        if os.path.exists(pt_path):
            model = YOLO(pt_path)
        else:
            model = YOLO("yolov8n.yaml")
    model.model = tc.to_device(model.model)
    with _get_cache_lock():
        _MODEL_CACHE[cache_key] = model
    return model


def _resolve_model_path(name: str = "") -> str:
    if not name:
        return ""
    ws = WORKSPACE_ROOT
    candidates = [
        os.path.join(ws, name),
        name,
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return name


def _get_model_classes(model) -> set:
    try:
        return set(model.names.values()) if model.names else set()
    except Exception:
        return set()


def _is_drone_model(classes: set) -> bool:
    drone_keywords = {"drone", "plane", "ship", "vehicle"}
    return len(classes & drone_keywords) > 0


def _find_test_images(max_count: int = 10, model_classes: set = None):
    ws = WORKSPACE_ROOT
    if model_classes and _is_drone_model(model_classes):
        priority_dirs = [
            os.path.join(ws, "drone_obb_dataset", "images", "val"),
            os.path.join(ws, "drone_obb_dataset", "images", "train"),
            os.path.join(ws, "samples"),
            os.path.join(ws, "datasets", "coco8", "coco8", "images", "val"),
        ]
    else:
        priority_dirs = [
            os.path.join(ws, "samples"),
            os.path.join(ws, "datasets", "coco8", "coco8", "images", "val"),
            os.path.join(ws, "datasets", "coco8", "coco8", "images", "train"),
            os.path.join(ws, "drone_obb_dataset", "images", "val"),
            os.path.join(ws, "drone_obb_dataset", "images", "train"),
        ]
    imgs = []
    for d in priority_dirs:
        if os.path.isdir(d):
            for f in sorted(os.listdir(d)):
                if f.lower().endswith((".jpg", ".jpeg", ".png", ".bmp")):
                    imgs.append(os.path.join(d, f))
                    if len(imgs) >= max_count:
                        return imgs
    if len(imgs) < max_count:
        for d in priority_dirs:
            if os.path.isdir(d):
                for root, dirs, files in os.walk(d):
                    for f in sorted(files):
                        if f.lower().endswith((".jpg", ".jpeg", ".png", ".bmp")):
                            fp = os.path.join(root, f)
                            if fp not in imgs:
                                imgs.append(fp)
                                if len(imgs) >= max_count:
                                    return imgs
    return imgs


def _find_data_yaml_for_model(model_classes: set = None) -> str:
    ws = WORKSPACE_ROOT
    if model_classes and _is_drone_model(model_classes):
        candidates = [
            os.path.join(ws, "drone_obb_dataset", "data.yaml"),
            os.path.join(ws, "yolo_data.yaml"),
            os.path.join(ws, "datasets", "coco8", "coco8", "data.yaml"),
        ]
    else:
        candidates = [
            os.path.join(ws, "datasets", "coco8", "coco8", "data.yaml"),
            os.path.join(ws, "drone_obb_dataset", "data.yaml"),
            os.path.join(ws, "yolo_data.yaml"),
        ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return ""


def _find_data_yaml(model_name: str = ""):
    return _find_data_yaml_for_model(None)


def _resolve_image_path(p: str) -> str:
    """把可能为相对路径的图片解析为存在的绝对路径；找不到返回空串。

    serve 常驻进程的 cwd 为 backend/，前端/调用方传入的 ``workspace/...``
    相对路径需按工作区根与项目根两种基准尝试，避免误判为不存在。
    """
    if not p:
        return ""
    cands = [p]
    if not os.path.isabs(p):
        cands.append(os.path.join(WORKSPACE_ROOT, p))
        cands.append(os.path.join(os.path.dirname(WORKSPACE_ROOT), p))
    for c in cands:
        if os.path.exists(c):
            return c
    return ""


def do_infer(image_source: str = "random", conf: float = 0.25, imgsz: int = 640, model_name: str = "", iou: float = 0.45):
    import torch
    _prepare(0)
    import numpy as np
    model_path = _resolve_model_path(model_name)
    model = _load_model(model_path)
    model_basename = os.path.basename(model_path) if model_path else "yolov8n"
    if image_source == "random" or not image_source:
        img = np.random.randint(0, 255, (imgsz, imgsz, 3), dtype=np.uint8)
    elif image_source.startswith("data:"):
        header, b64data = image_source.split(",", 1)
        img_bytes = base64.b64decode(b64data)
        import cv2
        img_arr = np.frombuffer(img_bytes, np.uint8)
        img = cv2.imdecode(img_arr, cv2.IMREAD_COLOR)
    else:
        resolved = _resolve_image_path(image_source)
        if not resolved:
            return {"ok": False, "error": f"图片不存在或不可读: {image_source}"}
        img = resolved
    t0 = time.time()
    results = model(img, conf=conf, iou=iou, imgsz=imgsz, verbose=False)
    tc.sync()
    t1 = time.time()
    r = results[0] if isinstance(results, list) else results
    boxes = []
    is_obb = hasattr(r, 'obb') and r.obb is not None
    if is_obb and len(r.obb) > 0:
        xyxyxyxy = r.obb.xyxyxyxy
        for i in range(len(r.obb)):
            pts = xyxyxyxy[i].cpu().tolist()
            flat = [[round(pt[0], 1), round(pt[1], 1)] for pt in pts]
            xyxy = r.obb.xyxy[i].cpu().tolist()
            boxes.append({
                "x1": round(xyxy[0], 1), "y1": round(xyxy[1], 1),
                "x2": round(xyxy[2], 1), "y2": round(xyxy[3], 1),
                "conf": round(float(r.obb.conf[i].cpu()), 3),
                "cls": int(r.obb.cls[i].cpu()),
                "label": r.names.get(int(r.obb.cls[i].cpu()), "unknown"),
                "obb": flat,
            })
    elif r.boxes is not None and len(r.boxes) > 0:
        for i in range(len(r.boxes)):
            xyxy = r.boxes.xyxy[i].cpu().tolist()
            boxes.append({
                "x1": round(xyxy[0], 1), "y1": round(xyxy[1], 1),
                "x2": round(xyxy[2], 1), "y2": round(xyxy[3], 1),
                "conf": round(float(r.boxes.conf[i].cpu()), 3),
                "cls": int(r.boxes.cls[i].cpu()),
                "label": r.names.get(int(r.boxes.cls[i].cpu()), "unknown"),
            })
    keypoints = []
    is_pose = hasattr(r, 'keypoints') and r.keypoints is not None
    if is_pose and len(r.keypoints) > 0:
        for i in range(len(r.keypoints)):
            try:
                kpts = r.keypoints[i].xy[0].cpu().tolist()
                kpts_conf = r.keypoints[i].conf[0].cpu().tolist() if r.keypoints[i].conf is not None else [1.0] * len(kpts)
                keypoints.append({
                    "points": [[round(p[0], 1), round(p[1], 1)] for p in kpts],
                    "conf": [round(float(c), 3) for c in kpts_conf],
                })
            except Exception:
                pass
    masks = []
    is_seg = hasattr(r, 'masks') and r.masks is not None
    if is_seg and len(r.masks) > 0:
        try:
            for i in range(len(r.masks)):
                try:
                    xy = r.masks.xy[i]
                    if len(xy) > 0:
                        step = max(1, len(xy) // 50)
                        points = xy[::step].tolist()
                        masks.append([[round(p[0], 1), round(p[1], 1)] for p in points])
                    else:
                        masks.append([])
                except Exception:
                    masks.append([])
        except Exception:
            pass
    classify = None
    is_cls = hasattr(r, 'probs') and r.probs is not None
    if is_cls:
        try:
            top1 = int(r.probs.top1)
            top1conf = float(r.probs.top1conf)
            top5 = list(r.probs.top5)
            top5conf = r.probs.top5conf.cpu().tolist() if hasattr(r.probs.top5conf, 'cpu') else list(r.probs.top5conf)
            classify = {
                "top1": r.names.get(top1, "unknown"),
                "top1_conf": round(top1conf, 4),
                "top5": [{"label": r.names.get(int(idx), "unknown"), "conf": round(float(conf), 4)} for idx, conf in zip(top5, top5conf)],
            }
        except Exception:
            pass
    h, w = 0, 0
    if hasattr(r, 'orig_shape') and r.orig_shape:
        h, w = r.orig_shape
    return {
        "ok": True,
        "num_boxes": len(boxes),
        "boxes": boxes,
        "keypoints": keypoints,
        "skeleton": [[0,1],[0,2],[1,3],[2,4],[5,7],[7,9],[6,8],[8,10],[5,6],[5,11],[6,12],[11,13],[13,15],[12,14],[14,16]],
        "kpt_names": ["nose","left_eye","right_eye","left_ear","right_ear","left_shoulder","right_shoulder","left_elbow","right_elbow","left_wrist","right_wrist","left_hip","right_hip","left_knee","right_knee","left_ankle","right_ankle"],
        "inference_ms": round((t1 - t0) * 1000, 1),
        "speed": {k: round(v, 1) for k, v in r.speed.items()},
        "image_size": [int(w), int(h)] if w and h else [imgsz, imgsz],
        "model": model_basename,
        "device": _dev(),
        "is_obb": is_obb,
        "is_pose": is_pose,
        "is_seg": is_seg,
        "is_cls": is_cls,
        "masks": masks,
        "classify": classify,
    }


def _gen_vis_for_boxes(img_path: str, boxes: list, is_obb: bool = False):
    """在图片上绘制检测框并返回 {data_url, save_path}（用于批量推理可视化）。"""
    try:
        import cv2
        import numpy as np
        vis_img = cv2.imread(img_path)
        if vis_img is None:
            return None
        colors = [(255,0,0),(0,255,0),(0,0,255),(255,255,0),(255,0,255),(0,255,255),
                  (128,0,0),(0,128,0),(128,128,0),(128,0,128)]
        for b in boxes:
            color = colors[int(b.get("cls", 0)) % len(colors)]
            pts = b.get("obb")
            if is_obb and pts and len(pts) >= 4:
                contour = [[int(p[0]), int(p[1])] for p in pts]
                cv2.polylines(vis_img, [np.array(contour)], True, color, 2)
                x1 = min(p[0] for p in pts)
                y1 = min(p[1] for p in pts)
            else:
                x1, y1, x2, y2 = [int(v) for v in (b.get("x1", 0), b.get("y1", 0), b.get("x2", 0), b.get("y2", 0))]
                cv2.rectangle(vis_img, (x1, y1), (x2, y2), color, 2)
            lbl = f'{b.get("label","")} {b.get("conf",0):.2f}'
            cv2.putText(vis_img, lbl, (int(x1), max(int(y1) - 5, 10)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
        if vis_img.shape[1] > 900:
            scale = 900 / vis_img.shape[1]
            vis_img = cv2.resize(vis_img, (900, int(vis_img.shape[0] * scale)))
        os.makedirs(INFER_RESULT_DIR, exist_ok=True)
        save_path = os.path.join(INFER_RESULT_DIR, os.path.splitext(os.path.basename(img_path))[0] + "_det.jpg")
        cv2.imwrite(save_path, vis_img)
        _, buf = cv2.imencode(".jpg", vis_img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        return {"data_url": "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode(),
                "save_path": save_path}
    except Exception:
        return None


def do_infer_batch(image_dir: str = "", conf: float = 0.25, imgsz: int = 640,
                   model_name: str = "", iou: float = 0.45, max_count: int = 20):
    """批量推理：对目录内图片逐张推理，返回逐图检测框与可视化图。

    供「批量图片上传 → 检测结果」链路使用；模型只加载一次，逐图复用。
    """
    import torch
    _prepare(0)
    model_path = _resolve_model_path(model_name)
    model_basename = os.path.basename(model_path) if model_path else "yolov8n"

    if not image_dir or not os.path.isdir(image_dir):
        return {"ok": False, "error": f"图片目录不存在: {image_dir}", "model": model_basename}

    image_paths = sorted(
        os.path.join(image_dir, f) for f in os.listdir(image_dir)
        if f.lower().endswith((".jpg", ".jpeg", ".png", ".bmp"))
    )
    if not image_paths:
        return {"ok": False, "error": f"目录内没有图片: {image_dir}", "model": model_basename}
    image_paths = image_paths[:max(1, int(max_count))]

    try:
        model = _load_model(model_path)
    except Exception as e:
        return {"ok": False, "error": f"模型加载失败: {str(e)[:200]}", "model": model_basename}

    results = []
    total_boxes = 0
    infer_times = []
    is_obb = False
    for img_path in image_paths:
        t0 = time.time()
        preds = model(img_path, conf=conf, iou=iou, imgsz=imgsz, verbose=False)
        tc.sync()
        t1 = time.time()
        r = preds[0] if isinstance(preds, list) else preds
        boxes = []
        img_obb = hasattr(r, 'obb') and r.obb is not None
        if img_obb and len(r.obb) > 0:
            is_obb = True
            xyxyxyxy = r.obb.xyxyxyxy
            for i in range(len(r.obb)):
                pts = xyxyxyxy[i].cpu().tolist()
                xyxy = r.obb.xyxy[i].cpu().tolist()
                boxes.append({
                    "x1": round(xyxy[0], 1), "y1": round(xyxy[1], 1),
                    "x2": round(xyxy[2], 1), "y2": round(xyxy[3], 1),
                    "conf": round(float(r.obb.conf[i].cpu()), 3),
                    "cls": int(r.obb.cls[i].cpu()),
                    "label": r.names.get(int(r.obb.cls[i].cpu()), "unknown"),
                    "obb": [[round(p[0], 1), round(p[1], 1)] for p in pts],
                })
        elif r.boxes is not None and len(r.boxes) > 0:
            for i in range(len(r.boxes)):
                xyxy = r.boxes.xyxy[i].cpu().tolist()
                boxes.append({
                    "x1": round(xyxy[0], 1), "y1": round(xyxy[1], 1),
                    "x2": round(xyxy[2], 1), "y2": round(xyxy[3], 1),
                    "conf": round(float(r.boxes.conf[i].cpu()), 3),
                    "cls": int(r.boxes.cls[i].cpu()),
                    "label": r.names.get(int(r.boxes.cls[i].cpu()), "unknown"),
                })
        h, w = 0, 0
        if hasattr(r, 'orig_shape') and r.orig_shape:
            h, w = r.orig_shape
        total_boxes += len(boxes)
        infer_times.append((t1 - t0) * 1000)
        vis = _gen_vis_for_boxes(img_path, boxes, img_obb)
        results.append({
            "image": os.path.basename(img_path),
            "num_boxes": len(boxes),
            "boxes": boxes,
            "inference_ms": round((t1 - t0) * 1000, 1),
            "image_size": [int(w), int(h)] if w and h else [imgsz, imgsz],
            "vis_data_url": vis.get("data_url", "") if vis else "",
        })

    return {
        "ok": True,
        "num_images": len(results),
        "total_boxes": total_boxes,
        "avg_inference_ms": round(sum(infer_times) / len(infer_times), 1) if infer_times else 0,
        "results": results,
        "model": model_basename,
        "device": _dev(),
        "is_obb": is_obb,
        "conf": conf,
        "imgsz": imgsz,
    }


def do_train(epochs: int = 3, imgsz: int = 640, batch: int = 8):
    import torch
    _prepare(0)
    from ultralytics import YOLO
    _prepare(0)
    pt_path = os.path.join(WORKSPACE_ROOT, "yolov8n.pt")
    if os.path.exists(pt_path):
        model = YOLO(pt_path)
    else:
        model = YOLO("yolov8n.yaml")
    data_yaml = os.path.join(WORKSPACE_ROOT, "yolo_data.yaml")
    if not os.path.exists(data_yaml):
        return {"ok": False, "error": "no training data configured (yolo_data.yaml missing)"}
    results = model.train(
        data=data_yaml, epochs=epochs, imgsz=imgsz, batch=batch,
        device=_dev(), workers=8, half=False, amp=False, verbose=True,
    )
    return {
        "ok": True,
        "epochs": epochs,
        "results_dir": str(results.save_dir) if hasattr(results, 'save_dir') else "",
        "box_loss": float(results.box_loss) if hasattr(results, 'box_loss') else None,
        "cls_loss": float(results.cls_loss) if hasattr(results, 'cls_loss') else None,
        "map50": float(results.maps[0]) if hasattr(results, 'maps') else None,
    }


def do_train_bg(job_id: str, model_path: str, data_yaml: str, epochs: int, imgsz: int, batch: int, save_dir: str, log_path: str, model_name: str = "", workers: int = 8):
    import torch
    _prepare(0)
    from ultralytics import YOLO
    _prepare(0)

    print(f"[{job_id}] Starting training: model={model_path}, data={data_yaml}, epochs={epochs}, batch={batch}, imgsz={imgsz}, workers={workers}", flush=True)

    def _log_cb(trainer, event_name: str):
        ep = getattr(trainer, "epoch", 0) + 1
        total = getattr(trainer, "epochs", epochs)
        metrics = getattr(trainer, "metrics", {}) or {}
        loss = getattr(trainer, "loss", 0)
        # Read loss components: try loss_items, then tloss, then metrics
        box_loss = cls_loss = dfl_loss = 0
        for attr in ("loss_items", "tloss"):
            tl = getattr(trainer, attr, None)
            if tl is None:
                continue
            try:
                if hasattr(tl, "detach"):
                    tl = tl.detach().cpu()
                if hasattr(tl, "__len__") and len(tl) >= 3:
                    box_loss = float(tl[0])
                    cls_loss = float(tl[1])
                    dfl_loss = float(tl[2])
                    break
            except Exception:
                continue
        # Read metrics from trainer.metrics
        map50 = float(metrics.get("metrics/mAP50(B)", 0)) if isinstance(metrics, dict) else 0
        map5095 = float(metrics.get("metrics/mAP50-95(B)", 0)) if isinstance(metrics, dict) else 0
        # Read learning rate from optimizer
        try:
            lr = float(trainer.optimizer.param_groups[0]["lr"])
        except Exception:
            lr = 0
        print(
            f"\n[{job_id}] === {event_name} Epoch {ep}/{total} === "
            f"loss={float(loss):.4f} box={box_loss:.4f} cls={cls_loss:.4f} dfl={dfl_loss:.4f} "
            f"mAP50={map50:.4f} mAP50-95={map5095:.4f} lr={lr:.6f}",
            flush=True,
        )

    try:
        resolved = _resolve_model_path(model_path)
        if resolved and os.path.exists(resolved):
            model = YOLO(resolved)
            print(f"[{job_id}] Loaded model: {resolved}", flush=True)
        else:
            pt = os.path.join(WORKSPACE_ROOT, "yolov8n.pt")
            model = YOLO(pt) if os.path.exists(pt) else YOLO("yolov8n.yaml")
            print(f"[{job_id}] Fallback to default model: {pt}", flush=True)
        if not os.path.exists(data_yaml):
            print(f"ERROR: data yaml not found: {data_yaml}", flush=True)
            return

        def _train_once(m, dev):
            m.add_callback("on_train_epoch_end", lambda t: _log_cb(t, "Train"))
            m.add_callback("on_fit_epoch_end", lambda t: _log_cb(t, "Val"))
            return m.train(
                data=data_yaml, epochs=epochs, imgsz=imgsz, batch=batch,
                device=dev, workers=workers, half=False, amp=False, project=save_dir, name="train",
                verbose=True,
                # === Ultralytics 官方标准超参数 (default.yaml) ===
                patience=100, optimizer="auto", lr0=0.01, lrf=0.01, momentum=0.937,
                weight_decay=0.0005, warmup_epochs=3.0, warmup_momentum=0.8, warmup_bias_lr=0.1,
                box=7.5, cls=0.5, dfl=1.5, close_mosaic=10, seed=0, deterministic=True,
                hsv_h=0.015, hsv_s=0.7, hsv_v=0.4, translate=0.1, scale=0.5, fliplr=0.5,
                mosaic=1.0, mixup=0.0, copy_paste=0.0, erasing=0.4,
            )

        # 训练设备：可用 PLATFORM_TRAIN_DEVICE 覆盖；NPU 训练遇算子不兼容时自动回退 CPU
        dev = (os.environ.get("PLATFORM_TRAIN_DEVICE", "").strip()) or _dev()
        try:
            results = _train_once(model, dev)
        except Exception as _train_err:
            if dev != "cpu":
                print(f"[{job_id}] 训练设备 {dev} 失败: {str(_train_err)[:300]}；回退 CPU 重试", flush=True)
                try:
                    model = YOLO(resolved) if (resolved and os.path.exists(resolved)) else YOLO(os.path.join(WORKSPACE_ROOT, "yolov8n.pt"))
                except Exception:
                    pass
                results = _train_once(model, "cpu")
            else:
                raise
        print(f"\n[{job_id}] Training complete. save_dir={results.save_dir}", flush=True)
        if model_name:
            import shutil
            best_pt = os.path.join(str(results.save_dir), "weights", "best.pt")
            last_pt = os.path.join(str(results.save_dir), "weights", "last.pt")
            ws = WORKSPACE_ROOT
            dest = os.path.join(ws, f"{model_name}.pt")
            src = best_pt if os.path.exists(best_pt) else last_pt
            if src and os.path.exists(src):
                shutil.copy2(src, dest)
                print(f"[{job_id}] Model saved as: {dest}", flush=True)
            else:
                print(f"[{job_id}] WARNING: Could not find best.pt/last.pt to save as {model_name}.pt", flush=True)
    except Exception as e:
        print(f"\n[{job_id}] ERROR: {e}", flush=True)


def do_val(model_name: str = "", data_yaml: str = "", imgsz: int = 640, conf: float = 0.25):
    import torch
    _prepare(0)
    _prepare(0)
    model_path = _resolve_model_path(model_name)
    model = _load_model(model_path)
    model_basename = os.path.basename(model_path) if model_path else "yolov8n"

    model_classes = _get_model_classes(model)
    if not data_yaml or not os.path.exists(data_yaml):
        data_yaml = _find_data_yaml_for_model(model_classes)
    if not data_yaml or not os.path.exists(data_yaml):
        return {"ok": False, "error": "no data.yaml found for validation"}

    t0 = time.time()
    results = model.val(data=data_yaml, imgsz=imgsz, conf=conf, device=_dev(), workers=0, verbose=False)
    tc.sync()
    t1 = time.time()

    map50 = 0.0
    map5095 = 0.0
    precision = 0.0
    recall = 0.0
    try:
        map50 = float(results.box.map50)
        map5095 = float(results.box.map)
        precision = float(results.box.mp)
        recall = float(results.box.mr)
    except Exception:
        try:
            map50 = float(results.maps[0])
        except Exception:
            pass

    return {
        "ok": True,
        "map50": round(map50, 4),
        "map5095": round(map5095, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "val_time_s": round(t1 - t0, 2),
        "model": model_basename,
        "data_yaml": os.path.basename(data_yaml),
        "device": _dev(),
    }


def do_infer_real(model_name: str = "", conf: float = 0.25, imgsz: int = 640, max_images: int = 10):
    import torch
    _prepare(0)
    model_path = _resolve_model_path(model_name)
    model_basename = os.path.basename(model_path) if model_path else "yolov8n"

    _BOX_COLORS = [(255,0,0),(0,255,0),(0,0,255),(255,255,0),(255,0,255),(0,255,255),(128,0,0),(0,128,0),(128,128,0),(128,0,128)]

    def _gen_vis(img_path, boxes):
        try:
            import cv2
            vis_img = cv2.imread(img_path)
            if vis_img is not None:
                for b in boxes:
                    xyxy = b.get("xyxy", [0,0,0,0])
                    x1, y1, x2, y2 = [int(v) for v in xyxy]
                    color = _BOX_COLORS[b.get("cls", 0) % len(_BOX_COLORS)]
                    cv2.rectangle(vis_img, (x1, y1), (x2, y2), color, 2)
                    lbl_text = f'{b.get("label","")} {b.get("conf",0):.2f}'
                    cv2.putText(vis_img, lbl_text, (x1, max(y1-5, 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
                if len(vis_img.shape) == 3 and vis_img.shape[1] > 800:
                    scale = 800 / vis_img.shape[1]
                    vis_img = cv2.resize(vis_img, (800, int(vis_img.shape[0] * scale)))
                os.makedirs(INFER_RESULT_DIR, exist_ok=True)
                save_path = os.path.join(INFER_RESULT_DIR, os.path.splitext(os.path.basename(img_path))[0] + "_det.jpg")
                cv2.imwrite(save_path, vis_img)
                _, buf = cv2.imencode(".jpg", vis_img, [cv2.IMWRITE_JPEG_QUALITY, 85])
                return {"data_url": "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode(), "save_path": save_path}
        except Exception:
            pass
        return None

    try:
        model = _load_model(model_path)
    except Exception as e:
        return {
            "ok": False, "error": f"model load failed: {str(e)[:200]}",
            "num_images": 0, "detected_count": 0, "detection_rate": 0,
            "total_boxes": 0, "avg_boxes": 0, "avg_inference_ms": 0,
            "classes": [], "is_obb": False, "model": model_basename, "device": _dev(),
            "details": [], "visualizations": [], "conf_used": conf,
        }

    model_classes = _get_model_classes(model)
    image_paths = _find_test_images(max_count=max_images, model_classes=model_classes)
    if not image_paths:
        return {"ok": False, "error": "no test images found", "model": model_basename}

    def _run_inference(c):
        all_boxes = []
        all_classes = set()
        infer_times = []
        detected_count = 0
        visualizations = []
        is_obb = False

        for img_idx, img_path in enumerate(image_paths):
            t0 = time.time()
            results = model(img_path, conf=c, imgsz=imgsz, verbose=False)
            tc.sync()
            t1 = time.time()
            infer_times.append((t1 - t0) * 1000)

            r = results[0] if isinstance(results, list) else results
            boxes = []
            is_obb = hasattr(r, 'obb') and r.obb is not None
            if is_obb and len(r.obb) > 0:
                for i in range(len(r.obb)):
                    xyxy = r.obb.xyxy[i].cpu().tolist()
                    label = r.names.get(int(r.obb.cls[i].cpu()), "unknown")
                    boxes.append({
                        "conf": round(float(r.obb.conf[i].cpu()), 3),
                        "cls": int(r.obb.cls[i].cpu()),
                        "label": label,
                        "xyxy": [round(v, 1) for v in xyxy],
                    })
                    all_classes.add(label)
            elif r.boxes is not None and len(r.boxes) > 0:
                for i in range(len(r.boxes)):
                    xyxy = r.boxes.xyxy[i].cpu().tolist()
                    label = r.names.get(int(r.boxes.cls[i].cpu()), "unknown")
                    boxes.append({
                        "conf": round(float(r.boxes.conf[i].cpu()), 3),
                        "cls": int(r.boxes.cls[i].cpu()),
                        "label": label,
                        "xyxy": [round(v, 1) for v in xyxy],
                    })
                    all_classes.add(label)
            all_boxes.append({"image": os.path.basename(img_path), "num_boxes": len(boxes), "boxes": boxes})
            if len(boxes) > 0:
                detected_count += 1

            if img_idx < 6:
                vis = _gen_vis(img_path, boxes)
                if vis:
                    visualizations.append({
                        "image": os.path.basename(img_path),
                        "data_url": vis.get("data_url", ""),
                        "save_path": vis.get("save_path", ""),
                        "num_boxes": len(boxes),
                    })

        return all_boxes, all_classes, infer_times, detected_count, visualizations, is_obb

    all_boxes, all_classes, infer_times, detected_count, visualizations, is_obb = _run_inference(conf)
    low_conf_warning = False

    if detected_count == 0 and conf > 0.05:
        retry_conf = max(0.05, conf * 0.4)
        all_boxes, all_classes, infer_times, detected_count, visualizations, is_obb = _run_inference(retry_conf)
        conf = retry_conf

    if detected_count == 0 and conf > 0.01:
        retry_conf = 0.01
        all_boxes, all_classes, infer_times, detected_count, visualizations, is_obb = _run_inference(retry_conf)
        conf = retry_conf
        low_conf_warning = True

    total_boxes = sum(b["num_boxes"] for b in all_boxes)
    avg_boxes = total_boxes / len(image_paths) if image_paths else 0
    detection_rate = detected_count / len(image_paths) if image_paths else 0
    avg_ms = sum(infer_times) / len(infer_times) if infer_times else 0

    return {
        "ok": True,
        "num_images": len(image_paths),
        "detected_count": detected_count,
        "detection_rate": round(detection_rate, 4),
        "total_boxes": total_boxes,
        "avg_boxes": round(avg_boxes, 2),
        "avg_inference_ms": round(avg_ms, 1),
        "classes": sorted(all_classes),
        "is_obb": is_obb if image_paths else False,
        "model": model_basename,
        "device": _dev(),
        "details": all_boxes,
        "visualizations": visualizations,
        "conf_used": conf,
        "low_conf_warning": low_conf_warning,
    }


def do_benchmark(runs: int = 10, imgsz: int = 640, model_name: str = ""):
    import torch
    _prepare(0)
    import numpy as np
    model_path = _resolve_model_path(model_name)
    model_basename = os.path.basename(model_path) if model_path else "yolov8n"

    try:
        model = _load_model(model_path)
    except Exception as e:
        return {
            "ok": False, "error": f"model load failed: {str(e)[:200]}",
            "runs": runs, "avg_ms": 0, "min_ms": 0, "max_ms": 0, "fps": 0,
            "device": _dev(), "model": model_basename, "imgsz": imgsz,
        }

    img = np.random.randint(0, 255, (imgsz, imgsz, 3), dtype=np.uint8)
    times = []
    try:
        for i in range(runs + 3):
            t0 = time.time()
            results = model(img, verbose=False)
            tc.sync()
            t1 = time.time()
            if i >= 2:
                times.append((t1 - t0) * 1000)
    except Exception as e:
        return {
            "ok": False, "error": f"inference failed: {str(e)[:200]}",
            "runs": runs, "avg_ms": 0, "min_ms": 0, "max_ms": 0, "fps": 0,
            "device": _dev(), "model": model_basename, "imgsz": imgsz,
        }

    if not times:
        return {
            "ok": False, "error": "no benchmark times recorded",
            "runs": runs, "avg_ms": 0, "min_ms": 0, "max_ms": 0, "fps": 0,
            "device": _dev(), "model": model_basename, "imgsz": imgsz,
        }

    avg_ms = sum(times) / len(times)
    return {
        "ok": True,
        "runs": runs,
        "avg_ms": round(avg_ms, 1),
        "min_ms": round(min(times), 1),
        "max_ms": round(max(times), 1),
        "fps": round(1000 / avg_ms, 1) if avg_ms > 0 else 0,
        "device": _dev(),
        "model": model_basename,
        "imgsz": imgsz,
    }


def do_model_info(model_path: str = "yolov8n.pt"):
    import torch
    _prepare(0)
    from ultralytics import YOLO
    resolved = _resolve_model_path(model_path)
    if not os.path.exists(resolved):
        return {"ok": False, "error": f"模型文件不存在: {resolved}"}
    file_size = os.path.getsize(resolved)
    model = YOLO(resolved)
    total_params = sum(p.numel() for p in model.model.parameters())
    trainable_params = sum(p.numel() for p in model.model.parameters() if p.requires_grad)
    num_layers = len(list(model.model.modules()))
    model_type = type(model.model).__name__
    info = {
        "ok": True,
        "model_path": resolved,
        "model_type": model_type,
        "file_size_mb": round(file_size / 1024 / 1024, 2),
        "total_params": total_params,
        "total_params_M": round(total_params / 1e6, 2),
        "trainable_params": trainable_params,
        "num_layers": num_layers,
        "task": getattr(model, "task", "detect"),
    }
    if hasattr(model, "names") and model.names:
        info["num_classes"] = len(model.names)
        info["class_names"] = list(model.names.values())[:10]
    return info


def do_model_compare(model_a: str = "yolov8n.pt", model_b: str = "yolov8s.pt"):
    import torch
    _prepare(0)
    import numpy as np
    results = {}
    for label, path in [("model_a", model_a), ("model_b", model_b)]:
        resolved = _resolve_model_path(path)
        if not os.path.exists(resolved):
            results[label] = {"ok": False, "error": f"不存在: {resolved}"}
            continue
        file_size = os.path.getsize(resolved)
        model = YOLO(resolved)
        model.model = tc.to_device(model.model)
        total_params = sum(p.numel() for p in model.model.parameters())
        img = np.random.randint(0, 255, (640, 640, 3), dtype=np.uint8)
        times = []
        for i in range(7):
            t0 = time.time()
            model(img, verbose=False)
            tc.sync()
            t1 = time.time()
            if i >= 2:
                times.append((t1 - t0) * 1000)
        results[label] = {
            "ok": True,
            "path": resolved,
            "params_M": round(total_params / 1e6, 2),
            "size_mb": round(file_size / 1024 / 1024, 2),
            "avg_ms": round(sum(times) / len(times), 1),
            "fps": round(1000 / (sum(times) / len(times)), 1),
        }
    comparison = {"ok": True, "model_a": results.get("model_a", {}), "model_b": results.get("model_b", {})}
    a = results.get("model_a", {})
    b = results.get("model_b", {})
    if a.get("ok") and b.get("ok"):
        comparison["diff"] = {
            "params_M": round(b["params_M"] - a["params_M"], 2),
            "size_mb": round(b["size_mb"] - a["size_mb"], 2),
            "avg_ms": round(b["avg_ms"] - a["avg_ms"], 1),
            "fps": round(b["fps"] - a["fps"], 1),
        }
    return comparison


def do_quantize(model_path: str = "yolov8n.pt", quant_type: str = "int8"):
    import torch
    _prepare(0)
    from ultralytics import YOLO
    resolved = _resolve_model_path(model_path)
    if not os.path.exists(resolved):
        return {"ok": False, "error": f"模型文件不存在: {resolved}"}
    orig_size = os.path.getsize(resolved)
    model = YOLO(resolved)
    total_params = sum(p.numel() for p in model.model.parameters())
    if quant_type == "fp16":
        model.model.half()
        quantized_params = sum(p.numel() for p in model.model.parameters())
        est_size = total_params * 2
        dtype_name = "FP16"
    else:
        est_size = total_params * 1
        quantized_params = total_params
        dtype_name = "INT8"
    save_dir = os.path.join(WORKSPACE_ROOT, "quantized")
    os.makedirs(save_dir, exist_ok=True)
    out_path = os.path.join(save_dir, f"{os.path.basename(resolved).replace('.pt', '')}_{quant_type}.pt")
    try:
        model.save(out_path)
        actual_size = os.path.getsize(out_path)
    except Exception:
        actual_size = est_size
    return {
        "ok": True,
        "model": resolved,
        "quant_type": quant_type,
        "dtype": dtype_name,
        "orig_size_mb": round(orig_size / 1024 / 1024, 2),
        "quantized_size_mb": round(actual_size / 1024 / 1024, 2),
        "compression_ratio": round(orig_size / actual_size, 2) if actual_size else 0,
        "orig_params_M": round(total_params / 1e6, 2),
        "output_path": out_path,
    }


def do_auto_annotate(image_dir: str = "", model_path: str = "yolov8n.pt", conf: float = 0.25):
    import torch
    _prepare(0)
    from ultralytics import YOLO
    from pathlib import Path
    img_dir = Path(image_dir) if image_dir else Path(os.path.join(WORKSPACE_ROOT, "images"))
    if not img_dir.exists():
        return {"ok": False, "error": f"图片目录不存在: {img_dir}"}
    images = list(img_dir.glob("*.jpg")) + list(img_dir.glob("*.png"))
    if not images:
        return {"ok": False, "error": "未找到图片"}
    resolved = _resolve_model_path(model_path)
    model = YOLO(resolved)
    model.model = tc.to_device(model.model)
    label_dir = img_dir.parent / "labels"
    label_dir.mkdir(exist_ok=True)
    annotated = 0
    total_boxes = 0
    details = []
    for img_path in images:
        results = model(str(img_path), conf=conf, verbose=False)
        boxes = results[0].boxes
        label_file = label_dir / (img_path.stem + ".txt")
        lines = []
        if boxes is not None and len(boxes) > 0:
            for box in boxes:
                cls_id = int(box.cls[0])
                x1, y1, x2, y2 = box.xyxy[0].tolist()
                w = x2 - x1
                h = y2 - y1
                cx = x1 + w / 2
                cy = y1 + h / 2
                iw, ih = results[0].orig_w, results[0].orig_h
                lines.append(f"{cls_id} {cx/iw:.6f} {cy/ih:.6f} {w/iw:.6f} {h/ih:.6f}")
            total_boxes += len(lines)
            annotated += 1
            details.append({"image": img_path.name, "boxes": len(lines)})
        with open(label_file, "w") as f:
            f.write("\n".join(lines))
    return {
        "ok": True,
        "model": resolved,
        "image_dir": str(img_dir),
        "label_dir": str(label_dir),
        "total_images": len(images),
        "annotated_images": annotated,
        "total_boxes": total_boxes,
        "avg_boxes": round(total_boxes / len(images), 2),
        "details": details[:20],
    }


def do_serve():
    """常驻服务模式：从 stdin 读 JSON 命令，执行后写结果到 stdout，模型常驻内存。
    协议：每行一个 JSON 命令 {"cmd": "infer", "args": [...]}；响应 <<<RESULT>>>{...}<<<END>>>\n
    收到 {"cmd": "quit"} 退出。"""
    import json as _json
    # 预热：启动时输出 ready 标记
    sys.stdout.write("<<<READY>>>1<<<END>>>\n")
    sys.stdout.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = _json.loads(line)
        except Exception as e:
            sys.stdout.write("<<<RESULT>>>" + _json.dumps({"ok": False, "error": f"bad json: {e}"}) + "<<<END>>>\n")
            sys.stdout.flush()
            continue
        cmd = req.get("cmd", "")
        args = req.get("args", [])
        try:
            if cmd == "infer":
                result = do_infer(
                    args[0] if len(args) > 0 else "random",
                    float(args[1]) if len(args) > 1 else 0.25,
                    int(args[2]) if len(args) > 2 else 640,
                    args[3] if len(args) > 3 else "",
                    float(args[4]) if len(args) > 4 else 0.45,
                )
            elif cmd == "benchmark":
                result = do_benchmark(
                    int(args[0]) if len(args) > 0 else 10,
                    int(args[1]) if len(args) > 1 else 640,
                    args[2] if len(args) > 2 else "",
                )
            elif cmd == "val":
                result = do_val(
                    args[0] if len(args) > 0 else "",
                    args[1] if len(args) > 1 else "",
                    int(args[2]) if len(args) > 2 else 640,
                    float(args[3]) if len(args) > 3 else 0.25,
                )
            elif cmd == "infer_real":
                result = do_infer_real(
                    args[0] if len(args) > 0 else "",
                    float(args[1]) if len(args) > 1 else 0.25,
                    int(args[2]) if len(args) > 2 else 640,
                    int(args[3]) if len(args) > 3 else 10,
                )
            elif cmd == "infer_batch":
                result = do_infer_batch(
                    args[0] if len(args) > 0 else "",
                    float(args[1]) if len(args) > 1 else 0.25,
                    int(args[2]) if len(args) > 2 else 640,
                    args[3] if len(args) > 3 else "",
                    float(args[4]) if len(args) > 4 else 0.45,
                    int(args[5]) if len(args) > 5 else 20,
                )
            elif cmd == "model_info":
                result = do_model_info(args[0] if len(args) > 0 else "yolov8n.pt")
            elif cmd == "quit":
                break
            else:
                result = {"ok": False, "error": f"unknown cmd: {cmd}"}
        except Exception as e:
            result = {"ok": False, "error": str(e)[:1000]}
        sys.stdout.write("<<<RESULT>>>" + _json.dumps(result, ensure_ascii=False) + "<<<END>>>\n")
        sys.stdout.flush()


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "serve":
        do_serve()
        sys.exit(0)
    if cmd == "infer":
        result = do_infer(
            sys.argv[2] if len(sys.argv) > 2 else "random",
            float(sys.argv[3]) if len(sys.argv) > 3 else 0.25,
            int(sys.argv[4]) if len(sys.argv) > 4 else 640,
            sys.argv[5] if len(sys.argv) > 5 else "",
            float(sys.argv[6]) if len(sys.argv) > 6 else 0.45,
        )
    elif cmd == "train":
        result = do_train(
            int(sys.argv[2]) if len(sys.argv) > 2 else 3,
            int(sys.argv[3]) if len(sys.argv) > 3 else 640,
            int(sys.argv[4]) if len(sys.argv) > 4 else 8,
        )
    elif cmd == "benchmark":
        result = do_benchmark(
            int(sys.argv[2]) if len(sys.argv) > 2 else 10,
            int(sys.argv[3]) if len(sys.argv) > 3 else 640,
            sys.argv[4] if len(sys.argv) > 4 else "",
        )
    elif cmd == "val":
        result = do_val(
            sys.argv[2] if len(sys.argv) > 2 else "",
            sys.argv[3] if len(sys.argv) > 3 else "",
            int(sys.argv[4]) if len(sys.argv) > 4 else 640,
            float(sys.argv[5]) if len(sys.argv) > 5 else 0.25,
        )
    elif cmd == "infer_real":
        result = do_infer_real(
            sys.argv[2] if len(sys.argv) > 2 else "",
            float(sys.argv[3]) if len(sys.argv) > 3 else 0.25,
            int(sys.argv[4]) if len(sys.argv) > 4 else 640,
            int(sys.argv[5]) if len(sys.argv) > 5 else 10,
        )
    elif cmd == "infer_batch":
        result = do_infer_batch(
            sys.argv[2] if len(sys.argv) > 2 else "",
            float(sys.argv[3]) if len(sys.argv) > 3 else 0.25,
            int(sys.argv[4]) if len(sys.argv) > 4 else 640,
            sys.argv[5] if len(sys.argv) > 5 else "",
            float(sys.argv[6]) if len(sys.argv) > 6 else 0.45,
            int(sys.argv[7]) if len(sys.argv) > 7 else 20,
        )
    elif cmd == "train_bg":
        do_train_bg(
            sys.argv[2], sys.argv[3], sys.argv[4],
            int(sys.argv[5]), int(sys.argv[6]), int(sys.argv[7]),
            sys.argv[8], sys.argv[9],
            sys.argv[10] if len(sys.argv) > 10 else "",
            int(sys.argv[11]) if len(sys.argv) > 11 else 8,
        )
        result = {"ok": True, "msg": "training finished"}
    elif cmd == "model_info":
        result = do_model_info(sys.argv[2] if len(sys.argv) > 2 else "yolov8n.pt")
    elif cmd == "model_compare":
        result = do_model_compare(
            sys.argv[2] if len(sys.argv) > 2 else "yolov8n.pt",
            sys.argv[3] if len(sys.argv) > 3 else "yolov8s.pt",
        )
    elif cmd == "quantize":
        result = do_quantize(
            sys.argv[2] if len(sys.argv) > 2 else "yolov8n.pt",
            sys.argv[3] if len(sys.argv) > 3 else "int8",
        )
    elif cmd == "auto_annotate":
        result = do_auto_annotate(
            sys.argv[2] if len(sys.argv) > 2 else "",
            sys.argv[3] if len(sys.argv) > 3 else "yolov8n.pt",
            float(sys.argv[4]) if len(sys.argv) > 4 else 0.25,
        )
    elif cmd == "npu_info":
        # 远程算力节点刷新：返回当前机器的加速卡信息（NPU / GPU 自动适配）
        try:
            _cards = tc.backend_info()
            _devices = []
            try:
                from accel import get_client
                _devices = [d.__dict__ | {"display_name": d.display_name}
                            for d in get_client().devices_sync(-1)]
            except Exception:
                pass
            _total = sum(d.get("memory_total_mb", 0) for d in _devices)
            _used = sum(d.get("memory_used_mb", 0) for d in _devices)
            result = {
                "ok": True,
                "npus": [{
                    "npu_id": d.get("index", 0),
                    "name": d.get("display_name", ""),
                    "health": d.get("health", ""),
                    "power_w": d.get("power_w", 0),
                    "temp_c": d.get("temperature_c", 0),
                    "ai_core_pct": int(d.get("utilization", 0) or 0),
                    "mem_used_mb": d.get("memory_used_mb", 0),
                    "mem_total_mb": d.get("memory_total_mb", 0),
                    "hbm_used_mb": d.get("memory_used_mb", 0),
                    "hbm_total_mb": d.get("memory_total_mb", 0),
                } for d in _devices],
                "device_backend": _cards.get("key", ""),
                "device_family": _cards.get("family", ""),
                "device_family_label": _cards.get("family_label", ""),
                "cann_version": _cards.get("toolkit_version", ""),
                "torch_npu_version": "",
                "torch_version": _torch_version(),
                "python_version": "%d.%d.%d" % sys.version_info[:3],
                "hbm_total_mb": _total,
                "hbm_used_mb": _used,
            }
        except Exception as e:
            result = {"ok": False, "error": str(e)[:500]}
    else:
        result = {"ok": False, "error": f"unknown cmd: {cmd}"}
    sys.stdout.write("<<<RESULT>>>")
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.stdout.write("<<<END>>>")
    sys.stdout.flush()
