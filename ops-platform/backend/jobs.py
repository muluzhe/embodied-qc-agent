"""训练作业管理 —— SQLite 存储 + 子进程训练。"""
from __future__ import annotations

import os
import sys
import time
import uuid
import json
import sqlite3
import subprocess
import signal

_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _BACKEND_DIR)

_PROJECT_ROOT = os.path.dirname(_BACKEND_DIR)
WORKSPACE_ROOT = os.path.join(_PROJECT_ROOT, "workspace")
JOBS_DIR = os.path.join(WORKSPACE_ROOT, "jobs")

_DB_PATH = os.path.join(WORKSPACE_ROOT, "yolo_jobs.db")
_RUN_TRAIN_SCRIPT = os.path.join(_BACKEND_DIR, "run_train.py")


def _get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _init_db() -> None:
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS yolo_jobs (
            job_id      TEXT PRIMARY KEY,
            model       TEXT,
            data        TEXT,
            epochs      INTEGER,
            batch       INTEGER,
            imgsz       INTEGER,
            model_name  TEXT,
            status      TEXT DEFAULT 'pending',
            pid         INTEGER,
            save_dir    TEXT,
            log_path    TEXT,
            tm_id       TEXT,
            created_at  REAL,
            finished_at REAL
        )
        """
    )
    db.commit()
    db.close()


def _row_to_dict(row: sqlite3.Row) -> dict:
    if not row:
        return None
    d = {k: row[k] for k in row.keys()}
    for k in ("created_at", "finished_at"):
        v = d.get(k)
        if isinstance(v, (int, float)) and v:
            d[k] = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(v))
    return d


def _sync_status(db: sqlite3.Connection) -> None:
    rows = db.execute(
        "SELECT job_id, pid, status, save_dir FROM yolo_jobs WHERE status IN ('running','pending')"
    ).fetchall()
    for r in rows:
        pid = r["pid"]
        if not pid:
            continue
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            import glob as _glob
            save_dir = r["save_dir"] or ""
            csv_ok = wt_ok = False
            if save_dir and os.path.isdir(save_dir):
                # ultralytics 在 name 冲突时会生成 train、train-2 … 等子目录，需通配查找
                csv_ok = bool(_glob.glob(os.path.join(save_dir, "*", "results.csv")))
                wt_ok = bool(_glob.glob(os.path.join(save_dir, "*", "weights", "best.pt")))
                if not (csv_ok or wt_ok):
                    csv_ok = os.path.exists(os.path.join(save_dir, "results.csv"))
                    wt_ok = os.path.exists(os.path.join(save_dir, "weights", "best.pt"))
            new_status = "completed" if (csv_ok or wt_ok) else "failed"
            db.execute(
                "UPDATE yolo_jobs SET status=?, finished_at=? WHERE job_id=?",
                (new_status, time.time(), r["job_id"]),
            )
        except PermissionError:
            pass


def list_jobs(status: str = "", keyword: str = "") -> list[dict]:
    _init_db()
    db = _get_db()
    _sync_status(db)
    db.commit()
    sql = "SELECT * FROM yolo_jobs"
    clauses: list[str] = []
    params: list = []
    if status:
        clauses.append("status = ?")
        params.append(status)
    if keyword:
        clauses.append("(job_id LIKE ? OR model LIKE ? OR model_name LIKE ?)")
        params.extend([f"%{keyword}%"] * 3)
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY created_at DESC"
    rows = db.execute(sql, params).fetchall()
    db.close()
    return [_row_to_dict(r) for r in rows]


def get_job(job_id: str) -> dict | None:
    _init_db()
    db = _get_db()
    _sync_status(db)
    db.commit()
    row = db.execute("SELECT * FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    db.close()
    return _row_to_dict(row)


def submit_job(
    model: str,
    data: str,
    epochs: int,
    batch: int,
    imgsz: int,
    model_name: str = "",
    workers: int = 8,
    tm_id: str = "",
) -> dict:
    _init_db()
    job_id = f"job-{uuid.uuid4().hex[:8]}"
    save_dir = os.path.join(JOBS_DIR, job_id)
    log_path = os.path.join(save_dir, "train.log")
    os.makedirs(save_dir, exist_ok=True)

    cmd = [
        sys.executable,
        _RUN_TRAIN_SCRIPT,
        job_id,
        model,
        data,
        str(epochs),
        str(imgsz),
        str(batch),
        save_dir,
        log_path,
        model_name,
        str(workers),
    ]

    log_fp = open(log_path, "w")
    proc = subprocess.Popen(
        cmd,
        stdout=log_fp,
        stderr=subprocess.STDOUT,
        cwd=_BACKEND_DIR,
        start_new_session=True,
    )

    db = _get_db()
    db.execute(
        """
        INSERT INTO yolo_jobs
            (job_id, model, data, epochs, batch, imgsz, model_name,
             status, pid, save_dir, log_path, tm_id, created_at)
        VALUES (?,?,?,?,?,?,?, 'running', ?, ?, ?, ?, ?)
        """,
        (
            job_id, model, data, epochs, batch, imgsz, model_name,
            proc.pid, save_dir, log_path, tm_id, time.time(),
        ),
    )
    db.commit()
    db.close()
    return {"ok": True, "job_id": job_id, "pid": proc.pid}


def cancel_job(job_id: str) -> dict:
    _init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "job not found"}
    pid = row["pid"]
    if pid:
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        except Exception:
            try:
                os.kill(pid, signal.SIGTERM)
            except Exception:
                pass
    db.execute(
        "UPDATE yolo_jobs SET status='cancelled', finished_at=? WHERE job_id=?",
        (time.time(), job_id),
    )
    db.commit()
    db.close()
    return {"ok": True}


def get_job_logs(job_id: str, tail: int = 200) -> dict:
    _init_db()
    db = _get_db()
    row = db.execute("SELECT log_path FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "job not found"}
    log_path = row["log_path"]
    if not log_path or not os.path.exists(log_path):
        return {"ok": True, "logs": ""}
    try:
        with open(log_path, "r", errors="replace") as f:
            lines = f.readlines()
        return {"ok": True, "logs": "".join(lines[-tail:])}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def get_job_metrics(job_id: str) -> dict:
    _init_db()
    db = _get_db()
    row = db.execute("SELECT save_dir FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "job not found"}
    csv_path = os.path.join(row["save_dir"], "train", "results.csv")
    if not os.path.exists(csv_path):
        return {"ok": True, "metrics": [], "epochs": 0}
    try:
        import csv as csv_mod
        with open(csv_path, "r") as f:
            reader = csv_mod.DictReader(f)
            rows = list(reader)
        return {"ok": True, "metrics": rows, "epochs": len(rows)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def list_artifacts(job_id: str) -> dict:
    _init_db()
    db = _get_db()
    row = db.execute("SELECT save_dir FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "job not found"}
    save_dir = row["save_dir"]
    if not save_dir or not os.path.isdir(save_dir):
        return {"ok": True, "artifacts": []}
    files: list[dict] = []
    for root, _dirs, fnames in os.walk(save_dir):
        for fname in fnames:
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, save_dir)
            size = os.path.getsize(full)
            ext = os.path.splitext(fname)[1].lower()
            if ext in (".png", ".jpg", ".jpeg", ".bmp"):
                category = "image"
            elif ext == ".pt":
                category = "model"
            elif ext in (".csv", ".txt", ".yaml", ".json", ".log"):
                category = "text"
            else:
                category = "other"
            files.append(
                {
                    "name": fname,
                    "rel_path": rel,
                    "size": size,
                    "category": category,
                    "mtime": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(full))),
                }
            )
    files.sort(key=lambda x: x["rel_path"])
    return {"ok": True, "artifacts": files}


def get_artifact(job_id: str, path: str = "") -> dict:
    _init_db()
    db = _get_db()
    row = db.execute("SELECT save_dir FROM yolo_jobs WHERE job_id=?", (job_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "job not found"}
    save_dir = row["save_dir"]
    if not save_dir or not path:
        return {"ok": False, "error": "invalid path"}
    full_path = os.path.normpath(os.path.join(save_dir, path))
    # 修复：前缀比较补齐 os.sep，防止兄弟目录前缀绕过
    # （如 save_dir=/d/abc 时 ../abcd/x 曾可通过 startswith 检查）
    norm_save = os.path.normpath(save_dir)
    if full_path != norm_save and not full_path.startswith(norm_save + os.sep):
        return {"ok": False, "error": "path traversal denied"}
    if not os.path.exists(full_path):
        return {"ok": False, "error": "file not found"}
    ext = os.path.splitext(full_path)[1].lower()
    if ext in (".png", ".jpg", ".jpeg", ".bmp"):
        category = "image"
    elif ext == ".pt":
        category = "model"
    elif ext in (".csv", ".txt", ".yaml", ".json", ".log"):
        category = "text"
        try:
            with open(full_path, "r", errors="replace") as f:
                return {"ok": True, "category": "text", "content": f.read(), "rel_path": path}
        except Exception as e:
            return {"ok": False, "error": str(e)}
    else:
        category = "other"
    return {"ok": True, "category": category, "full_path": full_path, "rel_path": path}