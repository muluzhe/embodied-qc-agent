"""LeRobot v2.1 解析器。

LeRobot v2.1 结构 (HDF5):
  /data/
    episode_0/
      action           (T, D_act)
      observation.state (T, D_state)
      observation.images.cam0  (T, H, W, C) uint8
      reward           (T,)
      done             (T,)
    episode_1/
      ...
  meta/
    episodes.jsonl
    stats.json
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterator

import h5py
import numpy as np

from ..config import ConvertConfig
from ..models import Episode, Step


class LeRobotV2Parser:
    """解析 LeRobot v2.1 HDF5 数据集。"""

    def __init__(self, config: ConvertConfig):
        self.cfg = config
        self.file: h5py.File | None = None

    def _open(self):
        path = self.cfg.source_path
        if not Path(path).exists():
            raise FileNotFoundError(f"LeRobot v2 数据文件不存在: {path}")
        self.file = h5py.File(path, "r")

    def _close(self):
        if self.file is not None:
            self.file.close()
            self.file = None

    def _get_field(self, grp: h5py.Group, field_path: str) -> np.ndarray | None:
        parts = field_path.strip("/").split("/")
        obj = grp
        for part in parts:
            if part not in obj:
                return None
            obj = obj[part]
        return obj[()]

    def _preprocess_image(self, img: np.ndarray, cam_name: str) -> np.ndarray:
        if img.dtype != np.uint8:
            img = img.astype(np.uint8)
        if img.ndim == 3 and img.shape[0] in (1, 3, 4) and img.shape[2] not in (1, 3, 4):
            img = np.transpose(img, (1, 2, 0))
        if self.cfg.preprocess.channel_order == "rgb" and img.shape[-1] == 3:
            pass  # LeRobot 默认 RGB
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

    def _load_meta(self) -> dict:
        meta = {}
        meta_path = Path(self.cfg.source_path).parent / "meta" / "episodes.jsonl"
        if meta_path.exists():
            episodes = []
            with open(meta_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line:
                        episodes.append(json.loads(line))
            meta["episodes"] = episodes
        return meta

    def _parse_episode(self, ep_id: int, ep_key: str, ep_grp: h5py.Group,
                       meta_episodes: list[dict] | None = None) -> Episode:
        fm = self.cfg.field_mapping
        steps: list[Step] = []

        actions = self._get_field(ep_grp, fm.action)
        states = self._get_field(ep_grp, fm.state)
        rewards = self._get_field(ep_grp, fm.reward)
        dones = self._get_field(ep_grp, fm.done)

        if actions is None:
            raise ValueError(f"episode {ep_key}: action 字段 '{fm.action}' 不存在")

        T = actions.shape[0]

        cam_data: dict[str, np.ndarray] = {}
        for cam_name, src_path in fm.cameras.items():
            data = self._get_field(ep_grp, src_path)
            if data is not None:
                cam_data[cam_name] = data

        sensor_data: dict[str, np.ndarray] = {}
        for sensor_name, src_path in fm.extra_sensors.items():
            data = self._get_field(ep_grp, src_path)
            if data is not None:
                sensor_data[sensor_name] = data

        # 语言指令从 meta 获取
        lang = None
        lang_zh = None
        if meta_episodes and ep_id < len(meta_episodes):
            ep_meta = meta_episodes[ep_id]
            lang = ep_meta.get("language_instruction") or ep_meta.get("task")
            lang_zh = ep_meta.get("language_instruction_zh")

        for t in range(T):
            obs: dict[str, np.ndarray] = {}
            for cam_name, data in cam_data.items():
                img = self._preprocess_image(data[t], cam_name)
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
                "source_format": "lerobot_v2",
                "episode_key": ep_key,
                "fps": self.cfg.fps,
                "task": lang,
            },
        )

    def iter_episodes(self) -> Iterator[Episode]:
        self._open()
        assert self.file is not None

        meta = self._load_meta()
        meta_episodes = meta.get("episodes", [])

        data_grp = self.file.get("data", self.file)
        ep_keys = sorted(data_grp.keys(), key=lambda k: int(k.split("_")[-1]) if k.split("_")[-1].isdigit() else 0)
        if self.cfg.episode_keys:
            ep_keys = [k for k in ep_keys if k in self.cfg.episode_keys]

        for ep_id, ep_key in enumerate(ep_keys):
            ep_grp = data_grp[ep_key]
            yield self._parse_episode(ep_id, ep_key, ep_grp, meta_episodes)

        self._close()

    def list_episodes(self) -> list[dict]:
        self._open()
        assert self.file is not None

        data_grp = self.file.get("data", self.file)
        result = []
        for ep_id, ep_key in enumerate(sorted(data_grp.keys())):
            ep_grp = data_grp[ep_key]
            actions = self._get_field(ep_grp, self.cfg.field_mapping.action)
            T = actions.shape[0] if actions is not None else 0
            result.append({"id": ep_id, "key": ep_key, "steps": T})
        self._close()
        return result
