"""LeRobot v3 导出器（基于官方 LeRobotDataset API）。

输出结构 (Parquet + 视频):
  output_dir/
    data/
      chunk-000/
        file-000.parquet
    videos/
      cam0/
        chunk-000/
          file-000.mp4
    meta/
      info.json
      episodes.jsonl
      stats.json
      tasks.jsonl

使用 LeRobotDataset.create() 保证输出格式正确。
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

import numpy as np

from ..models import Episode

logger = logging.getLogger(__name__)


class LeRobotV3Exporter:
    """导出为 LeRobot v3 Parquet + 视频格式（基于官方 API）。"""

    def __init__(self, output_dir: str, features: dict | None = None):
        self.output_dir = Path(output_dir)
        self.features = features or {}
        self._dataset = None
        self._ep_count = 0
        self._options = None

    def open(self):
        """初始化 LeRobotDataset，使用官方 API。"""
        if not self.features:
            logger.warning("未提供 features 定义，跳过 v3 官方 API 导出")
            return

        # 确保 SDK 可用
        try:
            from lerobot.datasets.lerobot_dataset import LeRobotDataset
        except ImportError:
            logger.error("lerobot 库未安装，无法使用官方 API 导出")
            self._dataset = None
            return

        # 整理 features 格式
        # 确保必要的 feature 字段存在
        lerobot_features = {}
        for key, feat in self.features.items():
            # 跳过非 LeRobot 标准字段
            if key in ("index", "frame_index", "episode_index", "timestamp", "task_index"):
                continue
            lerobot_features[key] = {
                "dtype": feat.get("dtype", "float32"),
                "shape": tuple(feat.get("shape", [])),  # tuple 避免 (16,) != [16]
                "names": feat.get("names"),
            }

        if not lerobot_features:
            logger.warning("features 为空，无法初始化 LeRobotDataset")
            return

        # 判断是否使用视频
        has_video = any(
            feat.get("dtype") == "video" or feat.get("type") == "image"
            for feat in self.features.values()
        )

        try:
            # 设置环境变量抑制日志
            os.environ.setdefault("SVT_LOG", "1")

            self._dataset = LeRobotDataset.create(
                repo_id="converted_dataset",
                root=self.output_dir,
                fps=30,
                features=lerobot_features,
                use_videos=has_video,
            )
            logger.info("LeRobotDataset 初始化成功，features: %s", list(lerobot_features.keys()))
        except Exception as e:
            logger.error("LeRobotDataset.create 失败: %s", e)
            self._dataset = None

    def close(self):
        """完成并关闭数据集。"""
        if self._dataset is not None:
            try:
                self._dataset.finalize()
                logger.info("LeRobotDataset finalize 完成 (episodes=%d)", self._ep_count)
            except Exception as e:
                logger.error("LeRobotDataset finalize 失败: %s", e)

    def write_episode(self, episode: Episode):
        """写入一个 episode 到 LeRobotDataset。"""
        if self._dataset is None:
            # 回退到传统方式
            self._legacy_write_episode(episode)
            return

        try:
            ep_idx = self._dataset.meta.total_episodes
            self._dataset.episode_buffer = self._dataset.create_episode_buffer(episode_index=ep_idx)

            for t, step in enumerate(episode.steps):
                frame = self._build_frame(step, episode)
                self._dataset.add_frame(frame)

            self._dataset.save_episode()
            self._ep_count += 1
            logger.debug("Episode %d 写入成功 (%d steps)", episode.episode_id, episode.length)
        except Exception as e:
            logger.error("Episode %d 写入失败: %s", episode.episode_id, e)
            raise

    def _build_frame(self, step, episode: Episode) -> dict:
        """从 Step 构建 LeRobot 帧字典。"""
        frame = {"task": episode.metadata.get("task", "unknown")}

        if "action" in self.features:
            frame["action"] = step.action.astype(np.float32)

        if "observation.state" in self.features:
            frame["observation.state"] = step.state.astype(np.float32)

        # 处理相机图像
        for cam_key in [k for k in self.features if k.startswith("observation.images.")]:
            cam_name = cam_key.split(".", 2)[-1]
            obs_key = f"cam:{cam_name}"
            if obs_key in step.observations:
                frame[cam_key] = step.observations[obs_key].astype(np.uint8)

        if "reward" in self.features:
            frame["reward"] = np.array([step.reward], dtype=np.float32)

        if "done" in self.features:
            frame["done"] = np.array([step.done], dtype=bool)

        if "language_instruction" in self.features:
            frame["language_instruction"] = step.language_instruction or ""

        if "timestamp" in self.features:
            frame["timestamp"] = step.timestamp

        return frame

    def get_output_path(self) -> str:
        return str(self.output_dir)

    # ── 传统回退 ──────────────────────────────────────────

    def _legacy_write_episode(self, episode: Episode):
        """传统写入方式（无 LeRobot SDK 时回退）。"""
        import json

        (self.output_dir / "data" / "chunk-000").mkdir(parents=True, exist_ok=True)
        (self.output_dir / "videos" / "chunk-000").mkdir(parents=True, exist_ok=True)
        (self.output_dir / "meta").mkdir(parents=True, exist_ok=True)

        # 写入 parquet
        rows = []
        for t, step in enumerate(episode.steps):
            row = {
                "frame_index": t,
                "episode_index": self._ep_count,
                "timestamp": step.timestamp,
                "action": step.action.tolist(),
                "observation.state": step.state.tolist(),
                "reward": step.reward,
                "done": step.done,
            }
            rows.append(row)

        try:
            import pyarrow as pa
            import pyarrow.parquet as pq
            table = pa.Table.from_pylist(rows)
            pq.write_table(table, self.output_dir / "data" / "chunk-000" / f"episode_{self._ep_count:06d}.parquet")
        except ImportError:
            import pandas as pd
            df = pd.DataFrame(rows)
            df.to_parquet(self.output_dir / "data" / "chunk-000" / f"episode_{self._ep_count:06d}.parquet", index=False)

        # 写入视频
        cam_keys = [k for k in episode.steps[0].observations if k.startswith("cam:")]
        for cam_key in cam_keys:
            cam_name = cam_key.split(":", 1)[1]
            frames = np.stack([s.observations[cam_key] for s in episode.steps])
            video_dir = self.output_dir / "videos" / "chunk-000" / f"observation.images.{cam_name}"
            video_dir.mkdir(parents=True, exist_ok=True)
            video_path = video_dir / f"episode_{self._ep_count:06d}.mp4"
            try:
                import cv2
                T, H, W, C = frames.shape
                fourcc = cv2.VideoWriter_fourcc(*"mp4v")
                writer = cv2.VideoWriter(str(video_path), fourcc, 20.0, (W, H))
                for t in range(T):
                    frame = frames[t]
                    if frame.shape[-1] == 3:
                        frame = frame[:, :, ::-1]
                    writer.write(frame)
                writer.release()
            except ImportError:
                pass

        # 记录 meta
        meta = {
            "episode_index": self._ep_count,
            "length": episode.length,
            "fps": episode.metadata.get("fps", 20),
            "task": episode.metadata.get("task", ""),
        }
        # 追加到 episodes.jsonl
        meta_path = self.output_dir / "meta" / "episodes.jsonl"
        with open(meta_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(meta, ensure_ascii=False) + "\n")

        self._ep_count += 1

        # 首次写入 info.json
        info_path = self.output_dir / "meta" / "info.json"
        if not info_path.exists():
            with open(info_path, "w", encoding="utf-8") as f:
                json.dump({
                    "codebase_version": "v3",
                    "total_episodes": 0,
                    "total_frames": 0,
                    "fps": 20,
                    "data_path": "data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet",
                    "video_path": "videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4",
                }, f, indent=2, ensure_ascii=False)