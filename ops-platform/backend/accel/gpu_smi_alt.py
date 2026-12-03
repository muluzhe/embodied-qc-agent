"""GPU 后端（N 系工具链）—— 通过 nvidia-smi 采集。

与 metax 后端同构，作为"通用 GPU"扩展位：
只要服务器上是 nvidia-smi 环境，无需改任何代码即可自动识别并接入。
"""
from __future__ import annotations

import asyncio
import os
import subprocess
from shutil import which
from typing import Any

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend

_EXTRA_PATHS = ("/usr/local/bin", "/usr/local/sbin", "/usr/bin", "/bin")

_QUERY_GPU = (
    "index,name,utilization.gpu,memory.used,memory.total,"
    "temperature.gpu,power.draw,power.limit,pci.bus_id"
)
_QUERY_PROC = "gpu_uuid,pid,process_name,used_memory"


def _tool_path(name: str) -> str:
    p = which(name)
    if p:
        return p
    for d in _EXTRA_PATHS:
        cand = os.path.join(d, name)
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return ""


def _f(v: str, default: float = 0.0) -> float:
    try:
        return float(str(v).strip())
    except (ValueError, TypeError):
        return default


def _i(v: str, default: int = 0) -> int:
    return int(_f(v, default))


def parse_nvidia_smi(csv_out: str) -> tuple[list[AccelDevice], dict[int, float]]:
    """解析 nvidia-smi --query-gpu 的 CSV 输出。"""
    devices: list[AccelDevice] = []
    caps: dict[int, float] = {}
    for line in csv_out.splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 9 or not parts[0].isdigit():
            continue
        idx = int(parts[0])
        power_cap = _f(parts[7]) if len(parts) > 7 else 0.0
        devices.append(AccelDevice(
            name=parts[1], index=idx, health="OK",
            utilization=_f(parts[2]),
            memory_used_mb=_i(parts[3]), memory_total_mb=_i(parts[4]),
            temperature_c=_i(parts[5]), power_w=round(_f(parts[6]), 1),
            bus_id=parts[8] if len(parts) > 8 else "", chip_id=idx,
        ))
        if power_cap > 0:
            caps[idx] = power_cap
    return devices, caps


class GpuSmiAltBackend(AcceleratorBackend):
    """通用 GPU 设备备用后端（通过另一套设备管理接口采集）。"""

    key = "gpu_alt"
    family = "gpu"
    tool = "nvidia-smi"
    label = "国产算力"
    torch_binding_module = "torch"

    temp_warn_c = 85.0
    mem_warn_pct = 95.0
    timeout = 15.0

    def __init__(self) -> None:
        self._tool = _tool_path("nvidia-smi")
        self._power_caps: dict[int, float] = {}

    def capabilities(self) -> dict[str, Any]:
        return {
            "vendor_kernel_dev": False,
            "vendor_offline_model": False,
            "vendor_quant": False,
            "monitor": True,
            "train": True,
            "infer": True,
            "device_info": True,
        }

    def available(self) -> bool:
        return bool(self._tool)

    @property
    def transport(self) -> str:
        return "local" if self._tool else "unavailable"

    @property
    def power_warn_w(self) -> float:  # type: ignore[override]
        caps = [c for c in self._power_caps.values() if c > 0]
        cap = max(caps) if caps else 350.0
        return round(cap * 0.9, 1)

    async def _run(self, args: list[str]) -> str:
        if not self._tool:
            return ""
        env = os.environ.copy()
        env["PATH"] = env.get("PATH", "") + ":" + ":".join(_EXTRA_PATHS)
        proc = await asyncio.create_subprocess_exec(
            self._tool, *args,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env,
        )
        out, _ = await asyncio.wait_for(proc.communicate(), self.timeout)
        return out.decode("utf-8", errors="replace")

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        out = ""
        devices: list[AccelDevice] = []
        try:
            out = await self._run([f"--query-gpu={_QUERY_GPU}", "--format=csv,noheader,nounits"])
            devices, caps = parse_nvidia_smi(out.replace("MiB", ""))
            for idx, cap in caps.items():
                self._power_caps[idx] = cap
        except Exception:
            devices = []
        if not devices:
            raise RuntimeError(f"未能解析 {self.tool} 输出。前 500 字:\n{out[:500]}")
        if chip >= 0:
            devices = [d for d in devices if d.index == chip] or devices
        return devices

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        try:
            out = await self._run([f"--query-compute-apps={_QUERY_PROC}",
                                   "--format=csv,noheader,nounits"])
        except Exception:
            return []
        procs: list[AccelProcess] = []
        for line in out.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) < 4:
                continue
            procs.append(AccelProcess(pid=_i(parts[1]), name=parts[2],
                                      chip_id=0, memory_mb=_i(parts[3])))
        if chip >= 0:
            procs = [p for p in procs if p.chip_id == chip] or procs
        return procs

    def info(self) -> dict[str, Any]:
        base = super().info()
        base.update({
            "tool": self.tool,
            "tool_version": "",
            "toolkit_name": "",
            "toolkit_version": "",
            "driver_version": "",
            "torch_binding": "cuda",
        })
        return base

    async def probe(self) -> dict[str, Any]:
        try:
            out = await self._run(["--query-gpu=driver_version", "--format=csv,noheader"])
            self._driver = out.strip().splitlines()[0] if out.strip() else ""
        except Exception:
            self._driver = ""
        info = await super().probe()
        if getattr(self, "_driver", ""):
            info["driver_version"] = self._driver
        return info

    def torch_ready_probe(self) -> bool:
        try:
            import torch
            return bool(torch.cuda.is_available())
        except Exception:
            return False

    def torch_device(self, index: int = 0) -> str:
        return f"cuda:{index}"

    def torch_prepare(self, index: int = 0) -> None:
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.set_device(index)
        except Exception:
            pass

    def torch_sync(self) -> None:
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.synchronize()
        except Exception:
            pass

    def to_device(self, module):
        try:
            return module.cuda()
        except Exception:
            return module
