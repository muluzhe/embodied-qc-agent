"""统一采集客户端（门面）—— 对上层保持与历史采集客户端完全一致的接口。

关键点：所有方法名与历史保持一致（get_npu_status / get_npu_processes /
get_npu_health / mode_label / is_mock），因此 api.py、collector.py、
task_monitor.py 等既有调用点只需把构造函数换成 get_client()，其余代码零改动。
内部按"当前生效后端"动态分发，实现运行时热切换。
"""
from __future__ import annotations

import os
from typing import Any

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend
from accel.registry import current, info as registry_info, capabilities as registry_caps


def show_vendor() -> bool:
    """是否在接口响应中暴露真实厂商与型号（默认不暴露）。"""
    return (os.getenv("ACCEL_SHOW_VENDOR", "0") or "0").strip().lower() in ("1", "true", "yes", "on")


def public_device(d: AccelDevice) -> dict[str, Any]:
    """设备字典（默认脱敏：隐藏厂商与型号，仅保留中性展示名）。"""
    out = dict(d.__dict__)
    out["display_name"] = d.display_name
    if not show_vendor():
        out["name"] = d.display_name
        if out.get("bus_id"):
            out["bus_id"] = ""
    return out


def public_process(p: AccelProcess) -> dict[str, Any]:
    return dict(p.__dict__)


class AccelClient:
    """加速卡采集门面：屏蔽 NPU / GPU 差异，支持运行时切换后端。"""

    # ---------- 当前后端信息 ----------

    @property
    def backend(self) -> AcceleratorBackend:
        return current()

    @property
    def key(self) -> str:
        return self.backend.key

    @property
    def family(self) -> str:
        return self.backend.family

    @property
    def family_label(self) -> str:
        return self.backend.family_label

    @property
    def label(self) -> str:
        return self.backend.label

    @property
    def is_mock(self) -> bool:
        return self.backend.key == "mock"

    @property
    def mode_label(self) -> str:
        """采集体征（local / ssh / mock），不含厂商型号。"""
        try:
            return self.backend.mode_label
        except Exception:
            return "unknown"

    def capabilities(self) -> dict[str, Any]:
        return registry_caps()

    def supports(self, capability: str) -> bool:
        """功能能力查询，用于按设备类型裁剪功能。"""
        return bool(self.capabilities().get(capability, False))

    def info(self) -> dict[str, Any]:
        return registry_info()

    # ---------- 采集（沿用历史方法名，保证调用点零改动）----------

    async def get_npu_status(self, chip: int = 0) -> list[AccelDevice]:
        backends = current()
        return await backends.get_devices(chip)

    async def get_npu_processes(self, chip: int = 0) -> list[AccelProcess]:
        return await current().get_processes(chip)

    async def get_npu_health(self) -> dict[str, Any]:
        return await current().get_health()

    # ---------- 采集（语义更清晰的别名）----------

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        return await current().get_devices(chip)

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        return await current().get_processes(chip)

    # ---------- 序列化辅助（供 API 层复用）----------

    async def devices_public(self, chip: int = -1) -> list[dict[str, Any]]:
        return [public_device(d) for d in await self.get_devices(chip)]

    async def processes_public(self, chip: int = -1) -> list[dict[str, Any]]:
        return [public_process(p) for p in await self.get_processes(chip)]

    # ---------- 同步封装（供后台线程 / 非 async 模块调用）----------

    def devices_sync(self, chip: int = -1) -> list[AccelDevice]:
        from accel.utils import run_sync
        return run_sync(self.get_devices(chip))

    def processes_sync(self, chip: int = -1) -> list[AccelProcess]:
        from accel.utils import run_sync
        return run_sync(self.get_processes(chip))

    def health_sync(self) -> dict[str, Any]:
        from accel.utils import run_sync
        return run_sync(self.get_npu_health())


_client: AccelClient | None = None


def get_client() -> AccelClient:
    """全局单例（进程内共享，切换后端后自动生效）。"""
    global _client
    if _client is None:
        _client = AccelClient()
    return _client
