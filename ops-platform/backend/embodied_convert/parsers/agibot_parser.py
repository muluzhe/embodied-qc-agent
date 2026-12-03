"""AgiBot 数据格式解析器。

AgiBot 格式 (人形机器人示教数据)：
  record/raw_joints.h5
    action/          # 动作指令
      joint/position      (T_joint, D_joint)  关节位置
      joint/timestamp     (T_joint,)  int64 纳秒
      left_effector/position  (T_left, 1)   左夹爪
      left_effector/timestamp (T_left,)
      right_effector/position (T_right, 1)  右夹爪
      right_effector/timestamp (T_right,)
      robot/velocity      (T_robot, 2)      底盘
      robot/timestamp     (T_robot,)
    state/           # 本体状态
      joint/position      (T_state_j, 14)   关节位置
      joint/timestamp     (T_state_j,) int64 纳秒
      robot/position      (T_state_r, 3)    底盘位置
      robot/timestamp     (T_state_r,)
      left_effector/position (T_state_le, 1) 左夹爪
      right_effector/position (T_state_re, 1) 右夹爪
  camera/
    head/color/*.jpg           # 头部 RGB 相机 (时间戳命名)
    head/depth/*.png           # 头部深度图
    hand_left/color/*.jpg      # 左手指 RGB
    hand_right/color/*.jpg     # 右手指 RGB
    head_center_fisheye/*.h265 # 鱼眼视频
    head_left_fisheye/*.h265
    head_right_fisheye/*.h265
  meta_info.json   # 元信息
  vla_annotation.json  # 标注

策略：以 action/joint/timestamp 为主时间轴，
      其他数据流按时间戳最近邻对齐。
"""
from __future__ import annotations

from pathlib import Path
from typing import Iterator

import numpy as np

from ..config import ConvertConfig
from ..models import Episode, Step


class AgiBotParser:
    """解析 AgiBot 格式数据集。"""

    def __init__(self, config: ConvertConfig):
        self.cfg = config
        self._root: Path | None = None
        self._h5_path: Path | None = None
        self._image_cache: dict[str, np.ndarray | None] = {}

    def _open(self):
        root = Path(self.cfg.source_path)
        if not root.exists():
            raise FileNotFoundError(f"AgiBot 数据目录不存在: {root}")
        self._root = root

        # 查找 HDF5 文件
        h5_candidates = [
            root / "record" / "raw_joints.h5",
            root / "state_action.h5",
        ]
        for p in h5_candidates:
            if p.exists():
                self._h5_path = p
                break

        if self._h5_path is None:
            # 尝试递归查找
            h5_files = list(root.rglob("*.h5"))
            if h5_files:
                self._h5_path = h5_files[0]
            else:
                raise FileNotFoundError(f"AgiBot 目录中未找到 HDF5 文件: {root}")

    def _load_h5_data(self) -> dict:
        """加载 HDF5 中的所有数据，返回时间轴对齐的字典。"""
        import h5py

        fm = self.cfg.field_mapping
        data = {}

        with h5py.File(self._h5_path, "r") as f:
            # 读取 action 时间轴（主时间轴）
            action_ts = None
            action_pos = None
            action_left = None
            action_right = None

            if "action/joint/timestamp" in f:
                action_ts = f["action/joint/timestamp"][:]
                action_pos = f["action/joint/position"][:] if "action/joint/position" in f else None
            elif "action/timestamp" in f:
                action_ts = f["action/timestamp"][:]
                action_pos = f["action/position"][:] if "action/position" in f else None

            if action_ts is None or len(action_ts) == 0:
                raise ValueError("未找到 action 时间轴数据")

            T = len(action_ts)
            data["action_ts"] = action_ts
            data["action"] = action_pos if action_pos is not None else np.zeros((T, 14))

            # 左夹爪
            if "action/left_effector/position" in f:
                left_ts = f["action/left_effector/timestamp"][:]
                left_pos = f["action/left_effector/position"][:]
                data["action_left"] = self._align_by_timestamp(left_pos, left_ts, action_ts)
            else:
                data["action_left"] = np.zeros((T, 1))

            # 右夹爪
            if "action/right_effector/position" in f:
                right_ts = f["action/right_effector/timestamp"][:]
                right_pos = f["action/right_effector/position"][:]
                data["action_right"] = self._align_by_timestamp(right_pos, right_ts, action_ts)
            else:
                data["action_right"] = np.zeros((T, 1))

            # 读取 state 数据
            state_fields = {
                "state": "state/joint/position",
                "state_robot": "state/robot/position",
                "state_left": "state/left_effector/position",
                "state_right": "state/right_effector/position",
            }
            ts_fields = {
                "state": "state/joint/timestamp",
                "state_robot": "state/robot/timestamp",
                "state_left": "state/left_effector/timestamp",
                "state_right": "state/right_effector/timestamp",
            }

            for key, val_path in state_fields.items():
                ts_path = ts_fields[key]
                if val_path in f and ts_path in f:
                    raw = f[val_path][:]
                    ts = f[ts_path][:]
                    if raw.ndim == 1:
                        raw = raw.reshape(-1, 1)
                    data[key] = self._align_by_timestamp(raw, ts, action_ts)
                elif key == "state":
                    # Fallback: 尝试其他可能的 state 路径
                    for candidate in ["state/joint/position", "state/position"]:
                        if candidate in f:
                            raw = f[candidate][:]
                            if raw.ndim == 1:
                                raw = raw.reshape(-1, 1)
                            data[key] = self._align_by_timestamp(raw, action_ts, action_ts)
                            break
                    else:
                        data[key] = np.zeros((T, 14))

            # 默认值
            if "state_robot" not in data:
                data["state_robot"] = np.zeros((T, 3))
            if "state_left" not in data:
                data["state_left"] = np.zeros((T, 1))
            if "state_right" not in data:
                data["state_right"] = np.zeros((T, 1))

        return data

    @staticmethod
    def _align_by_timestamp(values: np.ndarray, src_ts: np.ndarray, tgt_ts: np.ndarray) -> np.ndarray:
        """按最近邻时间戳对齐数据（nanosecond 精度）。"""
        if len(values) == 0 or len(tgt_ts) == 0:
            return np.zeros((len(tgt_ts), values.shape[1] if values.ndim > 1 else 1))

        # 二分查找最近邻
        indices = np.searchsorted(src_ts, tgt_ts)
        indices = np.clip(indices, 0, len(src_ts) - 1)

        # 当 tgt_ts 在 src_ts 范围之外时，取边界值
        result = values[indices]
        return result

    def _load_camera_images(self, data: dict) -> dict:
        """加载相机图像，按时间戳对齐到 action 时间轴。"""
        if self._root is None:
            return data

        action_ts = data.get("action_ts", np.array([]))
        T = len(action_ts)
        cam_dir = self._root / "camera"

        # 预定义相机名称映射（始终使用 AgiBot 默认路径，不受 field_mapping.cameras 影响）
        fm = self.cfg.field_mapping
        DEFAULT_AGIBOT_CAMERAS = {
            "head": "camera/head/color",
            "hand_left": "camera/hand_left/color",
            "hand_right": "camera/hand_right/color",
            "head_center_fisheye": "camera/head_center_fisheye",
            "head_left_fisheye": "camera/head_left_fisheye",
            "head_right_fisheye": "camera/head_right_fisheye",
        }

        camera_cfg = DEFAULT_AGIBOT_CAMERAS.copy()
        # 如果用户通过 field_mapping 指定了相机列表，只加载用户指定的相机
        if fm.cameras:
            camera_cfg = {k: v for k, v in camera_cfg.items() if k in fm.cameras}
            # 如果用户指定的相机不在默认列表中，尝试从 camera/ 目录下找
            for k in fm.cameras:
                if k not in camera_cfg:
                    camera_cfg[k] = f"camera/{k}/color"

        for cam_name, src_path in camera_cfg.items():
            cam_path = self._root / src_path
            if not cam_path.exists():
                # 尝试从 camera/ 目录下找
                cam_path = cam_dir / cam_name
                if not cam_path.exists():
                    continue

            # 收集图片文件（jpg/png）或视频文件（h265/mp4）
            image_files = sorted(cam_path.glob("*.jpg")) + sorted(cam_path.glob("*.png"))
            video_files = sorted(cam_path.glob("*.h265")) + sorted(cam_path.glob("*.mp4"))

            if image_files:
                # 图片文件：文件名是时间戳（纳秒），对齐到 action 时间轴
                img_timestamps = np.array([int(f.stem) for f in image_files if f.stem.isdigit()])
                if len(img_timestamps) == 0:
                    continue

                # 按 action 时间轴采样：取每个时间点最近的帧
                indices = np.searchsorted(img_timestamps, action_ts)
                indices = np.clip(indices, 0, len(image_files) - 1)

                # 存储图片路径（延迟加载，避免 OOM）
                selected_files = [image_files[i] for i in indices]
                key = f"cam:{cam_name}"

                # 先存路径，导出时再加载实际图像
                data[key] = selected_files
                data[f"{key}_timestamps"] = img_timestamps[indices]

            elif video_files:
                # 视频文件：存路径，后续按帧读取
                key = f"cam:{cam_name}"
                data[key] = video_files[0]  # 存视频文件路径
                data[f"{key}_is_video"] = True

        return data

    def _read_image(self, path: Path) -> np.ndarray | None:
        """读取图像文件为 HWC RGB uint8（带缓存，使用 cv2 加速）。"""
        path_str = str(path)
        if path_str in self._image_cache:
            return self._image_cache[path_str]
        try:
            import cv2
            img = cv2.imread(path_str)
            if img is None:
                # fallback to PIL
                from PIL import Image as PILImage
                pil_img = PILImage.open(path)
                if pil_img.mode != "RGB":
                    pil_img = pil_img.convert("RGB")
                arr = np.array(pil_img)
                self._image_cache[path_str] = arr
                return arr
            img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
            self._image_cache[path_str] = img
            return img
        except Exception:
            self._image_cache[path_str] = None
            return None

    @staticmethod
    def _read_video_frame(video_path: Path, frame_index: int) -> np.ndarray | None:
        """从视频文件中读取指定帧。"""
        try:
            import cv2
            cap = cv2.VideoCapture(str(video_path))
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            if frame_index >= total_frames:
                cap.release()
                return None
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
            ret, frame = cap.read()
            cap.release()
            if ret:
                return cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            return None
        except Exception:
            return None

    def _preprocess_image(self, img: np.ndarray, cam_name: str) -> np.ndarray:
        """图像预处理：缩放 + 通道调换。"""
        if img.dtype != np.uint8:
            img = img.astype(np.uint8)
        if img.ndim == 3 and img.shape[0] in (1, 3, 4) and img.shape[2] not in (1, 3, 4):
            img = np.transpose(img, (1, 2, 0))
        if self.cfg.preprocess.channel_order == "rgb" and img.shape[-1] == 3:
            pass  # 默认 RGB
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
        """加载元信息。"""
        meta = {}
        if self._root is None:
            return meta

        meta_path = self._root / "meta_info.json"
        if meta_path.exists():
            import json
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)

        return meta

    def _resolve_annotation(self) -> dict | None:
        """根据 annotation_path 加载 VLA 标注文件，未配置时返回 None（不启用切分）。"""
        path = self.cfg.annotation_path
        if not path:
            return None

        p = Path(path)
        # 允许相对 source 目录的路径
        if not p.is_absolute() and self._root is not None:
            p = self._root / p
        if not p.exists() or not p.is_file():
            raise FileNotFoundError(f"VLA 标注文件不存在: {path}")

        import json
        try:
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            raise ValueError(f"解析 VLA 标注文件失败 {path}: {e}") from e

    def _annotation_episodes(self, timestamps: np.ndarray) -> list[dict]:
        """解析标注中的 sub_episodes，映射到 action 时间轴，返回切分区间 + 语言标注。

        每项: {start, end, lang, lang_zh, metadata}
        区间基于时间戳（秒）searchsorted 定位；若 sub_episode 只给帧号，
        则按 (frame / total_frames * T) 线性近似。
        """
        annot = self._resolve_annotation()
        if not annot or not isinstance(annot, dict):
            return []

        T = len(timestamps)
        sub_eps = annot.get("sub_episodes") or []
        if not isinstance(sub_eps, list) or len(sub_eps) == 0:
            # 无 sub_episodes：退化，整段作为一个带注释的 episode
            return []

        total_frames = annot.get("total_frames") or T

        out = []
        for se in sub_eps:
            if not isinstance(se, dict):
                continue
            start_time = se.get("start_time")
            end_time = se.get("end_time")
            start_frame = se.get("start_frame")
            end_frame = se.get("end_frame")

            if start_time is not None and end_time is not None:
                s = int(np.searchsorted(timestamps, float(start_time)))
                e = int(np.searchsorted(timestamps, float(end_time), side="right"))
            elif start_frame is not None and end_frame is not None:
                s = int(round(float(start_frame) / total_frames * T))
                e = int(round(float(end_frame) / total_frames * T))
            else:
                continue

            if e <= s:
                continue
            lang = (se.get("prompt_en") or "").strip() or None
            lang_zh = (se.get("prompt_zh") or "").strip() or None
            out.append({
                "start": s,
                "end": e,
                "lang": lang,
                "lang_zh": lang_zh,
                "metadata": {
                    "sub_id": se.get("sub_id"),
                    "demo_id": se.get("demo_id"),
                    "involved_hand": se.get("involved_hand"),
                    "note": se.get("note"),
                },
            })
        return out

    def iter_episodes(self) -> Iterator[Episode]:
        """流式逐 episode 生成。

        若配置了 annotation_path，则按 sub_episodes 切成多个 episode 并附带语言标注；
        否则整段作为一个 episode（默认行为）。
        """
        self._open()
        data = self._load_h5_data()
        data = self._load_camera_images(data)
        meta = self._load_meta()

        action_ts = data.get("action_ts", np.array([]))
        T = len(action_ts)

        # 计算时间戳（纳秒转秒）
        if len(action_ts) > 0:
            start_ts = action_ts[0]
            timestamps = (action_ts - start_ts) / 1e9
        else:
            timestamps = np.arange(T) / self.cfg.fps

        # 构建 action/state 向量（整段一次拼接，供切片复用）
        actions = self._build_action_vector(data, T)
        states = self._build_state_vector(data, T)

        # ── 相机键名（用于后续按需加载） ─────────────────────
        cam_keys = sorted(
            k for k in data
            if k.startswith("cam:") and not k.endswith("_timestamps") and not k.endswith("_is_video")
        )

        # 若提供标注文件，按 sub_episodes 切分
        segments = self._annotation_episodes(timestamps)
        if not segments:
            # 默认：整段作为一个 episode，无语言标注
            yield self._build_episode(
                data, timestamps, actions, states, cam_keys, meta,
                start=0, end=len(timestamps), ep_id=0, lang=None, lang_zh=None, extra_meta={},
            )
            return

        ep_id = 0
        for seg in segments:
            s, e = seg["start"], seg["end"]
            if s >= T or e <= 0:
                continue
            s = max(s, 0)
            e = min(e, T)
            if e <= s:
                continue
            yield self._build_episode(
                data, timestamps, actions, states, cam_keys, meta,
                start=s, end=e, ep_id=ep_id,
                lang=seg.get("lang"), lang_zh=seg.get("lang_zh"),
                extra_meta=seg.get("metadata", {}),
            )
            ep_id += 1

    def _build_action_vector(self, data: dict, T: int) -> np.ndarray:
        """拼接 action 向量 (T, 16)。"""
        act_joint = data.get("action", np.zeros((T, 14)))
        act_left = data.get("action_left", np.zeros((T, 1)))
        act_right = data.get("action_right", np.zeros((T, 1)))
        return np.concatenate([act_joint, act_left, act_right], axis=-1)

    def _build_state_vector(self, data: dict, T: int) -> np.ndarray:
        """拼接 state 向量 (T, 19)。"""
        st_joint = data.get("state", np.zeros((T, 14)))
        st_robot = data.get("state_robot", np.zeros((T, 3)))
        st_left = data.get("state_left", np.zeros((T, 1)))
        st_right = data.get("state_right", np.zeros((T, 1)))
        return np.concatenate([st_joint, st_robot, st_left, st_right], axis=-1)

    def _build_episode(self, data, timestamps, actions, states, cam_keys, meta,
                       start: int, end: int, ep_id: int,
                       lang: str | None, lang_zh: str | None, extra_meta: dict) -> Episode:
        """按 [start, end) 区间构建一个 Episode。"""
        steps: list[Step] = []
        for t in range(start, end):
            obs: dict[str, np.ndarray] = {}
            timestamp = float(timestamps[t])

            # 按需加载对齐的相机图像（延迟加载，避免 OOM 和启动慢）
            for key in cam_keys:
                cam_name = key.split(":", 1)[1]
                val = data[key]
                if isinstance(val, list) and t < len(val):
                    # 路径列表 → 按需加载
                    img_path = val[t]
                    if isinstance(img_path, np.ndarray):
                        # 已被预加载（兼容旧逻辑）
                        img = img_path
                    else:
                        img = self._read_image(img_path) if isinstance(img_path, Path) else None
                    if img is not None:
                        obs[key] = self._preprocess_image(img, cam_name)
                elif isinstance(val, Path) and data.get(f"{key}_is_video"):
                    # 视频文件：计算帧索引
                    fps = self.cfg.fps
                    frame_idx = int(timestamp * fps)
                    img = self._read_video_frame(val, frame_idx)
                    if img is not None:
                        obs[key] = self._preprocess_image(img, cam_name)

            step = Step(
                action=actions[t],
                state=states[t],
                observations=obs,
                reward=0.0,
                done=(t == end - 1),
                timestamp=timestamp,
                language_instruction=lang,
                language_instruction_zh=lang_zh,
            )
            steps.append(step)

        return Episode(
            episode_id=ep_id,
            steps=steps,
            metadata={
                "source_format": "agibot",
                "fps": self.cfg.fps,
                "task": lang or "",
                "robot_type": meta.get("AID", "agibot"),
                "duration": meta.get("duration", timestamps[-1] if len(timestamps) > 0 else 0),
                **extra_meta,
            },
        )

    def list_episodes(self) -> list[dict]:
        """列出所有 episode 元信息。"""
        self._open()
        data = self._load_h5_data()
        action_ts = data.get("action_ts", np.array([]))
        T = len(action_ts)

        # 时间戳（纳秒转秒）
        if len(action_ts) > 0:
            timestamps = (action_ts - action_ts[0]) / 1e9
        else:
            timestamps = np.arange(T) / self.cfg.fps

        # 若提供标注文件，按 sub_episodes 切分
        segments = self._annotation_episodes(timestamps)

        # 检测相机信息
        cam_info = {}
        cam_dir = self._root / "camera" if self._root else None
        if cam_dir and cam_dir.exists():
            for cam_name in sorted(cam_dir.iterdir()):
                if cam_name.is_dir():
                    color_dir = cam_name / "color" if (cam_name / "color").exists() else cam_name
                    img_count = len(list(cam_name.rglob("*.jpg"))) + len(list(cam_name.rglob("*.png")))
                    if img_count > 0:
                        cam_info[cam_name.name] = img_count

        if not segments:
            return [{"id": 0, "key": "episode_0", "steps": T, "task": "", "task_zh": "", "cameras": cam_info}]

        result = []
        for i, seg in enumerate(segments):
            s, e = seg["start"], seg["end"]
            if s >= T or e <= 0:
                continue
            steps = max(0, min(e, T) - max(s, 0))
            if steps <= 0:
                continue
            result.append({
                "id": i,
                "key": f"episode_{i}",
                "steps": steps,
                "task": seg.get("lang") or "",
                "task_zh": seg.get("lang_zh") or "",
                "cameras": cam_info,
                "metadata": seg.get("metadata", {}),
            })
        return result