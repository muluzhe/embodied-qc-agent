"""Compute card management - card limit and time-based scheduling.

硬件无关：卡状态经 accel 设备抽象层采集，NPU / GPU 自动适配。
"""
import os
import json
import time

from config.path_config import WORKSPACE_ROOT

# 配置落盘到 workspace（历史硬编码路径在其他部署环境下不存在）
_CONFIG_FILE = os.environ.get(
    "COMPUTE_CONFIG_FILE",
    os.path.join(WORKSPACE_ROOT, "compute_config.json"),
)

_default_config = {
    "enabled": False,
    "max_cards": 999,
    "time_limits": [],
}


def _load_config():
    if os.path.isfile(_CONFIG_FILE):
        with open(_CONFIG_FILE, "r") as f:
            return json.load(f)
    return dict(_default_config)


def _save_config(cfg):
    _dir = os.path.dirname(_CONFIG_FILE)
    if _dir and not os.path.isdir(_dir):
        os.makedirs(_dir, exist_ok=True)
    with open(_CONFIG_FILE, "w") as f:
        json.dump(cfg, f, indent=2)


def _get_npu_cards():
    """获取本机加速卡列表（NPU / GPU 自动适配，字段保持历史兼容）。"""
    try:
        from accel import get_client
        devices = get_client().devices_sync(-1)
    except Exception as e:
        print(f"[compute_manage] 采集失败: {e}")
        return []

    cards = []
    for d in devices:
        used = d.memory_used_mb
        total = d.memory_total_mb
        # 负载判定：显存占用高 或 功耗达到额定的一半以上 或 利用率偏高
        power_ref = 120 if d.power_w >= 120 else 60
        in_use = used > 5000 or d.utilization >= 30 or d.power_w > power_ref
        cards.append({
            "index": d.index,
            "name": d.display_name,          # 中性展示名，不含厂商型号
            "health": d.health,
            "power_w": d.power_w,
            "temperature_c": d.temperature_c,
            "aicore_pct": int(d.utilization),
            "hbm_used_mb": used,
            "hbm_total_mb": total,
            "hbm_pct": round(used / total * 100, 1) if total > 0 else 0,
            "bus_id": d.bus_id,
            "in_use": in_use,
        })
    return cards


def get_card_status():
    """Get card management status: total, in_use, idle, limited."""
    cards = _get_npu_cards()
    cfg = _load_config()
    total = len(cards)
    in_use = sum(1 for c in cards if c["in_use"])
    idle = total - in_use

    now = time.strftime("%H:%M")
    active_limit = None
    if cfg.get("enabled", False):
        for tl in cfg.get("time_limits", []):
            if tl.get("start", "") <= now < tl.get("end", ""):
                active_limit = tl
                break
        if active_limit is None:
            active_limit = {"max_cards": cfg.get("max_cards", 999), "start": "", "end": ""}

    max_available = total
    if active_limit:
        max_available = min(total, active_limit.get("max_cards", total))
    limited = max(0, total - max_available)

    for i, c in enumerate(cards):
        if i >= max_available:
            c["status"] = "limited"
        elif c["in_use"]:
            c["status"] = "in_use"
        else:
            c["status"] = "idle"

    return {
        "total": total,
        "in_use": in_use,
        "idle": idle,
        "limited": limited,
        "max_available": max_available,
        "cards": cards,
        "config": cfg,
        "active_limit": active_limit,
        "current_time": now,
    }


def set_card_limit(enabled: bool = None, max_cards: int = None, time_limits: list = None):
    """Update card limit configuration."""
    cfg = _load_config()
    if enabled is not None:
        cfg["enabled"] = enabled
    if max_cards is not None:
        cfg["max_cards"] = max_cards
    if time_limits is not None:
        cfg["time_limits"] = time_limits
    _save_config(cfg)
    return {"ok": True, "config": cfg}
