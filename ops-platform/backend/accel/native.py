"""自研生态设备后端 —— 设备采集与 torch 适配。

重要：本模块只做"包装"，不重写任何采集逻辑。
     底层完全复用既有的 devkit/parser.py（DevKitClient / parse_dev_smi / parse_dev_processes），
     保证该设备类型的原有行为、数据格式与告警阈值 100% 不变。
"""
from __future__ import annotations

import os
from shutil import which
from typing import Any

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend

# 设备管理工具常见安装位置（容器内 PATH 可能不含 /usr/local/sbin）
_EXTRA_PATHS = (
    "/usr/local/sbin",
    "/usr/local/bin",
    os.path.join(os.environ.get("ASCEND_TOOLKIT_HOME", "/usr/local/Ascend/ascend-toolkit/latest"), "bin"),
)


def _tool_path(name: str) -> str:
    """在扩充后的 PATH 中定位工具，找不到返回空串。"""
    p = which(name)
    if p:
        return p
    for d in _EXTRA_PATHS:
        cand = os.path.join(d, name)
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return ""


class NativeBackend(AcceleratorBackend):
    """自研生态设备后端（复用既有实现，零行为变更）。"""

    key = "native"
    family = "npu"
    tool = "npu-smi"
    label = "国产算力"
    torch_binding_module = "torch_npu"

    # 与历史实现完全一致的阈值，保证告警行为不变
    temp_warn_c = 85.0
    power_warn_w = 400.0
    mem_warn_pct = 95.0

    def __init__(self) -> None:
        self._client = None
        self._tool = _tool_path("npu-smi")
        self._init_error = ""
        try:
            from devkit.parser import DevKitClient
            self._client = DevKitClient()
        except Exception as e:  # 例如配置了 SSH 但缺少 asyncssh
            self._init_error = str(e)[:300]

    # ---------- 能力 ----------

    def capabilities(self) -> dict[str, Any]:
        return {
            # 设备自研算子语言编译 / Profiling / 注册全流程
            "vendor_kernel_dev": True,
            # 设备专有离线模型（OM / ATC）转换与边缘部署
            "vendor_offline_model": True,
            # 设备专有量化压缩工具
            "vendor_quant": True,
            "monitor": True,
            "train": True,
            "infer": True,
            "device_info": True,
        }

    # ---------- 可用性 ----------

    def available(self) -> bool:
        if self._client is None or not self._tool:
            return False
        # 配置了 SSH 远程采集时同样视为可用
        return bool(getattr(self._client, "_local", False)
                    or getattr(self._client, "_ssh", False)
                    or getattr(self._client, "_mock", False))

    @property
    def transport(self) -> str:
        c = self._client
        if c is None:
            return "unavailable"
        if getattr(c, "_mock", False):
            return "mock"
        if getattr(c, "_ssh", False):
            return "ssh"
        return "local"

    @property
    def mode_label(self) -> str:
        """中性化：只暴露采集方式，不暴露厂商型号。"""
        t = self.transport
        if t == "ssh":
            host = getattr(getattr(self._client, "config", None), "ssh_host", "")
            return f"ssh({host})" if host else "ssh"
        return t

    # ---------- 采集 ----------

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        if self._client is None:
            raise RuntimeError(f"NPU 采集客户端初始化失败: {self._init_error}")
        raw = await self._client.get_dev_status(chip)
        return [_to_device(d) for d in raw]

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        if self._client is None:
            raise RuntimeError(f"NPU 采集客户端初始化失败: {self._init_error}")
        raw = await self._client.get_dev_processes(chip)
        return [AccelProcess(pid=p.pid, name=p.name, chip_id=p.chip_id,
                             memory_mb=p.memory_mb, utilization=p.utilization)
                for p in raw]

    # ---------- 描述 ----------

    def info(self) -> dict[str, Any]:
        toolkit_ver = self._detect_toolkit_version()
        base = super().info()
        base.update({
            "tool": self.tool,
            "tool_version": "",
            "toolkit_name": "",          # 不向展示层暴露工具链品牌
            "toolkit_version": toolkit_ver,
            "driver_version": "",
            "torch_binding": "torch_npu",
        })
        return base

    @staticmethod
    def _detect_toolkit_version() -> str:
        """探测底层工具链版本（中性化为纯版本号）。"""
        import glob
        root = os.environ.get("ASCEND_CANN_ROOT",
                              "/usr/local/Ascend/ascend-toolkit/latest")
        try:
            if os.path.isdir(root):
                ver_file = os.path.join(root, "version.cfg")
                if os.path.isfile(ver_file):
                    with open(ver_file, "r", encoding="utf-8", errors="replace") as f:
                        for line in f:
                            if "=" in line and "version" in line.lower():
                                return line.split("=", 1)[1].strip()
        except Exception:
            pass
        try:
            dirs = sorted(glob.glob("/usr/local/Ascend/cann-*"))
            if dirs:
                return os.path.basename(dirs[-1]).replace("cann-", "")
        except Exception:
            pass
        return ""

    # ---------- torch 适配 ----------

    def torch_ready_probe(self) -> bool:
        try:
            import torch  # noqa: F401
            import torch_npu  # noqa: F401
            return True
        except Exception:
            return False

    def torch_device(self, index: int = 0) -> str:
        return f"npu:{index}"

    def torch_prepare(self, index: int = 0) -> None:
        try:
            import torch_npu
            torch_npu.npu.set_device(index)
        except Exception:
            pass

    def torch_sync(self) -> None:
        try:
            import torch
            torch.npu.synchronize()
        except Exception:
            pass

    def to_device(self, module):
        try:
            return module.npu()
        except Exception:
            return module


def _to_device(d) -> AccelDevice:
    """DevDevice -> AccelDevice（字段一一对应，保持前端契约不变）。"""
    return AccelDevice(
        name=d.name, index=d.index, health=d.health, utilization=d.utilization,
        memory_used_mb=d.memory_used_mb, memory_total_mb=d.memory_total_mb,
        temperature_c=d.temperature_c, power_w=d.power_w,
        bus_id=d.bus_id, chip_id=d.chip_id,
        is_mock=d.is_mock, mock_warning=d.mock_warning,
    )
