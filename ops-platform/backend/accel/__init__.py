"""设备抽象层（Accelerator Abstraction Layer）。

一个入口，两种硬件：
    from accel import get_client
    _accel = get_client()
    devices = await _accel.get_npu_status(-1)     # NPU / GPU 返回结构完全一致

    from accel import torch_compat as tc
    tc.prepare(0); tc.device()                    # "npu:0" 或 "cuda:0"

    from accel import registry
    registry.info()                               # 自动识别结果 + 手动切换
    registry.select("manual", "gpu")              # 手动指定后端（热生效）
"""
from __future__ import annotations

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend

__all__ = [
    "AccelDevice", "AccelProcess", "AcceleratorBackend",
    "get_client", "AccelClient", "public_device", "public_process",
    "registry", "torch_compat", "store",
]


def get_client():
    from accel.client import get_client as _get_client
    return _get_client()


def public_device(*args, **kwargs):
    from accel.client import public_device as _f
    return _f(*args, **kwargs)


def public_process(*args, **kwargs):
    from accel.client import public_process as _f
    return _f(*args, **kwargs)


def __getattr__(name: str):
    """惰性暴露子模块与客户端类，避免导入期构造后端实例。"""
    if name in ("registry", "torch_compat", "store", "client", "base"):
        import importlib
        return importlib.import_module(f"accel.{name}")
    if name == "AccelClient":
        from accel.client import AccelClient as _C
        return _C
    raise AttributeError(f"module 'accel' has no attribute {name!r}")
