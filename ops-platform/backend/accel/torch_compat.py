"""torch 设备适配 —— 让训练/推理脚本与具体硬件解耦。

原脚本中硬编码的：
    import torch_npu
    torch_npu.npu.set_device(0)
    device="npu:0"
    torch.npu.synchronize()
    model.model.npu()

统一替换为：
    from accel import torch_compat as tc
    tc.prepare(0)              # 绑定设备
    tc.device(0)               # -> "npu:0" / "cuda:0" / "cpu"
    tc.sync()                  # 同步
    tc.to_device(model.model)  # 搬到设备

后端切换由设备抽象层自动完成，脚本本身不需要任何条件分支。
"""
from __future__ import annotations

import os
from typing import Any

_CACHE: dict[str, Any] = {}


def _backend():
    from accel.registry import current
    return current()


def binding() -> str:
    """当前使用的 torch 设备绑定名（仅用于日志/诊断）。"""
    try:
        return str(_backend().info().get("torch_binding") or "cpu")
    except Exception:
        return "cpu"


def device(index: int = 0) -> str:
    """当前后端的 torch 设备字符串。"""
    try:
        return _backend().torch_device(index)
    except Exception:
        return "cpu"


def device_index() -> int:
    """由环境变量指定的设备序号（默认 0）。"""
    try:
        return int(os.getenv("ACCEL_DEVICE_INDEX", "0"))
    except ValueError:
        return 0


def prepare(index: int | None = None) -> str:
    """绑定设备并返回设备字符串。"""
    idx = device_index() if index is None else index
    try:
        _backend().torch_prepare(idx)
    except Exception:
        pass
    return device(idx)


def sync() -> None:
    """同步加速设备（等待所有计算完成）。"""
    try:
        _backend().torch_sync()
    except Exception:
        pass


def to_device(module):
    """把 torch module 搬到加速设备。"""
    try:
        return _backend().to_device(module)
    except Exception:
        return module


def to_accel(tensor):
    """把 tensor 搬到加速设备。"""
    if not is_accel():
        return tensor
    try:
        return tensor.to(device())
    except Exception:
        return tensor


def is_accel() -> bool:
    """当前后端是否有真实加速设备可用。"""
    try:
        if _backend().family not in ("npu", "gpu"):
            return False
        return bool(_backend().torch_ready())
    except Exception:
        return False


def backend_info() -> dict[str, Any]:
    """当前后端的中性化描述。"""
    try:
        return _backend().info()
    except Exception:
        return {"key": "none", "family": "none", "label": "加速卡"}


def family() -> str:
    try:
        return _backend().family
    except Exception:
        return "none"


# ---------- 兼容旧调用点 ----------

def empty_cache() -> None:
    """释放加速卡缓存（NPU / GPU 各自实现）。"""
    try:
        import torch
        if family() == "npu":
            torch.npu.empty_cache()
        elif family() == "gpu":
            torch.cuda.empty_cache()
    except Exception:
        pass


def profiling_module():
    """返回可用的 profiler 模块（NPU 生态为 torch_npu.profiler）。"""
    if family() == "npu":
        try:
            import torch_npu
            return torch_npu.profiler
        except Exception:
            return None
    try:
        import torch
        return torch.profiler
    except Exception:
        return None
