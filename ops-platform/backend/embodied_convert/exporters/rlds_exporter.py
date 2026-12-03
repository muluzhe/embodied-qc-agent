"""RLDS 导出器。

输出结构 (NPZ，每个 episode 一个文件):
  output_dir/
    episode_0.npz
      action            (T, D_act)
      observation.state (T, D_state)
      observation.image (T, H, W, C) uint8
      reward            (T,)
      is_terminal       (T,)
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

from ..models import Episode


class RldsExporter:
    """导出为 RLDS NPZ 格式。"""

    def __init__(self, output_dir: str, features: dict | None = None):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self._ep_count = 0
        self.features = features or {}

    def open(self):
        pass

    def close(self):
        pass

    def write_episode(self, episode: Episode):
        ep_key = f"episode_{self._ep_count}"
        path = self.output_dir / f"{ep_key}.npz"

        data = {}

        T = episode.length
        data["action"] = np.stack([s.action for s in episode.steps])
        data["observation.state"] = np.stack([s.state for s in episode.steps])
        data["reward"] = np.array([s.reward for s in episode.steps], dtype=np.float32)
        data["is_terminal"] = np.array([s.done for s in episode.steps], dtype=bool)

        # 相机
        cam_keys = [k for k in episode.steps[0].observations if k.startswith("cam:")]
        for cam_key in cam_keys:
            cam_name = cam_key.split(":", 1)[1]
            imgs = np.stack([s.observations[cam_key] for s in episode.steps])
            data[f"observation.{cam_name}"] = imgs

        # 传感器
        sensor_keys = [k for k in episode.steps[0].observations if k.startswith("sensor:")]
        for sensor_key in sensor_keys:
            sensor_name = sensor_key.split(":", 1)[1]
            sensor_data = np.stack([s.observations[sensor_key] for s in episode.steps])
            data[f"observation.{sensor_name}"] = sensor_data

        # 语言
        if episode.steps[0].language_instruction:
            data["language"] = episode.steps[0].language_instruction
        if episode.steps[0].language_instruction_zh:
            data["language_zh"] = episode.steps[0].language_instruction_zh

        np.savez_compressed(path, **data)
        self._ep_count += 1

    def get_output_path(self) -> str:
        return str(self.output_dir)
