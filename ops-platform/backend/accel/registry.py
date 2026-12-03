"""后端注册与选择中心。

职责：
  1. 探测本机有哪些加速卡后端可用（自动识别服务器型号/厂商工具链）。
  2. 按优先级选择当前生效的后端：环境变量 > 手动选择（持久化） > 自动探测 > 模拟兜底。
  3. 提供热切换能力：切换后无需重启服务，采集/训练/推理即时生效。
"""
from __future__ import annotations

import os
import threading
import time
from typing import Any

from accel.native import NativeBackend
from accel.base import AcceleratorBackend
from accel.logging import log
from accel.gpu_smi import GpuSmiBackend
from accel.mock import MockBackend
from accel.gpu_smi_alt import GpuSmiAltBackend
from accel.store import CONFIG_PATH, VALID_KEYS, env_override, load as load_config, save as save_config

# 自动探测优先级：设备自研生态优先，其次通用 GPU，最后模拟兜底
_PRIORITY = ("native", "gpu", "gpu_alt", "mock")

_BUILDERS = {
    "native": NativeBackend,
    "gpu": GpuSmiBackend,
    "gpu_alt": GpuSmiAltBackend,
    "mock": MockBackend,
}

_lock = threading.RLock()
_instances: dict[str, AcceleratorBackend] = {}
_current: AcceleratorBackend | None = None
_current_sig: tuple[str, str] = ("", "")
_config_mtime: float = -1.0
_cfg_cache: dict[str, Any] = {"mode": "auto", "backend": "auto",
                              "updated_at": 0, "updated_by": ""}


# ---------- 实例管理 ----------

def _get(key: str) -> AcceleratorBackend:
    """按 key 取后端单例（惰性构造）。"""
    with _lock:
        inst = _instances.get(key)
        if inst is None:
            builder = _BUILDERS.get(key)
            if builder is None:
                builder = MockBackend
            try:
                inst = builder()
            except Exception as e:
                log(f"后端 {key} 初始化失败: {e}")
                inst = MockBackend()
            _instances[key] = inst
        return inst


def instances() -> dict[str, AcceleratorBackend]:
    """已构造的后端实例（不含未探测到的）。"""
    with _lock:
        return dict(_instances)


# ---------- 探测 ----------

def detect() -> list[dict[str, Any]]:
    """探测本机可用的加速卡后端，返回按优先级排序的列表。

    这是"自动识别服务器型号"的核心：通过管理工具与 torch 绑定判断服务器类型。
    """
    found: list[dict[str, Any]] = []
    for key in _PRIORITY:
        if key == "mock":
            continue
        inst = _get(key)
        try:
            if not inst.available():
                continue
        except Exception:
            continue
        entry = inst.info()
        try:
            entry["torch_ready"] = inst.torch_ready()
        except Exception:
            entry["torch_ready"] = False
        entry["available"] = True
        found.append(entry)
    return found


def detect_keys() -> list[str]:
    return [d["key"] for d in detect()]


def _auto_key() -> str:
    """自动选择：优先 torch 真正可用的后端，否则取最高优先级可用后端。"""
    detected = detect()
    if not detected:
        return "mock"
    for d in detected:
        if d.get("torch_ready"):
            return d["key"]
    return detected[0]["key"]


# ---------- 选择 ----------

def _read_config() -> dict[str, Any]:
    """带 mtime 缓存的配置读取（支持外部进程直接改文件后热生效）。"""
    global _config_mtime, _cfg_cache
    try:
        mtime = os.path.getmtime(CONFIG_PATH)
    except OSError:
        mtime = -1.0
    if mtime != _config_mtime:
        _config_mtime = mtime
        _cfg_cache = load_config()
    return _cfg_cache


def resolve_key() -> str:
    """解析当前应生效的后端 key。"""
    env = env_override()
    if env:
        return "mock" if env == "auto" else env

    cfg = _read_config()
    if cfg.get("mode") == "manual":
        key = cfg.get("backend", "auto")
        if key in _BUILDERS and (key == "mock" or _get(key).available()):
            return key
    return _auto_key()


def current() -> AcceleratorBackend:
    """当前生效的后端（带签名缓存，配置变化时自动重建）。"""
    global _current, _current_sig
    with _lock:
        cfg = _read_config()
        sig = (str(cfg.get("mode")), str(cfg.get("backend")))
        key = resolve_key()
        if _current is None or _current.key != key or sig != _current_sig:
            _current = _get(key)
            _current_sig = sig
            log(f"生效设备后端: {_current.key} "
                f"(family={_current.family}, transport={_current.transport})")
        return _current


def select(mode: str, backend: str = "auto", updated_by: str = "") -> dict[str, Any]:
    """手动切换后端（mode='manual'）或恢复自动识别（mode='auto'）。

    切换后立即生效，无需重启服务。
    """
    global _current, _current_sig, _config_mtime, _cfg_cache
    mode = mode if mode in ("auto", "manual") else "auto"
    backend = backend if backend in VALID_KEYS else "auto"

    if mode == "manual":
        if backend == "auto":
            mode = "auto"
        elif backend != "mock" and not _get(backend).available():
            return {"ok": False, "error": f"后端 {backend} 在当前服务器上不可用",
                    "info": info()}

    with _lock:
        cfg = save_config(mode, backend, updated_by=updated_by)
        _config_mtime = -1.0            # 强制下次重新读取
        _cfg_cache = cfg
        _current = None
        _current_sig = ("", "")
    inst = current()
    return {"ok": True, "config": cfg, "info": info(), "active": _public(inst)}


# ---------- 对外信息（中性化，可直接下发前端）----------

def _public(inst: AcceleratorBackend, with_live: bool = True) -> dict[str, Any]:
    live: dict[str, Any] = {}
    if with_live:
        # 先做一次实时采集：设备数量/显存/工具链版本（单次调用，代价很低）
        try:
            from accel.utils import run_sync
            devs = run_sync(inst.get_devices(-1))
            live["device_count"] = len(devs)
            if devs:
                live["memory_total_mb"] = devs[0].memory_total_mb
                live["memory_used_mb"] = devs[0].memory_used_mb
        except Exception:
            pass
    # 采集后再取描述信息，确保工具链/驱动版本已进入缓存
    d = inst.info()
    d.update(live)
    d["active"] = True
    d["mode_label"] = inst.mode_label
    try:
        d["torch_ready"] = inst.torch_ready()
        d["torch_device"] = inst.torch_device(0)
    except Exception:
        d["torch_ready"] = False
        d["torch_device"] = "cpu"
    return d


def info() -> dict[str, Any]:
    """完整的中性化设备信息：当前设备 + 检测结果 + 切换模式。"""
    inst = current()
    cfg = _read_config()
    env = env_override()

    # 先做一次实时采集（顺带把工具链/驱动版本写入缓存），
    # 保证下面的检测结果与切换选项提示携带完整版本信息
    active = _public(inst)

    detected = detect()
    for d in detected:
        d["available"] = True
    # 手动模式指向的后端也列出（便于前端渲染选项）
    for key in _PRIORITY:
        if key == "mock":
            continue
        if not any(d["key"] == key for d in detected):
            entry = _get(key).info()
            entry["available"] = False
            entry["torch_ready"] = False
            detected.append(entry)

    order = {k: i for i, k in enumerate(_PRIORITY)}
    detected.sort(key=lambda d: order.get(d["key"], 99))

    return {
        "ok": True,
        "active": active,
        "detected": detected,
        "selection": {
            "mode": cfg.get("mode", "auto"),
            "backend": cfg.get("backend", "auto"),
            "env_locked": bool(env),
            "env_value": env,
            "updated_at": cfg.get("updated_at", 0),
            "updated_by": cfg.get("updated_by", ""),
        },
        "supported": [
            {"key": "native", "family": "npu", "family_label": "国产算力",
             "label": "国产算力", "hint": _hint_of(detected, "native"),
             "available": any(d["key"] == "native" and d["available"] for d in detected)},
            {"key": "gpu", "family": "gpu", "family_label": "国产算力",
             "label": "国产算力", "hint": _hint_of(detected, "gpu"),
             "available": any(d["key"] == "gpu" and d["available"] for d in detected)},
            {"key": "gpu_alt", "family": "gpu", "family_label": "国产算力",
             "label": "国产算力", "hint": _hint_of(detected, "gpu_alt"),
             "available": any(d["key"] == "gpu_alt" and d["available"] for d in detected)},
            {"key": "auto", "family": "auto", "family_label": "国产算力",
             "label": "自动识别", "hint": "跟随服务器实际设备", "available": True},
        ],
        "ts": time.time(),
    }


def _hint_of(detected: list[dict[str, Any]], key: str) -> str:
    """生成用于区分选项的中性提示（不含厂商、型号与设备类别）。"""
    for d in detected:
        if d.get("key") != key:
            continue
        if not d.get("available"):
            return "本机未检测到"
        parts = []
        if d.get("device_count"):
            parts.append(f"{d['device_count']} 张")
        if d.get("toolkit_version"):
            parts.append(f"工具链 {d['toolkit_version']}")
        return "本机已检测" + (f" · {' · '.join(parts)}" if parts else "")
    return "本机未检测到"


def capabilities() -> dict[str, Any]:
    """当前后端的能力开关（供 API 层做功能裁剪）。"""
    try:
        return current().capabilities()
    except Exception:
        return MockBackend().capabilities()


def warmup_torch(blocking: bool = False) -> None:
    """预热 torch 可用性探测。

    真实探测需要导入 torch（首次导入较慢），因此默认放到后台线程执行，
    避免阻塞服务就绪；探测结果写入缓存供后续调用直接命中。
    """
    def _run() -> None:
        for key in _PRIORITY:
            inst = _get(key)
            try:
                if not inst.available():
                    continue
                ready = inst.warmup()
                log(f"torch 可用性探测: {key} -> {ready}")
            except Exception as e:
                log(f"torch 可用性探测失败 ({key}): {e}")

    if blocking:
        _run()
        return
    threading.Thread(target=_run, daemon=True, name="accel-torch-warmup").start()


def reset_cache() -> None:
    """清空实例缓存（测试用）。"""
    global _current, _current_sig, _config_mtime
    with _lock:
        _instances.clear()
        _current = None
        _current_sig = ("", "")
        _config_mtime = -1.0
