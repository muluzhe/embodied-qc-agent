"""API 路由 — FastAPI Router，最小侵入主干程序。

在 api.py 中只需一行:
    from embodied_convert.api_routes import router as embodied_router
    app.include_router(embodied_router, prefix="/api/embodied")
"""
from __future__ import annotations

import logging
import os
import time
from pathlib import Path

from fastapi import APIRouter

from .config import ConvertConfig, PRESET_CONFIGS
from .engine import convert_from_dict, preview_source, SUPPORTED_FORMATS, auto_detect_hdf5_fields, auto_detect_hdf5_features, auto_detect_features, generate_yaml_config

logger = logging.getLogger(__name__)
router = APIRouter()

# ── 格式信息 ──────────────────────────────────────────────

@router.get("/formats")
async def list_formats() -> dict:
    """列出所有支持的源/目标格式，含分类标识。"""
    return {
        "ok": True,
        "formats": [
            {"key": "robomimic", "name": "Robomimic HDF5", "desc": "HDF5 格式，多 demo group 结构", "category": "base"},
            {"key": "rlds", "name": "RLDS", "desc": "Reinforcement Learning Datasets (TFDS/NPZ)", "category": "base"},
            {"key": "lerobot_v2", "name": "LeRobot v2.1", "desc": "HDF5 + JSON 元信息", "category": "base"},
            {"key": "lerobot_v3", "name": "LeRobot v3", "desc": "Parquet + MP4 视频 + JSON 元信息", "category": "base"},
            {"key": "agibot", "name": "AgiBot 人形机器人", "desc": "HDF5 + 独立图片/视频 (AgiBot/灵初/星动纪元)", "category": "special"},
        ],
    }


@router.get("/presets")
async def list_presets() -> dict:
    """列出预置配置模板。"""
    return {"ok": True, "presets": PRESET_CONFIGS}


# ── 目录浏览 ──────────────────────────────────────────────

@router.get("/browse")
async def browse_dir(path: str = "/") -> dict:
    """浏览服务器目录，返回子目录和文件列表。"""
    try:
        target = os.path.abspath(path)
        if not os.path.isdir(target):
            return {"ok": False, "error": f"不是目录: {target}"}

        dirs = []
        files = []
        for name in sorted(os.listdir(target)):
            full = os.path.join(target, name)
            if os.path.isdir(full):
                dirs.append({"name": name, "path": full})
            else:
                stat = os.stat(full)
                files.append({"name": name, "path": full, "size": stat.st_size})

        parent = os.path.dirname(target)
        return {"ok": True, "path": target, "parent": parent, "dirs": dirs, "files": files}
    except PermissionError:
        return {"ok": False, "error": "权限不足"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


# ── v2.1 → v3.0 升级 ────────────────────────────────────

@router.post("/upgrade-v21-to-v30")
async def upgrade_v21_to_v30(body: dict) -> dict:
    """将已有的 LeRobot v2.1 数据集升级为 v3.0 格式。

    使用 lerobot 官方 convert_dataset_v21_to_v30.py 的逻辑。
    """
    try:
        from lerobot.datasets.v30.convert_dataset_v21_to_v30 import convert_dataset

        dataset_path = body.get("dataset_path", "")
        if not dataset_path:
            return {"ok": False, "error": "请提供 v2.1 数据集路径"}

        dataset_path = Path(dataset_path)
        if not dataset_path.exists():
            return {"ok": False, "error": f"数据集路径不存在: {dataset_path}"}

        # 检测是否已经是 v3.0
        from lerobot.datasets.lerobot_dataset import load_info
        try:
            info = load_info(dataset_path)
            version = info.get("codebase_version", "unknown")
            if version == "v3.0":
                return {"ok": False, "error": f"数据集已经是 v3.0 格式: {dataset_path}"}
        except Exception:
            return {"ok": False, "error": "无法读取数据集 info.json，请确认是有效的 LeRobot v2.1 数据集"}

        # 执行转换 (push_to_hub=False 表示只做本地转换)
        convert_dataset(
            repo_id=dataset_path.name,
            root=dataset_path.parent,
            push_to_hub=False,
            data_file_size_in_mb=body.get("data_file_size_in_mb", 100),
            video_file_size_in_mb=body.get("video_file_size_in_mb", 500),
        )

        return {"ok": True, "message": f"升级完成: {dataset_path} → v3.0", "path": str(dataset_path)}
    except Exception as e:
        logger.exception("v2.1→v3.0 升级失败")
        return {"ok": False, "error": str(e)}


# ── 预览 ──────────────────────────────────────────────────

@router.post("/preview")
async def preview(body: dict) -> dict:
    """预览源数据集信息。"""
    return preview_source(
        source_type=body.get("source_type", ""),
        source_path=body.get("source_path", ""),
        field_mapping=body.get("field_mapping"),
    )


# ── 转换 ──────────────────────────────────────────────────

@router.post("/convert")
async def convert(body: dict) -> dict:
    """执行数据转换。"""
    start = time.time()
    try:
        # 如果是 YAML 文本，先解析
        yaml_text = body.get("yaml", "")
        if yaml_text:
            import yaml
            parsed = yaml.safe_load(yaml_text)
            # 合并到 body
            for k, v in (parsed or {}).items():
                if k not in body or body.get(k) is None:
                    body[k] = v

        stats = convert_from_dict(body)
        result = stats.to_dict()
        result["ok"] = True
        result["elapsed"] = round(time.time() - start, 2)
        result["source_type"] = body.get("source_type", "")
        result["target_format"] = body.get("target_format", "")
        return result
    except Exception as e:
        logger.exception("转换失败")
        return {"ok": False, "error": str(e), "elapsed": round(time.time() - start, 2)}


# ── 输出文件 ──────────────────────────────────────────────

@router.get("/output/{task_id}")
async def list_output(task_id: str) -> dict:
    """列出输出目录文件。"""
    # task_id 作为输出目录名
    output_dir = Path(body_output_dir(task_id))
    if not output_dir.exists():
        return {"ok": False, "error": f"输出目录不存在: {output_dir}"}

    files = []
    for p in sorted(output_dir.rglob("*")):
        if p.is_file():
            size = p.stat().st_size
            files.append({
                "path": str(p.relative_to(output_dir)),
                "size": size,
                "size_str": _fmt_size(size),
            })
    return {"ok": True, "output_dir": str(output_dir), "files": files}


def body_output_dir(task_id: str) -> str:
    """根据 task_id 推断输出目录。"""
    from config.path_config import WORKSPACE_ROOT
    return str(Path(WORKSPACE_ROOT) / "embodied_output" / task_id)


def _fmt_size(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    elif size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    elif size < 1024 * 1024 * 1024:
        return f"{size / (1024 * 1024):.1f} MB"
    else:
        return f"{size / (1024 * 1024 * 1024):.1f} GB"


# ── YAML 配置生成 ────────────────────────────────────────

@router.post("/generate-config")
async def generate_config(body: dict) -> dict:
    """根据参数生成 YAML 配置文本，包含 features + 字段映射。"""
    source_type = body.get("source_type", "")
    source_path = body.get("source_path", "")
    target_format = body.get("target_format", "lerobot_v3")
    output_dir = body.get("output_dir", "")
    fps = body.get("fps", 20)
    field_mapping = body.get("field_mapping")
    features = body.get("features")

    # 如果用户提供了 features，直接使用
    yaml_text = generate_yaml_config(
        source_type=source_type,
        source_path=source_path,
        target_format=target_format,
        output_dir=output_dir,
        fps=fps,
        field_mapping=field_mapping,
        features=features,
    )
    return {"ok": True, "yaml": yaml_text}


# ── HDF5 字段自动检测 ─────────────────────────────────────

@router.get("/auto-detect")
async def auto_detect(path: str = "", source_type: str = "robomimic") -> dict:
    """自动检测数据集的字段映射 + 推断 features（支持所有格式）。"""
    if not path:
        return {"ok": False, "error": "请提供路径"}

    result = auto_detect_features(source_type, path)
    if not result.get("ok"):
        return result

    return {
        "ok": True,
        "structure": result.get("structure", result.get("features", {})),
        "total_datasets": result.get("total_datasets", 0),
        "detected": result.get("detected", {}),
        "suggested_mapping": result.get("suggested_mapping", {}),
        "features": result.get("features", {}),
    }


@router.post("/auto-detect")
async def auto_detect_post(body: dict) -> dict:
    """POST 方式自动检测，支持传递 field_mapping 覆盖。"""
    path = body.get("path", "")
    source_type = body.get("source_type", "robomimic")
    if not path:
        return {"ok": False, "error": "请提供路径"}

    field_mapping = body.get("field_mapping")

    # 对 HDF5 格式，走已有字段检测逻辑
    if source_type in ("robomimic", "lerobot_v2") and path.endswith((".hdf5", ".h5", ".hdf")):
        result = auto_detect_hdf5_features(path, field_mapping)
    else:
        result = auto_detect_features(source_type, path)
        if result.get("ok") and field_mapping:
            # 应用用户提供的字段映射覆盖
            result["suggested_mapping"] = {**result.get("suggested_mapping", {}), **field_mapping}
    return result
