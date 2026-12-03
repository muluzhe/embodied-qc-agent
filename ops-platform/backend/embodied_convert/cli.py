"""CLI 入口 — 指定 yaml、目标格式、输出目录；转换结束输出统计报告。

用法:
  python -m embodied_convert.cli --config config.yaml
  python -m embodied_convert.cli --source robomimic --src-path /data/demo.hdf5 \\
      --target lerobot_v2 --output-dir /output --fps 20
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .config import ConvertConfig
from .engine import convert, convert_from_yaml, SUPPORTED_FORMATS


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="具身智能数据转换 — Robomimic/RLDS/LeRobot v2.1/v3 互转",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  # 从 YAML 配置转换
  python -m embodied_convert.cli --config config.yaml

  # 命令行直接转换 robomimic → lerobot_v2
  python -m embodied_convert.cli \\
      --source robomimic \\
      --src-path /data/demo.hdf5 \\
      --target lerobot_v2 \\
      --output-dir /output/lerobot_v2

  # 指定字段映射
  python -m embodied_convert.cli \\
      --source robomimic \\
      --src-path /data/demo.hdf5 \\
      --target lerobot_v3 \\
      --output-dir /output/lerobot_v3 \\
      --action action \\
      --state obs/joint_pos \\
      --camera cam0:obs/cam0,cam1:obs/cam1
        """,
    )

    parser.add_argument("--config", "-c", type=str, help="YAML 配置文件路径")
    parser.add_argument("--source", "-s", type=str, choices=SUPPORTED_FORMATS, help="源数据格式")
    parser.add_argument("--src-path", type=str, help="源数据路径")
    parser.add_argument("--target", "-t", type=str, choices=SUPPORTED_FORMATS, help="目标格式")
    parser.add_argument("--output-dir", "-o", type=str, help="输出目录")
    parser.add_argument("--fps", type=float, default=20.0, help="帧率 (默认 20)")
    parser.add_argument("--action", type=str, default="action", help="action 字段路径")
    parser.add_argument("--state", type=str, default="obs/joint_pos", help="state 字段路径")
    parser.add_argument("--camera", type=str, help="相机映射, 格式: cam0:obs/cam0,cam1:obs/cam1")
    parser.add_argument("--language", type=str, help="语言指令字段路径")
    parser.add_argument("--episode-keys", type=str, help="指定 episode key 列表, 逗号分隔")

    args = parser.parse_args(argv)

    # 构建配置
    if args.config:
        config = ConvertConfig.from_yaml(args.config)
    else:
        if not args.source or not args.src_path or not args.target or not args.output_dir:
            parser.error("需要 --config 或 (--source + --src-path + --target + --output-dir)")

        cameras = {}
        if args.camera:
            for pair in args.camera.split(","):
                name, path = pair.split(":")
                cameras[name.strip()] = path.strip()

        episode_keys = []
        if args.episode_keys:
            episode_keys = [k.strip() for k in args.episode_keys.split(",")]

        from .config import FieldMapping, ImagePreprocess

        config = ConvertConfig(
            source_type=args.source,
            source_path=args.src_path,
            target_format=args.target,
            output_dir=args.output_dir,
            fps=args.fps,
            field_mapping=FieldMapping(
                action=args.action,
                state=args.state,
                cameras=cameras,
                language=args.language,
            ),
            episode_keys=episode_keys,
        )

    # 执行转换
    print(f"开始转换: {config.source_type} → {config.target_format}")
    print(f"  源路径: {config.source_path}")
    print(f"  输出目录: {config.output_dir}")
    print()

    stats = convert(config)

    # 输出统计报告
    print("=" * 50)
    print("转换完成统计报告")
    print("=" * 50)
    print(f"  总 Episode 数: {stats.total_episodes}")
    print(f"  成功: {stats.success}")
    print(f"  失败: {stats.failed}")
    print(f"  总 Step 数: {stats.total_steps}")
    print(f"  输出路径: {stats.output_path}")

    if stats.failed_episodes:
        print(f"\n失败 Episode 详情:")
        for item in stats.failed_episodes:
            print(f"  Episode {item['id']}: {item['error']}")

    print()

    # 返回 JSON 统计（方便脚本调用）
    result = stats.to_dict()
    result["source_type"] = config.source_type
    result["target_format"] = config.target_format
    print(json.dumps(result, ensure_ascii=False, indent=2))

    return 0 if stats.failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
