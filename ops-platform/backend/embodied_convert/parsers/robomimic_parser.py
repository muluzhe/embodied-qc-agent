"""Robomimic HDF5 解析器。

robomimic HDF5 结构:
  /data/
    demo_0/
      actions    (T, D_act)
      dones      (T,)
      rewards    (T,)
      obs/
        joint_pos      (T, D_state)
        cam0           (T, H, W, C) uint8
        cam1           ...
    demo_1/
      ...
  /mask/  (可选)
"""
from __future__ import annotations

from pathlib import Path
from typing import Iterator

import h5py
import numpy as np

from ..config import ConvertConfig
from ..models import Episode, Step


class RobomimicParser:
    """解析 robomimic HDF5 数据集。"""

    def __init__(self, config: ConvertConfig):
        self.cfg = config
        self.file: h5py.File | None = None

    def _open(self):
        path = self.cfg.source_path
        if not Path(path).exists():
            raise FileNotFoundError(f"robomimic 数据文件不存在: {path}")
        self.file = h5py.File(path, "r")

    def _close(self):
        if self.file is not None:
            self.file.close()
            self.file = None

    def _get_field(self, demo_grp: h5py.Group, field_path: str) -> np.ndarray | None:
        """按 'obs/joint_pos' 这样的路径从 demo group 读取数据。"""
        parts = field_path.strip("/").split("/")
        obj = demo_grp
        for part in parts:
            if part not in obj:
                return None
            obj = obj[part]
        return obj[()]

    def _preprocess_image(self, img: np.ndarray, cam_name: str) -> np.ndarray:
        """图像预处理：缩放 + 通道调换。"""
        if img.dtype != np.uint8:
            img = img.astype(np.uint8)

        # robomimic 常存 CHW，统一转 HWC
        if img.ndim == 3 and img.shape[0] in (1, 3, 4) and img.shape[2] not in (1, 3, 4):
            img = np.transpose(img, (1, 2, 0))

        # BGR → RGB
        if self.cfg.preprocess.channel_order == "rgb" and img.shape[-1] == 3:
            img = img[:, :, ::-1].copy()

        # 缩放
        target_size = self.cfg.preprocess.resize.get(cam_name)
        if target_size and len(target_size) == 2:
            th, tw = target_size
            h, w = img.shape[:2]
            if h != th or w != tw:
                from PIL import Image as PILImage
                pil_img = PILImage.fromarray(img)
                pil_img = pil_img.resize((tw, th), PILImage.BILINEAR)
                img = np.array(pil_img)

        return img

    def _parse_episode(self, ep_id: int, demo_key: str, demo_grp: h5py.Group) -> Episode:
        fm = self.cfg.field_mapping
        steps: list[Step] = []

        actions = self._get_field(demo_grp, fm.action)
        states = self._get_field(demo_grp, fm.state)
        rewards = self._get_field(demo_grp, fm.reward)
        dones = self._get_field(demo_grp, fm.done)

        if actions is None:
            raise ValueError(f"demo {demo_key}: action 字段 '{fm.action}' 不存在")

        T = actions.shape[0]

        # 读取相机图像
        cam_data: dict[str, np.ndarray] = {}
        for cam_name, src_path in fm.cameras.items():
            data = self._get_field(demo_grp, src_path)
            if data is not None:
                cam_data[cam_name] = data

        # 读取额外传感器
        sensor_data: dict[str, np.ndarray] = {}
        for sensor_name, src_path in fm.extra_sensors.items():
            data = self._get_field(demo_grp, src_path)
            if data is not None:
                sensor_data[sensor_name] = data

        # 语言指令
        lang = None
        if fm.language:
            lang_raw = self._get_field(demo_grp, fm.language)
            if lang_raw is not None:
                lang = lang_raw.decode() if isinstance(lang_raw, bytes) else str(lang_raw)

        lang_zh = None
        if fm.language_zh:
            lang_zh_raw = self._get_field(demo_grp, fm.language_zh)
            if lang_zh_raw is not None:
                lang_zh = lang_zh_raw.decode() if isinstance(lang_zh_raw, bytes) else str(lang_zh_raw)

        for t in range(T):
            obs: dict[str, np.ndarray] = {}
            for cam_name, data in cam_data.items():
                img = data[t]
                img = self._preprocess_image(img, cam_name)
                obs[f"cam:{cam_name}"] = img
            for sensor_name, data in sensor_data.items():
                obs[f"sensor:{sensor_name}"] = data[t]

            step = Step(
                action=actions[t],
                state=states[t] if states is not None else np.array([]),
                observations=obs,
                reward=float(rewards[t]) if rewards is not None else 0.0,
                done=bool(dones[t]) if dones is not None else (t == T - 1),
                timestamp=t / self.cfg.fps,
                language_instruction=lang,
                language_instruction_zh=lang_zh,
            )
            steps.append(step)

        return Episode(
            episode_id=ep_id,
            steps=steps,
            metadata={
                "source_format": "robomimic",
                "demo_key": demo_key,
                "fps": self.cfg.fps,
            },
        )

    def iter_episodes(self) -> Iterator[Episode]:
        """流式逐 episode 生成，防止 OOM。"""
        self._open()
        assert self.file is not None

        data_grp = self.file.get("data", self.file)
        demo_keys = sorted(data_grp.keys())
        if self.cfg.episode_keys:
            demo_keys = [k for k in demo_keys if k in self.cfg.episode_keys]

        for ep_id, demo_key in enumerate(demo_keys):
            demo_grp = data_grp[demo_key]
            yield self._parse_episode(ep_id, demo_key, demo_grp)

        self._close()

    def list_episodes(self) -> list[dict]:
        """列出所有 episode 元信息（不加载完整数据）。"""
        self._open()
        assert self.file is not None

        data_grp = self.file.get("data", self.file)
        result = []
        for ep_id, demo_key in enumerate(sorted(data_grp.keys())):
            demo_grp = data_grp[demo_key]
            actions = self._get_field(demo_grp, self.cfg.field_mapping.action)
            T = actions.shape[0] if actions is not None else 0
            result.append({"id": ep_id, "key": demo_key, "steps": T})
        self._close()
        return result
