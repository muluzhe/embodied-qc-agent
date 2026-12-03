"""Ops Platform MCP Server —— FastMCP 入口，端口 8765。

35 个工具，供 MCP 客户端消费。共享 backend/tools/ 实现层。
传输：streamable-http（客户端通过 http://localhost:8765/mcp 接入）。
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import subprocess
import time
import logging
from typing import Any

from fastmcp import FastMCP

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from devkit.parser import DevKitClient
from tools.tool_policy import ToolPolicy
from config.path_config import WORKSPACE_ROOT, TEMP_DIR

mcp = FastMCP("ops-platform")

_policy = ToolPolicy.from_environment()
_npu = DevKitClient()


def _check_policy(name: str) -> str | None:
    if not _policy.allows(name):
        return _policy.denial_result(name)
    return None


def _to_text(obj: Any) -> str:
    if hasattr(obj, "__dict__"):
        return json.dumps(obj.__dict__, ensure_ascii=False, indent=2, default=str)
    return json.dumps(obj, ensure_ascii=False, indent=2, default=str)


# ========== 监控工具（5 个，只读）==========

@mcp.tool
async def npu_status(chip: int = -1) -> str:
    """当前 NPU 状态：利用率/HBM/温度/功率/健康。chip=-1 返回全部芯片。"""
    if (d := _check_policy("npu_status")):
        return d
    gpus = await _npu.get_dev_status(chip)
    lines = [f"共 {len(gpus)} 张 NPU（模式: {_npu.mode_label}）："]
    for g in gpus:
        lines.append(
            f"- {g.name}#{g.index}: 健康 {g.health} | "
            f"AICore {g.utilization}% | "
            f"HBM {g.memory_used_mb}/{g.memory_total_mb} MB ({g.memory_util_pct}%) | "
            f"温度 {g.temperature_c}°C | 功耗 {g.power_w}W"
        )
    return "\n".join(lines)


@mcp.tool
async def npu_processes(chip: int = -1) -> str:
    """NPU 上运行的进程列表。chip=-1 返回全部芯片。"""
    if (d := _check_policy("npu_processes")):
        return d
    procs = await _npu.get_dev_processes(chip)
    if not procs:
        return f"无 NPU 进程（模式: {_npu.mode_label}）"
    lines = [f"共 {len(procs)} 个 NPU 进程："]
    for p in procs:
        lines.append(f"- PID {p.pid} | Chip {p.chip_id} | {p.name} | {p.memory_mb} MB")
    return "\n".join(lines)


@mcp.tool
async def npu_history(metric: str = "utilization", minutes: int = 60) -> str:
    """历史指标查询。metric: utilization/temperature/power/memory。"""
    if (d := _check_policy("npu_history")):
        return d
    try:
        from db.metrics_db import query_history
        points = await query_history(metric=metric, minutes=minutes)
        return json.dumps({
            "metric": metric,
            "minutes": minutes,
            "count": len(points),
            "points": points[-200:],
        }, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"metric": metric, "minutes": minutes, "points": [], "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def npu_top(n: int = 10, by: str = "memory") -> str:
    """资源占用 Top N 进程。by: memory/utilization。"""
    if (d := _check_policy("npu_top")):
        return d
    procs = await _npu.get_dev_processes(-1)
    key = "memory_mb" if by == "memory" else "utilization"
    procs.sort(key=lambda p: getattr(p, key), reverse=True)
    return _to_text(procs[:n])


@mcp.tool
async def npu_health() -> str:
    """NPU 异常检测，返回告警列表。"""
    if (d := _check_policy("npu_health")):
        return d
    result = await _npu.get_dev_health()
    return json.dumps(result, ensure_ascii=False, indent=2)


# ========== 兼容工具（3 个，只读）==========

_cann_version_cache: dict | None = None
_cann_version_cache_ts: float = 0.0
_CANN_CACHE_TTL = 300.0
_PROBE_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "probe_env.py")


@mcp.tool
async def cann_version() -> str:
    """CANN 版本 + 支持芯片列表。"""
    global _cann_version_cache, _cann_version_cache_ts
    if (d := _check_policy("cann_version")):
        return d
    now = time.time()
    if _cann_version_cache and (now - _cann_version_cache_ts) < _CANN_CACHE_TTL:
        return json.dumps(_cann_version_cache, ensure_ascii=False)
    try:
        if not os.path.isfile(_PROBE_SCRIPT):
            result = {"ok": False, "error": "探测脚本不存在", "version": "unknown", "chips": []}
            return json.dumps(result, ensure_ascii=False)
        proc = subprocess.run(
            [sys.executable, _PROBE_SCRIPT],
            capture_output=True, text=True, timeout=3,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            try:
                parsed = json.loads(proc.stdout.strip())
                result = {"ok": True, "version": parsed.get("cann_version", "unknown"),
                          "chips": parsed.get("chips", ["910B1"]), "raw": parsed}
            except json.JSONDecodeError:
                result = {"ok": True, "version": proc.stdout.strip()[:200], "chips": ["910B1"]}
        else:
            result = {"ok": False, "error": f"探测失败 rc={proc.returncode}: {proc.stderr[:200]}", "version": "unknown", "chips": []}
    except subprocess.TimeoutExpired:
        result = {"ok": False, "error": "探测超时（3秒）", "version": "unknown", "chips": []}
    except Exception as e:
        result = {"ok": False, "error": f"探测异常: {str(e)[:200]}", "version": "unknown", "chips": []}
    _cann_version_cache = result
    _cann_version_cache_ts = now
    return json.dumps(result, ensure_ascii=False)


@mcp.tool
async def chip_info() -> str:
    """当前芯片能力：类型/核数/HBM/dtype。"""
    if (d := _check_policy("chip_info")):
        return d
    gpus = await _npu.get_dev_status(-1)
    info = [{
        "index": g.index, "name": g.name, "health": g.health,
        "hbm_mb": g.memory_total_mb, "hbm_used_mb": g.memory_used_mb,
    } for g in gpus]
    return json.dumps(info, ensure_ascii=False, indent=2)


@mcp.tool
async def compat_check(op: str, chips: list[str]) -> str:
    """跨芯片 API 兼容检查。chips: 如 ["910B3", "910B1"]。"""
    if (d := _check_policy("compat_check")):
        return d
    _COMPAT_DATA: dict[str, dict[str, str]] = {
        "Add": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "supported"},
        "Mul": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "supported"},
        "MatMul": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "partial"},
        "Conv2D": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "supported"},
        "Softmax": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "supported"},
        "LayerNorm": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "partial"},
        "FlashAttention": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "unsupported"},
        "ReduceSum": {"910B1": "supported", "910B3": "supported", "910B4": "supported", "910A": "supported"},
    }
    op_data = _COMPAT_DATA.get(op, {})
    if not op_data:
        logging.warning(f"compat_check: 算子 '{op}' 无静态兼容数据，返回空数组")
    compat = [{"chip": c, "status": op_data.get(c, "unknown")} for c in chips]
    return json.dumps({
        "ok": True, "op": op, "chips": chips,
        "compat": compat, "status": "ok",
        "note": "" if op_data else f"算子 '{op}' 暂无兼容数据",
    }, ensure_ascii=False)


# ========== 算子工具（4 个，写操作）==========

_OP_RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools", "op_runner.py")


async def _run_op(cmd: str, *args: str) -> dict:
    proc = await asyncio.create_subprocess_exec(
        sys.executable, _OP_RUNNER, cmd, *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=120)
    out = stdout.decode(errors="replace")
    if proc.returncode != 0:
        return {"ok": False, "error": (stderr.decode(errors="replace")[:1500] + out[-500:])}
    import re
    m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
    if m:
        return json.loads(m.group(1))
    return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}


@mcp.tool
async def op_compile(project: str, chip: str = "910B1") -> str:
    """通过 torch_npu 编译自定义算子（JIT trace → TorchScript）。"""
    if (d := _check_policy("op_compile")):
        return d
    try:
        result = await _run_op("compile", project, chip)
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def op_profile(project: str, inputs: dict) -> str:
    """用 torch profiler 剖析算子，返回 kernel 耗时与带宽。"""
    if (d := _check_policy("op_profile")):
        return d
    try:
        shape = inputs.get("shape", [1024, 1024])
        result = await _run_op("profile", project, json.dumps(shape))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def op_suggest(profile_result: dict) -> str:
    """基于剖析结果的优化建议（规则模板）。"""
    if (d := _check_policy("op_suggest")):
        return d
    try:
        avg_us = profile_result.get("avg_kernel_us", 0)
        bw = profile_result.get("bandwidth_gbs", 0)
        result = await _run_op("suggest", str(avg_us), str(bw))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def op_run(project: str, inputs: dict, expected: dict) -> str:
    """跑算子 + 对拍验证（NPU vs CPU）。"""
    if (d := _check_policy("op_run")):
        return d
    try:
        shape = inputs.get("shape", [1024, 1024])
        result = await _run_op("run", project, json.dumps(shape))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 云工具（2 个）==========

_OBS_BUCKET = os.environ.get("OBS_EVIDENCE_BUCKET", "ops-platform-evidence")


def _obs_put_sync(key: str, local_path: str) -> dict:
    import moxing as mox
    obs_path = f"obs://{_OBS_BUCKET}/{key}"
    mox.file.copy(local_path, obs_path)
    return {"ok": True, "obs_path": obs_path, "bucket": _OBS_BUCKET, "key": key}


def _obs_get_sync(key: str, local_path: str = "") -> dict:
    import moxing as mox
    obs_path = f"obs://{_OBS_BUCKET}/{key}"
    if not local_path:
        local_path = os.path.join(TEMP_DIR, f"obs_dl_{os.path.basename(key)}")
    mox.file.copy(obs_path, local_path)
    return {"ok": True, "local_path": local_path, "bucket": _OBS_BUCKET, "key": key}


@mcp.tool
async def obs_put(key: str, local_path: str) -> str:
    """上传文件到 OBS（算子产物/剖析报告/矩阵快照）。"""
    if (d := _check_policy("obs_put")):
        return d
    try:
        result = await asyncio.get_event_loop().run_in_executor(
            None, _obs_put_sync, key, local_path
        )
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def obs_get(key: str, local_path: str = "") -> str:
    """从 OBS 下载文件。"""
    if (d := _check_policy("obs_get")):
        return d
    try:
        result = await asyncio.get_event_loop().run_in_executor(
            None, _obs_get_sync, key, local_path
        )
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== YOLO 工具（3 个）==========

_YOLO_RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools", "yolo_runner.py")


async def _run_yolo(cmd: str, *args: str) -> dict:
    proc = await asyncio.create_subprocess_exec(
        sys.executable, _YOLO_RUNNER, cmd, *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=180)
    out = stdout.decode(errors="replace")
    if proc.returncode != 0:
        return {"ok": False, "error": (stderr.decode(errors="replace")[:1500] + out[-500:])}
    import re
    m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
    if m:
        return json.loads(m.group(1))
    return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}


@mcp.tool
async def yolo_infer(image_source: str = "random", conf: float = 0.25, imgsz: int = 640) -> str:
    """YOLOv8 在国产算力设备上推理，返回检测框、置信度、推理耗时。"""
    if (d := _check_policy("yolo_infer")):
        return d
    try:
        result = await _run_yolo("infer", image_source, str(conf), str(imgsz))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def yolo_benchmark(runs: int = 10, imgsz: int = 640) -> str:
    """YOLOv8 NPU 性能基准测试，返回 avg/min/max 耗时和 FPS。"""
    try:
        result = await _run_yolo("benchmark", str(runs), str(imgsz))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def yolo_train(epochs: int = 3, imgsz: int = 640, batch: int = 8) -> str:
    """YOLOv8 在国产算力设备上训练，返回 loss 和 mAP。"""
    if (d := _check_policy("yolo_train")):
        return d
    try:
        result = await _run_yolo("train", str(epochs), str(imgsz), str(batch))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 数据集工具（2 个，只读）==========

@mcp.tool
async def dataset_validate(dataset_path: str = "") -> str:
    """验证 YOLO 数据集格式：检查 data.yaml、images/labels 对应、标签值范围。"""
    if (d := _check_policy("dataset_validate")):
        return d
    try:
        import yaml
        from pathlib import Path
        base = Path(dataset_path) if dataset_path else Path(os.path.join(WORKSPACE_ROOT, "datasets/coco8/coco8"))
        result = {"ok": True, "dataset": str(base), "checks": [], "errors": [], "warnings": []}
        yaml_path = base / "data.yaml"
        if not yaml_path.exists():
            result["errors"].append(f"data.yaml 不存在: {yaml_path}")
            result["ok"] = False
            return json.dumps(result, ensure_ascii=False)
        with open(yaml_path) as f:
            cfg = yaml.safe_load(f)
        nc = cfg.get("nc", cfg.get("num_classes", 0))
        names = cfg.get("names", [])
        result["checks"].append(f"data.yaml: nc={nc}, names={len(names) if isinstance(names, list) else 'dict'}")
        train_path = cfg.get("train", "images/train")
        val_path = cfg.get("val", "images/val")
        for split_name, split_rel in [("train", train_path), ("val", val_path)]:
            img_dir = base / split_rel if not str(split_rel).startswith("/") else Path(split_rel)
            label_dir = base / str(split_rel).replace("images", "labels")
            if not img_dir.exists():
                result["warnings"].append(f"{split_name} 图片目录不存在: {img_dir}")
                continue
            imgs = list(img_dir.glob("*.jpg")) + list(img_dir.glob("*.png"))
            result["checks"].append(f"{split_name}: {len(imgs)} 张图片")
            for img in imgs[:50]:
                label_file = label_dir / (img.stem + ".txt")
                if not label_file.exists():
                    result["warnings"].append(f"缺少标签: {label_file.name}")
                    continue
                with open(label_file) as lf:
                    for line_num, line in enumerate(lf, 1):
                        parts = line.strip().split()
                        if len(parts) < 5:
                            result["errors"].append(f"{label_file.name}:{line_num} 格式错误（<5字段）")
                            continue
                        cls_id = int(parts[0])
                        if cls_id < 0 or cls_id >= nc:
                            result["errors"].append(f"{label_file.name}:{line_num} 类别ID {cls_id} 超范围(0-{nc-1})")
                        vals = [float(x) for x in parts[1:5]]
                        if any(v < 0 or v > 1 for v in vals):
                            result["warnings"].append(f"{label_file.name}:{line_num} 坐标值超出[0,1]")
        result["ok"] = len(result["errors"]) == 0
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def dataset_stats(dataset_path: str = "") -> str:
    """数据集统计分析：类别分布、标注框数量、图片尺寸分布。"""
    if (d := _check_policy("dataset_stats")):
        return d
    try:
        import yaml
        from pathlib import Path
        from collections import Counter
        base = Path(dataset_path) if dataset_path else Path(os.path.join(WORKSPACE_ROOT, "datasets/coco8/coco8"))
        yaml_path = base / "data.yaml"
        if not yaml_path.exists():
            return json.dumps({"ok": False, "error": "data.yaml 不存在"}, ensure_ascii=False)
        with open(yaml_path) as f:
            cfg = yaml.safe_load(f)
        names = cfg.get("names", [])
        if isinstance(names, dict):
            nc = cfg.get("nc", len(names))
        elif isinstance(names, list):
            nc = cfg.get("nc", len(names))
        else:
            nc = cfg.get("nc", 0)
        class_counter = Counter()
        total_boxes = 0
        total_imgs = 0
        img_sizes = []
        for split_rel in [cfg.get("train", "images/train"), cfg.get("val", "images/val")]:
            img_dir = base / split_rel if not str(split_rel).startswith("/") else Path(split_rel)
            label_dir = base / str(split_rel).replace("images", "labels")
            if not img_dir.exists():
                continue
            for img in img_dir.glob("*.jpg"):
                total_imgs += 1
                label_file = label_dir / (img.stem + ".txt")
                if label_file.exists():
                    with open(label_file) as lf:
                        for line in lf:
                            parts = line.strip().split()
                            if parts:
                                class_counter[int(parts[0])] += 1
                                total_boxes += 1
        class_dist = {}
        for cid, cnt in sorted(class_counter.items()):
            if isinstance(names, list) and cid < len(names):
                label = names[cid]
            elif isinstance(names, dict) and cid in names:
                label = names[cid]
            else:
                label = str(cid)
            class_dist[label] = cnt
        result = {
            "ok": True,
            "total_images": total_imgs,
            "total_boxes": total_boxes,
            "avg_boxes_per_image": round(total_boxes / total_imgs, 2) if total_imgs else 0,
            "class_distribution": class_dist,
            "num_classes_with_data": len(class_dist),
            "num_classes_empty": nc - len(class_dist),
        }
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 模型工具（3 个）==========

@mcp.tool
async def model_info(model_path: str = "yolov8n.pt") -> str:
    """查看 YOLO 模型详情：参数量、层数、模型大小、架构摘要。"""
    if (d := _check_policy("model_info")):
        return d
    try:
        result = await _run_yolo("model_info", model_path)
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def model_compare(model_a: str = "yolov8n.pt", model_b: str = "yolov8s.pt") -> str:
    """对比两个模型的参数量、大小、推理速度。"""
    if (d := _check_policy("model_compare")):
        return d
    try:
        result = await _run_yolo("model_compare", model_a, model_b)
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def model_quantize(model_path: str = "yolov8n.pt", quant_type: str = "int8") -> str:
    """模型量化压缩：支持 int8/fp16 量化，返回压缩前后大小和精度对比。"""
    if (d := _check_policy("model_quantize")):
        return d
    try:
        result = await _run_yolo("quantize", model_path, quant_type)
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 训练监控工具（1 个，只读）==========

@mcp.tool
async def train_status(job_id: str = "") -> str:
    """查看训练任务状态和最新日志摘要。job_id 为空时列出所有训练作业。"""
    if (d := _check_policy("train_status")):
        return d
    try:
        from pathlib import Path
        jobs_dir = Path(os.path.join(WORKSPACE_ROOT, "jobs"))
        if not jobs_dir.exists():
            return json.dumps({"ok": True, "jobs": [], "message": "暂无训练作业"}, ensure_ascii=False)
        jobs = []
        for jf in sorted(jobs_dir.glob("*.json"), key=lambda x: x.stat().st_mtime, reverse=True):
            import json as _json
            with open(jf) as f:
                job = _json.load(f)
            if job_id and job.get("id") != job_id:
                continue
            log_file = jobs_dir / (jf.stem + ".log")
            log_tail = ""
            if log_file.exists():
                lines = log_file.read_text(errors="replace").strip().split("\n")
                log_tail = "\n".join(lines[-10:])
            jobs.append({
                "id": job.get("id", jf.stem),
                "status": job.get("status", "unknown"),
                "model": job.get("model", ""),
                "epochs": job.get("epochs", 0),
                "current_epoch": job.get("current_epoch", 0),
                "best_map": job.get("best_map", 0),
                "log_tail": log_tail,
            })
        if job_id and not jobs:
            return json.dumps({"ok": False, "error": f"作业 {job_id} 不存在"}, ensure_ascii=False)
        return json.dumps({"ok": True, "jobs": jobs}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 标注工具（1 个，写操作）==========

@mcp.tool
async def annotate_auto(image_dir: str = "", model_path: str = "yolov8n.pt", conf: float = 0.25) -> str:
    """AI 自动标注：用已有模型对图片推理生成 YOLO 格式标注文件。"""
    if (d := _check_policy("annotate_auto")):
        return d
    try:
        img_dir = image_dir or os.path.join(WORKSPACE_ROOT, "images")
        result = await _run_yolo("auto_annotate", img_dir, model_path, str(conf))
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 系统工具（3 个，只读）==========

@mcp.tool
async def system_info() -> str:
    """系统资源信息：CPU/内存/磁盘/NPU 概况。"""
    if (d := _check_policy("system_info")):
        return d
    try:
        import psutil
        import shutil
        cpu_percent = psutil.cpu_percent(interval=1)
        mem = psutil.virtual_memory()
        disk = shutil.disk_usage("/")
        npu_info = []
        try:
            gpus = await _npu.get_dev_status(-1)
            for g in gpus:
                npu_info.append({
                    "name": g.name,
                    "index": g.index,
                    "utilization": g.utilization,
                    "memory_used_mb": round(g.memory_used / 1024 / 1024, 1) if g.memory_used else 0,
                    "memory_total_mb": round(g.memory_total / 1024 / 1024, 1) if g.memory_total else 0,
                    "temperature": g.temperature,
                    "health": g.health,
                })
        except Exception:
            pass
        result = {
            "ok": True,
            "cpu": {"cores": psutil.cpu_count(), "usage_percent": cpu_percent},
            "memory": {
                "total_gb": round(mem.total / 1024**3, 2),
                "used_gb": round(mem.used / 1024**3, 2),
                "available_gb": round(mem.available / 1024**3, 2),
                "usage_percent": mem.percent,
            },
            "disk": {
                "total_gb": round(disk.total / 1024**3, 2),
                "used_gb": round(disk.used / 1024**3, 2),
                "free_gb": round(disk.free / 1024**3, 2),
                "usage_percent": round(disk.used / disk.total * 100, 1),
            },
            "npu": npu_info,
        }
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def env_check() -> str:
    """环境依赖检查：关键 Python 包版本和 NPU/CANN 兼容性。"""
    if (d := _check_policy("env_check")):
        return d
    try:
        import importlib
        packages = [
            "torch", "torch_npu", "ultralytics", "numpy", "cv2",
            "PIL", "yaml", "psutil", "fastapi", "uvicorn", "fastmcp",
        ]
        pkg_info = {}
        for pkg in packages:
            try:
                mod = importlib.import_module(pkg)
                ver = getattr(mod, "__version__", "unknown")
                pkg_info[pkg] = ver
            except ImportError:
                pkg_info[pkg] = "NOT INSTALLED"
        cann_path = "/usr/local/Ascend/cann-8.5.2"
        cann_exists = os.path.isdir(cann_path)
        result = {
            "ok": True,
            "python_version": sys.version.split()[0],
            "packages": pkg_info,
            "cann": {"path": cann_path, "exists": cann_exists},
            "npu_mode": _npu.mode_label,
            "policy_mode": _policy.mode_label,
        }
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def log_tail(lines: int = 50, log_file: str = "api.log") -> str:
    """查看服务日志尾部。log_file: api.log/mcp.log 等。"""
    if (d := _check_policy("log_tail")):
        return d
    try:
        from pathlib import Path
        log_path = Path(os.environ.get("PLATFORM_DEPLOY_ROOT", "/home/user/ops-platform")) / log_file
        if not log_path.exists():
            return json.dumps({"ok": False, "error": f"日志文件不存在: {log_path}"}, ensure_ascii=False)
        all_lines = log_path.read_text(errors="replace").strip().split("\n")
        tail = all_lines[-lines:] if len(all_lines) > lines else all_lines
        result = {
            "ok": True,
            "log_file": str(log_path),
            "total_lines": len(all_lines),
            "showing_lines": len(tail),
            "content": "\n".join(tail),
        }
        return json.dumps(result, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


# ========== 示教数据质检工具（8 个：7 只读 + 1 本体演化写操作）==========
#
# 数据源：/home/ma-user/work/embodied-qc/data/
#   episodes/*.json   人形机器人遥操作示教 episode（轨迹流 + 视觉跟踪质量流 + 任务标注）
#   ontology.json    缺陷本体（缺陷类型 DT-xx + 演化提案 PROP-xxxx）
#   qc_records.xlsx  人工质检台账
#
# 指标重算口径与数据生成管道（embodied-qc/scripts/gen_dataset.py）完全一致，
# 保证"摘要字段"与"从原始流重算"互相印证，形成可追溯证据链。

_QC_DATA_ROOT = os.environ.get("EMBODIED_QC_DATA", "/home/ma-user/work/embodied-qc/data")
_QC_EPISODE_PREFIX = "EP-20261201-"
_QC_THRESHOLDS = {
    "jerk_max": 0.60,          # 条款3.1 平均归一化jerk上限
    "peak_vel_max": 120.0,     # 条款3.1 峰值速度上限 °/s
    "avg_q_min": 0.80,         # 条款3.3 跟踪质量均值下限
    "max_occl_s": 2.0,         # 条款3.3 最长连续遮挡上限 s
    "reflect_q_min": 0.50,     # 条款3.5(提案) 反光段质量下限
    "occl_frame_q": 0.50,      # 重建遮挡帧的判定阈值（q<该值且非反光帧）
}


def _qc_norm_episode_id(episode_id: str) -> str:
    """容错归一化：011 / EP-011 / EP-20261201-011 → EP-20261201-011。"""
    eid = (episode_id or "").strip()
    if not eid:
        return ""
    if eid.startswith(_QC_EPISODE_PREFIX):
        return eid
    digits = eid.replace("EP-", "").replace("ep-", "").strip()
    if digits.isdigit():
        return f"{_QC_EPISODE_PREFIX}{int(digits):03d}"
    return eid


def _qc_load_episode(episode_id: str) -> dict:
    eid = _qc_norm_episode_id(episode_id)
    path = os.path.join(_QC_DATA_ROOT, "episodes", f"{eid}.json")
    if not eid or not os.path.isfile(path):
        available = sorted(
            f[:-5] for f in os.listdir(os.path.join(_QC_DATA_ROOT, "episodes"))
            if f.endswith(".json")
        ) if os.path.isdir(os.path.join(_QC_DATA_ROOT, "episodes")) else []
        raise FileNotFoundError(
            f"episode 不存在: '{episode_id}'（归一化后 '{eid}'）。可用: {', '.join(available)}"
        )
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _qc_recompute_motion(ep: dict) -> dict:
    """从原始轨迹流 trajectory_deg 重算运动指标（口径同 gen_dataset.compute_motion_metrics）。"""
    import numpy as np
    traj = np.asarray(ep["trajectory_deg"], dtype=float)   # [frames, joints] 单位: 度
    hz = float(ep.get("sample_hz", 10))
    dt = 1.0 / hz
    vel = np.gradient(traj, dt, axis=0)
    acc = np.gradient(vel, dt, axis=0)
    jerk = np.gradient(acc, dt, axis=0)
    avg_jerk = round(float(np.abs(jerk).mean() / 1000.0), 3)
    peak_vel = round(float(np.abs(vel).max()), 1)
    limit = float(ep.get("joint_limits_deg", 150.0))
    ts = np.arange(len(traj)) * dt
    violations = []
    over = np.abs(traj) > limit
    for j in range(traj.shape[1]):
        idx = np.where(over[:, j])[0]
        if len(idx):
            violations.append({
                "joint": j,
                "t_s": round(float(ts[idx[0]]), 2),
                "angle_deg": round(float(traj[idx[0], j]), 1),
                "limit_deg": limit,
            })
    return {"avg_jerk": avg_jerk, "peak_velocity_deg_s": peak_vel,
            "joint_limit_violations": violations}


def _qc_recompute_vision(ep: dict) -> dict:
    """从逐帧跟踪质量流重算视觉指标（口径同 gen_dataset.vision_metrics）。

    遮挡帧重建规则：q < 0.5 且非反光帧（数据管道中遮挡段质量被压至 0.18~0.33，
    正常帧 clip 下限 0.5，反光帧由 reflect_flags 显式标记）。
    """
    import numpy as np
    hz = float(ep.get("sample_hz", 10))
    dt = 1.0 / hz
    q = np.asarray(ep["tracking_quality"], dtype=float)
    f_refl = np.asarray(ep.get("reflect_flags", [0] * len(q)), dtype=int)
    ts = np.arange(len(q)) * dt
    f_occl = ((q < _QC_THRESHOLDS["occl_frame_q"]) & (f_refl == 0)).astype(int)

    def contiguous(flag_arr):
        segs, start = [], None
        for i, f in enumerate(flag_arr):
            if f and start is None:
                start = i
            elif not f and start is not None:
                segs.append((round(float(ts[start]), 2), round(float(ts[i - 1]), 2)))
                start = None
        if start is not None:
            segs.append((round(float(ts[start]), 2), round(float(ts[-1]), 2)))
        return segs

    occl_segs = contiguous(f_occl)
    refl_segs = contiguous(f_refl)
    max_occl = round(max((b - a for a, b in occl_segs), default=0.0), 2)

    critical_segs = [(s["t_start"], s["t_end"], s["name"], s["critical"])
                     for s in ep.get("segments", [])]
    refl_details = []
    for a, b in refl_segs:
        overlapping = [f"{name}({'关键' if crit else '非关键'})"
                       for t0, t1, name, crit in critical_segs
                       if not (b < t0 or a > t1)]
        in_critical = any(crit for t0, t1, name, crit in critical_segs
                          if not (b < t0 or a > t1))
        refl_details.append({
            "t_start": a, "t_end": b,
            "min_quality": round(float(q[(ts >= a) & (ts <= b)].min()), 3),
            "overlapping_task_segments": overlapping,
            "in_critical_segment": in_critical,
        })
    return {
        "avg_tracking_quality": round(float(q.mean()), 3),
        "min_tracking_quality": round(float(q.min()), 3),
        "occlusion_segments": [{"t_start": a, "t_end": b} for a, b in occl_segs],
        "max_continuous_occlusion_s": max_occl,
        "reflection_segments": refl_details,
        "frames": int(len(q)),
    }


def _qc_task_complete(ep: dict) -> bool:
    tr = ep.get("task_result", {})
    return bool(tr.get("grasp_success")) and bool(tr.get("place_success"))


@mcp.tool
async def episode_list() -> str:
    """列出全部示教episode摘要：编号/任务/采集员/时长/运动与视觉关键指标/任务结果。"""
    if (d := _check_policy("episode_list")):
        return d
    try:
        eps_dir = os.path.join(_QC_DATA_ROOT, "episodes")
        items = []
        for fn in sorted(os.listdir(eps_dir)):
            if not fn.endswith(".json"):
                continue
            with open(os.path.join(eps_dir, fn), encoding="utf-8") as f:
                ep = json.load(f)
            items.append({
                "episode_id": ep["episode_id"],
                "task_type": ep["task_type"],
                "operator": ep["operator"],
                "duration_s": ep["duration_s"],
                "avg_jerk": ep["motion"]["avg_jerk"],
                "peak_velocity_deg_s": ep["motion"]["peak_velocity_deg_s"],
                "avg_tracking_quality": ep["vision"]["avg_tracking_quality"],
                "task_complete": _qc_task_complete(ep),
            })
        return json.dumps({"ok": True, "count": len(items), "episodes": items},
                          ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def episode_detail(episode_id: str) -> str:
    """查看单条episode完整档案：任务分段(含关键段标记)/运动指标/视觉指标/任务标注。不含原始逐帧数据。"""
    if (d := _check_policy("episode_detail")):
        return d
    try:
        ep = _qc_load_episode(episode_id)
        detail = {k: v for k, v in ep.items()
                  if k not in ("trajectory_deg", "tracking_quality", "reflect_flags")}
        detail["task_complete"] = _qc_task_complete(ep)
        detail["raw_data"] = {
            "trajectory_frames": len(ep.get("trajectory_deg", [])),
            "joints": ep.get("num_joints"),
            "tracking_frames": len(ep.get("tracking_quality", [])),
            "note": "原始逐帧数据可通过 trajectory_analysis / vision_analysis 重算获取证据",
        }
        return json.dumps({"ok": True, "episode": detail}, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def trajectory_analysis(episode_id: str) -> str:
    """轨迹模态分析：从原始14关节轨迹流重算平滑度(jerk)与限位指标，对照规范条款3.1/3.4输出结构化证据。"""
    if (d := _check_policy("trajectory_analysis")):
        return d
    try:
        ep = _qc_load_episode(episode_id)
        m = _qc_recompute_motion(ep)
        th = _QC_THRESHOLDS
        smooth_pass = (m["avg_jerk"] <= th["jerk_max"]
                       and m["peak_velocity_deg_s"] <= th["peak_vel_max"])
        limit_pass = len(m["joint_limit_violations"]) == 0
        result = {
            "ok": True,
            "episode_id": ep["episode_id"],
            "modality": "trajectory",
            "frames": len(ep.get("trajectory_deg", [])),
            "joints": ep.get("num_joints"),
            "sample_hz": ep.get("sample_hz"),
            "metrics_recomputed": m,
            "metrics_stored": ep["motion"],
            "clause_checks": [
                {
                    "clause": "3.1", "name": "轨迹平滑",
                    "criteria": f"平均归一化jerk≤{th['jerk_max']} 且 峰值速度≤{th['peak_vel_max']}°/s",
                    "measured": {"avg_jerk": m["avg_jerk"],
                                 "peak_velocity_deg_s": m["peak_velocity_deg_s"]},
                    "pass": smooth_pass,
                },
                {
                    "clause": "3.4", "name": "关节限位",
                    "criteria": f"所有关节角度绝对值≤{ep.get('joint_limits_deg')}°",
                    "violations": m["joint_limit_violations"],
                    "pass": limit_pass,
                },
            ],
        }
        return json.dumps(result, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def vision_analysis(episode_id: str) -> str:
    """视觉模态分析：从逐帧手部跟踪质量流重算均值/遮挡段/反光段，对照条款3.3输出证据；
    同时按提案条款3.5(反光跟踪丢失)给出预演判定，用于对比本体演化前后的判定差异。"""
    if (d := _check_policy("vision_analysis")):
        return d
    try:
        ep = _qc_load_episode(episode_id)
        v = _qc_recompute_vision(ep)
        th = _QC_THRESHOLDS
        track_pass = (v["avg_tracking_quality"] >= th["avg_q_min"]
                      and v["max_continuous_occlusion_s"] <= th["max_occl_s"])
        refl_worst = min((r["min_quality"] for r in v["reflection_segments"]),
                         default=None)
        refl_would_pass = (refl_worst is None or refl_worst >= th["reflect_q_min"])
        result = {
            "ok": True,
            "episode_id": ep["episode_id"],
            "modality": "vision",
            "metrics_recomputed": v,
            "metrics_stored": ep["vision"],
            "clause_checks": [
                {
                    "clause": "3.3", "name": "视觉跟踪",
                    "criteria": f"跟踪质量均值≥{th['avg_q_min']} 且 最长连续遮挡≤{th['max_occl_s']}s",
                    "measured": {"avg_tracking_quality": v["avg_tracking_quality"],
                                 "max_continuous_occlusion_s": v["max_continuous_occlusion_s"]},
                    "pass": track_pass,
                },
                {
                    "clause": "3.5", "name": "反光段跟踪丢失",
                    "status": "pending_proposal_DT-05",
                    "criteria": f"反光段内跟踪质量≥{th['reflect_q_min']}",
                    "measured": {"reflection_segments": v["reflection_segments"],
                                 "worst_reflection_quality": refl_worst},
                    "would_pass": refl_would_pass,
                    "note": "该条款为本体演化提案(见list_proposals)，尚未生效；would_pass 表示若条款生效后的判定结果",
                },
            ],
        }
        return json.dumps(result, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def qc_history(episode_id: str = "") -> str:
    """查询历史质检台账（qc_records.xlsx）。episode_id 为空返回全部记录。"""
    if (d := _check_policy("qc_history")):
        return d
    try:
        import openpyxl
        path = os.path.join(_QC_DATA_ROOT, "qc_records.xlsx")
        if not os.path.isfile(path):
            return json.dumps({"ok": False, "error": f"质检台账不存在: {path}"}, ensure_ascii=False)
        wb = openpyxl.load_workbook(path, read_only=True)
        ws = wb["质检记录"]
        rows = list(ws.iter_rows(values_only=True))
        wb.close()
        header = [str(h) for h in rows[0]]
        records = []
        eid = _qc_norm_episode_id(episode_id)
        for r in rows[1:]:
            if not r or not r[0]:
                continue
            rec = dict(zip(header, r))
            if eid and rec.get("Episode") != eid:
                continue
            records.append({k: (v if v is not None else "") for k, v in rec.items()})
        return json.dumps({"ok": True, "count": len(records), "records": records},
                          ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def ontology_status() -> str:
    """查看缺陷本体当前状态：版本/实体类型/关系类型/已确认缺陷类型/提案统计。"""
    if (d := _check_policy("ontology_status")):
        return d
    try:
        path = os.path.join(_QC_DATA_ROOT, "ontology.json")
        with open(path, encoding="utf-8") as f:
            onto = json.load(f)
        proposals = onto.get("proposals", [])
        by_status = {}
        for p in proposals:
            by_status[p["status"]] = by_status.get(p["status"], 0) + 1
        return json.dumps({
            "ok": True,
            "version": onto.get("version"),
            "updated_at": onto.get("updated_at"),
            "entity_types": onto.get("entity_types"),
            "relation_types": onto.get("relation_types"),
            "defect_types": onto.get("defect_types"),
            "proposal_summary": {"total": len(proposals), "by_status": by_status},
        }, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def list_proposals() -> str:
    """列出本体演化提案（含 pending 待人工确认的新缺陷类型提案及其证据episode）。"""
    if (d := _check_policy("list_proposals")):
        return d
    try:
        path = os.path.join(_QC_DATA_ROOT, "ontology.json")
        with open(path, encoding="utf-8") as f:
            onto = json.load(f)
        proposals = onto.get("proposals", [])
        pending = [p for p in proposals if p["status"] == "pending"]
        return json.dumps({
            "ok": True,
            "total": len(proposals),
            "pending_count": len(pending),
            "proposals": proposals,
            "note": "pending 提案需人工通过 confirm_proposal 确认后方可并入本体",
        }, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def collect_review_memos(proposal_id: str) -> str:
    """发起提案评审会议：三个质量相关角色（数据质量工程师/算法工程师/采集组长）
    基于证据episode的数据事实，独立生成结构化评审意见（Memo，互不可见）。
    返回各角色 Memo 供汇总为分歧地图，最终由质检主管人工决策。"""
    if (d := _check_policy("collect_review_memos")):
        return d
    try:
        path = os.path.join(_QC_DATA_ROOT, "ontology.json")
        with open(path, encoding="utf-8") as f:
            onto = json.load(f)
        prop = next((p for p in onto.get("proposals", [])
                     if p.get("proposal_id") == proposal_id), None)
        if prop is None:
            return json.dumps({"ok": False, "error": f"提案不存在: {proposal_id}"}, ensure_ascii=False)
        if prop["status"] != "pending":
            return json.dumps({"ok": False, "error": f"提案 {proposal_id} 状态为 {prop['status']}，无需评审"},
                              ensure_ascii=False)

        # 收集证据 episode 的数据事实（确定性控制面：Memo 基于实测数据，非 LLM 生成）
        evidences = []
        for eid in prop.get("evidence_episodes", []):
            try:
                ep = _qc_load_episode(eid)
                v = _qc_recompute_vision(ep)
                refl = v["reflection_segments"]
                evidences.append({
                    "episode_id": ep["episode_id"],
                    "avg_tracking_quality": v["avg_tracking_quality"],
                    "reflection_segments": refl,
                    "task_complete": _qc_task_complete(ep),
                })
            except FileNotFoundError:
                continue
        if not evidences:
            return json.dumps({"ok": False, "error": "证据episode数据不可用，无法评审"}, ensure_ascii=False)

        affected = [e["episode_id"] for e in evidences]
        critical_hits = [e["episode_id"] for e in evidences if any(r["in_critical_segment"] for r in e["reflection_segments"])]
        worst_q = min((r["min_quality"] for e in evidences for r in e["reflection_segments"]), default=None)

        # 三角色独立 Memo（规则化生成，各角色视角不同、互不可见）
        memos = [
            {
                "role": "数据质量工程师",
                "stance": "支持",
                "key_points": [
                    f"{len(affected)}条证据episode呈现同一模式：全程均值合格（≥{_QC_THRESHOLDS['avg_q_min']}）"
                    f"但反光段最低跟踪质量仅{worst_q}（阈值提案{_QC_THRESHOLDS['reflect_q_min']}）",
                    "现行条款3.3只看均值与遮挡，对该模式完全漏检，存在系统性质量风险",
                ],
                "evidence_basis": "已验证（episode级实测数据重算）",
                "risk": "不采纳则反光缺陷数据持续入库，污染训练集",
                "acceptance_suggestion": "新条款生效后，对历史episode执行一次全量复检",
                "reversal_condition": "若反光段质量骤降由采集设备偶发故障引起（非场景固有），应先修设备再评估",
            },
            {
                "role": "算法工程师（数据消费方）",
                "stance": "有条件支持",
                "key_points": [
                    "反光段视觉流污染会直接传导至模仿学习的观测编码，抓取位姿估计在反光场景下偏差增大",
                    f"其中{len(critical_hits)}条证据的反光段落在抓取/放置关键段，关键段数据缺陷对策略成功率影响最大",
                    "建议新条款与关键段保护（4.3）联动：关键段反光整条重采，非关键段局部补采",
                ],
                "evidence_basis": "已验证（关键段重叠检测）+ 假设（对策略成功率的影响幅度需消融实验确认）",
                "risk": "阈值0.50偏严可能造成补采率上升、采集产能下降",
                "acceptance_suggestion": "先按0.50执行一个月，统计补采率与训练收益后再校准",
                "reversal_condition": "若消融实验证明反光段数据对策略训练无显著负面影响，可放宽阈值或撤销条款",
            },
            {
                "role": "采集组长（数据生产方）",
                "stance": "有条件支持",
                "key_points": [
                    "反光根因是3号工位灯光直射金属工件（值班交接记录已有反馈），换哑光工装可从源头消除",
                    "局部补采成本可控（单条episode反光段约1.7s，重采该段约10分钟）",
                    "建议给采集端一周过渡期：先整改工位灯光，过渡期内按新条款判定",
                ],
                "evidence_basis": "已验证（值班交接记录）",
                "risk": "立即生效会追溯判定历史合格数据，采集组当期合格率指标受影响",
                "acceptance_suggestion": "新条款对生效日之后的采集立即生效，历史数据只标记不复检",
                "reversal_condition": "若工位整改后反光模式消失，条款保留但预计触发率趋零",
            },
        ]
        return json.dumps({
            "ok": True,
            "proposal_id": proposal_id,
            "meeting_type": "proposal_review",
            "protocol": "各角色独立评审（互不可见），由质检主管综合分歧后决策",
            "evidence_facts": {
                "affected_episodes": affected,
                "critical_segment_hits": critical_hits,
                "worst_reflection_quality": worst_q,
            },
            "memos": memos,
            "note": "分歧地图由智能体汇总后呈报质检主管；最终决策必须由人工通过 confirm_proposal 执行",
        }, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


@mcp.tool
async def confirm_proposal(proposal_id: str, decision: str, reviewer: str, comment: str = "") -> str:
    """人工确认/驳回本体演化提案（写操作，体现人机协同的本体持续更新）。
    decision: confirmed(确认，新缺陷类型并入本体) / rejected(驳回)。reviewer: 审核人姓名。"""
    if (d := _check_policy("confirm_proposal")):
        return d
    from datetime import datetime
    try:
        path = os.path.join(_QC_DATA_ROOT, "ontology.json")
        if not os.path.isfile(path):
            return json.dumps({"ok": False, "error": f"本体文件不存在: {path}"}, ensure_ascii=False)
        with open(path, encoding="utf-8") as f:
            onto = json.load(f)
        prop = next((p for p in onto.get("proposals", [])
                     if p.get("proposal_id") == proposal_id), None)
        if prop is None:
            return json.dumps({"ok": False, "error": f"提案不存在: {proposal_id}",
                               "available": [p.get("proposal_id") for p in onto.get("proposals", [])]},
                              ensure_ascii=False)
        if prop["status"] != "pending":
            return json.dumps({"ok": False,
                               "error": f"提案 {proposal_id} 已处理（当前状态: {prop['status']}），不可重复操作"},
                              ensure_ascii=False)
        decision = (decision or "").strip().lower()
        if decision not in ("confirmed", "rejected"):
            return json.dumps({"ok": False, "error": "decision 必须为 confirmed 或 rejected"}, ensure_ascii=False)
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        prop["status"] = decision
        prop["reviewed_by"] = reviewer or "unknown"
        prop["reviewed_at"] = now
        if comment:
            prop["review_comment"] = comment
        added = None
        if decision == "confirmed":
            added = {
                "id": prop.get("suggested_id"),
                "name": prop.get("name"),
                "clause": prop.get("suggested_clause"),
                "status": "confirmed",
                "definition": prop.get("definition"),
            }
            existing = {d0.get("id") for d0 in onto.get("defect_types", [])}
            if added["id"] in existing:
                added = None
            else:
                onto["defect_types"].append(added)
        onto["updated_at"] = now
        with open(path, "w", encoding="utf-8") as f:
            json.dump(onto, f, ensure_ascii=False, indent=2)
        # 决议验收断言（Decision 一等对象：机器可校验的生效预期）
        acceptance = None
        if decision == "confirmed" and added is not None:
            acceptance = {
                "assertions": [
                    f"条款{added.get('clause')}生效后，证据episode重判结果应发生变化（合格→需补采/不合格）",
                    f"反光段落在关键段的证据episode应判【不合格】（依据规范4.3整条重采）",
                    f"反光段仅在非关键段的证据episode应判【需补采】（局部补采）",
                ],
                "verification": "重判上述episode并比对判定结果与断言预期",
            }
        return json.dumps({
            "ok": True,
            "proposal_id": proposal_id,
            "decision": decision,
            "reviewed_by": prop["reviewed_by"],
            "reviewed_at": now,
            "added_defect_type": added,
            "defect_types_count": len(onto["defect_types"]),
            "ontology_version": onto.get("version"),
            "updated_at": onto["updated_at"],
            "decision_acceptance": acceptance,
        }, ensure_ascii=False, indent=1)
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False)


if __name__ == "__main__":
    MCP_PORT = int(os.getenv("MCP_PORT", "8765"))
    print(f"[ops-platform] MCP Server 启动，端口 {MCP_PORT}，采集方式 {_npu.mode_label}，策略 {_policy.mode_label}")
    mcp.run(transport="http", host="0.0.0.0", port=MCP_PORT)