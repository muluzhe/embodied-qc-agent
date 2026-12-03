"""监控告警阈值配置 —— 轻量 JSON 持久化，支持运行时调整。

阈值语义：
- temp_warn_c：温度告警阈值（℃，>= 触发 warning）
- power_warn_w：功耗告警阈值（W，0 表示不启用固定阈值）
- mem_warn_pct：显存占用告警阈值（%，>= 触发 warning）
"""
from __future__ import annotations

import json
import os
import threading
from typing import Any

_DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
_PATH = os.path.join(_DATA_DIR, "monitor_thresholds.json")

DEFAULTS: dict[str, float] = {
    "temp_warn_c": 85.0,
    "power_warn_w": 0.0,
    "mem_warn_pct": 95.0,
}

_lock = threading.Lock()


def _ensure_dir() -> None:
    if not os.path.isdir(_DATA_DIR):
        os.makedirs(_DATA_DIR, exist_ok=True)


def get_thresholds() -> dict[str, float]:
    """读取阈值；缺失字段回退默认值，异常时返回默认值。"""
    data = dict(DEFAULTS)
    try:
        if os.path.exists(_PATH):
            with open(_PATH, "r", encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                for k in DEFAULTS:
                    v = saved.get(k)
                    if isinstance(v, (int, float)):
                        data[k] = float(v)
    except Exception:
        pass
    return data


def update_thresholds(updates: dict[str, Any]) -> dict[str, float]:
    """合并更新阈值并落盘（仅接受已知字段的非负数值）。"""
    with _lock:
        data = get_thresholds()
        for k in DEFAULTS:
            if k in updates and updates[k] is not None:
                try:
                    v = float(updates[k])
                except (TypeError, ValueError):
                    continue
                if v < 0:
                    continue
                data[k] = v
        _ensure_dir()
        with open(_PATH, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return data