"""RLDS (Reinforcement Learning Datasets) 解析器。

RLDS 基于 TFDS (TensorFlow Datasets)，使用 TFRecord 存储。
本解析器支持两种模式：
1. 如果安装了 tensorflow_datasets，直接用 TFDS API 读取
2. 否则尝试读取已转换为 numpy npz 的 RLDS 数据
"""
from __future__ import annotations

from pathlib import Path
from typing import Iterator

import numpy as np

from ..config import ConvertConfig
from ..models import Episode, Step


class RldsParser:
    """解析 RLDS 数据集。"""

    def __init__(self, config: ConvertConfig):
        self.cfg = config
        self._tfds_available = False

    def _check_tfds(self) -> bool:
        try:
            import tensorflow_datasets  # noqa: F401
            self._tfds_available = True
            return True
        except ImportError:
            return False

    def _open(self):
        path = Path(self.cfg.source_path)
        if not path.exists():
            raise FileNotFoundError(f"RLDS 数据路径不存在: {path}")

    def _preprocess_image(self, img: np.ndarray, cam_name: str) -> np.ndarray:
        if img.dtype != np.uint8:
            img = img.astype(np.uint8)
        if img.ndim == 3 and img.shape[0] in (1, 3, 4) and img.shape[2] not in (1, 3, 4):
            img = np.transpose(img, (1, 2, 0))
        if self.cfg.preprocess.channel_order == "rgb" and img.shape[-1] == 3:
            pass  # RLDS 默认 RGB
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

    def _iter_episodes_npz(self) -> Iterator[Episode]:
        """从 npz 文件读取（每个 episode 一个 npz 或一个大的 npz）。"""
        path = Path(self.cfg.source_path)

        if path.is_dir():
            npz_files = sorted(path.glob("*.npz"))
        else:
            npz_files = [path]

        fm = self.cfg.field_mapping

        for ep_id, npz_path in enumerate(npz_files):
            if self.cfg.episode_keys and npz_path.stem not in self.cfg.episode_keys:
                continue

            data = np.load(npz_path, allow_pickle=True)
            steps: list[Step] = []

            # RLDS npz 约定: action, observation.state, observation.image, reward, is_terminal
            actions = data.get(fm.action, data.get("action", None))
            states = data.get(fm.state, data.get("observation.state", None))
            rewards = data.get(fm.reward, data.get("reward", None))
            dones = data.get(fm.done, data.get("is_terminal", None))

            if actions is None:
                continue

            T = len(actions)

            # 相机
            cam_data: dict[str, np.ndarray] = {}
            for cam_name, src_path in fm.cameras.items():
                key = src_path.replace(".", "_")
                if key in data:
                    cam_data[cam_name] = data[key]

            # 语言
            lang = None
            lang_zh = None
            if fm.language and fm.language.replace(".", "_") in data:
                lang = str(data[fm.language.replace(".", "_")])
            if fm.language_zh and fm.language_zh.replace(".", "_") in data:
                lang_zh = str(data[fm.language_zh.replace(".", "_")])

            for t in range(T):
                obs: dict[str, np.ndarray] = {}
                for cam_name, frames in cam_data.items():
                    if t < len(frames):
                        obs[f"cam:{cam_name}"] = self._preprocess_image(frames[t], cam_name)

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

            yield Episode(
                episode_id=ep_id,
                steps=steps,
                metadata={
                    "source_format": "rlds",
                    "npz_file": npz_path.name,
                    "fps": self.cfg.fps,
                },
            )

    def _iter_episodes_tfds(self) -> Iterator[Episode]:
        """用 TFDS API 读取 RLDS 数据集。"""
        import tensorflow_datasets as tfds

        fm = self.cfg.field_mapping
        builder = tfds.builder_from_directory(self.cfg.source_path)
        ds = builder.as_dataset(split="train")

        for ep_id, episode in enumerate(ds):
            steps_data = list(episode["steps"])
            steps: list[Step] = []

            for t, step_data in enumerate(steps_data):
                obs_np = {}
                for cam_name, src_path in fm.cameras.items():
                    parts = src_path.split(".")
                    img = step_data["observation"]
                    for part in parts[1:]:
                        img = img[part]
                    img = img.numpy()
                    obs_np[f"cam:{cam_name}"] = self._preprocess_image(img, cam_name)

                action = step_data["action"].numpy()
                state = step_data["observation"][fm.state.split(".")[-1]].numpy() if fm.state in step_data["observation"] else np.array([])

                step = Step(
                    action=action,
                    state=state,
                    observations=obs_np,
                    reward=float(step_data["reward"].numpy()),
                    done=bool(step_data["is_terminal"].numpy()),
                    timestamp=t / self.cfg.fps,
                )
                steps.append(step)

            yield Episode(
                episode_id=ep_id,
                steps=steps,
                metadata={"source_format": "rlds", "fps": self.cfg.fps},
            )

    def iter_episodes(self) -> Iterator[Episode]:
        self._open()
        if self._check_tfds():
            yield from self._iter_episodes_tfds()
        else:
            yield from self._iter_episodes_npz()

    def list_episodes(self) -> list[dict]:
        self._open()
        path = Path(self.cfg.source_path)
        if path.is_dir():
            npz_files = sorted(path.glob("*.npz"))
        else:
            npz_files = [path]
        result = []
        for ep_id, npz_path in enumerate(npz_files):
            data = np.load(npz_path, allow_pickle=True)
            T = len(data.get("action", []))
            result.append({"id": ep_id, "key": npz_path.stem, "steps": T})
        return result
