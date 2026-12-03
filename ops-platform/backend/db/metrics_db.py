"""SQLite 指标存储 —— 设备监控历史数据。"""
from __future__ import annotations

import aiosqlite
import os
import time
from typing import Any

_DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


def _resolve_db_path() -> str:
    """数据库路径：新名称优先；若仅存在旧名称文件则沿用，避免历史数据丢失。"""
    new = os.path.join(_DATA_DIR, "device_metrics.db")
    old = os.path.join(_DATA_DIR, "npu_metrics.db")
    if not os.path.exists(new) and os.path.exists(old):
        return old
    return new


_DB_PATH = _resolve_db_path()

_SCHEMA = """
CREATE TABLE IF NOT EXISTS device_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    chip_index INTEGER NOT NULL,
    name TEXT NOT NULL,
    health TEXT NOT NULL,
    utilization REAL NOT NULL,
    memory_used_mb INTEGER NOT NULL,
    memory_total_mb INTEGER NOT NULL,
    temperature_c REAL NOT NULL,
    power_w REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_metrics_ts ON device_metrics(ts);
CREATE INDEX IF NOT EXISTS idx_metrics_chip ON device_metrics(chip_index, ts);
"""


def _ensure_dir() -> None:
    d = os.path.dirname(_DB_PATH)
    if not os.path.isdir(d):
        os.makedirs(d, exist_ok=True)


async def init_db() -> None:
    _ensure_dir()
    async with aiosqlite.connect(_DB_PATH) as db:
        await db.executescript(_SCHEMA)
        await db.commit()


async def insert_metric(metric: dict[str, Any]) -> None:
    async with aiosqlite.connect(_DB_PATH) as db:
        await db.execute(
            """INSERT INTO device_metrics
               (ts, chip_index, name, health, utilization,
                memory_used_mb, memory_total_mb, temperature_c, power_w)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                metric["ts"],
                metric["chip_index"],
                metric["name"],
                metric["health"],
                metric["utilization"],
                metric["memory_used_mb"],
                metric["memory_total_mb"],
                metric["temperature_c"],
                metric["power_w"],
            ),
        )
        await db.commit()


async def query_history(
    metric: str = "utilization",
    minutes: int = 60,
    chip_index: int = -1,
) -> list[dict[str, Any]]:
    cutoff = time.time() - minutes * 60
    columns = {
        "utilization": "utilization",
        "temperature": "temperature_c",
        "power": "power_w",
        "memory": "memory_used_mb",
    }
    col = columns.get(metric, "utilization")

    async with aiosqlite.connect(_DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        if chip_index >= 0:
            cursor = await db.execute(
                f"SELECT ts, chip_index, {col} as value FROM device_metrics WHERE ts >= ? AND chip_index = ? ORDER BY ts",
                (cutoff, chip_index),
            )
        else:
            cursor = await db.execute(
                f"SELECT ts, chip_index, {col} as value FROM device_metrics WHERE ts >= ? ORDER BY ts",
                (cutoff,),
            )
        rows = await cursor.fetchall()
        return [{"ts": r["ts"], "chip": r["chip_index"], "value": r["value"]} for r in rows]


async def query_records(
    minutes: int = 1440,
    chip_index: int = -1,
    limit: int = 200000,
) -> list[dict[str, Any]]:
    """按时间窗查询完整指标记录（供报表导出）。"""
    cutoff = time.time() - minutes * 60
    async with aiosqlite.connect(_DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        if chip_index >= 0:
            cursor = await db.execute(
                "SELECT * FROM device_metrics WHERE ts >= ? AND chip_index = ? ORDER BY ts LIMIT ?",
                (cutoff, chip_index, limit),
            )
        else:
            cursor = await db.execute(
                "SELECT * FROM device_metrics WHERE ts >= ? ORDER BY ts LIMIT ?",
                (cutoff, limit),
            )
        rows = await cursor.fetchall()
        return [dict(r) for r in rows]


async def get_latest() -> list[dict[str, Any]]:
    async with aiosqlite.connect(_DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            """SELECT * FROM device_metrics WHERE id IN (
               SELECT MAX(id) FROM device_metrics GROUP BY chip_index
            )"""
        )
        rows = await cursor.fetchall()
        return [dict(r) for r in rows]


async def cleanup_old(days: int = 7) -> int:
    cutoff = time.time() - days * 86400
    async with aiosqlite.connect(_DB_PATH) as db:
        cursor = await db.execute("DELETE FROM device_metrics WHERE ts < ?", (cutoff,))
        await db.commit()
        return cursor.rowcount