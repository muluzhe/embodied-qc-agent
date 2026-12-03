"""兜底后端 —— 既无 NPU 也无 GPU 时使用，保证平台零依赖可启动。

仅在探测不到任何加速卡时启用；生产环境可用 ACCEL_ENV=production 关闭模拟数据。
"""
from __future__ import annotations

import os
import random
from typing import Any

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend


class MockBackend(AcceleratorBackend):
    """模拟加速卡（演示/开发兜底）。"""

    key = "mock"
    family = "none"
    tool = ""
    label = "国产算力（模拟数据）"
    transport = "mock"
    torch_binding_module = ""

    temp_warn_c = 85.0
    power_warn_w = 400.0
    mem_warn_pct = 95.0

    def capabilities(self) -> dict[str, Any]:
        return {
            "vendor_kernel_dev": False,
            "vendor_offline_model": False,
            "vendor_quant": False,
            "monitor": True,
            "train": False,
            "infer": False,
            "device_info": True,
        }

    def available(self) -> bool:
        return True

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        if (os.getenv("ACCEL_ENV") or os.getenv("ASCEND_ENV") or "").lower() == "production":
            return []
        random.seed(42)
        devices = [AccelDevice(
            name="GenericAccelerator", index=0, health="OK",
            utilization=round(random.uniform(0, 30), 1),
            memory_used_mb=random.randint(0, 4096),
            memory_total_mb=32768,
            temperature_c=random.randint(38, 50),
            power_w=round(random.uniform(60, 80), 1),
            bus_id="0000:00:00.0", chip_id=0,
            is_mock=True, mock_warning="未检测到加速卡硬件，显示为模拟数据",
        )]
        if chip >= 0:
            devices = [d for d in devices if d.index == chip] or devices
        return devices

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        return []

    def info(self) -> dict[str, Any]:
        base = super().info()
        base.update({"tool": "", "toolkit_name": "", "toolkit_version": "",
                     "driver_version": "", "torch_binding": "cpu"})
        return base

    def torch_ready_probe(self) -> bool:
        return False

    def torch_device(self, index: int = 0) -> str:
        return "cpu"
