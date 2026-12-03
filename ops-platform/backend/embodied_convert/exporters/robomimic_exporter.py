"""Robomimic HDF5 导出器。

输出结构:
  output_dir/
    demo.hdf5
      /data/
        demo_0/
          actions    (T, D_act)
          dones      (T,)
          rewards    (T,)
          obs/
            joint_pos  (T, D_state)
            cam0       (T, H, W, C) uint8
"""
from __future__ import annotations

from pathlib import Path

import h5py
import numpy as np

from ..models import Episode


class RobomimicExporter:
    """导出为 robomimic HDF5 格式。"""

    def __init__(self, output_dir: str, features: dict | None = None):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.file: h5py.File | None = None
        self.features = features or {}

    def open(self):
        path = self.output_dir / "demo.hdf5"
        self.file = h5py.File(path, "w")
        self._demo_count = 0

    def close(self):
        if self.file is not None:
            self.file.close()
            self.file = None

    def write_episode(self, episode: Episode):
        """写入单段 episode。"""
        if self.file is None:
            self.open()

        assert self.file is not None
        demo_key = f"demo_{self._demo_count}"
        grp = self.file.create_group(f"data/{demo_key}")
        self._demo_count += 1

        T = episode.length

        # 基本字段
        actions = np.stack([s.action for s in episode.steps])
        grp.create_dataset("actions", data=actions)

        states = np.stack([s.state for s in episode.steps])
        grp.create_dataset("obs/joint_pos", data=states)

        rewards = np.array([s.reward for s in episode.steps], dtype=np.float32)
        grp.create_dataset("rewards", data=rewards)

        dones = np.array([s.done for s in episode.steps], dtype=bool)
        grp.create_dataset("dones", data=dones)

        # 相机图像
        obs_grp = grp.require_group("obs")
        cam_keys = [k for k in episode.steps[0].observations if k.startswith("cam:")]
        for cam_key in cam_keys:
            cam_name = cam_key.split(":", 1)[1]
            imgs = np.stack([s.observations[cam_key] for s in episode.steps])
            obs_grp.create_dataset(cam_name, data=imgs)

        # 额外传感器
        sensor_keys = [k for k in episode.steps[0].observations if k.startswith("sensor:")]
        for sensor_key in sensor_keys:
            sensor_name = sensor_key.split(":", 1)[1]
            sensor_data = np.stack([s.observations[sensor_key] for s in episode.steps])
            obs_grp.create_dataset(sensor_name, data=sensor_data)

        # 语言指令（存为属性）
        if episode.steps[0].language_instruction:
            grp.attrs["language"] = episode.steps[0].language_instruction
        if episode.steps[0].language_instruction_zh:
            grp.attrs["language_zh"] = episode.steps[0].language_instruction_zh

    def get_output_path(self) -> str:
        return str(self.output_dir / "demo.hdf5")
