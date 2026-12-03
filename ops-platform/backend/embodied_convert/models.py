"""统一中间时序模型 — Episode + Step 嵌套结构。

图像统一为 HWC RGB uint8，只在内存存在，不落地中间文件。
所有解析器输出此模型，所有导出器消费此模型。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass
class Step:
    """单步时序数据。"""

    action: np.ndarray              # 动作向量 (D_act,)
    state: np.ndarray               # 本体状态 (D_state,)
    observations: dict[str, np.ndarray] = field(default_factory=dict)
    # observations 键约定:
    #   "cam:<name>"  → 图像 HWC RGB uint8
    #   "sensor:<name>" → 任意传感器数据 (1D/2D array)
    reward: float = 0.0
    done: bool = False
    timestamp: float = 0.0          # 秒
    language_instruction: str | None = None   # 英文指令
    language_instruction_zh: str | None = None  # 中文指令
    extra: dict[str, Any] = field(default_factory=dict)  # 额外字段


@dataclass
class Episode:
    """一段连续的机器人示教数据。"""

    episode_id: int                 # 全局唯一 ID
    steps: list[Step] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)
    # metadata 常用键:
    #   fps: float
    #   source_format: str
    #   demo_id: str (robomimic 多 demo)
    #   task: str
    #   robot_type: str

    @property
    def length(self) -> int:
        return len(self.steps)

    @property
    def duration(self) -> float:
        if not self.steps:
            return 0.0
        return self.steps[-1].timestamp - self.steps[0].timestamp

    def iter_steps(self):
        """流式迭代，防止 OOM。"""
        for step in self.steps:
            yield step


@dataclass
class ConvertStats:
    """转换统计报告。"""

    total_episodes: int = 0
    success: int = 0
    failed: int = 0
    failed_episodes: list[dict] = field(default_factory=list)  # [{id, error}]
    total_steps: int = 0
    output_path: str = ""

    def mark_success(self, episode: Episode):
        self.success += 1
        self.total_steps += episode.length

    def mark_failed(self, episode_id: int, error: str):
        self.failed += 1
        self.failed_episodes.append({"id": episode_id, "error": error})

    def to_dict(self) -> dict:
        return {
            "total_episodes": self.total_episodes,
            "success": self.success,
            "failed": self.failed,
            "total_steps": self.total_steps,
            "output_path": self.output_path,
            "failed_episodes": self.failed_episodes,
        }
