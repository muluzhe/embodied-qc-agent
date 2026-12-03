"""训练作业管理 —— SQLite 存储 + 后台 subprocess 执行。"""
from __future__ import annotations

import asyncio
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
from dataclasses import dataclass, asdict
from datetime import datetime
from typing import Any

_DB_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "yolo_jobs.db")
_WORKSPACE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")


def _ensure_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS yolo_jobs (
            job_id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            model TEXT,
            data TEXT,
            epochs INTEGER,
            batch INTEGER,
            imgsz INTEGER,
            created_at TEXT,
            started_at TEXT,
            finished_at TEXT,
            pid INTEGER,
            save_dir TEXT,
            error TEXT,
            model_name TEXT
        )
    """)
    try:
        conn.execute("ALTER TABLE yolo_jobs ADD COLUMN model_name TEXT")
    except sqlite3.OperationalError:
        pass
    conn.commit()
    conn.close()


@dataclass
class JobInfo:
    job_id: str
    status: str
    model: str = ""
    data: str = ""
    epochs: int = 50
    batch: int = 8
    imgsz: int = 640
    created_at: str = ""
    started_at: str = ""
    finished_at: str = ""
    pid: int = 0
    save_dir: str = ""
    error: str = ""
    model_name: str = ""


def _check_process_status(job: dict) -> dict:
    """进程退出后检查日志判断成功/失败，更新数据库。"""
    if job["status"] != "running" or not job["pid"]:
        return job
    try:
        os.kill(job["pid"], 0)
        return job
    except (ProcessLookupError, PermissionError):
        pass
    log_path = os.path.join(_WORKSPACE, f"{job['job_id']}.log")
    new_status = "failed"
    new_error = "process disappeared"
    if os.path.exists(log_path):
        with open(log_path, "r", errors="replace") as f:
            log_content = f.read()
        if "Training complete" in log_content:
            new_status = "completed"
            new_error = ""
        elif "ERROR:" in log_content:
            err_line = [l for l in log_content.split("\n") if "ERROR:" in l]
            new_status = "failed"
            new_error = err_line[-1].replace("ERROR:", "").strip()[:200] if err_line else "training error"
    now = datetime.now().isoformat()
    conn = sqlite3.connect(_DB_PATH)
    conn.execute("UPDATE yolo_jobs SET status=?, finished_at=?, error=? WHERE job_id=?",
                 (new_status, now, new_error, job["job_id"]))
    conn.commit()
    conn.close()
    job["status"] = new_status
    job["error"] = new_error
    if new_status == "completed":
        job["finished_at"] = now
    return job


def list_jobs(status: str = "", keyword: str = "") -> list[dict]:
    _ensure_db()
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT * FROM yolo_jobs ORDER BY created_at DESC LIMIT 100").fetchall()
    conn.close()
    jobs = [dict(r) for r in rows]
    if status:
        jobs = [j for j in jobs if j["status"] == status]
    if keyword:
        jobs = [j for j in jobs if keyword.lower() in j.get("job_id", "").lower() or keyword.lower() in j.get("model", "").lower()]
    for j in jobs:
        _check_process_status(j)
    return jobs


def get_job(job_id: str) -> dict | None:
    _ensure_db()
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT * FROM yolo_jobs WHERE job_id = ?", (job_id,)).fetchone()
    conn.close()
    if not row:
        return None
    job = dict(row)
    return _check_process_status(job)


def submit_job(model: str, data: str, epochs: int, batch: int, imgsz: int, model_name: str = "") -> dict:
    _ensure_db()
    job_id = f"job_{int(time.time())}_{os.getpid()}"
    now = datetime.now().isoformat()
    conn = sqlite3.connect(_DB_PATH)
    conn.execute(
        "INSERT INTO yolo_jobs (job_id, status, model, data, epochs, batch, imgsz, created_at, model_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (job_id, "pending", model, data, epochs, batch, imgsz, now, model_name),
    )
    conn.commit()
    conn.close()
    _start_job(job_id, model, data, epochs, batch, imgsz, model_name)
    return {"job_id": job_id, "status": "running"}


def _start_job(job_id: str, model: str, data: str, epochs: int, batch: int, imgsz: int, model_name: str = ""):
    runner = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools", "yolo_runner.py")
    log_path = os.path.join(_WORKSPACE, f"{job_id}.log")
    save_dir = os.path.join(_WORKSPACE, job_id)
    os.makedirs(save_dir, exist_ok=True)

    cmd = [sys.executable, runner, "train_bg", job_id, model, data, str(epochs), str(imgsz), str(batch), save_dir, log_path, model_name]
    log_file = open(log_path, "w", buffering=1)
    proc = subprocess.Popen(cmd, stdout=log_file, stderr=subprocess.STDOUT, start_new_session=True)

    now = datetime.now().isoformat()
    conn = sqlite3.connect(_DB_PATH)
    conn.execute(
        "UPDATE yolo_jobs SET status=?, started_at=?, pid=?, save_dir=? WHERE job_id=?",
        ("running", now, proc.pid, save_dir, job_id),
    )
    conn.commit()
    conn.close()


def cancel_job(job_id: str) -> dict:
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    if job["status"] != "running":
        return {"ok": False, "error": f"job is {job['status']}, cannot cancel"}
    pid = job.get("pid", 0)
    if pid:
        try:
            os.killpg(os.getpgid(pid), 9)
        except (ProcessLookupError, PermissionError):
            pass
    now = datetime.now().isoformat()
    conn = sqlite3.connect(_DB_PATH)
    conn.execute("UPDATE yolo_jobs SET status=?, finished_at=? WHERE job_id=?", ("cancelled", now, job_id))
    conn.commit()
    conn.close()
    return {"ok": True, "job_id": job_id, "status": "cancelled"}


def get_job_logs(job_id: str, tail: int = 200) -> dict:
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    log_path = os.path.join(_WORKSPACE, f"{job_id}.log")
    if not os.path.exists(log_path):
        return {"ok": True, "logs": "", "job_id": job_id}
    with open(log_path, "r", errors="replace") as f:
        content = f.read()
    content = re.sub(r'\x1b\[[0-9;]*[mK]', '', content)
    content = content.replace('\r\n', '\n').replace('\r', '\n')
    content = re.sub(r'<<<RESULT>>>.*?<<<END>>>', '', content, flags=re.DOTALL)

    noise_patterns = [
        r'^/usr/local/Ascend/.*SyntaxWarning',
        r'^/usr/local/Ascend/.*invalid escape',
        r'.*UserWarning',
        r'.*TypedStorage',
        r'^\s*warnings\.warn',
        r'^\s*if self\.device\.type',
        r'^\s*match = re\.search',
        r'^\s*"""$',
        r'^\s*$\'\'\'$',
        r'SyntaxWarning: invalid escape sequence',
        r'TypedStorage is deprecated',
    ]
    lines = content.split('\n')
    filtered = []
    for line in lines:
        if any(re.search(p, line) for p in noise_patterns):
            continue
        filtered.append(line)

    while filtered and not filtered[0].strip():
        filtered.pop(0)

    return {"ok": True, "logs": '\n'.join(filtered[-tail:]), "total_lines": len(filtered)}


def get_job_metrics(job_id: str) -> dict:
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    save_dir = job.get("save_dir", "")
    if not save_dir or not os.path.isdir(save_dir):
        return {"ok": False, "error": "no save_dir"}
    csv_path = None
    for root, _dirs, files in os.walk(save_dir):
        if "results.csv" in files:
            csv_path = os.path.join(root, "results.csv")
            break
    if not csv_path or not os.path.exists(csv_path):
        return {"ok": False, "error": "no results.csv yet"}
    import csv
    rows = []
    with open(csv_path, "r") as f:
        reader = csv.DictReader(f)
        for row in reader:
            parsed = {}
            for k, v in row.items():
                k = k.strip()
                try:
                    parsed[k] = float(v)
                except (ValueError, TypeError):
                    parsed[k] = v
            rows.append(parsed)
    return {"ok": True, "job_id": job_id, "epochs": len(rows), "metrics": rows}


def _classify_file(name: str) -> str:
    lower = name.lower()
    if lower.endswith((".png", ".jpg", ".jpeg", ".gif", ".bmp", ".svg", ".webp")):
        return "image"
    if lower.endswith((".pt", ".pth", ".ckpt", ".onnx", ".engine", ".om")):
        return "model"
    if lower.endswith((".csv",)):
        return "csv"
    if lower.endswith((".yaml", ".yml", ".json", ".txt", ".log", ".cfg", ".ini", ".conf")):
        return "text"
    return "other"


def list_artifacts(job_id: str) -> dict:
    """列出训练产物文件。"""
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    save_dir = job.get("save_dir", "")
    if not save_dir or not os.path.isdir(save_dir):
        return {"ok": False, "error": "no save_dir"}
    artifacts = []
    for root, dirs, files in os.walk(save_dir):
        dirs.sort()
        for fname in sorted(files):
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, save_dir).replace("\\", "/")
            try:
                st = os.stat(full)
            except OSError:
                continue
            artifacts.append({
                "name": fname,
                "rel_path": rel,
                "size": st.st_size,
                "category": _classify_file(fname),
                "mtime": datetime.fromtimestamp(st.st_mtime).isoformat(),
            })
    return {"ok": True, "job_id": job_id, "save_dir": save_dir, "artifacts": artifacts}


def get_artifact(job_id: str, rel_path: str) -> dict:
    """读取训练产物文件内容（文本类返回 content，图片/模型类返回路径信息）。"""
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    save_dir = job.get("save_dir", "")
    if not save_dir or not os.path.isdir(save_dir):
        return {"ok": False, "error": "no save_dir"}
    full = os.path.normpath(os.path.join(save_dir, rel_path))
    if not full.startswith(os.path.normpath(save_dir)):
        return {"ok": False, "error": "invalid path"}
    if not os.path.exists(full) or not os.path.isfile(full):
        return {"ok": False, "error": "file not found"}
    category = _classify_file(rel_path)
    st = os.stat(full)
    result = {
        "ok": True,
        "job_id": job_id,
        "rel_path": rel_path,
        "category": category,
        "size": st.st_size,
        "full_path": full,
    }
    if category in ("text", "csv"):
        try:
            with open(full, "r", errors="replace") as f:
                result["content"] = f.read()
        except Exception as e:
            result["ok"] = False
            result["error"] = str(e)
    return result