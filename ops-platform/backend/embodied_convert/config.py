"""YAML 配置加载 — 每个源数据集配一份 yaml，定义字段映射、丢弃字段、预处理。

适配不同厂商自定义 group / 键名（重点解决 robomimic hdf5 变体）。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml


@dataclass
class ImagePreprocess:
    """图像预处理配置。"""

    resize: dict[str, list[int]] = field(default_factory=dict)  # {"cam0": [224, 224]}
    channel_order: str = "rgb"  # "rgb" | "bgr"


@dataclass
class FieldMapping:
    """源数据 → 中间模型字段映射。"""

    action: str = "action"
    state: str = "obs/joint_pos"
    cameras: dict[str, str] = field(default_factory=dict)  # {"cam0": "obs/cam0"}
    reward: str = "reward"
    done: str = "done"
    language: str | None = None
    language_zh: str | None = None
    timestamp: str | None = None  # 若为 None 则用帧号/fps 推算
    extra_sensors: dict[str, str] = field(default_factory=dict)  # {"force": "obs/force"}


@dataclass
class ConvertConfig:
    """转换配置。"""

    source_type: str               # robomimic | rlds | lerobot_v2 | lerobot_v3
    source_path: str               # 数据路径
    field_mapping: FieldMapping = field(default_factory=FieldMapping)
    preprocess: ImagePreprocess = field(default_factory=ImagePreprocess)
    discard: list[str] = field(default_factory=list)  # 丢弃的源字段
    target_format: str = ""        # 输出格式
    output_dir: str = ""           # 输出目录
    fps: float = 20.0              # 默认帧率（无时间戳时用）
    episode_keys: list[str] = field(default_factory=list)  # 指定 episode key 列表（空=全部）
    features: dict[str, dict] = field(default_factory=dict)  # LeRobot 特征描述 {name: {dtype, shape, type}}
    metadata: dict[str, Any] = field(default_factory=dict)
    annotation_path: str | None = None  # VLA 标注 json 路径（可选）：提供后按 sub_episodes 切分 episode 并附带语言标注

    @classmethod
    def from_yaml(cls, path: str | Path) -> "ConvertConfig":
        with open(path, "r", encoding="utf-8") as f:
            raw = yaml.safe_load(f)

        source = raw.get("source", {})
        fm_raw = raw.get("field_mapping", {})
        pp_raw = raw.get("preprocess", {})

        fm = FieldMapping(
            action=fm_raw.get("action", "action"),
            state=fm_raw.get("state", "obs/joint_pos"),
            cameras=fm_raw.get("cameras", {}),
            reward=fm_raw.get("reward", "reward"),
            done=fm_raw.get("done", "done"),
            language=fm_raw.get("language"),
            language_zh=fm_raw.get("language_zh"),
            timestamp=fm_raw.get("timestamp"),
            extra_sensors=fm_raw.get("extra_sensors", {}),
        )

        pp = ImagePreprocess(
            resize=pp_raw.get("image_resize", {}),
            channel_order=pp_raw.get("channel_order", "rgb"),
        )

        return cls(
            source_type=source.get("type", ""),
            source_path=source.get("path", ""),
            field_mapping=fm,
            preprocess=pp,
            discard=raw.get("discard", []),
            target_format=raw.get("target_format", ""),
            output_dir=raw.get("output_dir", ""),
            fps=raw.get("fps", 20.0),
            episode_keys=raw.get("episode_keys", []),
            features=raw.get("features", {}),
            metadata=raw.get("metadata", {}),
            annotation_path=raw.get("annotation_path"),
        )

    @classmethod
    def from_dict(cls, d: dict) -> "ConvertConfig":
        """从 API 传入的 dict 构建配置。"""
        fm_raw = d.get("field_mapping", {})
        pp_raw = d.get("preprocess", {})

        fm = FieldMapping(
            action=fm_raw.get("action", "action"),
            state=fm_raw.get("state", "obs/joint_pos"),
            cameras=fm_raw.get("cameras", {}),
            reward=fm_raw.get("reward", "reward"),
            done=fm_raw.get("done", "done"),
            language=fm_raw.get("language"),
            language_zh=fm_raw.get("language_zh"),
            timestamp=fm_raw.get("timestamp"),
            extra_sensors=fm_raw.get("extra_sensors", {}),
        )

        pp = ImagePreprocess(
            resize=pp_raw.get("image_resize", {}),
            channel_order=pp_raw.get("channel_order", "rgb"),
        )

        source = d.get("source", {})
        return cls(
            source_type=source.get("type", d.get("source_type", "")),
            source_path=source.get("path", d.get("source_path", "")),
            field_mapping=fm,
            preprocess=pp,
            discard=d.get("discard", []),
            target_format=d.get("target_format", ""),
            output_dir=d.get("output_dir", ""),
            fps=d.get("fps", 20.0),
            episode_keys=d.get("episode_keys", []),
            features=d.get("features", {}),
            metadata=d.get("metadata", {}),
            annotation_path=d.get("annotation_path"),
        )

    def to_dict(self) -> dict:
        return {
            "source_type": self.source_type,
            "source_path": self.source_path,
            "target_format": self.target_format,
            "output_dir": self.output_dir,
            "fps": self.fps,
            "field_mapping": {
                "action": self.field_mapping.action,
                "state": self.field_mapping.state,
                "cameras": self.field_mapping.cameras,
                "reward": self.field_mapping.reward,
                "done": self.field_mapping.done,
                "language": self.field_mapping.language,
                "language_zh": self.field_mapping.language_zh,
                "timestamp": self.field_mapping.timestamp,
                "extra_sensors": self.field_mapping.extra_sensors,
            },
            "preprocess": {
                "image_resize": self.preprocess.resize,
                "channel_order": self.preprocess.channel_order,
            },
            "discard": self.discard,
            "features": self.features,
            "annotation_path": self.annotation_path,
        }


# ── 预置配置模板 ──────────────────────────────────────────────

PRESET_CONFIGS = {
    "robomimic": {
        "source": {"type": "robomimic"},
        "field_mapping": {
            "action": "actions",
            "state": "obs/joint_states",
            "cameras": {"agentview": "obs/agentview_rgb", "eye_in_hand": "obs/eye_in_hand_rgb"},
            "reward": "rewards",
            "done": "dones",
        },
        "preprocess": {"channel_order": "rgb"},
    },
    "lerobot_v2": {
        "source": {"type": "lerobot_v2"},
        "field_mapping": {
            "action": "action",
            "state": "observation.state",
            "cameras": {"cam0": "observation.images.cam0"},
            "reward": "reward",
            "done": "done",
        },
        "preprocess": {"channel_order": "rgb"},
    },
    "lerobot_v3": {
        "source": {"type": "lerobot_v3"},
        "field_mapping": {
            "action": "action",
            "state": "observation.state",
            "cameras": {"cam0": "observation.images.cam0"},
            "reward": "reward",
            "done": "done",
        },
        "preprocess": {"channel_order": "rgb"},
    },
    "rlds": {
        "source": {"type": "rlds"},
        "field_mapping": {
            "action": "action",
            "state": "observation.state",
            "cameras": {"cam0": "observation.image"},
            "reward": "reward",
            "done": "is_terminal",
        },
        "preprocess": {"channel_order": "rgb"},
    },
    "agibot": {
        "source": {"type": "agibot"},
        "field_mapping": {
            "action": "action/joint/position",
            "state": "state/joint/position",
            "cameras": {
                "head": "camera/head/color",
                "hand_left": "camera/hand_left/color",
                "hand_right": "camera/hand_right/color",
            },
            "reward": "",
            "done": "",
        },
        "preprocess": {"channel_order": "rgb"},
    },
}
