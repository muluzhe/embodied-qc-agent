"""设备后端选择结果的持久化 —— 手动切换后重启依然生效。

优先级：环境变量 ACCEL_BACKEND > 本文件记录 > 自动探测
环境变量用于部署时硬钉住后端（例如容器编排里指定），优先级最高且不写盘。
"""
from __future__ import annotations

import json
import os
import time
from typing import Any

from config.path_config import WORKSPACE_ROOT

CONFIG_PATH = os.environ.get(
    "ACCEL_BACKEND_CONFIG",
    os.path.join(WORKSPACE_ROOT, "device_backend.json"),
)

VALID_KEYS = ("auto", "native", "gpu", "gpu_alt", "mock")

# 兼容旧版配置/脚本中的后端名（部署侧可能仍在使用）
LEGACY_ALIASES = {
    "ascend": "native",
    "metax": "gpu",
    "nvidia": "gpu_alt",
}


def _default() -> dict[str, Any]:
    return {"mode": "auto", "backend": "auto", "updated_at": 0, "updated_by": ""}


def load() -> dict[str, Any]:
    """读取选择配置，文件缺失或损坏时返回默认（auto）。"""
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return _default()
        cfg = _default()
        cfg.update({k: data.get(k, cfg[k]) for k in cfg})
        if cfg["mode"] not in ("auto", "manual"):
            cfg["mode"] = "auto"
        cfg["backend"] = LEGACY_ALIASES.get(cfg["backend"], cfg["backend"])
        if cfg["backend"] not in VALID_KEYS:
            cfg["backend"] = "auto"
        return cfg
    except Exception:
        return _default()


def save(mode: str, backend: str, updated_by: str = "") -> dict[str, Any]:
    """写入选择配置。失败不抛出，仅返回当前配置。"""
    cfg = {
        "mode": mode if mode in ("auto", "manual") else "auto",
        "backend": backend if backend in VALID_KEYS else "auto",
        "updated_at": time.time(),
        "updated_by": updated_by,
    }
    try:
        os.makedirs(os.path.dirname(CONFIG_PATH), exist_ok=True)
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
    except Exception as e:
        from accel.logging import log
        log(f"写入设备配置失败: {e}")
    return cfg


def env_override() -> str:
    """环境变量强制指定（auto / native / gpu / gpu_alt）。

    兼容旧名 ascend / metax / nvidia，保证既有部署脚本无需修改。
    """
    v = (os.getenv("ACCEL_BACKEND") or os.getenv("DEVICE_BACKEND") or "").strip().lower()
    v = LEGACY_ALIASES.get(v, v)
    return v if v in VALID_KEYS else ""
