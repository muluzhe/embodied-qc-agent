"""自研生态设备状态采集客户端 —— 三模式自动选择（local / ssh / mock）。

三种采集方式：
  1. local —— 本机直接调用设备管理接口（最常用）
  2. ssh   —— SSH 远程连接设备节点后调用管理接口
  3. mock  —— 未检测到管理接口且无 SSH 配置时回退，保证零依赖可跑通 Demo

数据来源为设备官方管理接口，数据真实。
"""
from __future__ import annotations

import asyncio
import os
import random
import re
import subprocess
from dataclasses import dataclass, field
from shutil import which
from typing import Any

try:
    import asyncssh
    _HAS_ASYNCSSH = True
except ImportError:
    _HAS_ASYNCSSH = False


# ---------- 环境变量辅助（新名优先，兼容旧名）----------

def _env(new: str, old: str = "") -> str:
    """读取环境变量：优先新名称，回退旧名称（保证既有部署不受影响）。"""
    v = os.getenv(new)
    if v not in (None, ""):
        return v
    return os.getenv(old, "") if old else ""


def _platform_env() -> str:
    """运行环境标识（production 时不返回模拟数据）。"""
    return (_env("PLATFORM_ENV", "ASCEND_ENV") or "").lower()

# ---------- 数据结构 ----------

@dataclass
class DevDevice:
    name: str
    index: int
    health: str
    utilization: float          # AICore %
    memory_used_mb: int
    memory_total_mb: int
    temperature_c: int
    power_w: float
    bus_id: str = ""
    chip_id: int = 0
    is_mock: bool = False
    mock_warning: str = ""

    @property
    def memory_used_gb(self) -> float:
        return round(self.memory_used_mb / 1024, 2)

    @property
    def memory_total_gb(self) -> float:
        return round(self.memory_total_mb / 1024, 2)

    @property
    def memory_util_pct(self) -> float:
        if self.memory_total_mb <= 0:
            return 0.0
        return round(self.memory_used_mb / self.memory_total_mb * 100, 1)


@dataclass
class DevProcess:
    pid: int
    name: str
    chip_id: int
    memory_mb: int
    utilization: float = 0.0


# ---------- 配置 ----------

@dataclass
class DevConfig:
    ssh_host: str = field(default_factory=lambda: _env("DEVKIT_SSH_HOST", "NPU_SSH_HOST"), repr=False)
    ssh_port: int = int(_env("DEVKIT_SSH_PORT", "NPU_SSH_PORT") or "22")
    ssh_user: str = field(default_factory=lambda: _env("DEVKIT_SSH_USER", "NPU_SSH_USER") or "root", repr=False)
    ssh_password: str = field(default_factory=lambda: _env("DEVKIT_SSH_PASSWORD", "NPU_SSH_PASSWORD"), repr=False)
    ssh_key_file: str = field(default_factory=lambda: _env("DEVKIT_SSH_KEY_FILE", "NPU_SSH_KEY_FILE"), repr=False)
    timeout: float = 15.0


# ---------- 解析函数 ----------

def _parse_dev_smi_table(stdout: str) -> list[DevDevice]:
    """解析设备管理接口的表格输出。

    表格格式（每台设备两行）：
      | 0     910B1           | OK            | 67.5        42                0/0      |
      | 0                    | 0000:C1:00.0  | 0.0         0/65536                    |

    第一行：NPU编号、名称、健康、功率W、温度C、Hugepages
    第二行：Chip、Bus-Id、AICore(%)、Memory-Usage(MB) 用/总
    """
    gpus: list[DevDevice] = []
    pending: dict[str, Any] | None = None

    for raw_line in stdout.splitlines():
        line = raw_line.strip()
        if not line.startswith("|"):
            continue
        cols = [c.strip() for c in line.split("|")]
        # cols[0] 为空，cols[-1] 为空
        cols = [c for c in cols if c != ""]
        if len(cols) < 3:
            continue

        # 跳过表头/分隔行
        if set(cols[0]) == {"="} or cols[0] == "NPU":
            continue
        if "npu-smi" in line or "Version" in line:
            continue

        # 第一行：NPU 编号 + 名称 + 健康 + 功率 + 温度 + Hugepages
        # 形如 ["0     910B1", "OK", "67.5        42                0/0"]
        first_cell = cols[0]
        m = re.match(r"^(\d+)\s+(\S+)", first_cell)
        if m and len(cols) >= 3:
            npu_idx = int(m.group(1))
            name = m.group(2)
            health = cols[1]
            # cols[2] 形如 "67.5        42                0/0"
            # 提取功率、温度
            numbers = re.findall(r"(\d+(?:\.\d+)?)", cols[2])
            power_w = float(numbers[0]) if numbers else 0.0
            temp_c = int(float(numbers[1])) if len(numbers) > 1 else 0
            pending = {
                "index": npu_idx, "name": name, "health": health,
                "power_w": power_w, "temperature_c": temp_c,
            }
            continue

        # 第二行：Chip + Bus-Id + AICore(%) + Memory-Usage
        # 形如 ["0", "0000:C1:00.0", "0.0         0/65536"]
        if pending is not None:
            chip_id = 0
            try:
                chip_id = int(cols[0])
            except ValueError:
                pass
            bus_id = cols[1] if len(cols) > 1 else ""
            # cols[2] 形如 "0    0/0    3428/65536"（AICore, Memory-Usage, HBM-Usage）
            last_cell = cols[2] if len(cols) > 2 else ""
            util_match = re.match(r"^(\d+(?:\.\d+)?)", last_cell)
            util = float(util_match.group(1)) if util_match else 0.0
            # 提取所有 x / y 对：[Memory-Usage, HBM-Usage]
            mem_pairs = re.findall(r"(\d+)\s*/\s*(\d+)", last_cell)
            # HBM（真实显存）是最后一对
            if mem_pairs:
                mem_used = int(mem_pairs[-1][0])
                mem_total = int(mem_pairs[-1][1])
            else:
                mem_used = mem_total = 0

            gpus.append(DevDevice(
                name=pending["name"], index=pending["index"],
                health=pending["health"], utilization=util,
                memory_used_mb=mem_used, memory_total_mb=mem_total,
                temperature_c=pending["temperature_c"],
                power_w=pending["power_w"],
                bus_id=bus_id, chip_id=chip_id,
            ))
            pending = None

    return gpus


def parse_dev_smi(stdout: str) -> list[DevDevice]:
    """解析设备管理接口输出，返回设备列表。"""
    return _parse_dev_smi_table(stdout)


def parse_dev_processes(stdout: str) -> list[DevProcess]:
    """解析设备管理接口的进程输出，返回进程列表。

    格式（表格）：
      | Dev  PID    Name          Memory(MB) |
      | 0    1234   python        1024        |
    """
    procs: list[DevProcess] = []
    for line in stdout.splitlines():
        s = line.strip()
        if not s.startswith("|"):
            continue
        cols = [c.strip() for c in s.split("|")]
        cols = [c for c in cols if c != ""]
        if len(cols) < 3:
            continue
        if cols[0] in ("Dev", "") or set(cols[0]) == {"="}:
            continue
        try:
            chip_id = int(cols[0])
            pid = int(cols[1])
            name = cols[2] if len(cols) > 2 else ""
            mem = int(cols[3]) if len(cols) > 3 and cols[3].isdigit() else 0
            procs.append(DevProcess(pid=pid, name=name, chip_id=chip_id, memory_mb=mem))
        except (ValueError, IndexError):
            continue
    return procs


# ---------- mock 数据 ----------

def _mock_gpu_status() -> list[DevDevice]:
    """mock 演示数据：1 张模拟设备，32GB 显存。仅开发环境使用，生产环境返回空。"""
    if _platform_env() == "production":
        return []
    random.seed(42)
    return [
        DevDevice(
            name="GenericDevice", index=0, health="OK",
            utilization=round(random.uniform(0, 30), 1),
            memory_used_mb=random.randint(0, 4096),
            memory_total_mb=32768,
            temperature_c=random.randint(38, 50),
            power_w=round(random.uniform(60, 80), 1),
            bus_id="0000:C1:00.0", chip_id=0,
            is_mock=True, mock_warning="未检测到加速设备，显示为模拟数据",
        )
    ]


def _mock_processes() -> list[DevProcess]:
    return []


# ---------- 客户端 ----------

class DevKitClient:
    """自研生态设备采集客户端：本机 / SSH 远程 / mock 三模式自动选择。"""

    def __init__(self, config: DevConfig | None = None) -> None:
        self.config = config or DevConfig()
        self._local = which("npu-smi") is not None
        self._ssh = bool(self.config.ssh_host) and not self._local
        self._mock = not (self._local or self._ssh)
        if self._mock:
            random.seed(42)
        if self._ssh and not _HAS_ASYNCSSH:
            raise RuntimeError("检测到 SSH 配置但未安装 asyncssh，请 pip install asyncssh")

    @property
    def is_mock(self) -> bool:
        return self._mock

    @property
    def mode_label(self) -> str:
        if self._local:
            return "local"
        if self._ssh:
            return f"ssh({self.config.ssh_host})"
        return "mock"

    # ---------- 命令执行 ----------

    async def _run(self, cmd: str) -> str:
        if self._local:
            proc = await asyncio.create_subprocess_shell(
                cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            )
            out, _ = await asyncio.wait_for(proc.communicate(), self.config.timeout)
            return out.decode("utf-8", errors="replace")
        if self._ssh:
            return await self._ssh_run(cmd)
        return ""

    async def _ssh_run(self, cmd: str) -> str:
        kwargs: dict[str, Any] = {
            "host": self.config.ssh_host, "port": self.config.ssh_port,
            "username": self.config.ssh_user, "known_hosts": None,
        }
        if self.config.ssh_password:
            kwargs["password"] = self.config.ssh_password
        if self.config.ssh_key_file:
            kwargs["client_keys"] = [self.config.ssh_key_file]
        async with asyncssh.connect(**kwargs) as conn:
            r = await conn.run(cmd, timeout=self.config.timeout)
            return r.stdout

    # ---------- GPU 监控 ----------

    async def get_dev_status(self, chip: int = 0) -> list[DevDevice]:
        if self._mock:
            return _mock_gpu_status()
        out = await self._run("npu-smi info")
        gpus = parse_dev_smi(out)
        if not gpus:
            raise RuntimeError(
                f"未能解析 npu-smi 输出。前 500 字:\n{out[:500]}"
            )
        if chip >= 0:
            gpus = [g for g in gpus if g.index == chip] or gpus
        return gpus

    async def get_dev_processes(self, chip: int = 0) -> list[DevProcess]:
        if self._mock:
            return _mock_processes()
        out = await self._run("npu-smi info -t proc-mem")
        procs = parse_dev_processes(out)
        if chip >= 0:
            procs = [p for p in procs if p.chip_id == chip] or procs
        return procs

    async def get_dev_health(self) -> dict[str, Any]:
        """启发式异常检测。"""
        gpus = await self.get_dev_status(-1)
        alerts: list[dict[str, Any]] = []
        for g in gpus:
            if g.health != "OK":
                alerts.append({"chip": g.index, "level": "critical",
                               "msg": f"健康状态异常: {g.health}"})
            if g.temperature_c >= 85:
                alerts.append({"chip": g.index, "level": "warning",
                               "msg": f"温度过高: {g.temperature_c}°C"})
            if g.power_w >= 400:
                alerts.append({"chip": g.index, "level": "warning",
                               "msg": f"功耗过高: {g.power_w}W"})
            if g.memory_util_pct >= 95:
                alerts.append({"chip": g.index, "level": "warning",
                               "msg": f"显存接近满载: {g.memory_util_pct}%"})
        return {"ok": len(alerts) == 0, "alerts": alerts, "mode": self.mode_label}

