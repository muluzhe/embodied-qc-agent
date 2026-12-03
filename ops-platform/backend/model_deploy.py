"""模型部署管理 —— 推理服务/端侧部署/模型转换 OM。"""
import os
import json
import time
import sqlite3
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from config.path_config import WORKSPACE_ROOT

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "deploy.db")

def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    for sub in ("onnx", "om", "deployed"):
        os.makedirs(os.path.join(WORKSPACE_ROOT, sub), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS deploy_services (
            id TEXT PRIMARY KEY,
            name TEXT,
            model_name TEXT,
            deploy_type TEXT,
            chip TEXT,
            status TEXT DEFAULT 'pending',
            endpoint TEXT,
            port INTEGER,
            input_shape TEXT,
            batch_size INTEGER,
            precision TEXT,
            fps REAL,
            latency_ms REAL,
            config TEXT,
            created_at REAL,
            updated_at REAL
        )
    """)
    db.execute("""
        CREATE TABLE IF NOT EXISTS convert_tasks (
            id TEXT PRIMARY KEY,
            model_name TEXT,
            src_format TEXT,
            dst_format TEXT,
            status TEXT DEFAULT 'pending',
            input_path TEXT,
            output_path TEXT,
            file_size_mb REAL,
            config TEXT,
            created_at REAL,
            finished_at REAL
        )
    """)
    db.commit()
    db.close()

DEPLOY_TYPES = [
    {
        "key": "cloud_infer",
        "name": "云端推理服务 (torch_npu)",
        "desc": "在 910B1 上部署 torch_npu 推理服务，支持 REST API 调用",
        "chip": "910B1",
        "features": ["REST API", "批量推理", "动态 shape", "模型热更新"],
    },
    {
        "key": "edge_atlas",
        "name": "端侧部署 (Atlas 200/500)",
        "desc": "转换为 OM 格式部署到 Atlas 边缘设备",
        "chip": "310/310P",
        "features": ["离线推理", "低功耗", "OM 格式", "AclLite 接口"],
    },
    {
        "key": "batch_infer",
        "name": "批量离线推理",
        "desc": "大规模数据集批量推理，支持多卡并行",
        "chip": "910B1",
        "features": ["多卡并行", "数据并行", "结果汇总", "进度监控"],
    },
]

CONVERT_FORMATS = [
    {"key": "pytorch_to_om", "name": "PyTorch → OM", "src": "pytorch", "dst": "om", "tool": "atc", "desc": "PyTorch 模型转 OM 离线模型"},
    {"key": "pytorch_to_onnx", "name": "PyTorch → ONNX", "src": "pytorch", "dst": "onnx", "tool": "torch.onnx.export", "desc": "PyTorch 导出 ONNX 格式"},
    {"key": "onnx_to_om", "name": "ONNX → OM", "src": "onnx", "dst": "om", "tool": "atc", "desc": "ONNX 模型转 OM"},
    {"key": "pytorch_to_air", "name": "PyTorch → AIR", "src": "pytorch", "dst": "air", "tool": "torch_npu.npu_export", "desc": "PyTorch 转 AIR 中间格式"},
    {"key": "air_to_om", "name": "AIR → OM", "src": "air", "dst": "om", "tool": "atc", "desc": "AIR 转 OM 离线模型"},
]

def _find_model_file(model_name: str):
    ws = Path(WORKSPACE_ROOT)
    candidates = [ws / model_name, ws / "models" / model_name,
                  ws / f"{model_name}.pt", ws / "models" / f"{model_name}.pt",
                  ws / f"{model_name}.onnx", ws / "onnx" / f"{model_name}.onnx",
                  ws / f"{model_name}.om", ws / "om" / f"{model_name}.om",
                  ws / f"{model_name}.air"]
    for c in candidates:
        if c.exists():
            return c
    return None

def _export_onnx(pt_path: str, out_onnx: str, imgsz: int = 640, opset: int = 13):
    script = f"""
import sys, os
sys.path.insert(0, os.environ.get('PLATFORM_DEPLOY_ROOT', '/home/user/ops-platform') + '/backend')
from pathlib import Path
import torch
from ultralytics import YOLO
model = YOLO(r'{pt_path}')
model.export(format='onnx', imgsz={imgsz}, opset={opset}, dynamic=True)
tmp = Path(r'{pt_path}').with_suffix('.onnx')
import shutil
shutil.move(str(tmp), r'{out_onnx}')
print('ONNX_EXPORT_OK')
"""
    proc = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=600)
    if proc.returncode != 0:
        raise RuntimeError(f"onnx export failed: {(proc.stdout + proc.stderr)[-1500:]}")
    if not os.path.exists(out_onnx):
        raise RuntimeError(f"onnx output missing: {out_onnx}")

def _get_onnx_input_info(onnx_path: str):
    try:
        import onnx
        m = onnx.load(onnx_path)
        for inp in m.graph.input:
            name = inp.name
            dims = [d.dim_value for d in inp.type.tensor_type.shape.dim]
            return name, dims
    except Exception:
        pass
    return "images", [1, 3, 640, 640]

def _atc_convert(onnx_path: str, out_om: str, soc: str = "Ascend910B1", imgsz: int = 640):
    atc = "/usr/local/Ascend/ascend-toolkit/latest/bin/atc"
    if not os.path.exists(atc):
        raise RuntimeError(f"atc not found: {atc}")
    in_name, _ = _get_onnx_input_info(onnx_path)
    input_shape = f"{in_name}:1,3,{imgsz},{imgsz}"
    cmd = [
        atc,
        f"--model={onnx_path}",
        f"--output={out_om}",
        f"--input_shape={input_shape}",
        "--framework=5",
        f"--soc_version={soc}",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if proc.returncode != 0:
        raise RuntimeError(f"atc conversion failed: {(proc.stdout + proc.stderr)[-2000:]}")
    if not os.path.exists(out_om + ".om"):
        raise RuntimeError(f"om output missing: {out_om}.om")

def list_deploy_types():
    return {"ok": True, "types": DEPLOY_TYPES}

def list_convert_formats():
    return {"ok": True, "formats": CONVERT_FORMATS}

def list_services():
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM deploy_services ORDER BY created_at DESC").fetchall()
    db.close()
    return {"ok": True, "services": [dict(r) for r in rows]}

def create_service(name: str, model_name: str, deploy_type: str, config: dict = None):
    init_db()
    dt = next((d for d in DEPLOY_TYPES if d["key"] == deploy_type), None)
    if not dt:
        return {"ok": False, "error": f"deploy type not found: {deploy_type}"}

    config = config or {}
    model_path = _find_model_file(model_name)
    if not model_path:
        return {"ok": False, "error": f"model file not found: {model_name}"}

    service_id = f"SVC-{int(time.time()) % 100000}"
    port = int(config.get("port", 9000 + (int(time.time()) % 500)))
    deployed_dir = os.path.join(WORKSPACE_ROOT, "deployed")
    os.makedirs(deployed_dir, exist_ok=True)

    infer_script = os.path.join(deployed_dir, f"{service_id}_infer.py")
    script_content = f'''#!/usr/bin/env python3
import sys, os, json, base64, io, time
sys.path.insert(0, os.environ.get("PLATFORM_DEPLOY_ROOT", "/home/user/ops-platform") + "/backend")
import numpy as np
import cv2
from fastapi import FastAPI, UploadFile, File
from pydantic import BaseModel
import uvicorn

app = FastAPI()
_model = None
_load_t0 = time.time()

def _load():
    global _model
    from ultralytics import YOLO
    _model = YOLO(r"{model_path}")
    return _model

class InferResp(BaseModel):
    ok: bool = True
    detections: list = []
    fps: float = 0
    latency_ms: float = 0

@app.on_event("startup")
async def startup():
    _load()

@app.get("/v1/health")
async def health():
    return {{"ok": True, "model": "{model_name}", "loaded": _model is not None}}

@app.post("/v1/infer", response_model=InferResp)
async def infer(file: UploadFile = File(...)):
    t0 = time.time()
    img_bytes = await file.read()
    arr = np.frombuffer(img_bytes, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    results = _model(img, verbose=False)
    dets = []
    for r in results:
        for box in r.boxes:
            dets.append({{
                "cls": int(box.cls[0]), "conf": float(box.conf[0]),
                "xyxy": [float(x) for x in box.xyxy[0]]
            }})
    lat_ms = (time.time() - t0) * 1000
    fps = 1000 / lat_ms if lat_ms > 0 else 0
    return InferResp(detections=dets, fps=round(fps, 2), latency_ms=round(lat_ms, 2))

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port={port}, log_level="warning")
'''
    with open(infer_script, "w") as f:
        f.write(script_content)

    log_file = os.path.join(deployed_dir, f"{service_id}.log")
    pid_file = os.path.join(deployed_dir, f"{service_id}.pid")
    log_fp = open(log_file, "w")
    proc = subprocess.Popen(
        [sys.executable, infer_script],
        stdout=log_fp, stderr=subprocess.STDOUT,
        cwd=deployed_dir,
    )
    with open(pid_file, "w") as f:
        f.write(str(proc.pid))
    time.sleep(3)
    alive = proc.poll() is None
    status = "running" if alive else "failed"

    db = _get_db()
    db.execute(
        """INSERT INTO deploy_services (id, name, model_name, deploy_type, chip, status, endpoint, port,
           input_shape, batch_size, precision, fps, latency_ms, config, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (service_id, name, model_name, deploy_type, dt["chip"], status,
         f"http://127.0.0.1:{port}/v1/infer", port,
         json.dumps(config.get("input_shape", [1, 3, 640, 640])),
         config.get("batch_size", 1), config.get("precision", "FP16"),
         None, None,
         json.dumps(config), time.time(), time.time()),
    )
    db.commit()
    db.close()
    return {"ok": alive, "service_id": service_id, "status": status,
            "endpoint": f"http://127.0.0.1:{port}/v1/infer", "port": port,
            "pid": proc.pid if alive else None,
            "deploy_dir": deployed_dir, "log": log_file}

def stop_service(service_id: str):
    init_db()
    deployed_dir = os.path.join(WORKSPACE_ROOT, "deployed")
    pid_file = os.path.join(deployed_dir, f"{service_id}.pid")
    pid = None
    if os.path.exists(pid_file):
        with open(pid_file) as f:
            pid = int(f.read().strip())
    if pid:
        try:
            os.kill(pid, 15)
        except ProcessLookupError:
            pass
    db = _get_db()
    db.execute("UPDATE deploy_services SET status='stopped', updated_at=? WHERE id=?", (time.time(), service_id))
    db.commit()
    db.close()
    return {"ok": True, "pid": pid}

def delete_service(service_id: str):
    init_db()
    db = _get_db()
    db.execute("DELETE FROM deploy_services WHERE id=?", (service_id,))
    db.commit()
    db.close()
    return {"ok": True}

def list_convert_tasks():
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM convert_tasks ORDER BY created_at DESC").fetchall()
    db.close()
    return {"ok": True, "tasks": [dict(r) for r in rows]}

def create_convert_task(model_name: str, format_key: str, config: dict = None):
    init_db()
    fmt = next((f for f in CONVERT_FORMATS if f["key"] == format_key), None)
    if not fmt:
        return {"ok": False, "error": f"format not found: {format_key}"}

    config = config or {}
    task_id = f"CVT-{int(time.time()) % 100000}"
    model_path = _find_model_file(model_name)
    if not model_path:
        return {"ok": False, "error": f"model file not found: {model_name}"}

    stem = os.path.splitext(os.path.basename(model_name))[0]
    out_onnx = os.path.join(WORKSPACE_ROOT, "onnx", f"{stem}.onnx")
    out_om = os.path.join(WORKSPACE_ROOT, "om", f"{stem}.om")

    db = _get_db()
    db.execute(
        """INSERT INTO convert_tasks (id, model_name, src_format, dst_format, status, input_path,
           output_path, file_size_mb, config, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)""",
        (task_id, model_name, fmt["src"], fmt["dst"], "running", str(model_path), "", 0,
         json.dumps(config), time.time()),
    )
    db.commit()
    db.close()

    try:
        imgsz = int(config.get("imgsz", 640))
        output_file = None
        if fmt["dst"] == "onnx":
            _export_onnx(str(model_path), out_onnx, imgsz=imgsz)
            output_file = out_onnx
        elif fmt["dst"] == "om":
            if fmt["src"] == "pytorch":
                _export_onnx(str(model_path), out_onnx, imgsz=imgsz)
                _atc_convert(out_onnx, out_om, imgsz=imgsz)
            elif fmt["src"] == "onnx":
                _atc_convert(str(model_path), out_om, imgsz=imgsz)
            else:
                raise RuntimeError(f"unsupported src format: {fmt['src']}")
            output_file = out_om + ".om"
        else:
            raise RuntimeError(f"unsupported dst format: {fmt['dst']}")

        file_size_mb = round(os.path.getsize(output_file) / 1024 / 1024, 2)

        db = _get_db()
        db.execute(
            "UPDATE convert_tasks SET status='completed', output_path=?, file_size_mb=?, finished_at=? WHERE id=?",
            (output_file, file_size_mb, time.time(), task_id),
        )
        db.commit()
        db.close()

        return {
            "ok": True, "task_id": task_id, "status": "completed",
            "input_path": str(model_path), "output_path": output_file,
            "file_size_mb": file_size_mb,
        }
    except Exception as e:
        db = _get_db()
        db.execute("UPDATE convert_tasks SET status='failed', finished_at=? WHERE id=?",
                   (time.time(), task_id))
        db.commit()
        db.close()
        return {"ok": False, "error": f"model convert failed: {str(e)[:300]}", "task_id": task_id}