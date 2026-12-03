"""VLA 离线数据切分脚本 —— 按 JSON 标注把 h5 状态动作数据和图片切成多个独立 episode。

使用方式：
    python -m backend.vla_data_splitter --json /path/to/vla_annotation.json --output /path/to/output/

支持格式：agibot / robomimic / lerobot
"""
import os
import sys
import json
import argparse
import shutil
from pathlib import Path

# 确保能 import vla_data_parser
sys.path.insert(0, str(Path(__file__).resolve().parent))


def split_data(json_path: str, output_dir: str) -> dict:
    """主切分函数。

    Args:
        json_path: vla_annotation.json 路径
        output_dir: 输出目录

    Returns:
        {"ok": bool, "episodes": [...], "error": str}
    """
    # 读取标注 JSON
    with open(json_path, "r", encoding="utf-8") as f:
        anno = json.load(f)

    dataset_info = anno["dataset_info"]
    sub_episodes = anno["sub_episodes"]
    source_path = dataset_info["source_path"]
    fmt = dataset_info["format"]
    visual_sources = dataset_info["visual_sources"]

    os.makedirs(output_dir, exist_ok=True)
    episodes = []

    for ep in sub_episodes:
        ep_id = f"episode_{ep['sub_id']:04d}"
        ep_dir = Path(output_dir) / ep_id
        ep_dir.mkdir(parents=True, exist_ok=True)

        # 切分图片
        img_count = _split_images(source_path, ep_dir, ep, visual_sources, fmt)

        # 切分 h5 状态动作数据
        h5_count = _split_h5(source_path, ep_dir, ep, fmt)

        # 写 meta 信息
        meta = {
            "sub_id": ep["sub_id"],
            "prompt_en": ep.get("prompt_en", ""),
            "prompt_zh": ep.get("prompt_zh", ""),
            "involved_hand": ep.get("involved_hand", "both"),
            "note": ep.get("note", ""),
            "start_frame": ep["start_frame"],
            "end_frame": ep["end_frame"],
            "frame_count": ep["end_frame"] - ep["start_frame"] + 1,
            "fps": dataset_info.get("fps", 30.0),
            "format": fmt,
            "source_path": source_path,
        }
        if "start_time" in ep:
            meta["start_time"] = ep["start_time"]
            meta["end_time"] = ep["end_time"]
            meta["duration"] = ep["end_time"] - ep["start_time"]

        (ep_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), "utf-8")

        episodes.append({
            "sub_id": ep["sub_id"],
            "dir": str(ep_dir),
            "frame_count": meta["frame_count"],
            "images": img_count,
            "h5_records": h5_count,
        })

    return {"ok": True, "episodes": episodes, "total": len(episodes)}


def _split_images(source_path: str, ep_dir: Path, ep: dict, visual_sources: list, fmt: str) -> int:
    """切分图片到 episode 目录。"""
    count = 0
    sf = ep["start_frame"]
    ef = ep["end_frame"]

    for vs in visual_sources:
        if vs["type"] != "image_folder":
            continue
        src_dir = Path(source_path) / vs["path"]
        if not src_dir.is_dir():
            continue

        # 获取该源所有图片，按文件名排序
        import glob
        imgs = sorted(
            glob.glob(str(src_dir / "*.jpg")) +
            glob.glob(str(src_dir / "*.png"))
        )

        # 创建子目录
        dst_dir = ep_dir / "camera" / vs["name"]
        dst_dir.mkdir(parents=True, exist_ok=True)

        # 复制帧范围内的图片
        for i in range(sf, min(ef + 1, len(imgs))):
            src_file = Path(imgs[i])
            dst_file = dst_dir / f"frame_{i:06d}{src_file.suffix}"
            shutil.copy2(imgs[i], dst_file)
            count += 1

    return count


def _split_h5(source_path: str, ep_dir: Path, ep: dict, fmt: str) -> int:
    """切分 h5 状态动作数据。"""
    sf = ep["start_frame"]
    ef = ep["end_frame"]
    count = 0

    # 找 h5 文件
    h5_files = list(Path(source_path).rglob("*.h5"))
    if not h5_files:
        return 0

    try:
        import h5py
        import numpy as np

        src_h5 = str(h5_files[0])
        dst_h5 = str(ep_dir / "state_action.h5")

        with h5py.File(src_h5, "r") as fin, h5py.File(dst_h5, "w") as fout:
            def copy_group(in_grp, out_grp, sframe, eframe):
                nonlocal count
                for key in in_grp.keys():
                    item = in_grp[key]
                    if isinstance(item, h5py.Group):
                        sub = out_grp.create_group(key)
                        copy_group(item, sub, sframe, eframe)
                    elif isinstance(item, h5py.Dataset):
                        if len(item.shape) >= 1 and item.shape[0] > 0:
                            # 按帧范围切片
                            end = min(eframe + 1, item.shape[0])
                            if sframe < item.shape[0]:
                                data = item[sframe:end]
                                out_grp.create_dataset(key, data=data)
                                count += data.shape[0]
                            else:
                                out_grp.create_dataset(key, data=np.array([]))
                        else:
                            out_grp.create_dataset(key, data=item[()])

            copy_group(fin, fout, sf, ef)
    except Exception as e:
        print(f"  [警告] h5 切分失败: {e}")

    return count


# ============================================================
# 命令行入口
# ============================================================

def main():
    parser = argparse.ArgumentParser(description="VLA 数据切分工具")
    parser.add_argument("--json", required=True, help="vla_annotation.json 路径")
    parser.add_argument("--output", required=True, help="输出目录")
    args = parser.parse_args()

    print(f"读取标注: {args.json}")
    print(f"输出目录: {args.output}")
    result = split_data(args.json, args.output)
    if result["ok"]:
        print(f"\n切分完成！共 {result['total']} 个 episode:")
        for ep in result["episodes"]:
            print(f"  sub_{ep['sub_id']}: {ep['frame_count']} 帧, {ep['images']} 图片, {ep['h5_records']} h5记录 -> {ep['dir']}")
    else:
        print(f"失败: {result.get('error', '未知错误')}")


if __name__ == "__main__":
    main()
