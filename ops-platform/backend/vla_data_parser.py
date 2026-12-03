"""VLA 数据格式检测与解析 —— 支持 AgiBot / RoboMimic / LeRobot 三种格式。

负责：
1. 检测数据目录格式
2. 扫描所有可用视觉源（外部图片文件夹 / h5内嵌图片 / 视频文件）
3. 处理时间戳，对齐不同相机
4. 按帧提取图片供前端显示
"""
import os
import json
import glob
import struct
import hashlib
from pathlib import Path
from typing import Any

import numpy as np


# ============================================================
# 1. 格式检测
# ============================================================

# 纯图像目录：检测时无需进入，避免遍历数万张图片拖慢格式判断
_SKIP_SCAN_DIRS = {"camera", "images", "frames", "depths", "depth"}

# 裸流视频(无容器)无法按时间 seek，先把它们 remux 成 mp4 代理后再按 -ss 抽帧。
# 代理文件缓存在 workspace/vla_proxies/（首次生成后复用）。
_PROXY_DIR = str(Path(__file__).resolve().parent.parent / "workspace" / "vla_proxies")
_RAW_VIDEO_EXTS = (".h264", ".h265", ".264", ".265", ".hevc")


def _ensure_seekable_video(abs_path: str) -> str:
    """裸流 h265/h264 先 remux 成 mp4（流复制不重编码），可正常按时间 seek。

    普通容器(mp4/avi/mov 等)原样返回。
    """
    ext = os.path.splitext(abs_path)[1].lower()
    if ext not in _RAW_VIDEO_EXTS:
        return abs_path
    if not os.path.isfile(abs_path):
        return abs_path
    try:
        os.makedirs(_PROXY_DIR, exist_ok=True)
        key = hashlib.md5(abs_path.encode("utf-8")).hexdigest()[:16]
        mp4 = os.path.join(_PROXY_DIR, f"{key}.mp4")
        if os.path.isfile(mp4) and os.path.getsize(mp4) > 0:
            return mp4
        tmp = f"{mp4}.{os.getpid()}.tmp"
        import subprocess
        subprocess.run(
            ["ffmpeg", "-i", abs_path, "-c", "copy", "-f", "mp4", tmp, "-y", "-loglevel", "error"],
            check=True, timeout=180,
        )
        os.replace(tmp, mp4)
        return mp4
    except Exception:
        # remux 失败则退回原文件（调用方会兜底报错）
        try:
            if os.path.isfile(tmp):
                os.remove(tmp)
        except Exception:
            pass
        return abs_path


def _detect_robomimic_in_h5(h5_path) -> list:
    """打开单个 h5，若含 data/demo_* 结构返回 demo 列表，否则返回 []。"""
    try:
        import h5py
        with h5py.File(str(h5_path), "r") as f:
            if "data" in f:
                demos = [k for k in f["data"].keys() if k.startswith("demo")]
                if demos:
                    return demos
    except Exception:
        pass
    return []


def _iter_data_files(p):
    """单次 os.walk 收集 h5/mp4/parquet，跳过纯图像目录加速。

    返回 {"h5": [...], "mp4": [...], "parquet": [...]}
    """
    result = {"h5": [], "mp4": [], "parquet": []}
    for root, dirs, files in os.walk(str(p)):
        dirs[:] = [d for d in dirs if d not in _SKIP_SCAN_DIRS]
        for fn in files:
            low = fn.lower()
            if low.endswith((".h5", ".hdf5")):
                result["h5"].append(os.path.join(root, fn))
            elif low.endswith(".mp4"):
                result["mp4"].append(os.path.join(root, fn))
            elif low.endswith(".parquet"):
                result["parquet"].append(os.path.join(root, fn))
    return result


def detect_format(data_dir: str) -> dict:
    """自动检测数据目录格式。

    Returns:
        {"format": "agibot"|"robomimic"|"lerobot"|"unknown", "confidence": str, "details": dict}
    """
    p = Path(data_dir)
    if not p.is_dir():
        return {"format": "unknown", "confidence": "目录不存在", "details": {}}

    # AgiBot: 有 camera/ 图片文件夹 + meta_info.json
    has_camera = (p / "camera").is_dir()
    has_meta = (p / "meta_info.json").is_file()

    if has_camera and has_meta:
        meta = {}
        try:
            meta = json.loads((p / "meta_info.json").read_text("utf-8"))
        except Exception:
            pass
        # 快速分支：不递归 camera/ 等图片目录，只查根目录与 record/ 常见位置，
        # 避免为取详情遍历数万张图片
        h5_files = (
            list(p.glob("*.h5")) + list(p.glob("*.hdf5"))
            + list((p / "record").glob("*.h5")) + list((p / "record").glob("*.hdf5"))
        )
        return {
            "format": "agibot",
            "confidence": "检测到 camera/ 目录 + meta_info.json",
            "details": {
                "robot_type": meta.get("robot_type", ""),
                "duration": meta.get("duration", 0),
                "camera_list": meta.get("camera_list", []),
                "fps": meta.get("fps", {}),
                "h5_files": [str(f.relative_to(p)) for f in h5_files],
            },
        }

    # RoboMimic: 先查根目录 h5（最常见），命中即返回，避免整树遍历
    root_h5 = list(p.glob("*.h5")) + list(p.glob("*.hdf5"))
    for h5f in root_h5:
        demos = _detect_robomimic_in_h5(h5f)
        if demos:
            return {
                "format": "robomimic",
                "confidence": f"h5 内检测到 {len(demos)} 个 demo 组",
                "details": {"h5_file": str(h5f.relative_to(p)), "demos": demos[:10]},
            }

    # 深层结构：单次 os.walk（跳过纯图像目录）同时收集 h5/mp4/parquet
    files = _iter_data_files(p)

    # RoboMimic（深层 h5）
    if files["h5"]:
        for h5f in files["h5"]:
            demos = _detect_robomimic_in_h5(h5f)
            if demos:
                rel = os.path.relpath(h5f, str(p))
                return {
                    "format": "robomimic",
                    "confidence": f"h5 内检测到 {len(demos)} 个 demo 组",
                    "details": {"h5_file": rel, "demos": demos[:10]},
                }

    # LeRobot: 有 .mp4 和 .parquet
    if files["mp4"] and files["parquet"]:
        return {
            "format": "lerobot",
            "confidence": f"检测到 {len(files['mp4'])} 个 mp4 + {len(files['parquet'])} 个 parquet",
            "details": {
                "mp4_files": [os.path.relpath(f, str(p)) for f in files["mp4"][:10]],
                "parquet_files": [os.path.relpath(f, str(p)) for f in files["parquet"][:10]],
            },
        }

    # 部分匹配
    if has_camera:
        return {"format": "agibot", "confidence": "检测到 camera/ 目录（无 meta_info.json）", "details": {}}
    if files["h5"] or root_h5:
        return {"format": "robomimic", "confidence": "检测到 .h5 文件（无 demo 结构）", "details": {}}

    return {"format": "unknown", "confidence": "无法自动判断，请手动选择", "details": {}}


# ============================================================
# 2. 视觉源扫描
# ============================================================

def scan_visual_sources(data_dir: str, fmt: str = "auto") -> dict:
    """扫描所有可用视觉源。

    Returns:
        {"sources": [...], "total": int, "demos": [...]}
        demos 仅 robomimic 多 demo 时非空。
    """
    if fmt == "auto":
        fmt = detect_format(data_dir)["format"]

    sources = []
    demos = []
    p = Path(data_dir)

    if fmt == "agibot":
        sources = _scan_agibot_sources(p)
    elif fmt == "robomimic":
        sources, demos = _scan_robomimic_sources(p)
    elif fmt == "lerobot":
        sources = _scan_lerobot_sources(p)
    else:
        # 通用扫描：找图片文件夹 + 视频文件
        sources = _scan_generic_sources(p)

    # 为每个源生成缩略图路径
    for s in sources:
        s["thumbnail"] = _get_thumbnail(s)

    return {"ok": True, "sources": sources, "total": len(sources), "demos": demos}


def _scan_agibot_sources(p: Path) -> list:
    """扫描 AgiBot 格式的视觉源。"""
    sources = []
    camera_dir = p / "camera"
    if not camera_dir.is_dir():
        return sources

    # 读取 meta 用于给视频源估算帧数（h265 裸流无时长元数据，避免逐帧解码）
    meta = {}
    meta_path = p / "meta_info.json"
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text("utf-8"))
        except Exception:
            pass
    cam_fps_map = {}
    for name, fps in zip(meta.get("camera_list", []), meta.get("camera_fps", [])):
        try:
            cam_fps_map[str(name)] = float(str(fps))
        except Exception:
            pass
    clip_sec = 0.0
    try:
        clip_sec = max(0.0, int(meta.get("clip_end_time", 0)) - int(meta.get("clip_start_time", 0)))
    except Exception:
        pass

    for cam_dir in sorted(camera_dir.iterdir()):
        if not cam_dir.is_dir():
            continue
        # color 子目录
        color_dir = cam_dir / "color"
        if color_dir.is_dir():
            imgs = sorted(glob.glob(str(color_dir / "*.jpg")) + glob.glob(str(color_dir / "*.png")))
            if imgs:
                sources.append({
                    "name": f"{cam_dir.name}_color",
                    "type": "image_folder",
                    "path": str(color_dir.relative_to(p)),
                    "abs_path": str(color_dir),
                    "frame_count": len(imgs),
                    "file_list": [Path(f).name for f in imgs],
                    "file_paths": imgs,
                })
        # depth 子目录
        depth_dir = cam_dir / "depth"
        if depth_dir.is_dir():
            imgs = sorted(glob.glob(str(depth_dir / "*.png")) + glob.glob(str(depth_dir / "*.jpg")))
            if imgs:
                sources.append({
                    "name": f"{cam_dir.name}_depth",
                    "type": "image_folder",
                    "path": str(depth_dir.relative_to(p)),
                    "abs_path": str(depth_dir),
                    "frame_count": len(imgs),
                    "file_list": [Path(f).name for f in imgs],
                    "file_paths": imgs,
                })
        # 视频文件 (.h265 / .mp4 / .avi)：用 meta 时长估算帧数，fps 取该相机配置
        for ext in ["*.h265", "*.mp4", "*.avi"]:
            vids = sorted(glob.glob(str(cam_dir / ext)))
            for v in vids:
                fps = cam_fps_map.get(cam_dir.name, 30.0)
                frames = int(round(clip_sec * fps)) if clip_sec > 0 else 0
                sources.append({
                    "name": cam_dir.name,
                    "type": "video",
                    "path": str(Path(v).relative_to(p)),
                    "abs_path": v,
                    "frame_count": frames,
                    "fps": fps,
                })
    return sources


def _scan_robomimic_sources(p: Path) -> tuple:
    """扫描 RoboMimic 格式的视觉源（h5 内嵌图片）。

    支持两种结构：
    1. 多 demo: data/demo_0/obs/cam, data/demo_1/obs/cam, ... → 按 camera 分组 + demos 列表
    2. 单文件: obs/cam 或 data/cam（无 demo 路径）→ 每个相机一个源，无 demo

    返回 (sources, demos)。
    """
    sources = []
    demos = []
    h5_files = list(p.rglob("*.h5")) + list(p.rglob("*.hdf5"))
    try:
        import h5py
        import re
        for h5f_path in h5_files:
            demo_cameras = {}  # {demo_id: {camera_name: dataset_info}}
            all_demos = set()
            no_demo_cameras = {}  # 无 demo 结构的相机: {camera_name: dataset_info}
            with h5py.File(str(h5f_path), "r") as f:
                def visitor(name, obj):
                    if isinstance(obj, h5py.Dataset) and len(obj.shape) == 4 and obj.shape[-1] == 3:
                        parts = name.split("/")
                        camera_name = parts[-1]
                        demo_id = None
                        dataset_template = name
                        for i, part in enumerate(parts):
                            if part.startswith("demo"):
                                demo_id = part
                                template_parts = parts.copy()
                                template_parts[i] = "{demo}"
                                dataset_template = "/".join(template_parts)
                                break
                        info = {
                            "dataset": name,
                            "dataset_template": dataset_template if demo_id else "",
                            "frame_count": obj.shape[0],
                            "height": obj.shape[1],
                            "width": obj.shape[2],
                        }
                        if demo_id:
                            all_demos.add(demo_id)
                            demo_cameras.setdefault(demo_id, {})[camera_name] = info
                        else:
                            # 无 demo 结构，直接作为独立源
                            no_demo_cameras[camera_name] = info
                f.visititems(visitor)

            # 情况 1: 无 demo 结构 → 每个相机一个源，demos 为空
            if no_demo_cameras and not demo_cameras:
                for cam_name, info in no_demo_cameras.items():
                    sources.append({
                        "name": cam_name,
                        "type": "h5_image",
                        "path": str(h5f_path.relative_to(p)),
                        "abs_path": str(h5f_path),
                        "dataset": info["dataset"],
                        "frame_count": info["frame_count"],
                        "height": info["height"],
                        "width": info["width"],
                    })
                continue

            # 情况 2: 有 demo 结构 → 按 camera 分组 + demos 列表
            if not demo_cameras:
                continue

            all_cameras = set()
            for cams in demo_cameras.values():
                all_cameras.update(cams.keys())

            def demo_sort_key(d):
                m = re.search(r'(\d+)', d)
                return int(m.group(1)) if m else 0
            sorted_demos = sorted(all_demos, key=demo_sort_key)
            for d in sorted_demos:
                cams = demo_cameras.get(d, {})
                fc = next(iter(cams.values()), {}).get("frame_count", 0)
                demos.append({"id": d, "frame_count": fc})

            first_demo = sorted_demos[0] if sorted_demos else None
            if first_demo:
                first_cams = demo_cameras[first_demo]
                for cam_name in sorted(all_cameras):
                    info = first_cams.get(cam_name)
                    if not info:
                        for d in sorted_demos:
                            if cam_name in demo_cameras[d]:
                                info = demo_cameras[d][cam_name]
                                break
                    if info:
                        sources.append({
                            "name": cam_name,
                            "type": "h5_image",
                            "path": str(h5f_path.relative_to(p)),
                            "abs_path": str(h5f_path),
                            "dataset": info["dataset"],
                            "dataset_template": info["dataset_template"],
                            "frame_count": info["frame_count"],
                            "height": info["height"],
                            "width": info["width"],
                        })
    except Exception:
        pass
    return sources, demos


def _scan_lerobot_sources(p: Path) -> list:
    """扫描 LeRobot 格式的视觉源（mp4 视频）。"""
    sources = []
    for ext in ["*.mp4", "*.avi"]:
        for v in sorted(glob.glob(str(p / "**" / ext), recursive=True)):
            sources.append({
                "name": Path(v).stem,
                "type": "video",
                "path": str(Path(v).relative_to(p)),
                "abs_path": v,
                "frame_count": 0,
            })
    return sources


def _scan_generic_sources(p: Path) -> list:
    """通用扫描：找图片文件夹 + 视频文件。"""
    sources = []
    # 找全是图片的文件夹
    for root, dirs, files in os.walk(p):
        imgs = [f for f in files if f.lower().endswith((".jpg", ".jpeg", ".png", ".bmp"))]
        if len(imgs) > 5:
            root_path = Path(root)
            sources.append({
                "name": root_path.name,
                "type": "image_folder",
                "path": str(root_path.relative_to(p)) if root_path != p else ".",
                "abs_path": root,
                "frame_count": len(imgs),
                "file_list": sorted(imgs),
                "file_paths": [str(root_path / f) for f in sorted(imgs)],
            })
    # 视频文件
    for ext in ["*.mp4", "*.avi", "*.h265"]:
        for v in sorted(glob.glob(str(p / "**" / ext), recursive=True)):
            sources.append({
                "name": Path(v).stem,
                "type": "video",
                "path": str(Path(v).relative_to(p)),
                "abs_path": v,
                "frame_count": 0,
            })
    return sources


def _get_thumbnail(source: dict) -> str:
    """获取缩略图路径（第一帧）。"""
    if source["type"] == "image_folder" and source.get("file_paths"):
        return source["file_paths"][0]
    return ""


# ============================================================
# 3. 时间戳处理
# ============================================================

def process_timestamps(data_dir: str, sources: list, fmt: str = "agibot") -> dict:
    """处理时间戳，计算每帧对应秒数，对齐不同相机。

    Returns:
        {
            "has_timestamp": bool,
            "time_source": "measured"|"frame_index",
            "fps": float,
            "total_frames": int,
            "duration": float,
            "frame_times": {source_name: [t0, t1, ...]},
            "aligned_indices": {source_name: [idx0, idx1, ...]},  # 对齐到主源的帧索引
        }
    """
    p = Path(data_dir)

    # 读取 meta_info.json 获取时间信息
    meta = {}
    meta_path = p / "meta_info.json"
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text("utf-8"))
        except Exception:
            pass

    # 尝试从图片文件名提取纳秒时间戳
    all_timestamps = {}
    has_real_timestamp = False

    for src in sources:
        if src["type"] != "image_folder":
            continue
        timestamps = []
        for fname in src.get("file_list", []):
            stem = Path(fname).stem
            try:
                ts = int(stem)
                if ts > 1e17:  # 纳秒时间戳
                    timestamps.append(ts)
                    has_real_timestamp = True
                else:
                    timestamps.append(None)
            except ValueError:
                timestamps.append(None)
        all_timestamps[src["name"]] = timestamps

    if has_real_timestamp:
        # 有真实时间戳
        # 选帧数最多的源作为主源
        main_src = max(
            [s for s in sources if s["type"] == "image_folder"],
            key=lambda s: s.get("frame_count", 0),
            default=None,
        )
        if main_src:
            main_ts = all_timestamps.get(main_src["name"], [])
            main_ts_valid = [t for t in main_ts if t is not None]
            if main_ts_valid:
                t_start = min(main_ts_valid)
                t_end = max(main_ts_valid)
                duration = (t_end - t_start) / 1e9  # 纳秒转秒
                total_frames = len(main_ts_valid)

                # 计算主源每帧的秒数
                frame_times = {}
                aligned_indices = {}

                for src_name, ts_list in all_timestamps.items():
                    times = [(t - t_start) / 1e9 if t is not None else None for t in ts_list]
                    frame_times[src_name] = times

                    # 最近邻对齐到主源：主源帧时间单调递增，
                    # 用双指针 O(N) 替代原来的 O(N²) min()（6700帧 × 多相机可慢到 30s+）
                    if src_name != main_src["name"]:
                        valid_ts = sorted(((i, t) for i, t in enumerate(ts_list) if t is not None),
                                           key=lambda x: x[1])  # 按时间升序
                        main_valid = [(i, t) for i, t in enumerate(main_ts) if t is not None]
                        if not valid_ts or not main_valid:
                            aligned_indices[src_name] = []
                            continue
                        t_sorted = [t for _, t in valid_ts]
                        idx_sorted = [i for i, _ in valid_ts]
                        align = []
                        p = 0
                        for _m_idx, m_t in main_valid:
                            # p 前进到最近邻（时间递增，指针单调不回退）
                            while p + 1 < len(t_sorted) and abs(t_sorted[p + 1] - m_t) <= abs(t_sorted[p] - m_t):
                                p += 1
                            align.append(idx_sorted[p])
                        aligned_indices[src_name] = align
                    else:
                        aligned_indices[src_name] = list(range(len(ts_list)))

                # 计算 fps
                fps = total_frames / duration if duration > 0 else 30.0

                return {
                    "ok": True,
                    "has_timestamp": True,
                    "time_source": "measured",
                    "fps": round(fps, 2),
                    "total_frames": total_frames,
                    "duration": round(duration, 2),
                    "frame_times": frame_times,
                    "aligned_indices": aligned_indices,
                    "main_source": main_src["name"],
                    "t_start": t_start,
                    "t_end": t_end,
                }

    # 无真实时间戳，用帧号作为索引
    main_src = max(sources, key=lambda s: s.get("frame_count", 0), default=None)
    total_frames = main_src.get("frame_count", 0) if main_src else 0
    fps = 30.0
    if meta and "fps" in meta:
        fps_list = list(meta["fps"].values())
        if fps_list:
            fps = fps_list[0]

    frame_times = {}
    aligned_indices = {}
    for src in sources:
        n = src.get("frame_count", 0)
        frame_times[src["name"]] = [i / fps for i in range(n)]
        aligned_indices[src["name"]] = list(range(n))

    return {
        "ok": True,
        "has_timestamp": False,
        "time_source": "frame_index",
        "fps": fps,
        "total_frames": total_frames,
        "duration": round(total_frames / fps, 2) if fps > 0 else 0,
        "frame_times": frame_times,
        "aligned_indices": aligned_indices,
        "main_source": main_src["name"] if main_src else "",
    }


# ============================================================
# 4. 帧提取（供前端显示）
# ============================================================

def get_frame_image(source: dict, frame_idx: int, data_dir: str) -> dict:
    """获取指定源的指定帧图片路径。

    Returns:
        {"ok": bool, "image_path": str, "frame_idx": int, "timestamp": str}
    """
    if source["type"] == "image_folder":
        file_paths = source.get("file_paths", [])
        if not file_paths:
            # 重新扫描
            abs_path = source.get("abs_path", "")
            file_paths = sorted(
                glob.glob(str(Path(abs_path) / "*.jpg")) +
                glob.glob(str(Path(abs_path) / "*.png"))
            )
        if 0 <= frame_idx < len(file_paths):
            return {
                "ok": True,
                "image_path": file_paths[frame_idx],
                "image_name": Path(file_paths[frame_idx]).name,
                "frame_idx": frame_idx,
                "total": len(file_paths),
            }
        return {"ok": False, "error": f"帧号 {frame_idx} 超出范围 (0-{len(file_paths)-1})"}

    elif source["type"] == "h5_image":
        try:
            import h5py
            with h5py.File(source["abs_path"], "r") as f:
                ds = f[source["dataset"]]
                if 0 <= frame_idx < ds.shape[0]:
                    # 保存到临时文件
                    import tempfile
                    from PIL import Image
                    arr = ds[frame_idx]
                    tmp = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False, dir="/tmp")
                    tmp.close()
                    Image.fromarray(arr).save(tmp.name, quality=85)
                    return {
                        "ok": True,
                        "image_path": tmp.name,
                        "image_name": f"{source['name']}_frame{frame_idx}.jpg",
                        "frame_idx": frame_idx,
                        "total": ds.shape[0],
                    }
        except Exception as e:
            return {"ok": False, "error": str(e)}

    elif source["type"] == "video":
        # 视频帧提取（需要 ffmpeg）：裸流 h265 先转 mp4 代理，再 -ss 按时间 seek。
        # 直接对裸流 -ss 会 "could not seek"，产出 0 字节空图导致画面不显示。
        try:
            import subprocess
            import tempfile
            fps = float(source.get("fps", 30.0) or 30.0)
            if fps <= 0:
                fps = 30.0
            media = _ensure_seekable_video(source["abs_path"])
            t = frame_idx / fps
            tmp = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False, dir="/tmp")
            tmp.close()
            subprocess.run([
                "ffmpeg", "-ss", f"{t:.4f}", "-i", media,
                "-frames:v", "1", "-q:v", "3", tmp.name, "-y", "-loglevel", "error"
            ], check=True, timeout=30)
            # 抽帧产物必须非空，否则视为失败（避免前端收到 0 字节空图）
            if os.path.getsize(tmp.name) == 0:
                return {"ok": False, "error": f"视频抽帧结果为空(帧 {frame_idx})"}
            return {
                "ok": True,
                "image_path": tmp.name,
                "image_name": f"{source['name']}_frame{frame_idx}.jpg",
                "frame_idx": frame_idx,
                "total": source.get("frame_count", 0),
            }
        except Exception as e:
            return {"ok": False, "error": f"视频帧提取失败: {e}"}

    return {"ok": False, "error": "未知的源类型"}


def get_frame_batch(sources: list, frame_idx: int, data_dir: str) -> dict:
    """批量获取多个源在同一帧的图片。

    视频/h5 抽帧用线程池并发执行，避免多个源串行拖慢（尤其视频抽帧慢）。

    Returns:
        {"ok": bool, "frames": {source_name: {image_path, image_name}}}
    """
    frames = {}
    if not sources:
        return {"ok": True, "frames": frames}
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=min(6, len(sources))) as ex:
        results = list(ex.map(lambda s: (s["name"], get_frame_image(s, frame_idx, data_dir)), sources))
    for name, result in results:
        frames[name] = result
    return {"ok": True, "frames": frames}


def get_video_frame_burst(source: dict, start_frame: int, count: int, data_dir: str, scale_width: int = 0) -> list:
    """单个视频源连续抽 start_frame 起 count 帧（一次 ffmpeg 进程顺序解码）。

    相比逐帧多次起 ffmpeg（每帧约 230ms），顺序解码非常快（实测约 100+ 帧/秒），
    用于播放时提前预抽一窗口帧缓存，保证鱼眼等视频在播放时跟得上。

    scale_width>0 时输出按该宽度缩放（更小的 jpg，解码/传输/显示都更快）。

    Returns:
        [{"frame_idx": int, "image_path": str}, ...]
    """
    if source.get("type") != "video":
        return []
    import subprocess
    import tempfile
    import shutil
    try:
        fps = float(source.get("fps", 30.0) or 30.0)
        if fps <= 0:
            fps = 30.0
        media = _ensure_seekable_video(source["abs_path"])
        out_dir = tempfile.mkdtemp(prefix="vlaburst_", dir="/tmp")
        pattern = os.path.join(out_dir, "f_%03d.jpg")
        cmd = [
            "ffmpeg", "-ss", f"{max(0, start_frame) / fps:.4f}", "-i", media,
            "-frames:v", str(count),
        ]
        if scale_width and scale_width > 0:
            cmd += ["-vf", f"scale={int(scale_width)}:-2"]
        cmd += ["-q:v", "5", pattern, "-y", "-loglevel", "error"]
        subprocess.run(cmd, check=True, timeout=90)
        files = sorted(glob.glob(os.path.join(out_dir, "f_*.jpg")))
        results = []
        for i, f in enumerate(files):
            if os.path.getsize(f) == 0:
                continue
            results.append({"frame_idx": start_frame + i, "image_path": f})
        return results
    except Exception:
        # 失败时尽量清理临时目录
        try:
            shutil.rmtree(out_dir)
        except Exception:
            pass
        return []


def get_video_burst_many(sources: list, start_frame: int, count: int, data_dir: str, scale_width: int = 0) -> dict:
    """对多个视频源同时做连续抽帧窗口（各源一个 ffmpeg 进程，并行）。"""
    frames = {}
    if not sources:
        return {"ok": True, "frames": frames}
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=min(4, len(sources))) as ex:
        fut = {ex.submit(get_video_frame_burst, s, start_frame, count, data_dir, scale_width): s["name"]
               for s in sources if s.get("type") == "video"}
        for f, name in fut.items():
            frames[name] = f.result()
    return {"ok": True, "frames": frames}


# ============================================================
# 5. H5 状态动作数据读取（供切分使用）
# ============================================================

def get_h5_info(data_dir: str) -> dict:
    """读取 h5 文件的基本信息。"""
    p = Path(data_dir)
    h5_files = list(p.rglob("*.h5")) + list(p.rglob("*.hdf5"))
    if not h5_files:
        return {"ok": False, "error": "未找到 .h5/.hdf5 文件"}

    try:
        import h5py
        h5f_path = str(h5_files[0])
        info = {"ok": True, "file": str(h5_files[0].relative_to(p)), "groups": {}}
        with h5py.File(h5f_path, "r") as f:
            def visitor(name, obj):
                if isinstance(obj, h5py.Dataset):
                    info["groups"][name] = {
                        "shape": list(obj.shape) if obj.shape else [],
                        "dtype": str(obj.dtype),
                    }
            f.visititems(visitor)
        return info
    except Exception as e:
        return {"ok": False, "error": str(e)}
