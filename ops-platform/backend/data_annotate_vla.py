"""VLA 数据标注后端逻辑 —— 项目管理、子任务 CRUD、导出 JSON。

使用独立 SQLite 数据库 workspace/vla_annotate.db，不碰原有 annotate.db。
"""
import os
import json
import time
import sqlite3
from pathlib import Path
from typing import Any

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "vla_annotate.db")


def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS vla_projects (
            id            TEXT PRIMARY KEY,
            name          TEXT,
            data_dir      TEXT,
            data_format   TEXT,
            total_frames  INTEGER DEFAULT 0,
            fps           REAL DEFAULT 30.0,
            duration      REAL DEFAULT 0,
            time_source   TEXT DEFAULT 'frame_index',
            has_timestamp INTEGER DEFAULT 0,
            visual_sources TEXT,
            main_source   TEXT,
            status        TEXT DEFAULT 'active',
            created_at    REAL,
            updated_at    REAL
        );

        CREATE TABLE IF NOT EXISTS vla_sub_episodes (
            id            TEXT PRIMARY KEY,
            project_id    TEXT,
            sub_id        INTEGER,
            demo_id       TEXT DEFAULT '',
            start_frame   INTEGER,
            end_frame     INTEGER,
            start_time    REAL,
            end_time      REAL,
            prompt_en     TEXT,
            prompt_zh     TEXT,
            involved_hand TEXT,
            note          TEXT,
            created_at    REAL,
            updated_at    REAL
        );

        CREATE TABLE IF NOT EXISTS vla_progress (
            project_id    TEXT PRIMARY KEY,
            last_frame    INTEGER DEFAULT 0,
            saved_at      REAL
        );
    """)
    # 迁移：为旧表添加 demo_id 列
    try:
        db.execute("ALTER TABLE vla_sub_episodes ADD COLUMN demo_id TEXT DEFAULT ''")
    except Exception:
        pass
    db.commit()
    db.close()


# ============================================================
# 项目管理
# ============================================================

def list_projects() -> dict:
    db = _get_db()
    rows = db.execute("SELECT * FROM vla_projects WHERE status='active' ORDER BY created_at DESC").fetchall()
    db.close()
    projects = []
    for r in rows:
        p = dict(r)
        p["visual_sources"] = json.loads(p["visual_sources"]) if p["visual_sources"] else []
        # 列表接口去掉 file_paths / file_list，避免返回 18.7MB 数据
        for s in p["visual_sources"]:
            s.pop("file_paths", None)
            s.pop("file_list", None)
        # 统计子任务数
        db2 = _get_db()
        cnt = db2.execute("SELECT COUNT(*) as c FROM vla_sub_episodes WHERE project_id=?", (p["id"],)).fetchone()["c"]
        db2.close()
        p["sub_episode_count"] = cnt
        projects.append(p)
    return {"ok": True, "projects": projects}


def create_project(name: str, data_dir: str, data_format: str,
                   total_frames: int, fps: float, duration: float,
                   time_source: str, has_timestamp: bool,
                   visual_sources: list, main_source: str) -> dict:
    pid = f"vla_{int(time.time()*1000)}"
    now = time.time()
    db = _get_db()
    db.execute(
        """INSERT INTO vla_projects
           (id,name,data_dir,data_format,total_frames,fps,duration,time_source,has_timestamp,visual_sources,main_source,status,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (pid, name, data_dir, data_format, total_frames, fps, duration,
         time_source, 1 if has_timestamp else 0,
         json.dumps(visual_sources, ensure_ascii=False), main_source,
         "active", now, now),
    )
    db.commit()
    db.close()
    return {"ok": True, "project_id": pid}


def sync_annotations_from_json(project_id: str) -> dict:
    """从数据目录中本系统导出的 vla_annotation.json 自动同步标注到当前项目。

    仅在当前项目还没有任何标注时恢复（比如换机器/重置数据库后重新打开数据集）。
    若数据库里已有标注则跳过，避免把更旧的 JSON 导入造成重复或覆盖。
    """
    db = _get_db()
    row = db.execute("SELECT * FROM vla_projects WHERE id=?", (project_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "项目不存在"}
    p = dict(row)

    # 数据库已有标注：说明本地进度是新的，不导入可能过期的 JSON
    has_data = db.execute(
        "SELECT COUNT(*) as c FROM vla_sub_episodes WHERE project_id=?", (project_id,)
    ).fetchone()["c"] > 0
    json_path = Path(p["data_dir"]) / "vla_annotation.json"
    if has_data or not json_path.is_file():
        db.close()
        return {"ok": True, "imported": 0, "skipped": 0,
                "reason": "already_has_data" if has_data else "no_json", "source": None}

    try:
        data = json.loads(json_path.read_text("utf-8"))
    except Exception:
        db.close()
        return {"ok": False, "error": "解析标注 JSON 失败"}

    subs = data.get("sub_episodes", []) if isinstance(data, dict) else []
    # 已存在记录，避免重复
    existing = set()
    for s in db.execute(
        "SELECT demo_id,start_frame,end_frame FROM vla_sub_episodes WHERE project_id=?", (project_id,)
    ):
        existing.add((s["demo_id"] or "", s["start_frame"], s["end_frame"]))

    imported = 0
    skipped = 0
    now = time.time()
    for s in subs:
        demo_id = str(s.get("demo_id", "") or "")
        start = int(s.get("start_frame", 0))
        end = int(s.get("end_frame", 0))
        if (demo_id, start, end) in existing:
            skipped += 1
            continue
        mrow = db.execute(
            "SELECT MAX(sub_id) as m FROM vla_sub_episodes WHERE project_id=?", (project_id,)
        ).fetchone()
        sub_id = (mrow["m"] or 0) + 1
        sid = f"sub_{int(time.time()*1000)}_{imported}"
        db.execute(
            """INSERT INTO vla_sub_episodes
               (id,project_id,sub_id,demo_id,start_frame,end_frame,start_time,end_time,
                prompt_en,prompt_zh,involved_hand,note,created_at,updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (sid, project_id, sub_id, demo_id, start, end,
             s.get("start_time"), s.get("end_time"),
             s.get("prompt_en", ""), s.get("prompt_zh", ""),
             s.get("involved_hand", "both"), s.get("note", ""),
             now, now),
        )
        existing.add((demo_id, start, end))
        imported += 1

    if imported:
        db.execute("UPDATE vla_projects SET updated_at=? WHERE id=?", (now, project_id))
    db.commit()
    db.close()
    return {"ok": True, "imported": imported, "skipped": skipped,
            "reason": "imported", "source": str(json_path)}


def get_project(project_id: str) -> dict:
    db = _get_db()
    row = db.execute("SELECT * FROM vla_projects WHERE id=?", (project_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "项目不存在"}
    p = dict(row)
    p["visual_sources"] = json.loads(p["visual_sources"]) if p["visual_sources"] else []
    p["has_timestamp"] = bool(p["has_timestamp"])

    # 子任务列表
    subs = db.execute(
        "SELECT * FROM vla_sub_episodes WHERE project_id=? ORDER BY sub_id", (project_id,)
    ).fetchall()
    p["sub_episodes"] = [dict(s) for s in subs]

    # 进度
    prog = db.execute("SELECT * FROM vla_progress WHERE project_id=?", (project_id,)).fetchone()
    p["last_frame"] = prog["last_frame"] if prog else 0

    db.close()
    return {"ok": True, "project": p}


def delete_project(project_id: str) -> dict:
    db = _get_db()
    db.execute("UPDATE vla_projects SET status='deleted' WHERE id=?", (project_id,))
    db.execute("DELETE FROM vla_sub_episodes WHERE project_id=?", (project_id,))
    db.execute("DELETE FROM vla_progress WHERE project_id=?", (project_id,))
    db.commit()
    db.close()
    return {"ok": True}


# ============================================================
# 子任务 CRUD
# ============================================================

def add_sub_episode(project_id: str, start_frame: int, end_frame: int,
                    start_time: float = None, end_time: float = None,
                    prompt_en: str = "", prompt_zh: str = "",
                    involved_hand: str = "both", note: str = "",
                    demo_id: str = "") -> dict:
    db = _get_db()
    # 自动分配 sub_id
    row = db.execute(
        "SELECT MAX(sub_id) as m FROM vla_sub_episodes WHERE project_id=?", (project_id,)
    ).fetchone()
    sub_id = (row["m"] or 0) + 1
    sid = f"sub_{int(time.time()*1000)}"
    now = time.time()
    db.execute(
        """INSERT INTO vla_sub_episodes
           (id,project_id,sub_id,demo_id,start_frame,end_frame,start_time,end_time,prompt_en,prompt_zh,involved_hand,note,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (sid, project_id, sub_id, demo_id, start_frame, end_frame, start_time, end_time,
         prompt_en, prompt_zh, involved_hand, note, now, now),
    )
    db.execute("UPDATE vla_projects SET updated_at=? WHERE id=?", (now, project_id))
    db.commit()
    db.close()
    return {"ok": True, "sub_id": sub_id, "id": sid}


def update_sub_episode(sub_id: str, **kwargs) -> dict:
    db = _get_db()
    row = db.execute("SELECT * FROM vla_sub_episodes WHERE id=?", (sub_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "子任务不存在"}
    allowed = ["start_frame", "end_frame", "start_time", "end_time",
               "prompt_en", "prompt_zh", "involved_hand", "note"]
    sets = []
    vals = []
    for k, v in kwargs.items():
        if k in allowed:
            sets.append(f"{k}=?")
            vals.append(v)
    if sets:
        sets.append("updated_at=?")
        vals.append(time.time())
        vals.append(sub_id)
        db.execute(f"UPDATE vla_sub_episodes SET {','.join(sets)} WHERE id=?", vals)
        db.commit()
    db.close()
    return {"ok": True}


def delete_sub_episode(sub_id: str) -> dict:
    db = _get_db()
    db.execute("DELETE FROM vla_sub_episodes WHERE id=?", (sub_id,))
    db.commit()
    db.close()
    return {"ok": True}


# ============================================================
# 进度保存
# ============================================================

def save_progress(project_id: str, last_frame: int) -> dict:
    db = _get_db()
    db.execute(
        """INSERT OR REPLACE INTO vla_progress (project_id,last_frame,saved_at) VALUES (?,?,?)""",
        (project_id, last_frame, time.time()),
    )
    db.commit()
    db.close()
    return {"ok": True}


# ============================================================
# 导出 JSON
# ============================================================

def export_project(project_id: str, export_dir: str = None, write_file: bool = True) -> dict:
    db = _get_db()
    row = db.execute("SELECT * FROM vla_projects WHERE id=?", (project_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "项目不存在"}

    p = dict(row)
    p["visual_sources"] = json.loads(p["visual_sources"]) if p["visual_sources"] else []

    subs = db.execute(
        "SELECT * FROM vla_sub_episodes WHERE project_id=? ORDER BY sub_id", (project_id,)
    ).fetchall()
    db.close()

    # 构建 dataset_info
    dataset_info = {
        "source_path": p["data_dir"],
        "format": p["data_format"],
        "total_frames": p["total_frames"],
        "fps": p["fps"],
        "duration": p["duration"],
        "visual_sources": [
            {"name": s["name"], "type": s["type"], "path": s.get("path", "")}
            for s in p["visual_sources"]
        ],
        "time_source": p["time_source"],
        "main_source": p["main_source"],
    }

    # 构建 sub_episodes
    sub_episodes = []
    covered_frames = {}
    for s in subs:
        s = dict(s)
        ep = {
            "sub_id": s["sub_id"],
            "demo_id": s.get("demo_id", ""),
            "start_frame": s["start_frame"],
            "end_frame": s["end_frame"],
            "prompt_en": s["prompt_en"],
            "prompt_zh": s["prompt_zh"],
            "involved_hand": s["involved_hand"],
            "note": s["note"],
        }
        if p["has_timestamp"] and s["start_time"] is not None:
            ep["start_time"] = s["start_time"]
            ep["end_time"] = s["end_time"]
        sub_episodes.append(ep)
        demo_key = s.get("demo_id", "") or "_default"
        if demo_key not in covered_frames:
            covered_frames[demo_key] = set()
        for f in range(s["start_frame"], s["end_frame"] + 1):
            covered_frames[demo_key].add(f)

    # 多 demo 时重新扫描获取 demos 列表，计算总帧数
    has_demo_template = any(s.get("dataset_template") for s in p["visual_sources"])
    if has_demo_template:
        from vla_data_parser import scan_visual_sources
        scan_result = scan_visual_sources(p["data_dir"], p["data_format"])
        demos = scan_result.get("demos", [])
        total_all = sum(d["frame_count"] for d in demos) if demos else 0
        total_covered = sum(len(covered_frames.get(d["id"], set())) for d in demos) if demos else 0
        total = total_all
        covered = total_covered
    else:
        # 单 demo：按 project 的 total_frames 算
        total = p["total_frames"]
        covered = len(covered_frames.get("_default", set()))
    coverage = covered / total if total > 0 else 0

    # 未标注区间（仅单 demo 时有效，多 demo 不展示）
    uncovered = []
    if not has_demo_template and total > 0:
        all_frames = set(range(total))
        unc = sorted(all_frames - covered_frames.get("_default", set()))
        if unc:
            start = unc[0]
            prev = unc[0]
            for f in unc[1:]:
                if f == prev + 1:
                    prev = f
                else:
                    uncovered.append({"start_frame": start, "end_frame": prev})
                    start = f
                    prev = f
            uncovered.append({"start_frame": start, "end_frame": prev})

    # 保存到文件（preview 模式不写盘，仅返回内容供预览）
    result = {
        "dataset_info": dataset_info,
        "sub_episodes": sub_episodes,
        "coverage": round(coverage, 4),
        "covered_frames": covered,
        "total_frames": total,
        "uncovered_ranges": uncovered,
    }
    if write_file:
        if export_dir is None:
            export_dir = str(Path(p["data_dir"]) / "vla_annotation.json")
        Path(export_dir).write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf-8")
        result["export_path"] = export_dir
    return {"ok": True, "data": result}


# ============================================================
# 初始化
# ============================================================

init_db()
