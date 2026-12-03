"""加速卡指标定时采集器 —— APScheduler 每 5 秒采集并存入 SQLite。

硬件无关：底层走 accel 设备抽象层，NPU / GPU 自动适配。
"""
from __future__ import annotations

import os
import time

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from accel import get_client
from db.metrics_db import init_db, insert_metric, cleanup_old

_npu = get_client()
_scheduler: AsyncIOScheduler | None = None


async def _collect() -> None:
    try:
        gpus = await _npu.get_npu_status(-1)
        ts = time.time()
        for g in gpus:
            await insert_metric({
                "ts": ts,
                "chip_index": g.index,
                "name": g.display_name,      # 中性展示名，避免厂商型号入库后回流到页面
                "health": g.health,
                "utilization": g.utilization,
                "memory_used_mb": g.memory_used_mb,
                "memory_total_mb": g.memory_total_mb,
                "temperature_c": g.temperature_c,
                "power_w": g.power_w,
            })
    except Exception as e:
        print(f"[collector] 采集失败: {e}")


async def _cleanup_job() -> None:
    try:
        n = await cleanup_old(days=7)
        if n > 0:
            print(f"[collector] 清理 {n} 条过期记录")
    except Exception as e:
        print(f"[collector] 清理失败: {e}")


async def _report_job() -> None:
    """周期性生成审计报表（供运维留档）。"""
    try:
        from export_report import generate_report
        path = await generate_report()
        print(f"[collector] 已生成审计报表: {path}")
    except Exception as e:
        print(f"[collector] 报表生成失败: {e}")


async def start_collector(interval_seconds: int = 5) -> None:
    global _scheduler
    await init_db()
    _scheduler = AsyncIOScheduler()
    _scheduler.add_job(_collect, "interval", seconds=interval_seconds, id="collect")
    _scheduler.add_job(_cleanup_job, "interval", hours=6, id="cleanup")
    # 定时报表：默认每 24 小时生成一份审计报表，设 PLATFORM_REPORT_INTERVAL_HOURS=0 可关闭
    try:
        _report_hours = float(os.environ.get("PLATFORM_REPORT_INTERVAL_HOURS", "24"))
    except ValueError:
        _report_hours = 24.0
    if _report_hours > 0:
        _scheduler.add_job(_report_job, "interval", hours=_report_hours, id="report")
    _scheduler.start()
    _b = _npu.backend
    print(f"[collector] 启动，每 {interval_seconds}s 采集一次 | "
          f"设备: {_b.label} | 采集方式: {_b.mode_label}")


async def stop_collector() -> None:
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None
        print("[collector] 已停止")