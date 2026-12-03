"""任务资源监控 —— 算子/训练运行时采集 CPU/内存/NPU 指标，联动监控大盘。"""
from __future__ import annotations

import os
import time
import uuid
import sqlite3
import threading
from pathlib import Path

try:
    import psutil
    _HAS_PSUTIL = True
except ImportError:
    _HAS_PSUTIL = False

_DB_PATH = str(Path(__file__).resolve().parent.parent / "data" / "task_monitor.db")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    task_id TEXT PRIMARY KEY,
    task_type TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'running',
    pid INTEGER,
    detail TEXT,
    started_at REAL NOT NULL,
    finished_at REAL
);
CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    ts REAL NOT NULL,
    cpu_percent REAL,
    mem_percent REAL,
    mem_used_mb REAL,
    mem_total_mb REAL,
    npu_util REAL,
    npu_hbm_used_mb REAL,
    npu_hbm_total_mb REAL,
    npu_temp REAL,
    npu_power_w REAL,
    npu_health TEXT
);
CREATE INDEX IF NOT EXISTS idx_snap_ts ON snapshots(task_id, ts);
"""


def _get_db():
    conn = sqlite3.connect(_DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.executescript(_SCHEMA)
    db.commit()
    db.close()


def _prune_tasks(max_per_type: int = 20):
    """按任务类型各保留最近的 max_per_type 条非运行中记录，删除更早的记录及其快照。"""
    init_db()
    db = _get_db()
    rows = db.execute(
        "SELECT task_id, task_type FROM tasks WHERE status != 'running' ORDER BY started_at DESC"
    ).fetchall()
    counts: dict[str, int] = {}
    to_delete = []
    for r in rows:
        t = r["task_type"]
        counts[t] = counts.get(t, 0) + 1
        if counts[t] > max_per_type:
            to_delete.append(r["task_id"])
    for tid in to_delete:
        db.execute("DELETE FROM snapshots WHERE task_id=?", (tid,))
        db.execute("DELETE FROM tasks WHERE task_id=?", (tid,))
    db.commit()
    db.close()
    return len(to_delete)


def start_task(task_type: str, name: str, pid: int | None = None, detail: str = "") -> str:
    init_db()
    task_id = f"{task_type}-{uuid.uuid4().hex[:8]}"
    db = _get_db()
    db.execute(
        "INSERT INTO tasks (task_id, task_type, name, status, pid, detail, started_at) VALUES (?,?,?,?,?,?,?)",
        (task_id, task_type, name, "running", pid, detail, time.time()),
    )
    db.commit()
    db.close()
    _start_collector(task_id, pid)
    _prune_tasks()
    return task_id


def end_task(task_id: str, status: str = "completed"):
    db = _get_db()
    db.execute("UPDATE tasks SET status=?, finished_at=? WHERE task_id=?", (status, time.time(), task_id))
    db.commit()
    db.close()
    _stop_collector(task_id)


def _collect_snapshot(task_id: str, pid: int | None):
    snap = {"task_id": task_id, "ts": time.time()}

    if _HAS_PSUTIL:
        try:
            snap["cpu_percent"] = psutil.cpu_percent(interval=0.5)
            vm = psutil.virtual_memory()
            snap["mem_percent"] = vm.percent
            snap["mem_used_mb"] = round(vm.used / 1048576, 1)
            snap["mem_total_mb"] = round(vm.total / 1048576, 1)
        except Exception:
            pass
        if pid:
            try:
                p = psutil.Process(pid)
                snap["proc_cpu"] = p.cpu_percent(interval=0.3)
                pm = p.memory_info()
                snap["proc_mem_mb"] = round(pm.rss / 1048576, 1)
            except Exception:
                pass

    # 加速卡快照：走设备抽象层，NPU / GPU 自动适配
    try:
        from accel import get_client
        devices = get_client().devices_sync(-1)
        if devices:
            d = devices[0]
            snap["npu_util"] = d.utilization
            snap["npu_hbm_used_mb"] = d.memory_used_mb
            snap["npu_hbm_total_mb"] = d.memory_total_mb
            snap["npu_temp"] = d.temperature_c
            snap["npu_power_w"] = d.power_w
            snap["npu_health"] = d.health
    except Exception:
        pass

    db = _get_db()
    db.execute(
        """INSERT INTO snapshots (task_id, ts, cpu_percent, mem_percent, mem_used_mb, mem_total_mb,
           npu_util, npu_hbm_used_mb, npu_hbm_total_mb, npu_temp, npu_power_w)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
        (snap.get("task_id"), snap["ts"], snap.get("cpu_percent"), snap.get("mem_percent"),
         snap.get("mem_used_mb"), snap.get("mem_total_mb"), snap.get("npu_util"),
         snap.get("npu_hbm_used_mb"), snap.get("npu_hbm_total_mb"), snap.get("npu_temp"),
         snap.get("npu_power_w")),
    )
    db.commit()
    db.close()


_collectors: dict[str, threading.Thread] = {}
_stop_flags: dict[str, bool] = {}


def _start_collector(task_id: str, pid: int | None):
    _stop_flags[task_id] = False

    def loop():
        while not _stop_flags.get(task_id, True):
            try:
                _collect_snapshot(task_id, pid)
            except Exception:
                pass
            time.sleep(2.0)

    t = threading.Thread(target=loop, daemon=True)
    _collectors[task_id] = t
    t.start()


def _stop_collector(task_id: str):
    _stop_flags[task_id] = True
    _collectors.pop(task_id, None)


def cleanup_stale_tasks():
    """清理残留任务：检查 running 状态的任务进程是否还存活，不存活则标记完成。"""
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM tasks WHERE status='running'").fetchall()
    cleaned = []
    for r in rows:
        tid = r["task_id"]
        pid = r["pid"]
        snap_row = db.execute(
            "SELECT * FROM snapshots WHERE task_id=? ORDER BY ts DESC LIMIT 1", (tid,)
        ).fetchone()
        should_end = False
        reason = ""
        if pid and _HAS_PSUTIL:
            try:
                if not psutil.pid_exists(pid):
                    should_end = True
                    reason = "process not found"
            except Exception:
                pass
        if snap_row and time.time() - snap_row["ts"] > 300:
            should_end = True
            reason = "no snapshot for 5+ minutes"
        if not snap_row and time.time() - r["started_at"] > 60:
            should_end = True
            reason = "no snapshots ever collected"
        if should_end:
            db.execute("UPDATE tasks SET status='completed', finished_at=? WHERE task_id=?",
                       (time.time(), tid))
            _stop_collector(tid)
            cleaned.append({"task_id": tid, "reason": reason})
    if cleaned:
        db.commit()
    db.close()
    return cleaned


def get_active_tasks() -> list[dict]:
    cleanup_stale_tasks()
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM tasks WHERE status='running' ORDER BY started_at DESC").fetchall()
    result = []
    for r in rows:
        task = dict(r)
        snap_row = db.execute(
            "SELECT * FROM snapshots WHERE task_id=? ORDER BY ts DESC LIMIT 1", (r["task_id"],)
        ).fetchone()
        task["latest_snapshot"] = dict(snap_row) if snap_row else None
        task["duration_sec"] = round(time.time() - r["started_at"], 1)
        result.append(task)
    db.close()
    return result


def get_task_snapshots(task_id: str, limit: int = 100) -> list[dict]:
    init_db()
    db = _get_db()
    rows = db.execute(
        "SELECT * FROM snapshots WHERE task_id=? ORDER BY ts DESC LIMIT ?", (task_id, limit)
    ).fetchall()
    db.close()
    return [dict(r) for r in rows]


def get_recent_tasks(limit: int = 20) -> list[dict]:
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM tasks ORDER BY started_at DESC LIMIT ?", (limit,)).fetchall()
    result = []
    for r in rows:
        task = dict(r)
        if r["status"] == "running":
            snap_row = db.execute(
                "SELECT * FROM snapshots WHERE task_id=? ORDER BY ts DESC LIMIT 1", (r["task_id"],)
            ).fetchone()
        else:
            snap_row = db.execute(
                "SELECT * FROM snapshots WHERE task_id=? ORDER BY npu_util DESC LIMIT 1", (r["task_id"],)
            ).fetchone()
        task["latest_snapshot"] = dict(snap_row) if snap_row else None
        if r["status"] == "running":
            task["duration_sec"] = round(time.time() - r["started_at"], 1)
        elif r["finished_at"]:
            task["duration_sec"] = round(r["finished_at"] - r["started_at"], 1)
        result.append(task)
    db.close()
    return result