"""LeRobot v2.1 导出器（基于 v3.0 → v2.1 转换）。

不再手写 HDF5，而是走标准管道：
  1. 先用 LeRobotDataset.create() 导出为 v3.0（temp 目录）
  2. 再用官方 v3.0→v2.1 转换脚本生成 v2.1
  3. 移动到最终输出目录

输出结构 (v2.1 标准):
  output_dir/
    data/
      chunk-000/
        episode_000000.parquet     ← 每 episode 一个 Parquet
    videos/
      chunk-000/
        cam0/
          episode_000000.mp4       ← 每 episode 一个视频
    meta/
      info.json
      episodes.jsonl
      tasks.jsonl
      episodes_stats.jsonl
"""
from __future__ import annotations

import logging
import shutil
import tempfile
from pathlib import Path

from ..models import Episode

logger = logging.getLogger(__name__)


class LeRobotV2Exporter:
    """导出为 LeRobot v2.1 标准格式（通过 v3.0 中间格式）。"""

    def __init__(self, output_dir: str, features: dict | None = None):
        self.output_dir = Path(output_dir)
        self.features = features or {}
        self._temp_dir = None
        self._v3_exporter = None
        self._total_episodes = 0

    def open(self):
        """创建临时 v3.0 导出器。"""
        if not self.features:
            raise ValueError(
                "v2.1 导出需要 features 定义。请先使用「检测字段」功能自动生成，或手动填写 YAML 配置。"
            )

        self._temp_dir = Path(tempfile.mkdtemp())
        v3_output = self._temp_dir / "v30"

        # 使用 v3 导出器写入临时目录
        from .lerobot_v3_exporter import LeRobotV3Exporter
        self._v3_exporter = LeRobotV3Exporter(str(v3_output), features=self.features)
        self._v3_exporter.open()

    def close(self):
        """完成 v3.0 导出，然后转换为 v2.1。"""
        if self._v3_exporter is None:
            return

        # 1. 关闭 v3 导出器（触发 finalize）
        self._v3_exporter.close()
        v3_root = self._temp_dir / "v30"
        v21_root = self._temp_dir / "v21"

        # 2. 转换为 v2.1
        try:
            self._convert_v30_to_v21(v3_root, v21_root)
        except Exception as e:
            logger.exception("v3.0→v2.1 转换失败")
            shutil.rmtree(self._temp_dir, ignore_errors=True)
            raise RuntimeError(f"v3.0→v2.1 转换失败: {e}") from e

        # 3. 移动到最终输出目录
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        shutil.move(str(v21_root), str(self.output_dir))

        # 4. 清理临时目录
        shutil.rmtree(self._temp_dir, ignore_errors=True)

    def write_episode(self, episode: Episode):
        """写入 episode（委托给 v3 导出器）。"""
        if self._v3_exporter is None:
            raise RuntimeError("导出器未初始化，请先调用 open()")
        self._v3_exporter.write_episode(episode)
        self._total_episodes += 1

    def get_output_path(self) -> str:
        return str(self.output_dir)

    def _convert_v30_to_v21(self, v30_root: Path, v21_root: Path):
        """将 v3.0 数据集转换为 v2.1 格式。"""
        from .convert_v30_to_v21 import (
            convert_info, convert_tasks, convert_data, convert_videos,
            convert_episodes_metadata, load_episode_records, load_info,
        )

        v21_root.mkdir(parents=True, exist_ok=True)

        # 加载 v3.0 的 episode 记录和视频 keys
        episode_records = load_episode_records(v30_root)
        info = load_info(v30_root)
        video_keys = [key for key, ft in info["features"].items() if ft.get("dtype") == "video"]

        # 依次转换
        logger.info("v3.0→v2.1: 转换 info.json")
        convert_info(v30_root, v21_root, episode_records, video_keys)

        logger.info("v3.0→v2.1: 转换 tasks")
        convert_tasks(v30_root, v21_root)

        logger.info("v3.0→v2.1: 转换数据文件 (%d episodes)", len(episode_records))
        convert_data(v30_root, v21_root, episode_records)

        if video_keys:
            logger.info("v3.0→v2.1: 转换视频文件 (%d cameras)", len(video_keys))
            convert_videos(v30_root, v21_root, episode_records, video_keys)

        logger.info("v3.0→v2.1: 转换 episodes 元数据")
        convert_episodes_metadata(v21_root, episode_records)

        # 复制附加目录（如 images/）
        self._copy_ancillary(v30_root, v21_root)

        logger.info("v3.0→v2.1 转换完成")

    @staticmethod
    def _copy_ancillary(root: Path, new_root: Path):
        for subdir in ["images"]:
            source = root / subdir
            if source.exists():
                shutil.copytree(source, new_root / subdir, dirs_exist_ok=True)