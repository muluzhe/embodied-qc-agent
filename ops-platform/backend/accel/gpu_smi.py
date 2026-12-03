"""GPU 后端（M 系工具链）—— 通过 mx-smi 采集加速卡状态并适配 torch。

采集口径与 NPU 后端保持一致：
  name / index / health / utilization / memory_used_mb / memory_total_mb
  / temperature_c / power_w / bus_id
对上层完全透明，字段与 NPU 后端同构，历史 SQLite 表与前端契约均可直接复用。

兼容策略（三级降级，避免单一输出格式变化导致监控中断）：
  1. mx-smi 默认表格   —— 主路径，字段最全（利用率/显存/温度/功耗/总线）
  2. mx-smi -j         —— JSON 路径，表格解析失败时兜底
  3. mx-smi -L         —— 设备列表路径，仅能拿到设备与可用性时兜底
"""
from __future__ import annotations

import asyncio
import os
import re
import subprocess
from shutil import which
from typing import Any

from accel.base import AccelDevice, AccelProcess, AcceleratorBackend

_EXTRA_PATHS = ("/opt/maca/bin", "/usr/local/bin", "/usr/local/sbin", "/usr/bin", "/bin")

# 默认表格中的设备行样例：
#   | 0     MetaX C500 | 0           Off | 0000:0e:00.0        | 0%           Enabled |
#   | 71W / 350W       | 36C          P9 | 826/65536 MiB       | Available            |
_RE_BUS_ID = re.compile(r"\b[0-9A-Fa-f]{4}:[0-9A-Fa-f]{2}:[0-9A-Fa-f]{2}\.\d\b")
_RE_ROW_A = re.compile(r"^(\d+)\s+(\S.*)$")
_RE_POWER = re.compile(r"^([\d.]+)\s*W\s*/\s*([\d.]+)\s*W")
_RE_TEMP = re.compile(r"^(\d+(?:\.\d+)?)\s*C\b")
_RE_MEM = re.compile(r"^(\d+)\s*/\s*(\d+)\s*(?:MiB|MB|Mib)")
_RE_UTIL = re.compile(r"(\d+(?:\.\d+)?)\s*%")
_RE_PROC_DEV = re.compile(r"^(\d+)(?:-s\d+)?$")

_HDR_SKIP = ("Board", "Pwr:", "MX-SMI", "MACA", "Version", "sGPU-Id", "Minor", "GPU ", "Process:")
_SECT_END = ("Sliced GPU", "Process:")


def _tool_path(name: str) -> str:
    p = which(name)
    if p:
        return p
    for d in _EXTRA_PATHS:
        cand = os.path.join(d, name)
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return ""


def parse_mx_smi_versions(stdout: str) -> dict[str, str]:
    """从 mx-smi 输出头部解析工具链/驱动版本（中性化为纯版本号）。"""
    out: dict[str, str] = {}
    m = re.search(r"Kernel Mode Driver Version:\s*([\d.]+)", stdout or "")
    if m:
        out["driver_version"] = m.group(1)
    m = re.search(r"(?:MACA|Toolkit|Compute) Version:\s*([\d.]+)", stdout or "")
    if m:
        out["toolkit_version"] = m.group(1)
    m = re.search(r"version:\s*([\d.]+)", stdout or "")
    if m:
        out["smi_version"] = m.group(1)
    return out


def _split_cells(line: str) -> list[str]:
    return [c.strip() for c in line.split("|") if c.strip() != ""]


def _is_header(cell0: str) -> bool:
    if set(cell0) <= {"=", "-", "+"}:
        return True
    return any(cell0.startswith(h) for h in _HDR_SKIP)


# ---------- 解析函数（纯函数，便于单测与复用）----------

def parse_mx_smi_table(stdout: str) -> tuple[list[AccelDevice], dict[int, float]]:
    """解析 mx-smi 默认表格输出。

    返回 (设备列表, {设备序号: 额定功耗W})。
    """
    devices: list[AccelDevice] = []
    caps: dict[int, float] = {}
    pending: dict[str, Any] | None = None
    in_device_section = True

    for raw in stdout.splitlines():
        line = raw.strip()
        if not line.startswith("|"):
            continue
        if any(k in line for k in _SECT_END):
            # 进入切片/进程表格区，后续行不再属于设备表
            in_device_section = False
            pending = None
            continue
        if not in_device_section:
            continue

        cells = _split_cells(line)
        if not cells or _is_header(cells[0]):
            continue

        # ---- 第二行：功耗 / 温度 / 显存 / 状态 ----
        m_pwr = _RE_POWER.match(cells[0])
        if m_pwr and pending is not None:
            power_used = float(m_pwr.group(1))
            power_cap = float(m_pwr.group(2))
            temp_c = 0
            if len(cells) > 1:
                m_t = _RE_TEMP.match(cells[1])
                if m_t:
                    temp_c = int(float(m_t.group(1)))
            mem_used = mem_total = 0
            if len(cells) > 2:
                m_mem = _RE_MEM.match(cells[2])
                if m_mem:
                    mem_used, mem_total = int(m_mem.group(1)), int(m_mem.group(2))
            state = cells[3] if len(cells) > 3 else "OK"
            health = "OK" if state.lower().startswith("available") else state

            idx = pending["index"]
            devices.append(AccelDevice(
                name=pending["name"], index=idx, health=health,
                utilization=pending["util"], memory_used_mb=mem_used,
                memory_total_mb=mem_total, temperature_c=temp_c, power_w=power_used,
                bus_id=pending["bus_id"], chip_id=idx,
            ))
            if power_cap > 0:
                caps[idx] = power_cap
            pending = None
            continue

        # ---- 第一行：序号 / 型号 / 总线 / 利用率 ----
        m_a = _RE_ROW_A.match(cells[0])
        if not m_a or len(cells) < 4:
            continue
        bus_id = ""
        for c in cells:
            m_bus = _RE_BUS_ID.search(c)
            if m_bus:
                bus_id = m_bus.group(0)
                break
        if not bus_id:
            # 设备行必然带 PCI 总线号，缺失说明是切片表/进程表混入
            continue
        util = 0.0
        m_u = _RE_UTIL.search(cells[3])
        if m_u:
            util = float(m_u.group(1))
        pending = {
            "index": int(m_a.group(1)),
            "name": m_a.group(2).strip(),
            "bus_id": bus_id,
            "util": util,
        }

    return devices, caps


def parse_mx_smi_processes(stdout: str) -> list[AccelProcess]:
    """解析 mx-smi --show-all-process 输出。"""
    procs: list[AccelProcess] = []
    for raw in stdout.splitlines():
        line = raw.strip()
        if not line.startswith("|"):
            continue
        cells = _split_cells(line)
        if len(cells) < 3 or _is_header(cells[0]):
            continue
        m_dev = _RE_PROC_DEV.match(cells[0])
        if not m_dev:
            continue
        try:
            pid = int(cells[1])
        except ValueError:
            continue
        name = cells[2]
        mem = 0
        if len(cells) > 3:
            m_mem = re.match(r"^(\d+)", cells[3])
            if m_mem:
                mem = int(m_mem.group(1))
        procs.append(AccelProcess(pid=pid, name=name,
                                  chip_id=int(m_dev.group(1)), memory_mb=mem))
    return procs


def parse_mx_smi_list(stdout: str) -> list[AccelDevice]:
    """解析 mx-smi -L 输出（仅设备序号/型号/总线/可用性）。"""
    devices: list[AccelDevice] = []
    for line in stdout.splitlines():
        s = line.strip()
        if not s.startswith("GPU#"):
            continue
        m = re.match(r"^GPU#(\d+)\s+(\S+)\s+(\S+)\s*(.*)$", s)
        if not m:
            continue
        idx = int(m.group(1))
        state = m.group(4).strip()
        devices.append(AccelDevice(
            name=m.group(2), index=idx,
            health="OK" if state.lower().startswith("available") else (state or "OK"),
            utilization=0.0, memory_used_mb=0, memory_total_mb=0,
            temperature_c=0, power_w=0.0, bus_id=m.group(3), chip_id=idx,
        ))
    return devices


class GpuSmiBackend(AcceleratorBackend):
    """通用 GPU 设备后端（通过设备原生管理接口采集）。"""

    key = "gpu"
    family = "gpu"
    tool = "mx-smi"
    label = "国产算力"
    torch_binding_module = "torch"

    temp_warn_c = 85.0
    mem_warn_pct = 95.0
    timeout = 15.0

    def __init__(self) -> None:
        self._tool = _tool_path("mx-smi")
        self._power_caps: dict[int, float] = {}
        self._info_cache: dict[str, Any] = {}

    # ---------- 能力 ----------

    def capabilities(self) -> dict[str, Any]:
        return {
            "vendor_kernel_dev": False,     # 不具备设备自研算子语言的编译/剖析链路
            "vendor_offline_model": False,  # 不具备 ATC/OM 离线模型链路
            "vendor_quant": False,          # 不具备设备专有量化工具
            "monitor": True,
            "train": True,
            "infer": True,
            "device_info": True,
        }

    # ---------- 可用性 ----------

    def available(self) -> bool:
        return bool(self._tool)

    @property
    def transport(self) -> str:
        return "local" if self._tool else "unavailable"

    @property
    def power_warn_w(self) -> float:  # type: ignore[override]
        """按额定功耗的 90% 作为告警阈值（未取到额定值时给保守默认值）。"""
        caps = [c for c in self._power_caps.values() if c > 0]
        cap = max(caps) if caps else 350.0
        return round(cap * 0.9, 1)

    # ---------- 命令执行 ----------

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

    # ---------- 采集 ----------

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        out = ""
        try:
            out = await self._run([])
            if out:
                self._info_cache.update(parse_mx_smi_versions(out))
            devices, caps = parse_mx_smi_table(out) if out else ([], {})
        except Exception:
            devices, caps = [], {}

        # 记住额定功耗，用于健康阈值
        for idx, cap in (caps or {}).items():
            if cap > 0:
                self._power_caps[idx] = cap

        if not devices:
            devices = await self._devices_from_json(out)

        if not devices:
            try:
                devices = parse_mx_smi_list(await self._run(["-L"]))
            except Exception:
                devices = []

        if not devices:
            raise RuntimeError(
                f"未能解析 {self.tool} 输出。前 500 字:\n{(out or '')[:500]}"
            )

        if chip >= 0:
            devices = [d for d in devices if d.index == chip] or devices
        return devices

    async def _devices_from_json(self, table_out: str) -> list[AccelDevice]:
        """兜底一：解析 mx-smi -j 的 JSON（利用率/温度/功耗）。"""
        import json as _json
        try:
            out = await self._run(["-j"])
            start = out.find("{")
            if start < 0:
                return []
            data = _json.loads(out[start:])
        except Exception:
            return []

        # 名称从 -L 取（JSON 内不含型号名）
        name_by_idx: dict[int, str] = {}
        try:
            for d in parse_mx_smi_list(await self._run(["-L"])):
                name_by_idx[d.index] = d.name
        except Exception:
            pass

        devices: list[AccelDevice] = []
        for key, val in data.items():
            if not isinstance(val, dict) or "device_id" not in val:
                continue
            idx = int(val.get("device_id", len(devices)))
            power = 0.0
            bp = val.get("board_power", {})
            if isinstance(bp, dict) and isinstance(bp.get("power"), dict):
                try:
                    power = round(sum(float(v) for v in bp["power"].values()), 1)
                except Exception:
                    power = 0.0
            mem_used = mem_total = 0
            for s in (val.get("sgpu_info") or []):
                try:
                    mem_used += int(float(s.get("vram_used", 0)))
                    mem_total += int(float(s.get("vram_quota", 0)))
                except Exception:
                    continue
            reason = str(val.get("unavailable_reason", "") or "")
            devices.append(AccelDevice(
                name=name_by_idx.get(idx, ""), index=idx,
                health="OK" if not reason else reason,
                utilization=float(val.get("utilization", 0) or 0),
                memory_used_mb=mem_used, memory_total_mb=mem_total,
                temperature_c=int(float(val.get("hotspot", 0) or 0)),
                power_w=power, bus_id=key, chip_id=idx,
            ))
        return devices

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        try:
            out = await self._run(["--show-all-process"])
        except Exception:
            return []
        procs = parse_mx_smi_processes(out)
        if chip >= 0:
            procs = [p for p in procs if p.chip_id == chip] or procs
        return procs

    # ---------- 描述 ----------

    def info(self) -> dict[str, Any]:
        base = super().info()
        base.update({
            "tool": self.tool,
            "tool_version": self._info_cache.get("smi_version", ""),
            "toolkit_name": "",
            "toolkit_version": self._info_cache.get("toolkit_version", ""),
            "driver_version": self._info_cache.get("driver_version", ""),
            "torch_binding": "cuda",
        })
        return base

    async def probe(self) -> dict[str, Any]:
        """额外解析工具链/驱动版本，用于环境信息展示。"""
        try:
            out = await self._run([])
            m = re.search(r"Kernel Mode Driver Version:\s*([\d.]+)", out)
            if m:
                self._info_cache["driver_version"] = m.group(1)
            m = re.search(r"(?:MACA|Toolkit) Version:\s*([\d.]+)", out)
            if m:
                self._info_cache["toolkit_version"] = m.group(1)
            m = re.search(r"version:\s*([\d.]+)", out)
            if m:
                self._info_cache["smi_version"] = m.group(1)
        except Exception:
            pass
        return await super().probe()

    # ---------- torch 适配 ----------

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
