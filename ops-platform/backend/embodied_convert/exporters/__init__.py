"""导出器包 — 4 个基本格式导出器，读取中间 episode，输出目标格式完整数据集。"""
from .robomimic_exporter import RobomimicExporter
from .rlds_exporter import RldsExporter
from .lerobot_v2_exporter import LeRobotV2Exporter
from .lerobot_v3_exporter import LeRobotV3Exporter

EXPORTERS = {
    "robomimic": RobomimicExporter,
    "rlds": RldsExporter,
    "lerobot_v2": LeRobotV2Exporter,
    "lerobot_v3": LeRobotV3Exporter,
}


def get_exporter(target_format: str):
    cls = EXPORTERS.get(target_format)
    if cls is None:
        raise ValueError(f"不支持的目标格式: {target_format}，支持: {list(EXPORTERS.keys())}")
    return cls