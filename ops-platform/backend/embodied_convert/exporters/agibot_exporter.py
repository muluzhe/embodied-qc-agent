"""AgiBot 数据格式导出器。

输出 AgiBot 兼容格式：
  output_dir/
    record/raw_joints.h5     # action/state HDF5
    camera/head/color/       # 头部 RGB 图片
    camera/hand_left/color/  # 左手指 RGB
    camera/hand_right/color/ # 右手指 RGB
    meta_info.json           # 元信息
"""
from __future__ import annotations

import json
from pathlib import Path

import h5py
import numpy as np

from ..models import Episode


class AgiBotExporter:
    """导出为 AgiBot 格式。"""

    def __init__(self, output_dir: str):
        self.output_dir = Path(output_dir)
        self._ep_count = 0

    def open(self):
        self.output_dir.mkdir(parents=True, exist_ok=True)
        (self.output_dir / "record").mkdir(exist_ok=True)
        (self.output_dir / "camera").mkdir(exist_ok=True)

    def close(self):
        pass

    def write_episode(self, episode: Episode):
        """写入单段 episode 为 AgiBot 格式。"""
        T = episode.length
        if T == 0:
            return

        # 构建 Cam 目录
        cam_names = set()
        for s in episode.steps:
            for k in s.observations:
                if k.startswith("cam:"):
                    cam_names.add(k.split(":", 1)[1])
        for cam_name in cam_names:
            (self.output_dir / "camera" / cam_name / "color").mkdir(parents=True, exist_ok=True)

        # 写入 HDF5 (action/state)
        h5_path = self.output_dir / "record" / "raw_joints.h5"
        with h5py.File(h5_path, "w") as f:
            # Action
            act_grp = f.create_group("action")
            joint_grp = act_grp.create_group("joint")

            actions = np.stack([s.action for s in episode.steps])
            # 假设 action 前 14 维是 joint
            joint_pos = actions[:, :14]
            joint_grp.create_dataset("position", data=joint_pos)

            timestamps = np.arange(T) * (1_000_000_000 // 30)  # 模拟 30fps 纳秒时间戳
            joint_grp.create_dataset("timestamp", data=timestamps.astype(np.int64))

            # 夹爪
            if actions.shape[1] >= 15:
                left_grp = act_grp.create_group("left_effector")
                left_grp.create_dataset("position", data=actions[:, 14:15])
                left_grp.create_dataset("timestamp", data=timestamps.astype(np.int64))
            if actions.shape[1] >= 16:
                right_grp = act_grp.create_group("right_effector")
                right_grp.create_dataset("position", data=actions[:, 15:16])
                right_grp.create_dataset("timestamp", data=timestamps.astype(np.int64))

            # State
            st_grp = f.create_group("state")
            s_joint_grp = st_grp.create_group("joint")

            states = np.stack([s.state for s in episode.steps])
            # 假设 state 前 14 维是 joint
            s_joint_pos = states[:, :14]
            s_joint_grp.create_dataset("position", data=s_joint_pos)
            s_joint_grp.create_dataset("timestamp", data=timestamps.astype(np.int64))

            if states.shape[1] >= 17:
                s_robot_grp = st_grp.create_group("robot")
                s_robot_grp.create_dataset("position", data=states[:, 14:17])
                s_robot_grp.create_dataset("timestamp", data=timestamps.astype(np.int64))

        # 写入相机图像
        for t, step in enumerate(episode.steps):
            for cam_key, img in step.observations.items():
                if cam_key.startswith("cam:"):
                    cam_name = cam_key.split(":", 1)[1]
                    img_path = self.output_dir / "camera" / cam_name / "color" / f"{timestamps[t]}.jpg"
                    from PIL import Image as PILImage
                    pil_img = PILImage.fromarray(img)
                    pil_img.save(img_path, "JPEG", quality=90)

        # 写入 meta_info.json
        if episode.steps[0].language_instruction or episode.steps[0].language_instruction_zh:
            meta = {
                "episode_id": self._ep_count,
                "duration": episode.duration,
                "fps": episode.metadata.get("fps", 30),
                "task": episode.steps[0].language_instruction or "",
                "task_zh": episode.steps[0].language_instruction_zh or "",
            }
            with open(self.output_dir / "meta_info.json", "w", encoding="utf-8") as f:
                json.dump(meta, f, indent=2, ensure_ascii=False)

        self._ep_count += 1

    def get_output_path(self) -> str:
        return str(self.output_dir)