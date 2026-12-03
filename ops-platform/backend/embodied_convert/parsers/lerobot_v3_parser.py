"""LeRobot v3 解析器。

LeRobot v3 结构 (Parquet + 视频):
  data/
    chunk-000/
      episode_000000.parquet   # action, state, reward, done, timestamp, frame_index
      ...
  videos/
    chunk-000/
      observation.images.cam0/
        episode_000000.mp4
      ...
  meta/
    info.json          # 数据集元信息
    episodes.jsonl     # 每个 episode 的 meta (task, language)
    stats.json         # 归一化统计
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterator

import numpy as np

from ..config import ConvertConfig
from ..models import Episode, Step


class LeRobotV3Parser:
    """解析 LeRobot v3 Parquet + 视频数据集。"""

    def __init__(self, config: ConvertConfig):
        self.cfg = config
        self._data_root: Path | None = None
        self._video_root: Path | None = None
        self._meta: dict = {}

    def _open(self):
        root = Path(self.cfg.source_path)
        if not root.exists():
            raise FileNotFoundError(f"LeRobot v3 数据目录不存在: {root}")
        self._data_root = root / "data"
        self._video_root = root / "videos"

        # 加载 meta
        info_path = root / "meta" / "info.json"
        if info_path.exists():
            with open(info_path, "r", encoding="utf-8") as f:
                self._meta = json.load(f)

    def _load_episodes_meta(self) -> list[dict]:
        meta_path = Path(self.cfg.source_path) / "meta" / "episodes.jsonl"
        episodes = []
        if meta_path.exists():
            with open(meta_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line:
                        episodes.append(json.loads(line))
        return episodes

    def _find_parquet_files(self) -> list[Path]:
        """递归查找所有 parquet 文件，按 episode 编号排序。"""
        if self._data_root is None or not self._data_root.exists():
            return []
        files = sorted(self._data_root.rglob("*.parquet"))
        return files

    def _read_parquet(self, path: Path) -> dict[str, np.ndarray]:
        """读取 parquet 文件为列字典。"""
        try:
            import pyarrow.parquet as pq
            table = pq.read_table(path)
            return {col: table.column(col).to_pylist() for col in table.column_names}
        except ImportError:
            import pandas as pd
            df = pd.read_parquet(path)
            return {col: df[col].tolist() for col in df.columns}

    def _read_video_frames(self, video_path: Path) -> np.ndarray | None:
        """从视频文件读取所有帧，返回 (T, H, W, C) uint8。"""
        if not video_path.exists():
            return None
        try:
            import cv2
            cap = cv2.VideoCapture(str(video_path))
            frames = []
            while True:
                ret, frame = cap.read()
                if not ret:
                    break
                frames.append(frame)
            cap.release()
            if not frames:
                return None
            return np.stack(frames)  # BGR
        except ImportError:
            return None

    def _preprocess_image(self, img: np.ndarray, cam_name: str) -> np.ndarray:
        if img.dtype != np.uint8:
            img = img.astype(np.uint8)
        # LeRobot v3 视频解码默认 BGR (OpenCV)
        if self.cfg.preprocess.channel_order == "rgb" and img.shape[-1] == 3:
            img = img[:, :, ::-1].copy()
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

    def _parse_episode(self, ep_id: int, parquet_path: Path,
                       meta_episodes: list[dict] | None = None) -> Episode:
        fm = self.cfg.field_mapping
        data = self._read_parquet(parquet_path)

        # 提取各字段
        actions = np.array(data.get(fm.action, []))
        states = np.array(data.get(fm.state, []))

        T = len(actions) if actions.size > 0 else 0
        if T == 0:
            raise ValueError(f"parquet {parquet_path.name}: 无 action 数据")

        rewards = data.get(fm.reward, [0.0] * T)
        dones = data.get(fm.done, [False] * T)
        timestamps = data.get(fm.timestamp or "timestamp", [t / self.cfg.fps for t in range(T)])

        # 读取视频帧
        cam_frames: dict[str, np.ndarray] = {}
        ep_stem = parquet_path.stem  # episode_000000
        for cam_name, src_path in fm.cameras.items():
            # src_path 形如 "observation.images.cam0"
            cam_dir_name = src_path.split(".")[-2] if "." in src_path else cam_name
            # 查找视频文件
            if self._video_root is not None:
                video_path = self._video_root.rglob(f"{cam_dir_name}/{ep_stem}.mp4")
                video_path = next(video_path, None)
                if video_path is not None:
                    frames = self._read_video_frames(video_path)
                    if frames is not None:
                        cam_frames[cam_name] = frames

        # 额外传感器
        sensor_data: dict[str, np.ndarray] = {}
        for sensor_name, src_path in fm.extra_sensors.items():
            if src_path in data:
                sensor_data[sensor_name] = np.array(data[src_path])

        # 语言指令
        lang = None
        lang_zh = None
        if meta_episodes and ep_id < len(meta_episodes):
            ep_meta = meta_episodes[ep_id]
            lang = ep_meta.get("language_instruction") or ep_meta.get("task")
            lang_zh = ep_meta.get("language_instruction_zh")

        steps: list[Step] = []
        for t in range(T):
            obs: dict[str, np.ndarray] = {}
            for cam_name, frames in cam_frames.items():
                if t < len(frames):
                    obs[f"cam:{cam_name}"] = self._preprocess_image(frames[t], cam_name)
            for sensor_name, sdata in sensor_data.items():
                if t < len(sdata):
                    obs[f"sensor:{sensor_name}"] = sdata[t]

            step = Step(
                action=actions[t],
                state=states[t] if states.size > 0 else np.array([]),
                observations=obs,
                reward=float(rewards[t]) if t < len(rewards) else 0.0,
                done=bool(dones[t]) if t < len(dones) else (t == T - 1),
                timestamp=float(timestamps[t]) if t < len(timestamps) else t / self.cfg.fps,
                language_instruction=lang,
                language_instruction_zh=lang_zh,
            )
            steps.append(step)

        return Episode(
            episode_id=ep_id,
            steps=steps,
            metadata={
                "source_format": "lerobot_v3",
                "parquet_file": parquet_path.name,
                "fps": self.cfg.fps,
                "task": lang,
            },
        )

    def iter_episodes(self) -> Iterator[Episode]:
        self._open()
        meta_episodes = self._load_episodes_meta()
        parquet_files = self._find_parquet_files()

        if self.cfg.episode_keys:
            parquet_files = [p for p in parquet_files if p.stem in self.cfg.episode_keys]

        for ep_id, pq_path in enumerate(parquet_files):
            yield self._parse_episode(ep_id, pq_path, meta_episodes)

    def list_episodes(self) -> list[dict]:
        self._open()
        result = []
        for ep_id, pq_path in enumerate(self._find_parquet_files()):
            data = self._read_parquet(pq_path)
            T = len(data.get(self.cfg.field_mapping.action, []))
            result.append({"id": ep_id, "key": pq_path.stem, "steps": T})
        return result
