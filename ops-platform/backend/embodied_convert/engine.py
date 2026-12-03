"""转换引擎 — 串联 解析器 → 校验器 → 导出器，流式逐 episode 处理。"""
from __future__ import annotations

import logging
from pathlib import Path

from .config import ConvertConfig
from .models import ConvertStats
from .parsers import get_parser
from .exporters import get_exporter
from .validator import safe_validate_episode, ValidationError, validate_episode

logger = logging.getLogger(__name__)

SUPPORTED_FORMATS = ["robomimic", "rlds", "lerobot_v2", "lerobot_v3", "agibot"]


def _maybe_add_language_feature(config: ConvertConfig) -> None:
    """当启用了 VLA 标注切分且源数据集会携带语言指令时，往 features 补充 language_instruction。

    仅在 annotation_path 存在且 features 尚未包含该字段时生效。
    """
    if not config.annotation_path:
        return
    if not config.source_type:
        return
    feats = config.features
    # 仅当至少定义了一个标准特征（说明已走 features 流程）才注入
    if not feats or "language_instruction" in feats:
        return
    if any(k.startswith("observation.images.") for k in feats) or "action" in feats or "observation.state" in feats:
        feats["language_instruction"] = {
            "dtype": "string",
            "shape": [1],
            "type": "text",
        }
        logger.info("已自动补充 language_instruction 特征（启用了 VLA 标注切分）")


def convert(config: ConvertConfig) -> ConvertStats:
    """执行完整转换流程。

    流式逐 episode：解析 → 校验 → 导出，防止 OOM。
    """
    stats = ConvertStats()

    # 若目标格式需要 features 但未提供（如特殊格式 AgiBot），自动推断基础 features
    if config.target_format in ("lerobot_v2", "lerobot_v3") and not config.features:
        det = auto_detect_features(config.source_type, config.source_path)
        if det.get("ok") and det.get("features"):
            config.features = det["features"]
            logger.info("已自动推断 features: %s", list(config.features.keys()))

    # 若启用了标注切分，确保 features 含语言指令字段
    _maybe_add_language_feature(config)

    # 获取解析器和导出器
    parser_cls = get_parser(config.source_type)
    exporter_cls = get_exporter(config.target_format)

    parser = parser_cls(config)
    exporter = exporter_cls(config.output_dir, features=config.features)

    # 先统计总数
    try:
        episode_list = parser.list_episodes()
        stats.total_episodes = len(episode_list)
    except Exception as e:
        logger.warning("无法预统计 episode 数量: %s", e)

    exporter.open()

    for episode in parser.iter_episodes():
        try:
            validate_episode(episode)
            exporter.write_episode(episode)
            stats.mark_success(episode)
            logger.info("Episode %d 转换成功 (%d steps)", episode.episode_id, episode.length)
        except ValidationError as e:
            stats.mark_failed(episode.episode_id, str(e))
            logger.error("Episode %d 校验失败: %s", episode.episode_id, e)
        except Exception as e:
            stats.mark_failed(episode.episode_id, str(e))
            logger.error("Episode %d 转换失败: %s", episode.episode_id, e)

    exporter.close()
    stats.output_path = exporter.get_output_path()

    return stats


def convert_from_yaml(yaml_path: str) -> ConvertStats:
    """从 YAML 配置文件启动转换。"""
    config = ConvertConfig.from_yaml(yaml_path)
    return convert(config)


def convert_from_dict(params: dict) -> ConvertStats:
    """从 API 传入的 dict 启动转换。"""
    config = ConvertConfig.from_dict(params)
    return convert(config)


def preview_source(source_type: str, source_path: str, field_mapping: dict | None = None) -> dict:
    """预览源数据集信息（不执行转换）。"""
    from .config import ConvertConfig, FieldMapping, PRESET_CONFIGS

    if field_mapping is None:
        # 使用预置配置的默认映射
        preset = PRESET_CONFIGS.get(source_type, {})
        fm_data = preset.get("field_mapping", {})
        fm = FieldMapping(
            action=fm_data.get("action", "action"),
            state=fm_data.get("state", "obs/joint_states"),
            cameras=fm_data.get("cameras", {}),
            reward=fm_data.get("reward", "reward"),
            done=fm_data.get("done", "done"),
        )
    else:
        fm = FieldMapping(
            action=field_mapping.get("action", "action"),
            state=field_mapping.get("state", "obs/joint_states"),
            cameras=field_mapping.get("cameras", {}),
            reward=field_mapping.get("reward", "reward"),
            done=field_mapping.get("done", "done"),
        )
    config = ConvertConfig(
        source_type=source_type,
        source_path=source_path,
        field_mapping=fm,
    )

    parser_cls = get_parser(source_type)
    parser = parser_cls(config)

    try:
        episodes = parser.list_episodes()
        return {
            "ok": True,
            "source_type": source_type,
            "source_path": source_path,
            "total_episodes": len(episodes),
            "episodes": episodes[:20],  # 最多返回前20条
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}


def auto_detect_hdf5_fields(hdf5_path: str) -> dict:
    """自动检测 HDF5 文件内部的字段映射（适用于 robomimic 类格式）。

    扫描 HDF5 结构，猜测 action、state、camera 等字段路径。
    返回建议的 field_mapping 字典。
    """
    import h5py

    path = Path(hdf5_path)
    if not path.exists():
        return {"ok": False, "error": f"文件不存在: {hdf5_path}"}

    if not hdf5_path.endswith(".hdf5") and not hdf5_path.endswith(".h5") and not hdf5_path.endswith(".hdf"):
        return {"ok": False, "error": "不是 HDF5 文件"}

    try:
        f = h5py.File(str(path), "r")
    except Exception as e:
        return {"ok": False, "error": f"无法打开 HDF5: {e}"}

    # 收集所有 dataset 路径和 shape
    all_datasets: dict[str, tuple] = {}
    def _scan(name, obj):
        if isinstance(obj, h5py.Dataset):
            all_datasets[name] = obj.shape
    f.visititems(_scan)

    # 找出 demo group 前缀
    demo_prefix = None
    if "data" in f:
        demo_keys = list(f["data"].keys())
        if demo_keys:
            demo_prefix = "data"
            first_demo = f["data"][demo_keys[0]]
        else:
            first_demo = f
            demo_prefix = None
    else:
        # 尝试直接找 demo 组
        demo_keys = [k for k in f.keys() if "demo" in k.lower() or "episode" in k.lower() or "traj" in k.lower()]
        if demo_keys:
            first_demo = f[demo_keys[0]]
        else:
            first_demo = f

    # 从第一个 demo 中扫描字段
    demo_datasets: dict[str, tuple] = {}
    def _scan_demo(name, obj):
        if isinstance(obj, h5py.Dataset):
            demo_datasets[name] = obj.shape
    first_demo.visititems(_scan_demo)

    # 猜测 action 字段
    action_candidates = ["actions", "action", "joint_target", "target_joint", "qpos"]
    detected_action = None
    for c in action_candidates:
        if c in demo_datasets:
            detected_action = c
            break

    # 猜测 state 字段
    state_candidates = [
        "obs/joint_states", "obs/joint_pos", "obs/qpos", "obs/joint",
        "obs/state", "states", "state", "joint_states",
    ]
    detected_state = None
    for c in state_candidates:
        if c in demo_datasets:
            detected_state = c
            break

    # 猜测相机字段
    detected_cameras = {}
    # 先找 obs/ 下的子组
    if "obs" in first_demo:
        obs_grp = first_demo["obs"]
        def _find_cams(name, obj):
            if isinstance(obj, h5py.Dataset) and len(obj.shape) >= 3:  # 图像至少 3D
                detected_cameras[name] = f"obs/{name}"
        obs_grp.visititems(_find_cams)

    # 找其他顶层图像字段
    for name, shape in demo_datasets.items():
        if len(shape) >= 3 and "/" not in name:
            detected_cameras[name] = name

    # 猜测 reward / done
    detected_reward = "rewards" if "rewards" in demo_datasets else ("reward" if "reward" in demo_datasets else None)
    detected_done = "dones" if "dones" in demo_datasets else ("done" if "done" in demo_datasets else None)

    # 猜测语言指令
    detected_language = None
    for c in ["obs/language", "language", "language_instruction", "task", "obs/task"]:
        if c in demo_datasets:
            detected_language = c
            break

    f.close()

    # 构建结果
    result = {
        "ok": True,
        "structure": list(all_datasets.keys())[:50],  # 前50个字段
        "total_datasets": len(all_datasets),
        "demo_keys": demo_keys if demo_prefix else list(f.keys()),
        "detected": {
            "action": detected_action,
            "state": detected_state,
            "cameras": detected_cameras,
            "reward": detected_reward,
            "done": detected_done,
            "language": detected_language,
        },
        "suggested_mapping": {
            "action": detected_action or "actions",
            "state": detected_state or "obs/joint_states",
            "cameras": detected_cameras or {},
            "reward": detected_reward or "rewards",
            "done": detected_done or "dones",
        },
    }

    # ── 推断 feature 类型 ────────────────────────────────────
    def _infer_feature_from_sample(name: str, shape: tuple) -> dict:
        """从 HDF5 dataset 名称和形状推断 feature 类型。"""
        ndim = len(shape)
        # 图像: 3D+ (H,W,C) 或 (C,H,W)
        if ndim >= 3:
            return {"dtype": "uint8", "shape": list(shape), "type": "image"}
        # 标量: 0D 或 1D 长度为 1
        if ndim == 0 or (ndim == 1 and shape[0] == 1):
            return {"dtype": "float32", "shape": [1], "type": "scalar"}
        # 1D 向量: 动作/状态
        if ndim == 1 and shape[0] > 1:
            return {"dtype": "float32", "shape": list(shape), "type": "continuous"}
        return {"dtype": "float32", "shape": list(shape), "type": "continuous"}

    # 构建 features
    features = {}
    if detected_action:
        features["action"] = _infer_feature_from_sample(detected_action, demo_datasets[detected_action])
    if detected_state:
        state_key = "observation.state"
        features[state_key] = _infer_feature_from_sample(detected_state, demo_datasets[detected_state])
    for cam_key, cam_path in detected_cameras.items():
        features[f"observation.images.{cam_key}"] = _infer_feature_from_sample(cam_key, demo_datasets.get(cam_key, ()))
    if detected_reward:
        features["reward"] = _infer_feature_from_sample(detected_reward, demo_datasets.get(detected_reward, (1,)))
    if detected_done:
        features["done"] = {"dtype": "bool", "shape": [1], "type": "scalar"}
    if detected_language:
        features["language_instruction"] = {"dtype": "string", "shape": [1], "type": "text"}

    result["features"] = features
    return result


def auto_detect_hdf5_features(hdf5_path: str, field_mapping: dict | None = None) -> dict:
    """检测 HDF5 字段并推断 features，返回完整的 YAML 配置结构。"""
    detect_result = auto_detect_hdf5_fields(hdf5_path)
    if not detect_result.get("ok"):
        return detect_result

    features = detect_result.get("features", {})
    suggested = detect_result.get("suggested_mapping", {})

    # 如果用户提供了 field_mapping 覆盖，调整 features 中的 key 名
    if field_mapping:
        # 用户提供的映射可能改变 feature 名称，但保留 dtype/shape
        new_features = {}
        user_mapping = field_mapping

        if user_mapping.get("action"):
            new_features["action"] = features.get("action", {"dtype": "float32", "shape": [], "type": "continuous"})
        if user_mapping.get("state"):
            new_features["observation.state"] = features.get("observation.state", {"dtype": "float32", "shape": [], "type": "continuous"})
        for cam_name in user_mapping.get("cameras", {}):
            feat_key = f"observation.images.{cam_name}"
            new_features[feat_key] = features.get(feat_key, {"dtype": "image", "shape": [], "type": "image"})
        if user_mapping.get("reward"):
            new_features["reward"] = features.get("reward", {"dtype": "float32", "shape": [1], "type": "scalar"})
        if user_mapping.get("done"):
            new_features["done"] = {"dtype": "bool", "shape": [1], "type": "scalar"}
        features = new_features

    return {"ok": True, "features": features, "detected": detect_result.get("detected", {}), "suggested_mapping": suggested}


def generate_yaml_config(source_type: str, source_path: str, target_format: str,
                          output_dir: str, fps: int = 20,
                          field_mapping: dict | None = None,
                          features: dict | None = None) -> str:
    """生成完整的 YAML 配置字符串。"""
    import yaml

    config = {
        "source": {
            "type": source_type,
            "path": source_path,
        },
        "target_format": target_format,
        "output_dir": output_dir,
        "fps": fps,
        "features": features or {},
        "field_mapping": field_mapping or {},
        "preprocess": {
            "channel_order": "rgb",
        },
        "discard": [],
    }

    return yaml.dump(config, allow_unicode=True, sort_keys=False, default_flow_style=False)


def auto_detect_features(source_type: str, source_path: str) -> dict:
    """自动检测源数据集的 features（dtype, shape, type）。

    对标准 HDF5 格式委托给 auto_detect_hdf5_fields，
    对特殊格式（如 AgiBot）直接从 parser 推断。
    """
    from .config import ConvertConfig, FieldMapping

    # 标准 HDF5 格式走自动检测
    if source_type in ("robomimic", "lerobot_v2", "lerobot_v3", "rlds"):
        if source_path.endswith((".hdf5", ".h5", ".hdf")):
            return auto_detect_hdf5_fields(source_path)

    # 特殊格式：从 parser 推断
    if source_type == "agibot":
        return _detect_agibot_features(source_path)

    return {"ok": False, "error": f"不支持自动检测格式: {source_type}"}


def _detect_agibot_features(source_path: str) -> dict:
    """从 AgiBot 格式数据推断 features。"""
    import h5py
    from pathlib import Path

    root = Path(source_path)
    if not root.exists():
        return {"ok": False, "error": f"路径不存在: {source_path}"}

    # 查找 HDF5
    h5_candidates = [
        root / "record" / "raw_joints.h5",
        root / "state_action.h5",
    ]
    h5_path = None
    for p in h5_candidates:
        if p.exists():
            h5_path = p
            break
    if h5_path is None:
        h5_files = list(root.rglob("*.h5"))
        h5_path = h5_files[0] if h5_files else None
    if h5_path is None or not h5_path.exists():
        return {"ok": False, "error": f"未找到 HDF5 文件: {root}"}

    # 检测相机
    cam_dir = root / "camera"
    camera_features = {}
    if cam_dir.exists():
        for cam_name in sorted(cam_dir.iterdir()):
            if not cam_name.is_dir():
                continue
            color_dir = cam_name / "color" if (cam_name / "color").exists() else cam_name
            jpg_files = list(color_dir.glob("*.jpg"))
            if jpg_files:
                # 读取第一张图片获取尺寸
                try:
                    from PIL import Image
                    img = Image.open(jpg_files[0])
                    h, w = img.height, img.width
                    camera_features[f"observation.images.{cam_name.name}"] = {
                        "dtype": "video",
                        "shape": [h, w, 3],
                        "type": "image",
                        "names": ["height", "width", "channels"],
                    }
                except Exception:
                    camera_features[f"observation.images.{cam_name.name}"] = {
                        "dtype": "video", "shape": [480, 640, 3], "type": "image",
                        "names": ["height", "width", "channels"],
                    }

    # 检测 action/state 维度
    action_dim = 16  # joint(14) + left_effector(1) + right_effector(1)
    state_dim = 19   # joint(14) + robot(3) + left(1) + right(1)
    try:
        with h5py.File(h5_path, "r") as f:
            if "action/joint/position" in f:
                action_dim = f["action/joint/position"].shape[-1] + 2
            if "state/joint/position" in f:
                state_dim = f["state/joint/position"].shape[-1]
                for k in ["state/robot/position", "state/left_effector/position", "state/right_effector/position"]:
                    if k in f:
                        state_dim += f[k].shape[-1]
    except Exception:
        pass

    # 构建 features
    features = {
        "action": {"dtype": "float32", "shape": [action_dim], "type": "continuous"},
        "observation.state": {"dtype": "float32", "shape": [state_dim], "type": "continuous"},
        **camera_features,
    }

    return {
        "ok": True,
        "features": features,
        "source_type": "agibot",
        "detected": {
            "action": "action", "state": "state",
            "cameras": {k.replace("observation.images.", ""): v for k, v in camera_features.items()},
        },
        "suggested_mapping": {
            "action": "action", "state": "state",
            "cameras": {k.replace("observation.images.", ""): k for k in camera_features},
        },
    }
