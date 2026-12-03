"""报表导出 —— 审计日志 / 设备监控 / 任务数据导出为 CSV 或 Excel。

- CSV：标准库实现，带 BOM（utf-8-sig）便于 Excel 直接打开中文。
- Excel：使用 openpyxl 生成 xlsx（依赖缺失时抛出可读错误）。
- 另提供定时报表生成（generate_report），供 APScheduler 周期调用。
"""
from __future__ import annotations

import csv
import io
import os
import sqlite3
from datetime import datetime


def _timestamp() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S")


def _fmt_time(ts) -> str:
    try:
        return datetime.fromtimestamp(float(ts)).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return ""


def to_csv(headers, rows) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(headers)
    w.writerows(rows)
    return buf.getvalue().encode("utf-8-sig")


def to_xlsx(headers, rows, sheet: str = "report") -> bytes:
    from openpyxl import Workbook  # 依赖：openpyxl
    wb = Workbook()
    ws = wb.active
    ws.title = (sheet or "report")[:31]
    ws.append(list(headers))
    for r in rows:
        ws.append(list(r))
    bio = io.BytesIO()
    wb.save(bio)
    return bio.getvalue()


def build(headers, rows, fmt: str = "csv"):
    """返回 (content_bytes, mime, ext)。"""
    fmt = (fmt or "csv").lower()
    if fmt in ("xlsx", "excel"):
        return (
            to_xlsx(headers, rows),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xlsx",
        )
    return (to_csv(headers, rows), "text/csv; charset=utf-8", "csv")


AUDIT_HEADERS = ["id", "user_id", "username", "action", "perm_key",
                 "target_type", "target_id", "ip_address", "result", "detail", "created_at"]

MONITOR_HEADERS = ["ts", "time", "chip_index", "name", "health", "utilization",
                   "memory_used_mb", "memory_total_mb", "temperature_c", "power_w"]

TASK_HEADERS = ["task_id", "task_type", "name", "status", "pid", "started_at", "finished_at"]


def collect_audit(limit: int = 5000):
    import auth
    logs = auth.list_audit_logs(limit=limit)
    rows = [[dict(l).get(h, "") for h in AUDIT_HEADERS] for l in logs]
    return AUDIT_HEADERS, rows


async def collect_monitor(minutes: int = 1440, chip_index: int = -1):
    from db.metrics_db import query_records
    recs = await query_records(minutes=minutes, chip_index=chip_index)
    rows = []
    for r in recs:
        rows.append([
            r.get("ts"), _fmt_time(r.get("ts")), r.get("chip_index"), r.get("name"),
            r.get("health"), r.get("utilization"), r.get("memory_used_mb"),
            r.get("memory_total_mb"), r.get("temperature_c"), r.get("power_w"),
        ])
    return MONITOR_HEADERS, rows


def collect_tasks(limit: int = 1000):
    import task_monitor
    db = sqlite3.connect(task_monitor._DB_PATH)
    db.row_factory = sqlite3.Row
    try:
        rows_db = db.execute(
            "SELECT * FROM tasks ORDER BY started_at DESC LIMIT ?", (limit,)
        ).fetchall()
    finally:
        db.close()
    rows = []
    for r in rows_db:
        d = dict(r)
        d["started_at"] = _fmt_time(d.get("started_at"))
        d["finished_at"] = _fmt_time(d.get("finished_at"))
        rows.append([d.get(h, "") for h in TASK_HEADERS])
    return TASK_HEADERS, rows


async def generate_report(out_dir: str | None = None, fmt: str = "xlsx") -> str:
    """生成定时报表（审计日志），返回文件路径。"""
    headers, rows = collect_audit()
    content, _mime, ext = build(headers, rows, fmt)
    if not out_dir:
        out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "reports")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"audit-report-{_timestamp()}.{ext}")
    with open(path, "wb") as f:
        f.write(content)
    return path