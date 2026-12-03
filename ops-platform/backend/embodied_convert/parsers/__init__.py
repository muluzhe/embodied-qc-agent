"""解析器包 — 5 个解析器，读取源数据，按 yaml 映射填充到中间模型。"""
from .robomimic_parser import RobomimicParser
from .rlds_parser import RldsParser
from .lerobot_v2_parser import LeRobotV2Parser
from .lerobot_v3_parser import LeRobotV3Parser
from .agibot_parser import AgiBotParser

PARSERS = {
    "robomimic": RobomimicParser,
    "rlds": RldsParser,
    "lerobot_v2": LeRobotV2Parser,
    "lerobot_v3": LeRobotV3Parser,
    "agibot": AgiBotParser,
}


def get_parser(source_type: str):
    cls = PARSERS.get(source_type)
    if cls is None:
        raise ValueError(f"不支持的源类型: {source_type}，支持: {list(PARSERS.keys())}")
    return cls