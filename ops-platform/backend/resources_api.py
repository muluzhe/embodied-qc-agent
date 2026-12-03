import os
import shutil
import glob
import json
import re
import subprocess
from fastapi import APIRouter, Request, HTTPException

router = APIRouter(prefix="/api/resources", tags=["resources"])

# 磁盘统计根目录（默认用户主目录，可用环境变量覆盖）
_DISK_ROOT = os.environ.get("PLATFORM_TRANSFER_ROOT", os.path.expanduser("~"))

def _workspace() -> str:
    from config.path_config import WORKSPACE_ROOT
    return WORKSPACE_ROOT

def _du_size(path: str) -> int:
    if not os.path.exists(path):
        return 0
    if os.path.isfile(path):
        return os.path.getsize(path)
    try:
        result = subprocess.run(['du', '-sb', path], capture_output=True, text=True, timeout=30)
        if result.returncode == 0 and result.stdout.strip():
            return int(result.stdout.split()[0])
    except Exception:
        pass
    return 0

def _scan_dir(path: str):
    images = 0
    labels = 0
    for dirpath, dirnames, filenames in os.walk(path):
        for f in filenames:
            lower = f.lower()
            if lower.endswith(('.jpg', '.jpeg', '.png', '.bmp')):
                images += 1
            elif lower.endswith('.txt') and f != 'data.yaml':
                labels += 1
    size = _du_size(path)
    return size, images, labels

def _scan_dataset(dp: str):
    total_images = 0
    total_labels = 0
    sub_dirs_info = {}
    tv = {'train': 0, 'val': 0, 'train_labels': 0, 'val_labels': 0}

    for dirpath, dirnames, filenames in os.walk(dp):
        rel = os.path.relpath(dirpath, dp)
        parts = rel.split(os.sep) if rel != '.' else []
        top_sub = parts[0] if parts else None
        parts_set = set(parts)

        for f in filenames:
            lower = f.lower()
            is_img = lower.endswith(('.jpg', '.jpeg', '.png', '.bmp'))
            is_label = lower.endswith('.txt') and f != 'data.yaml'

            if is_img:
                total_images += 1
            elif is_label:
                total_labels += 1

            if 'train' in parts_set:
                if is_img and ('images' in parts_set or 'images' not in parts_set):
                    if 'images' in parts_set or len(parts) <= 2:
                        tv['train'] += 1
                if is_label and ('labels' in parts_set or 'labels' not in parts_set):
                    if 'labels' in parts_set or len(parts) <= 2:
                        tv['train_labels'] += 1
            elif 'val' in parts_set:
                if is_img and ('images' in parts_set or 'images' not in parts_set):
                    if 'images' in parts_set or len(parts) <= 2:
                        tv['val'] += 1
                if is_label and ('labels' in parts_set or 'labels' not in parts_set):
                    if 'labels' in parts_set or len(parts) <= 2:
                        tv['val_labels'] += 1

            if top_sub:
                if top_sub not in sub_dirs_info:
                    sub_dirs_info[top_sub] = {'images': 0, 'labels': 0, 'sub_sub': {}}
                sub_dirs_info[top_sub]['images'] += 1 if is_img else 0
                sub_dirs_info[top_sub]['labels'] += 1 if is_label else 0

                if len(parts) > 1:
                    second_sub = parts[1]
                    ss = sub_dirs_info[top_sub]['sub_sub']
                    if second_sub not in ss:
                        ss[second_sub] = {'images': 0, 'labels': 0}
                    ss[second_sub]['images'] += 1 if is_img else 0
                    ss[second_sub]['labels'] += 1 if is_label else 0

    total_size = _du_size(dp)

    sub_dirs = []
    for sub_name in sorted(sub_dirs_info.keys()):
        sp = os.path.join(dp, sub_name)
        if not os.path.isdir(sp):
            continue
        info = sub_dirs_info[sub_name]
        sub_size = _du_size(sp)
        sub_sub_list = []
        for s2_name in sorted(info['sub_sub'].keys()):
            s2_info = info['sub_sub'][s2_name]
            if s2_info['images'] > 0 or s2_info['labels'] > 0:
                sub_sub_list.append({
                    "name": s2_name,
                    "images": s2_info['images'],
                    "labels": s2_info['labels'],
                })
        sub_dirs.append({
            "name": sub_name,
            "size_mb": round(sub_size / 1024 / 1024, 2),
            "images": info['images'],
            "labels": info['labels'],
            "sub_dirs": sub_sub_list,
        })

    return total_size, total_images, total_labels, sub_dirs, tv

def _detect_format(ds_path: str, yaml_content) -> str:
    if yaml_content:
        if 'obb' in yaml_content.lower() or 'xyxyxyxy' in yaml_content.lower():
            return "YOLO-OBB"
        return "YOLO"
    label_files = glob.glob(os.path.join(ds_path, '**', '*.txt'), recursive=True)
    if label_files:
        try:
            with open(label_files[0]) as f:
                parts = f.readline().strip().split()
            if len(parts) == 9 or len(parts) == 8:
                return "YOLO-OBB"
            return "YOLO"
        except Exception:
            pass
    if os.path.exists(os.path.join(ds_path, "train")) and os.path.exists(os.path.join(ds_path, "val")):
        return "classify"
    return "unknown"

def _parse_yaml(yaml_path: str) -> dict:
    if not os.path.exists(yaml_path):
        return {}
    try:
        with open(yaml_path) as f:
            content = f.read()
    except Exception:
        return {}

    result = {}
    nc_match = re.search(r'^nc:\s*(\d+)', content, re.MULTILINE)
    if nc_match:
        result['nc'] = int(nc_match.group(1))

    names_dict_match = re.search(r'^names:\s*\n((?:\s+\d+:.*\n?)+)', content, re.MULTILINE)
    if names_dict_match:
        names = {}
        for line in names_dict_match.group(1).strip().split('\n'):
            m = re.match(r'\s*(\d+):\s*(.+)', line)
            if m:
                names[int(m.group(1))] = m.group(2).strip().strip("'\"")
        result['names'] = names
        result['nc'] = result.get('nc', len(names))
        return result

    names_list_match = re.search(r'^names:\s*\[(.*?)\]', content, re.MULTILINE | re.DOTALL)
    if names_list_match:
        items = re.findall(r"'([^']*)'", names_list_match.group(1))
        if items:
            result['names'] = {i: v for i, v in enumerate(items)}
            result['nc'] = result.get('nc', len(items))
            return result

    return result

def _detect_classes_from_subdirs(ds_path: str) -> dict:
    for sub in ['train', 'val']:
        sp = os.path.join(ds_path, sub)
        if os.path.isdir(sp):
            classes = sorted([d for d in os.listdir(sp) if os.path.isdir(os.path.join(sp, d))])
            if classes:
                return {'nc': len(classes), 'names': {i: c for i, c in enumerate(classes)}}
    return {}

def _get_train_val_counts(ds_path: str) -> dict:
    result = {'train': 0, 'val': 0, 'train_labels': 0, 'val_labels': 0}
    for sub in ['train', 'val']:
        for prefix in ['images', 'labels']:
            sp = os.path.join(ds_path, prefix, sub)
            if os.path.isdir(sp):
                _, imgs, labels = _scan_dir(sp)
                if prefix == 'images':
                    result[sub] = imgs
                else:
                    result[f'{sub}_labels'] = labels
            sp2 = os.path.join(ds_path, sub)
            if os.path.isdir(sp2) and prefix == 'images':
                _, imgs, _ = _scan_dir(sp2)
                if imgs > 0 and result[sub] == 0:
                    result[sub] = imgs
    return result

@router.get("/datasets")
async def list_datasets():
    ws = _workspace()
    ds_root = os.path.join(ws, "datasets")
    result = []
    if os.path.isdir(ds_root):
        for name in sorted(os.listdir(ds_root)):
            dp = os.path.join(ds_root, name)
            if not os.path.isdir(dp):
                continue
            size, img_count, label_count, sub_dirs, tv = _scan_dataset(dp)
            yaml_path = os.path.join(dp, "data.yaml")
            yaml_info = _parse_yaml(yaml_path)
            yaml_content = None
            if os.path.exists(yaml_path):
                try:
                    with open(yaml_path) as f:
                        yaml_content = f.read()
                except Exception:
                    pass
            fmt = _detect_format(dp, yaml_content)
            if not yaml_info.get('nc'):
                cls_info = _detect_classes_from_subdirs(dp)
                if cls_info:
                    yaml_info = cls_info

            result.append({
                "name": name,
                "path": dp,
                "size_mb": round(size / 1024 / 1024, 2),
                "images": img_count,
                "labels": label_count,
                "format": fmt,
                "nc": yaml_info.get('nc'),
                "names": yaml_info.get('names'),
                "has_yaml": os.path.exists(yaml_path),
                "train": tv['train'],
                "val": tv['val'],
                "train_labels": tv['train_labels'],
                "val_labels": tv['val_labels'],
                "sub_dirs": sub_dirs,
            })
    result.sort(key=lambda x: x["size_mb"], reverse=True)
    return {"ok": True, "datasets": result}

@router.get("/models")
async def list_model_files():
    ws = _workspace()
    models = []
    for pt in glob.glob(os.path.join(ws, "*.pt")):
        size = os.path.getsize(pt)
        name = os.path.basename(pt)
        lower = name.lower()
        if "obb" in lower:
            task = "obb"
        elif "-seg" in lower:
            task = "segment"
        elif "-pose" in lower:
            task = "pose"
        elif "-cls" in lower:
            task = "classify"
        else:
            task = "detect"
        models.append({
            "name": name,
            "path": pt,
            "size_mb": round(size / 1024 / 1024, 2),
            "task": task,
        })
    runs_dir = os.path.join(ws, "runs")
    trained = []
    if os.path.isdir(runs_dir):
        for train_dir in sorted(os.listdir(runs_dir)):
            tp = os.path.join(runs_dir, train_dir)
            if not os.path.isdir(tp):
                continue
            weights_dir = os.path.join(tp, "train", "weights")
            if os.path.isdir(weights_dir):
                for w in os.listdir(weights_dir):
                    if w.endswith(".pt"):
                        wp = os.path.join(weights_dir, w)
                        trained.append({
                            "name": w,
                            "path": wp,
                            "size_mb": round(os.path.getsize(wp) / 1024 / 1024, 2),
                            "task": "trained",
                            "job_dir": train_dir,
                        })
    models.sort(key=lambda x: x["size_mb"], reverse=True)
    trained.sort(key=lambda x: x["size_mb"], reverse=True)
    return {"ok": True, "models": models, "trained": trained}

@router.get("/disk")
async def disk_usage():
    total, used, free = shutil.disk_usage(_DISK_ROOT)
    ws = _workspace()
    ws_size = _du_size(ws)
    ds_size = _du_size(os.path.join(ws, "datasets"))
    models_size = sum(os.path.getsize(os.path.join(ws, f)) for f in os.listdir(ws) if f.endswith(".pt") and os.path.isfile(os.path.join(ws, f)))
    runs_size = _du_size(os.path.join(ws, "runs"))
    samples_size = _du_size(os.path.join(ws, "samples"))
    return {
        "ok": True,
        "total_gb": round(total / 1024**3, 2),
        "used_gb": round(used / 1024**3, 2),
        "free_gb": round(free / 1024**3, 2),
        "used_percent": round(used / total * 100, 1),
        "workspace_gb": round(ws_size / 1024**3, 2),
        "datasets_gb": round(ds_size / 1024**3, 2),
        "models_gb": round(models_size / 1024**3, 2),
        "runs_gb": round(runs_size / 1024**3, 2),
        "samples_gb": round(samples_size / 1024**3, 2),
    }

@router.delete("/dataset/{name}")
async def delete_dataset(name: str):
    ws = _workspace()
    dp = os.path.join(ws, "datasets", name)
    if not os.path.isdir(dp):
        raise HTTPException(status_code=404, detail=f"Dataset {name} not found")
    if ".." in name or "/" in name:
        raise HTTPException(status_code=400, detail="Invalid dataset name")
    size = _du_size(dp)
    shutil.rmtree(dp)
    return {"ok": True, "deleted": name, "freed_mb": round(size / 1024 / 1024, 2)}

@router.delete("/model/{name}")
async def delete_model(name: str):
    ws = _workspace()
    mp = os.path.join(ws, name)
    if not os.path.isfile(mp):
        raise HTTPException(status_code=404, detail=f"Model {name} not found")
    if ".." in name or "/" in name:
        raise HTTPException(status_code=400, detail="Invalid model name")
    size = os.path.getsize(mp)
    os.remove(mp)
    return {"ok": True, "deleted": name, "freed_mb": round(size / 1024 / 1024, 2)}

@router.delete("/trained/{job_dir}/{name}")
async def delete_trained(job_dir: str, name: str):
    ws = _workspace()
    wp = os.path.join(ws, "runs", job_dir, "train", "weights", name)
    if not os.path.isfile(wp):
        raise HTTPException(status_code=404, detail=f"Trained model not found")
    if ".." in job_dir or ".." in name:
        raise HTTPException(status_code=400, detail="Invalid path")
    size = os.path.getsize(wp)
    os.remove(wp)
    return {"ok": True, "deleted": f"{job_dir}/{name}", "freed_mb": round(size / 1024 / 1024, 2)}
