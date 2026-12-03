"""推理结果持久化 —— 单张/批量推理记录、缺陷等级判定、抓取位姿计算与导出数据源。

- 存储：workspace/inference.db（SQLite，首次调用自动建库建表）
- 缺陷等级：按置信度与缺陷面积占比分级（严重 / 中度 / 轻度，无目标为合格），
  贴合工业表面质检的分级口径。
- 抓取位姿：由检测框（HBB 取中心，OBB 取旋转框中心与长边角度）自动计算
  机器人抓取点位（x, y, angle_deg），供分拣/抓取场景联动使用。
"""
from __future__ import annotations

import json
import math
import os
import sqlite3
import time
from pathlib import Path

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "inference.db")

# 缺陷等级权重（用于取整图最严重等级）
_LEVEL_ORDER = {"合格": 0, "轻度": 1, "中度": 2, "严重": 3}


def _get_db() -> sqlite3.Connection:
    db = sqlite3.connect(_DB_PATH)
    db.row_factory = sqlite3.Row
    return db


def init_db() -> None:
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS inference_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts REAL,
            source TEXT,
            image_name TEXT,
            model TEXT,
            device TEXT,
            num_boxes INTEGER,
            defect_level TEXT,
            inference_ms REAL,
            conf REAL,
            imgsz INTEGER,
            boxes_json TEXT,
            grasp_json TEXT
        )
        """
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_infer_ts ON inference_records (ts DESC)")
    db.commit()
    db.close()


# ── 缺陷等级与抓取位姿 ────────────────────────────────────────

def compute_box_extras(box: dict, img_w: int, img_h: int) -> dict:
    """为单个检测框计算缺陷面积占比、缺陷等级与抓取位姿。

    分级规则（工业质检口径，规则透明可解释）：
      - 严重：置信度 ≥ 0.70 且缺陷面积占比 ≥ 10%
      - 中度：置信度 ≥ 0.45
      - 轻度：其余检出目标
    """
    conf = float(box.get("conf", 0) or 0)
    x1, y1, x2, y2 = (float(box.get(k, 0) or 0) for k in ("x1", "y1", "x2", "y2"))
    img_area = max(1.0, float(img_w or 1) * float(img_h or 1))
    area_ratio = max(0.0, (x2 - x1) * (y2 - y1)) / img_area

    if conf >= 0.70 and area_ratio >= 0.10:
        level = "严重"
    elif conf >= 0.45:
        level = "中度"
    else:
        level = "轻度"

    grasp = compute_grasp(box)
    return {"area_ratio": round(area_ratio, 4), "defect_level": level, "grasp": grasp}


def compute_grasp(box: dict) -> dict:
    """由检测框计算机器人抓取点位：中心坐标 + 旋转角（OBB 取长边方向，HBB 为 0°）。"""
    obb = box.get("obb")
    if obb and len(obb) >= 4:
        xs = [p[0] for p in obb[:4]]
        ys = [p[1] for p in obb[:4]]
        cx = sum(xs) / len(xs)
        cy = sum(ys) / len(ys)
        # 首边方向即旋转框长边方向
        angle = math.degrees(math.atan2(obb[1][1] - obb[0][1], obb[1][0] - obb[0][0]))
        w = math.hypot(obb[1][0] - obb[0][0], obb[1][1] - obb[0][1])
        h = math.hypot(obb[2][0] - obb[1][0], obb[2][1] - obb[1][1])
        return {"x": round(cx, 1), "y": round(cy, 1), "angle_deg": round(angle, 1),
                "w": round(w, 1), "h": round(h, 1), "type": "obb"}
    x1, y1, x2, y2 = (float(box.get(k, 0) or 0) for k in ("x1", "y1", "x2", "y2"))
    return {"x": round((x1 + x2) / 2, 1), "y": round((y1 + y2) / 2, 1), "angle_deg": 0.0,
            "w": round(x2 - x1, 1), "h": round(y2 - y1, 1), "type": "hbb"}


def compute_image_level(boxes: list[dict]) -> str:
    """整图缺陷等级 = 所有检出目标中最严重等级；无目标为「合格」。"""
    if not boxes:
        return "合格"
    return max((b.get("defect_level", "轻度") for b in boxes),
               key=lambda lv: _LEVEL_ORDER.get(lv, 1))


def enrich_result(result: dict, image_name: str) -> dict:
    """给推理结果补充缺陷等级/抓取位姿字段（原地修改并返回）。

    适用于单张推理与批量推理的逐图结果（字段结构一致：boxes + image_size）。
    """
    boxes = result.get("boxes") or []
    size = result.get("image_size") or [0, 0]
    for b in boxes:
        b.update(compute_box_extras(b, size[0], size[1]))
    result["defect_level"] = compute_image_level(boxes)
    result["image_name"] = image_name
    return result


# ── 记录存取 ──────────────────────────────────────────────────

def save_record(result: dict, source: str = "single", conf: float = 0.25, imgsz: int = 640) -> int | None:
    """保存一条推理记录，返回记录 id（失败返回 None，不影响主流程）。"""
    try:
        init_db()
        db = _get_db()
        cur = db.execute(
            """
            INSERT INTO inference_records
                (ts, source, image_name, model, device, num_boxes, defect_level,
                 inference_ms, conf, imgsz, boxes_json, grasp_json)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                time.time(), source, result.get("image_name", ""),
                result.get("model", ""), result.get("device", ""),
                int(result.get("num_boxes", 0) or 0), result.get("defect_level", ""),
                float(result.get("inference_ms", 0) or 0), float(conf), int(imgsz),
                json.dumps(result.get("boxes") or [], ensure_ascii=False),
                json.dumps([b.get("grasp") for b in (result.get("boxes") or []) if b.get("grasp")],
                           ensure_ascii=False),
            ),
        )
        db.commit()
        rid = cur.lastrowid
        db.close()
        return rid
    except Exception:
        return None


def list_records(limit: int = 100, source: str = "", model: str = "") -> list[dict]:
    """查询推理记录（最新在前）。"""
    init_db()
    db = _get_db()
    sql = "SELECT * FROM inference_records WHERE 1=1"
    args: list = []
    if source:
        sql += " AND source = ?"
        args.append(source)
    if model:
        sql += " AND model LIKE ?"
        args.append(f"%{model}%")
    sql += " ORDER BY ts DESC LIMIT ?"
    args.append(int(limit))
    rows = [dict(r) for r in db.execute(sql, args).fetchall()]
    db.close()
    for r in rows:
        r["time"] = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(r.get("ts", 0)))
        try:
            r["boxes"] = json.loads(r.get("boxes_json") or "[]")
        except Exception:
            r["boxes"] = []
        try:
            r["grasps"] = json.loads(r.get("grasp_json") or "[]")
        except Exception:
            r["grasps"] = []
    return rows


def collect_records(limit: int = 5000, source: str = "") -> tuple[list[str], list[list]]:
    """导出数据源：返回 (headers, rows)，供 export_report.build 生成 CSV/Excel。"""
    headers = ["id", "time", "source", "image_name", "model", "device", "num_boxes",
               "defect_level", "inference_ms", "conf", "imgsz", "boxes_summary"]
    rows = []
    for r in list_records(limit=limit, source=source):
        summary = "; ".join(
            f"{b.get('label', '')}({b.get('conf', 0)})[{b.get('defect_level', '')}]"
            for b in (r.get("boxes") or [])[:20]
        )
        rows.append([
            r.get("id", ""), r.get("time", ""), r.get("source", ""), r.get("image_name", ""),
            r.get("model", ""), r.get("device", ""), r.get("num_boxes", ""),
            r.get("defect_level", ""), r.get("inference_ms", ""), r.get("conf", ""),
            r.get("imgsz", ""), summary,
        ])
    return headers, rows
