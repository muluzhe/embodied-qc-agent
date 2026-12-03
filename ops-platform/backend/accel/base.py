"""加速卡后端抽象基类 —— 统一 NPU / GPU 的采集与 torch 适配接口。

设计目标：
  1. 屏蔽硬件差异：上层（api / collector / task_monitor / yolo_runner）只依赖本抽象，
     不出现任何厂商专有调用。
  2. 兼容历史契约：AccelDevice / AccelProcess 字段与早期设备模型完全一致，
     前端与数据库无需改动即可复用。
  3. 新增后端只需继承 AcceleratorBackend 并实现少量方法，在 registry 中注册即可。
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


# ---------- torch 可用性缓存（避免服务启动阶段同步导入 torch）----------

_TORCH_READY_CACHE: dict[str, bool] = {}


# ---------- 统一数据模型 ----------

@dataclass
class AccelDevice:
    """统一的设备视图（字段与早期设备模型保持一致）。"""

    name: str                   # 设备真实型号，仅内部使用，不直接对外展示
    index: int
    health: str
    utilization: float          # 计算单元利用率 %
    memory_used_mb: int
    memory_total_mb: int
    temperature_c: int
    power_w: float
    bus_id: str = ""
    chip_id: int = 0
    is_mock: bool = False
    mock_warning: str = ""

    # ---- 派生属性（历史行为保持）----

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

    @property
    def display_name(self) -> str:
        """统一展示名，不含厂商、型号与设备类别。"""
        return f"国产算力 #{self.index}"


@dataclass
class AccelProcess:
    """统一的设备进程视图（字段与早期进程模型保持一致）。"""

    pid: int
    name: str
    chip_id: int
    memory_mb: int
    utilization: float = 0.0


# ---------- 后端基类 ----------

class AcceleratorBackend:
    """加速卡后端抽象基类。

    子类需要覆盖的最小集合：
      - key / family / tool（类属性）
      - available()            本机是否可用
      - get_devices()          采集设备列表
      - get_processes()        采集进程列表（可选，默认空）
      - probe_detail()         采集环境/版本信息（可选）
      - torch_ready() / torch_device() / torch_prepare() / torch_sync()
    """

    key: str = "none"
    family: str = "none"        # "npu" | "gpu" | "none"
    tool: str = ""              # 采集工具名（内部使用）
    label: str = "国产算力"      # 统一展示名
    transport: str = "local"    # local | ssh | mock
    # torch 侧需要导入的绑定模块名（用于轻量可用性判断）
    torch_binding_module: str = ""

    # 健康告警阈值（子类可按平台覆盖）
    temp_warn_c: float = 85.0
    power_warn_w: float = 0.0   # 0 表示不启用固定阈值，由子类动态给出
    mem_warn_pct: float = 95.0

    # ---------- 能力声明（驱动"按设备类型自动适配功能"）----------

    def capabilities(self) -> dict[str, Any]:
        """返回功能能力开关，供 API 层做功能裁剪。"""
        return {
            # 底层工具链专有开发流程（仅 NPU 生态具备）
            "vendor_kernel_dev": False,     # 设备自研算子语言编译/剖析
            "vendor_offline_model": False,  # 设备专有离线模型转换/部署
            "vendor_quant": False,          # 设备专有量化工具
            # 通用能力（两种设备均支持）
            "monitor": True,
            "train": True,
            "infer": True,
            "device_info": True,
        }

    # ---------- 可用性 ----------

    def available(self) -> bool:
        return False

    async def probe(self) -> dict[str, Any]:
        """探测本机硬件，返回中性化的探测结果。"""
        info = self.info()
        try:
            devices = await self.get_devices(-1)
            info["device_count"] = len(devices)
            if devices:
                d = devices[0]
                info["memory_total_mb"] = d.memory_total_mb
                info["utilization"] = d.utilization
        except Exception as e:  # 探测失败不应中断启动
            info["probe_error"] = str(e)[:200]
        return info

    # ---------- 采集 ----------

    async def get_devices(self, chip: int = -1) -> list[AccelDevice]:
        raise NotImplementedError

    async def get_processes(self, chip: int = -1) -> list[AccelProcess]:
        return []

    async def get_health(self) -> dict[str, Any]:
        """基于统一阈值做启发式异常检测。"""
        devices = await self.get_devices(-1)
        alerts: list[dict[str, Any]] = []
        for d in devices:
            if d.health.upper() not in ("OK", "HEALTHY", "AVAILABLE", ""):
                alerts.append({"chip": d.index, "level": "critical",
                               "msg": f"设备状态异常: {d.health}"})
            if d.temperature_c and d.temperature_c >= self.temp_warn_c:
                alerts.append({"chip": d.index, "level": "warning",
                               "msg": f"温度过高: {d.temperature_c}°C"})
            if d.power_w and self.power_warn_w and d.power_w >= self.power_warn_w:
                alerts.append({"chip": d.index, "level": "warning",
                               "msg": f"功耗过高: {d.power_w}W"})
            if d.memory_util_pct >= self.mem_warn_pct:
                alerts.append({"chip": d.index, "level": "warning",
                               "msg": f"显存接近满载: {d.memory_util_pct}%"})
        return {"ok": len(alerts) == 0, "alerts": alerts,
                "mode": self.mode_label, "family": self.family}

    # ---------- 对外描述 ----------

    @property
    def mode_label(self) -> str:
        """采集体征（transport），不含厂商与型号。"""
        return self.transport

    def info(self) -> dict[str, Any]:
        """中性化的后端描述，可安全下发到前端。"""
        return {
            "key": self.key,
            "family": self.family,
            "family_label": self.family_label,
            "label": self.label,
            "transport": self.transport,
            "tool": self.tool,
            "toolkit_name": "",
            "toolkit_version": "",
            "driver_version": "",
            "device_count": 0,
            "capabilities": self.capabilities(),
        }

    @property
    def family_label(self) -> str:
        """对外展示口径：统一为「国产算力」。"""
        return "国产算力"

    def describe(self) -> dict[str, Any]:
        """内部诊断信息（含工具名，仅供服务端日志）。"""
        return self.info()

    # ---------- torch 适配 ----------

    def torch_ready_hint(self) -> bool:
        """轻量可用性判断：不导入 torch，只看绑定模块是否存在。

        启动阶段用它代替真实探测，避免首次导入 torch 阻塞服务就绪；
        真实结果由 warmup() 在后台线程算出并写入缓存。
        """
        if self.family not in ("npu", "gpu"):
            return False
        if not self.torch_binding_module:
            return True
        try:
            import importlib.util
            return importlib.util.find_spec(self.torch_binding_module) is not None
        except Exception:
            return False

    def torch_ready(self) -> bool:
        """该后端的 torch 设备是否真正可用（带缓存）。

        首次调用可能触发 torch 导入（耗时较长），因此优先返回缓存；
        缓存未命中时退化为轻量判断，精确结果由 warmup() 补齐。
        """
        cached = _TORCH_READY_CACHE.get(self.key)
        if cached is not None:
            return cached
        return self.torch_ready_hint()

    def torch_ready_probe(self) -> bool:
        """真实探测（会导入 torch），仅供后台预热调用。"""
        return self.family in ("npu", "gpu")

    def warmup(self) -> bool:
        """在后台线程中完成一次真实探测并写入缓存。"""
        try:
            ready = bool(self.torch_ready_probe())
        except Exception:
            ready = False
        _TORCH_READY_CACHE[self.key] = ready
        return ready

    def torch_device(self, index: int = 0) -> str:
        """返回 ultralytics / torch 可识别的设备字符串。"""
        return "cpu"

    def torch_prepare(self, index: int = 0) -> None:
        """导入必要的 torch 扩展并绑定设备（失败应静默降级）。"""
        return None

    def torch_sync(self) -> None:
        """同步设备（等待计算完成）。"""
        return None

    def to_device(self, module):
        """把 torch module 搬到加速设备上。"""
        return module
