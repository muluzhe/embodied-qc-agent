"""数据标注管理 —— 标注项目/标注类型/导出 COCO/YOLO。"""
import os
import json
import time
import math
import sqlite3
import zipfile
import io
from pathlib import Path

from config.path_config import WORKSPACE_ROOT

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "annotate.db")

LOCK_TIMEOUT = 30 * 60  # 锁定超时 30 分钟
PROJECT_ROLES = ["owner", "annotator", "reviewer"]


def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS annotate_projects (
            id TEXT PRIMARY KEY,
            name TEXT,
            task_type TEXT,
            classes TEXT,
            image_count INTEGER DEFAULT 0,
            annotated_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at REAL,
            updated_at REAL,
            owner TEXT DEFAULT '',
            assign_mode TEXT DEFAULT 'free',
            members TEXT DEFAULT '[]'
        )
    """)
    db.execute("""
        CREATE TABLE IF NOT EXISTS annotate_items (
            id TEXT PRIMARY KEY,
            project_id TEXT,
            image_name TEXT,
            image_path TEXT,
            width INTEGER,
            height INTEGER,
            annotations TEXT,
            status TEXT DEFAULT 'pending',
            created_at REAL,
            description TEXT DEFAULT '',
            assigned_to TEXT DEFAULT '',
            locked_by TEXT DEFAULT '',
            locked_at REAL DEFAULT 0,
            annotated_by TEXT DEFAULT '',
            review_status TEXT DEFAULT 'pending',
            review_by TEXT DEFAULT '',
            review_note TEXT DEFAULT '',
            version INTEGER DEFAULT 0
        )
    """)
    # 兼容旧表：逐列添加缺失字段
    for col, sql in [
        ("description", "ALTER TABLE annotate_items ADD COLUMN description TEXT DEFAULT ''"),
        ("assigned_to", "ALTER TABLE annotate_items ADD COLUMN assigned_to TEXT DEFAULT ''"),
        ("locked_by", "ALTER TABLE annotate_items ADD COLUMN locked_by TEXT DEFAULT ''"),
        ("locked_at", "ALTER TABLE annotate_items ADD COLUMN locked_at REAL DEFAULT 0"),
        ("annotated_by", "ALTER TABLE annotate_items ADD COLUMN annotated_by TEXT DEFAULT ''"),
        ("review_status", "ALTER TABLE annotate_items ADD COLUMN review_status TEXT DEFAULT 'pending'"),
        ("review_by", "ALTER TABLE annotate_items ADD COLUMN review_by TEXT DEFAULT ''"),
        ("review_note", "ALTER TABLE annotate_items ADD COLUMN review_note TEXT DEFAULT ''"),
        ("version", "ALTER TABLE annotate_items ADD COLUMN version INTEGER DEFAULT 0"),
        ("owner", "ALTER TABLE annotate_projects ADD COLUMN owner TEXT DEFAULT ''"),
        ("assign_mode", "ALTER TABLE annotate_projects ADD COLUMN assign_mode TEXT DEFAULT 'free'"),
        ("members", "ALTER TABLE annotate_projects ADD COLUMN members TEXT DEFAULT '[]'"),
    ]:
        try:
            db.execute(sql)
        except Exception:
            pass
    db.commit()
    db.close()



# ==================== 数据标注协作功能 ====================

def _now() -> float:
    return time.time()


def _lock_expired(locked_at, now=None) -> bool:
    now = now if now is not None else _now()
    if not locked_at:
        return True
    return (now - locked_at) >= LOCK_TIMEOUT


def get_project_collab(project_id: str, username: str = ""):
    """返回项目详情（含成员、协作统计、当前用户视角）。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    db.close()

    proj_dict = dict(proj)
    proj_dict["members"] = _members_of(proj)
    proj_dict["my_role"] = _get_role_in_project(proj, username) if username else ""

    stats = {
        "total": len(items),
        "pending": sum(1 for i in items if i["status"] == "pending"),
        "annotated": sum(1 for i in items if i["status"] == "annotated"),
        "submitted": sum(1 for i in items if i["review_status"] == "submitted"),
        "approved": sum(1 for i in items if i["review_status"] == "approved"),
        "rejected": sum(1 for i in items if i["review_status"] == "rejected"),
        "locked": sum(1 for i in items if i["locked_by"] and not _lock_expired(i["locked_at"])),
    }
    return {"ok": True, "project": proj_dict, "items": [dict(i) for i in items], "stats": stats}


def claim_next(project_id: str, username: str):
    """领取下一张待标注图片：优先领取分配给自己的，其次自由领取，再次领取自己被驳回的。"""
    init_db()
    db = _get_db()
    now = _now()
    candidate = db.execute(
        """SELECT * FROM annotate_items WHERE project_id=? AND status='pending' AND assigned_to=?
              AND (locked_by='' OR locked_at < ?) ORDER BY created_at LIMIT 1""",
        (project_id, username, now - LOCK_TIMEOUT),
    ).fetchone()
    if not candidate:
        candidate = db.execute(
            """SELECT * FROM annotate_items WHERE project_id=? AND status='pending' AND assigned_to=''
                  AND (locked_by='' OR locked_at < ?) AND review_status!='rejected'
                  ORDER BY created_at LIMIT 1""",
            (project_id, now - LOCK_TIMEOUT),
        ).fetchone()
    if not candidate:
        candidate = db.execute(
            """SELECT * FROM annotate_items WHERE project_id=? AND review_status='rejected' AND annotated_by=?
                  ORDER BY created_at LIMIT 1""",
            (project_id, username),
        ).fetchone()
    if not candidate:
        db.close()
        return {"ok": False, "error": "没有可领取的图片"}

    cur = db.execute(
        "UPDATE annotate_items SET assigned_to=?, locked_by=?, locked_at=? WHERE id=? AND (locked_by='' OR locked_at < ?)",
        (username, username, now, candidate["id"], now - LOCK_TIMEOUT),
    )
    db.commit()
    db.close()
    if cur.rowcount == 0:
        return {"ok": False, "error": "图片已被他人锁定，请重试"}

    item = dict(candidate)
    item["assigned_to"] = username
    item["locked_by"] = username
    item["locked_at"] = now
    return {"ok": True, "item": item}


def release_item(item_id: str, username: str):
    """释放锁定，把图片放回待标注池。"""
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "item not found"}
    if row["locked_by"] and row["locked_by"] != username:
        db.close()
        return {"ok": False, "error": "只有锁定人可以释放"}
    db.execute("UPDATE annotate_items SET locked_by='', locked_at=0 WHERE id=?", (item_id,))
    db.commit()
    db.close()
    return {"ok": True, "project_id": row["project_id"]}


def submit_item(item_id: str, username: str):
    """提交标注进入审核。"""
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "item not found"}
    anns = json.loads(row["annotations"]) if row["annotations"] else []
    if not anns:
        db.close()
        return {"ok": False, "error": "该图片还没有标注内容"}
    db.execute("UPDATE annotate_items SET review_status='submitted', locked_by='', locked_at=0 WHERE id=?", (item_id,))
    db.commit()
    db.close()
    return {"ok": True, "project_id": row["project_id"]}


def review_item(item_id: str, username: str, action: str, note: str = ""):
    """审核：approve 通过 / reject 驳回。"""
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "item not found"}
    if action not in ("approve", "reject"):
        db.close()
        return {"ok": False, "error": "action 必须为 approve 或 reject"}
    review_status = "approved" if action == "approve" else "rejected"
    db.execute(
        "UPDATE annotate_items SET review_status=?, review_by=?, review_note=? WHERE id=?",
        (review_status, username, note, item_id),
    )
    db.commit()
    db.close()
    return {"ok": True, "review_status": review_status, "project_id": row["project_id"]}


def assign_items(project_id: str, mode: str, targets: list, username: str = ""):
    """任务分配：manual=按指定分配 / auto=自动均分 / reset=重置分配。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}

    if mode == "reset":
        db.execute("UPDATE annotate_items SET assigned_to='', locked_by='', locked_at=0 WHERE project_id=? AND status='pending'", (project_id,))
        db.commit()
        db.close()
        return {"ok": True, "assigned": 0}

    users = [t.get("username", "") for t in targets if isinstance(t, dict) and t.get("username")]
    if not users:
        db.close()
        return {"ok": False, "error": "请提供分配目标用户"}

    pending_items = db.execute(
        "SELECT id FROM annotate_items WHERE project_id=? AND status='pending' ORDER BY id", (project_id,)
    ).fetchall()

    if mode == "auto":
        db.execute("UPDATE annotate_items SET assigned_to='', locked_by='', locked_at=0 WHERE project_id=? AND status='pending'", (project_id,))
        k = len(users)
        for idx, item in enumerate(pending_items):
            u = users[idx % k]
            db.execute("UPDATE annotate_items SET assigned_to=? WHERE id=?", (u, item["id"]))
    else:
        for t in targets:
            u = t.get("username", "")
            cnt = int(t.get("count", 0) or 0)
            if not u or cnt <= 0:
                continue
            db.execute("UPDATE annotate_items SET assigned_to='', locked_by='', locked_at=0 WHERE project_id=? AND assigned_to=? AND status='pending'", (project_id, u))
            free_items = db.execute(
                "SELECT id FROM annotate_items WHERE project_id=? AND status='pending' AND assigned_to='' ORDER BY id LIMIT ?",
                (project_id, cnt),
            ).fetchall()
            for item in free_items:
                db.execute("UPDATE annotate_items SET assigned_to=? WHERE id=?", (u, item["id"]))

    db.execute("UPDATE annotate_projects SET assign_mode=?, updated_at=? WHERE id=?", (mode, _now(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "assigned": len(users)}


def get_board(project_id: str):
    """进度看板：按人统计分配/已标/提交/通过/驳回。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT assigned_to, annotated_by, status, review_status, review_by, locked_by, locked_at FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    db.close()

    members = _members_of(proj)
    board = []
    for m in members:
        uname = m.get("username", "")
        row = {
            "username": uname,
            "role": m.get("role", "annotator"),
            "assigned": sum(1 for i in items if i["assigned_to"] == uname and i["status"] == "pending"),
            "annotated": sum(1 for i in items if i["annotated_by"] == uname),
            "submitted": sum(1 for i in items if i["annotated_by"] == uname and i["review_status"] == "submitted"),
            "approved": sum(1 for i in items if i["annotated_by"] == uname and i["review_status"] == "approved"),
            "rejected": sum(1 for i in items if i["annotated_by"] == uname and i["review_status"] == "rejected"),
            "reviewed": sum(1 for i in items if i["review_by"] == uname),
            "locked_now": sum(1 for i in items if i["locked_by"] == uname and not _lock_expired(i["locked_at"])),
        }
        board.append(row)

    total = len(items)
    return {
        "ok": True,
        "total": total,
        "board": board,
        "unassigned": sum(1 for i in items if i["status"] == "pending" and not i["assigned_to"]),
    }


def list_members(project_id: str):
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    db.close()
    if not proj:
        return {"ok": False, "error": "project not found"}
    return {"ok": True, "members": _members_of(proj), "owner": proj["owner"], "assign_mode": proj["assign_mode"]}


def set_members(project_id: str, username: str, members: list):
    """设置项目成员（负责人）。members: [{username, role}]。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    if proj["owner"] and proj["owner"] != username:
        db.close()
        return {"ok": False, "error": "只有项目负责人可以管理成员"}
    cleaned = []
    seen = set()
    for m in members:
        u = (m.get("username") or "") if isinstance(m, dict) else str(m)
        r = m.get("role", "annotator") if isinstance(m, dict) else "annotator"
        if not u or u in seen:
            continue
        if r not in PROJECT_ROLES:
            r = "annotator"
        seen.add(u)
        cleaned.append({"username": u, "role": r})
    if proj["owner"] and proj["owner"] not in seen:
        cleaned.append({"username": proj["owner"], "role": "owner"})
    db.execute("UPDATE annotate_projects SET members=?, updated_at=? WHERE id=?", (json.dumps(cleaned), _now(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "members": cleaned}


def add_member(project_id: str, username: str, member_username: str, role: str = "annotator"):
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    if proj["owner"] and proj["owner"] != username:
        db.close()
        return {"ok": False, "error": "只有项目负责人可以添加成员"}
    members = _members_of(proj)
    for m in members:
        if m.get("username") == member_username:
            db.close()
            return {"ok": False, "error": "该成员已存在"}
    if role not in PROJECT_ROLES:
        role = "annotator"
    members.append({"username": member_username, "role": role})
    db.execute("UPDATE annotate_projects SET members=?, updated_at=? WHERE id=?", (json.dumps(members), _now(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "members": members}


def remove_member(project_id: str, username: str, member_username: str):
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    if proj["owner"] and proj["owner"] != username:
        db.close()
        return {"ok": False, "error": "只有项目负责人可以移除成员"}
    if member_username == proj["owner"]:
        db.close()
        return {"ok": False, "error": "不能移除项目负责人"}
    members = [m for m in _members_of(proj) if m.get("username") != member_username]
    db.execute("UPDATE annotate_projects SET members=?, updated_at=? WHERE id=?", (json.dumps(members), _now(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "members": members}


def get_collab_snapshot(project_id: str):
    """返回当前协作快照（谁锁定了哪张图），供 WebSocket 广播。"""
    init_db()
    db = _get_db()
    rows = db.execute(
        "SELECT id, image_name, locked_by, locked_at FROM annotate_items WHERE project_id=? AND locked_by!=''",
        (project_id,),
    ).fetchall()
    db.close()
    now = _now()
    locks = []
    for r in rows:
        if not _lock_expired(r["locked_at"], now):
            locks.append({"item_id": r["id"], "image_name": r["image_name"], "locked_by": r["locked_by"]})
    return {"ok": True, "locks": locks}


def _members_of(proj_row) -> list:
    """解析项目的 members JSON，owner 自动纳入。"""
    import json as _json
    raw = proj_row["members"] if proj_row and "members" in proj_row.keys() else "[]"
    try:
        members = _json.loads(raw) if raw else []
    except Exception:
        members = []
    # 确保 owner 在列表中
    owner = proj_row["owner"] if proj_row and "owner" in proj_row.keys() else ""
    if owner and not any(m.get("username") == owner for m in members):
        members.insert(0, {"username": owner, "role": "owner"})
    return members


def _get_role_in_project(proj_row, username: str) -> str:
    """返回用户在项目内的角色，非成员返回 ''。"""
    for m in _members_of(proj_row):
        if m.get("username") == username:
            return m.get("role", "annotator")
    return ""


def _require_role(proj_row, username: str, roles: list, admin_ok: bool = True) -> bool:
    """检查用户是否拥有指定项目角色（owner 兜底）。"""
    if not username:
        return False
    urole = _get_role_in_project(proj_row, username)
    if urole in roles:
        return True
    return "owner" in roles and urole == "owner"

TASK_TYPES = [
    {"key": "detection", "name": "目标检测 (HBB)", "desc": "水平边界框标注，适用于 YOLO/COCO 检测", "formats": ["coco", "yolo"]},
    {"key": "obb", "name": "旋转目标检测 (OBB)", "desc": "旋转边界框标注，适用于 DOTA/遥感图像", "formats": ["dota", "yolo_obb"]},
    {"key": "segmentation", "name": "语义分割", "desc": "像素级分割标注，适用于 SegFormer/DeepLab", "formats": ["coco_seg", "png_mask"]},
    {"key": "classification", "name": "图像分类", "desc": "整图分类标注", "formats": ["folder", "csv"]},
    {"key": "keypoint", "name": "关键点检测", "desc": "人体/物体关键点标注", "formats": ["coco_kp"]},
]

def list_task_types():
    return {"ok": True, "types": TASK_TYPES}

def list_projects():
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM annotate_projects ORDER BY created_at DESC").fetchall()
    db.close()
    return {"ok": True, "projects": [dict(r) for r in rows]}

def create_project(name: str, task_type: str, classes: list, owner: str = "", assign_mode: str = "free"):
    init_db()
    project_id = f"ANN-{int(time.time()) % 1000000}"
    db = _get_db()
    members = []
    if owner:
        members = [{"username": owner, "role": "owner"}]
    db.execute(
        "INSERT INTO annotate_projects (id, name, task_type, classes, image_count, annotated_count, status, created_at, updated_at, owner, assign_mode, members) VALUES (?,?,?,?,0,0,'active',?,?,?,?,?)",
        (project_id, name, task_type, json.dumps(classes), time.time(), time.time(), owner, assign_mode, json.dumps(members)),
    )
    db.commit()
    db.close()
    return {"ok": True, "project_id": project_id}

def get_project(project_id: str):
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not row:
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    db.close()
    return {"ok": True, "project": dict(row), "items": [dict(i) for i in items]}

def add_image(project_id: str, image_name: str, width: int, height: int):
    init_db()
    item_id = f"IMG-{int(time.time() * 1000) % 10000000}"
    db = _get_db()
    db.execute(
        "INSERT INTO annotate_items (id, project_id, image_name, image_path, width, height, annotations, status, created_at) VALUES (?,?,?,?,?,?,?,'pending',?)",
        (item_id, project_id, image_name, f"workspace/images/{image_name}", width, height, "[]", time.time()),
    )
    db.execute("UPDATE annotate_projects SET image_count = image_count + 1, updated_at = ? WHERE id = ?", (time.time(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "item_id": item_id}

def save_annotation(item_id: str, annotations: list, username: str = ""):
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "item not found"}

    if username:
        # 悲观锁校验：被他人锁定且未超时，拒绝保存
        if row["locked_by"] and row["locked_by"] != username:
            if row["locked_at"] and (time.time() - row["locked_at"]) < LOCK_TIMEOUT:
                db.close()
                return {"ok": False, "error": f"该图片正在被 {row['locked_by']} 标注", "locked_by": row["locked_by"]}
        # 已分配给他人
        if row["assigned_to"] and row["assigned_to"] != username:
            db.close()
            return {"ok": False, "error": f"该图片已分配给 {row['assigned_to']}", "assigned_to": row["assigned_to"]}

    was_annotated = row["status"] == "annotated"
    status = "annotated" if annotations else "pending"
    new_version = (row["version"] or 0) + 1

    db.execute(
        "UPDATE annotate_items SET annotations=?, status=?, annotated_by=?, version=?, review_status=? WHERE id=?",
        (json.dumps(annotations), status, username or row["annotated_by"] or "", new_version,
         "submitted" if annotations else "pending", item_id),
    )
    # 修复重复计数：仅 pending->annotated +1，annotated->pending -1
    if status == "annotated" and not was_annotated:
        db.execute("UPDATE annotate_projects SET annotated_count = annotated_count + 1, updated_at = ? WHERE id = ?", (time.time(), row["project_id"]))
    elif status == "pending" and was_annotated:
        db.execute("UPDATE annotate_projects SET annotated_count = MAX(annotated_count - 1, 0), updated_at = ? WHERE id = ?", (time.time(), row["project_id"]))
    db.commit()
    db.close()
    return {"ok": True}

def _bbox_angle_to_obb(bbox, angle):
    x, y, w, h = bbox
    cx, cy = x + w / 2, y + h / 2
    corners = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    cos_a, sin_a = math.cos(angle), math.sin(angle)
    return [[px * cos_a - py * sin_a + cx, px * sin_a + py * cos_a + cy] for px, py in corners]


def _get_ann_obb(ann):
    if "obb" in ann and ann["obb"]:
        return ann["obb"]
    if "bbox" in ann:
        return _bbox_angle_to_obb(ann["bbox"], ann.get("angle", 0) or 0)
    return None


def export_project(project_id: str, format: str):
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=? AND status='annotated'", (project_id,)).fetchall()
    classes = json.loads(proj["classes"]) if proj["classes"] else []
    db.close()

    if format == "coco":
        coco = {"images": [], "annotations": [], "categories": []}
        for i, c in enumerate(classes):
            coco["categories"].append({"id": i + 1, "name": c, "supercategory": "object"})
        ann_id = 1
        for idx, item in enumerate(items):
            coco["images"].append({"id": idx + 1, "file_name": item["image_name"], "width": item["width"], "height": item["height"]})
            for ann in json.loads(item["annotations"]):
                x, y, w, h = ann.get("bbox", [0, 0, 0, 0])
                coco["annotations"].append({
                    "id": ann_id, "image_id": idx + 1, "category_id": ann.get("class_id", 1),
                    "bbox": [x, y, w, h], "area": w * h, "iscrowd": 0,
                })
                ann_id += 1
        return {"ok": True, "format": "coco", "data": coco, "count": len(items)}

    elif format in ("yolo", "yolo_obb"):
        yolo_data = []
        for item in items:
            lines = []
            for ann in json.loads(item["annotations"]):
                if format == "yolo" and "bbox" in ann:
                    x, y, w, h = ann["bbox"]
                    cx, cy = x + w / 2, y + h / 2
                    lines.append(f"{ann.get('class_id', 0)} {cx/item['width']:.6f} {cy/item['height']:.6f} {w/item['width']:.6f} {h/item['height']:.6f}")
                elif format == "yolo_obb":
                    obb = _get_ann_obb(ann)
                    if obb and len(obb) >= 4:
                        coords = " ".join(f"{p[0]/item['width']:.6f} {p[1]/item['height']:.6f}" for p in obb[:4])
                        lines.append(f"{ann.get('class_id', 0)} {coords}")
            yolo_data.append({"file_name": item["image_name"], "labels": "\n".join(lines)})
        return {"ok": True, "format": format, "data": yolo_data, "count": len(items), "classes": classes}

    elif format == "dota":
        dota_data = []
        for item in items:
            lines = []
            for ann in json.loads(item["annotations"]):
                obb = _get_ann_obb(ann)
                if obb and len(obb) >= 4:
                    coords = " ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in obb[:4])
                    cls_name = classes[ann.get("class_id", 0)] if ann.get("class_id", 0) < len(classes) else "object"
                    lines.append(f"{coords} {cls_name} 0")
            dota_data.append({"file_name": item["image_name"].rsplit(".", 1)[0] + ".txt", "labels": "\n".join(lines)})
        return {"ok": True, "format": "dota", "data": dota_data, "count": len(items), "classes": classes}

    elif format == "coco_seg":
        coco_seg = {"images": [], "annotations": [], "categories": []}
        for i, c in enumerate(classes):
            coco_seg["categories"].append({"id": i + 1, "name": c, "supercategory": "object"})
        ann_id = 1
        for idx, item in enumerate(items):
            coco_seg["images"].append({"id": idx + 1, "file_name": item["image_name"], "width": item["width"], "height": item["height"]})
            for ann in json.loads(item["annotations"]):
                if ann.get("type") == "brush" and ann.get("points"):
                    segmentation = []
                    flat = []
                    for p in ann["points"]:
                        flat.extend([p[0], p[1]])
                    segmentation.append(flat)
                    xs = [p[0] for p in ann["points"]]
                    ys = [p[1] for p in ann["points"]]
                    bbox = [min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)]
                    coco_seg["annotations"].append({
                        "id": ann_id, "image_id": idx + 1, "category_id": ann.get("class_id", 1),
                        "segmentation": segmentation, "bbox": bbox, "area": bbox[2] * bbox[3], "iscrowd": 0,
                    })
                    ann_id += 1
                elif ann.get("type") == "polygon" and ann.get("points"):
                    segmentation = []
                    flat = []
                    for p in ann["points"]:
                        flat.extend([p[0], p[1]])
                    segmentation.append(flat)
                    xs = [p[0] for p in ann["points"]]
                    ys = [p[1] for p in ann["points"]]
                    bbox = [min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)]
                    coco_seg["annotations"].append({
                        "id": ann_id, "image_id": idx + 1, "category_id": ann.get("class_id", 1),
                        "segmentation": segmentation, "bbox": bbox, "area": bbox[2] * bbox[3], "iscrowd": 0,
                    })
                    ann_id += 1
        return {"ok": True, "format": "coco_seg", "data": coco_seg, "count": len(items), "classes": classes}

    elif format == "png_mask":
        import io as _io, base64
        masks = []
        for idx, item in enumerate(items):
            anns = json.loads(item["annotations"])
            brush_anns = [a for a in anns if a.get("type") in ("brush", "polygon") and a.get("points")]
            if not brush_anns:
                continue
            try:
                from PIL import Image, ImageDraw
                img_w, img_h = item["width"], item["height"]
                for ann in brush_anns:
                    mask = Image.new("L", (img_w, img_h), 0)
                    draw = ImageDraw.Draw(mask)
                    pts = [(int(p[0]), int(p[1])) for p in ann["points"]]
                    if len(pts) >= 3:
                        draw.polygon(pts, fill=ann.get("class_id", 0) + 1)
                    buf = _io.BytesIO()
                    mask.save(buf, format="PNG")
                    masks.append({
                        "file_name": item["image_name"],
                        "class_id": ann.get("class_id", 0),
                        "mask_base64": base64.b64encode(buf.getvalue()).decode(),
                    })
            except Exception as e:
                return {"ok": False, "error": f"png_mask generation failed: {e}"}
        return {"ok": True, "format": "png_mask", "data": masks, "count": len(masks), "classes": classes}

    elif format == "coco_kp":
        coco_kp = {"images": [], "annotations": [], "categories": []}
        KP_NAMES = ['nose', 'L_eye', 'R_eye', 'L_ear', 'R_ear', 'L_shldr', 'R_shldr', 'L_elbow', 'R_elbow', 'L_wrist', 'R_wrist', 'L_hip', 'R_hip', 'L_knee', 'R_knee', 'L_ankle', 'R_ankle']
        for i, c in enumerate(classes):
            coco_kp["categories"].append({"id": i + 1, "name": c, "supercategory": "person", "keypoints": KP_NAMES, "skeleton": [[1,2],[2,3],[3,4],[4,5],[1,3],[2,4],[5,7],[7,9],[9,11],[6,8],[8,10],[10,12],[5,6],[11,12],[11,13],[13,15],[12,14],[14,16]]})
        ann_id = 1
        for idx, item in enumerate(items):
            coco_kp["images"].append({"id": idx + 1, "file_name": item["image_name"], "width": item["width"], "height": item["height"]})
            for ann in json.loads(item["annotations"]):
                if ann.get("type") == "keypoint" and ann.get("points"):
                    kps = []
                    for p in ann["points"]:
                        kps.extend([p[0], p[1], 2 if p[0] >= 0 and p[1] >= 0 else 0])
                    x, y, w, h = ann.get("bbox", [0, 0, item["width"], item["height"]])
                    coco_kp["annotations"].append({
                        "id": ann_id, "image_id": idx + 1, "category_id": ann.get("class_id", 1),
                        "keypoints": kps, "num_keypoints": len(KP_NAMES), "bbox": [x, y, w, h], "iscrowd": 0,
                    })
                    ann_id += 1
        return {"ok": True, "format": "coco_kp", "data": coco_kp, "count": len(items), "classes": classes}

    elif format == "csv":
        csv_data = []
        for item in items:
            anns = json.loads(item["annotations"])
            if anns:
                csv_data.append({"file_name": item["image_name"], "label": classes[anns[0].get("class_id", 0)] if anns[0].get("class_id", 0) < len(classes) else "object"})
            else:
                csv_data.append({"file_name": item["image_name"], "label": ""})
        return {"ok": True, "format": "csv", "data": csv_data, "count": len(items), "classes": classes}

    return {"ok": False, "error": f"unsupported format: {format}"}


def export_yolo_zip(project_id: str):
    """生成完整 YOLO 数据集 zip（labels/*.txt + images/ + classes.txt + data.yaml），返回 bytes。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return None
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=? AND status='annotated'", (project_id,)).fetchall()
    classes = json.loads(proj["classes"]) if proj["classes"] else []
    task_type = proj["task_type"] or "detection"
    db.close()

    has_obb = task_type == "obb"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        for item in items:
            anns = json.loads(item["annotations"])
            lines = []
            for ann in anns:
                cid = ann.get("class_id", 0)
                if has_obb or (ann.get("angle", 0) or 0) != 0:
                    obb = _get_ann_obb(ann)
                    if obb and len(obb) >= 4:
                        coords = " ".join(f"{p[0]/item['width']:.6f} {p[1]/item['height']:.6f}" for p in obb[:4])
                        lines.append(f"{cid} {coords}")
                elif "bbox" in ann:
                    x, y, w, h = ann["bbox"]
                    cx, cy = x + w / 2, y + h / 2
                    lines.append(f"{cid} {cx/item['width']:.6f} {cy/item['height']:.6f} {w/item['width']:.6f} {h/item['height']:.6f}")
            label_name = item["image_name"].rsplit(".", 1)[0] + ".txt"
            zf.writestr(f"labels/{label_name}", "\n".join(lines))

            img_path = _resolve_image_path(item["image_path"], item["image_name"])
            if img_path and os.path.exists(img_path):
                with open(img_path, 'rb') as f:
                    zf.writestr(f"images/{item['image_name']}", f.read())

        zf.writestr("classes.txt", "\n".join(classes))
        yaml_lines = ["path: .", "train: images", "val: images", "names:"]
        for i, c in enumerate(classes):
            yaml_lines.append(f"  {i}: {c}")
        zf.writestr("data.yaml", "\n".join(yaml_lines) + "\n")

    buf.seek(0)
    return buf.getvalue()

def delete_project(project_id: str):
    init_db()
    db = _get_db()
    db.execute("DELETE FROM annotate_items WHERE project_id=?", (project_id,))
    db.execute("DELETE FROM annotate_projects WHERE id=?", (project_id,))
    db.commit()
    db.close()
    return {"ok": True}


def _iou(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    ix1, iy1 = max(ax, bx), max(ay, by)
    ix2, iy2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    if ix2 <= ix1 or iy2 <= iy1:
        return 0.0
    inter = (ix2 - ix1) * (iy2 - iy1)
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0 else 0.0


def extract_video_frames(project_id: str, video_path: str, frame_interval: int = 5,
                          auto_track: bool = True, ai_prelabel: bool = True):
    """从视频提取帧并添加为标注图片。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}

    ws_path = Path(__file__).resolve().parent.parent / "workspace" / "annotate_frames" / project_id
    ws_path.mkdir(parents=True, exist_ok=True)

    frames_added = 0
    try:
        import cv2
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            db.close()
            return {"ok": False, "error": "无法打开视频文件"}
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        idx = 0
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if idx % frame_interval == 0:
                h, w = frame.shape[:2]
                fname = f"frame_{idx:06d}.jpg"
                fpath = ws_path / fname
                cv2.imwrite(str(fpath), frame)
                item_id = f"IMG-{int(time.time() * 1000) % 10000000}_{idx}"
                db.execute(
                    "INSERT INTO annotate_items (id, project_id, image_name, image_path, width, height, annotations, status, created_at) VALUES (?,?,?,?,?,?,?,'pending',?)",
                    (item_id, project_id, fname, str(fpath), w, h, "[]", time.time()),
                )
                frames_added += 1
            idx += 1
        cap.release()
        db.execute("UPDATE annotate_projects SET image_count = image_count + ?, updated_at = ? WHERE id = ?",
                   (frames_added, time.time(), project_id))
        db.commit()
        db.close()
        return {"ok": True, "frames_added": frames_added, "fps": fps, "total_frames": total,
                "message": f"已提取 {frames_added} 帧（间隔 {frame_interval}）"}
    except ImportError:
        db.close()
        return {"ok": False, "error": "服务器未安装 opencv-python"}
    except Exception as e:
        db.close()
        return {"ok": False, "error": f"提取失败: {e}"}


def ai_review(project_id: str, strictness: str = "normal", iou_threshold: float = 0.5):
    """AI 辅助审核标注质量。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    classes = json.loads(proj["classes"]) if proj["classes"] else []
    db.close()

    thresholds = {"loose": 0.8, "normal": 0.5, "strict": 0.3}
    iou_thresh = thresholds.get(strictness, iou_threshold)

    reviewed = 0
    passed = 0
    warnings = []
    for item in items:
        anns = json.loads(item["annotations"])
        if not anns:
            continue
        reviewed += 1
        item_issues = []
        for i, ann in enumerate(anns):
            bbox = ann.get("bbox", [0, 0, 0, 0])
            x, y, w, h = bbox
            if x < 0 or y < 0 or x + w > item["width"] + 1 or y + h > item["height"] + 1:
                item_issues.append({"type": "out_of_bounds", "ann_idx": i, "detail": f"框超出边界: ({x:.0f},{y:.0f},{w:.0f},{h:.0f})"})
            if w < 2 or h < 2:
                item_issues.append({"type": "too_small", "ann_idx": i, "detail": f"框过小: {w:.0f}×{h:.0f}"})
            cid = ann.get("class_id", 0)
            if cid < 0 or cid >= len(classes):
                item_issues.append({"type": "invalid_class", "ann_idx": i, "detail": f"无效类别ID: {cid}"})
            for j in range(i + 1, len(anns)):
                if _iou(bbox, anns[j].get("bbox", [0, 0, 0, 0])) > iou_thresh:
                    item_issues.append({"type": "overlap", "ann_idx": i, "detail": f"框 {i} 与框 {j} 重叠 (IoU>{iou_thresh})"})

        if item_issues:
            warnings.append({"item_id": item["id"], "image_name": item["image_name"], "issues": item_issues})
        else:
            passed += 1

    unannotated = sum(1 for item in items if not json.loads(item["annotations"]))
    if unannotated > 0 and strictness != "loose":
        warnings.append({"item_id": "_summary", "image_name": f"{unannotated} 张图片未标注", "issues": [{"type": "missing", "detail": "存在未标注图片"}]})

    return {"ok": True, "reviewed": reviewed, "passed": passed, "warnings": warnings,
            "warning_count": len(warnings), "iou_threshold": iou_thresh}


def batch_annotate(project_id: str):
    """批量标注：将已标注图片的标注复制到尺寸相同的未标注图片。"""
    init_db()
    db = _get_db()
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    annotated = [i for i in items if json.loads(i["annotations"])]
    unannotated = [i for i in items if not json.loads(i["annotations"])]

    copied = 0
    for src in annotated:
        src_anns = json.loads(src["annotations"])
        for dst in unannotated:
            if dst["width"] == src["width"] and dst["height"] == src["height"]:
                db.execute("UPDATE annotate_items SET annotations=?, status='annotated' WHERE id=?",
                           (json.dumps(src_anns), dst["id"]))
                copied += 1
    if copied > 0:
        db.execute("UPDATE annotate_projects SET annotated_count = annotated_count + ?, updated_at = ? WHERE id = ?",
                   (copied, time.time(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "copied": copied, "source_count": len(annotated),
            "message": f"已复制 {copied} 条标注（从 {len(annotated)} 张已标注图片）"}


def quality_report(project_id: str):
    """生成标注质量统计报告。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=?", (project_id,)).fetchall()
    classes = json.loads(proj["classes"]) if proj["classes"] else []
    db.close()

    total = len(items)
    annotated = sum(1 for i in items if json.loads(i["annotations"]))
    pending = total - annotated

    class_dist = {}
    total_anns = 0
    for item in items:
        for ann in json.loads(item["annotations"]):
            cid = ann.get("class_id", 0)
            cname = classes[cid] if cid < len(classes) else f"class_{cid}"
            class_dist[cname] = class_dist.get(cname, 0) + 1
            total_anns += 1

    avg_anns = total_anns / annotated if annotated > 0 else 0
    progress = annotated / total * 100 if total > 0 else 0

    sizes = [json.loads(i["annotations"]).__len__() for i in items]
    max_anns = max(sizes) if sizes else 0
    min_anns = min(s for s in sizes if s > 0) if any(s > 0 for s in sizes) else 0

    return {"ok": True, "total_images": total, "annotated": annotated, "pending": pending,
            "progress": round(progress, 1), "total_annotations": total_anns,
            "avg_per_image": round(avg_anns, 1), "max_per_image": max_anns,
            "min_per_image": min_anns, "class_distribution": class_dist,
            "classes": classes, "task_type": proj["task_type"]}


def video_track(project_id: str, tracker: str = "bytetrack", frame_interval: int = 5):
    """配置视频追踪参数。"""
    init_db()
    db = _get_db()
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=? ORDER BY image_name", (project_id,)).fetchall()
    db.close()

    trackers = {
        "bytetrack": {"name": "ByteTrack", "desc": "高性能多目标追踪，适合密集场景"},
        "sort": {"name": "SORT", "desc": "经典卡尔曼滤波追踪，适合稀疏场景"},
        "deepsort": {"name": "DeepSORT", "desc": "深度特征关联追踪，适合遮挡场景"},
    }
    tinfo = trackers.get(tracker, trackers["bytetrack"])

    frame_count = len(items)
    annotated_frames = sum(1 for i in items if json.loads(i["annotations"]))

    return {"ok": True, "tracker": tinfo["name"], "tracker_desc": tinfo["desc"],
            "frame_count": frame_count, "annotated_frames": annotated_frames,
            "frame_interval": frame_interval,
            "message": f"已配置 {tinfo['name']} 追踪器，{frame_count} 帧可用，{annotated_frames} 帧已标注"}


_BOX_COLORS = [
    (0, 255, 0), (255, 0, 0), (0, 0, 255), (255, 255, 0),
    (255, 0, 255), (0, 255, 255), (128, 255, 0), (255, 128, 0),
    (0, 128, 255), (128, 0, 255), (255, 255, 128), (128, 255, 255),
]


def _resolve_image_path(image_path: str, image_name: str) -> str:
    _project_root = os.path.dirname(WORKSPACE_ROOT)
    candidates = [
        image_path,
        os.path.join(_project_root, image_path) if not os.path.isabs(image_path) else image_path,
        os.path.join(WORKSPACE_ROOT, "images", image_name),
        os.path.join(WORKSPACE_ROOT, "annotate_frames", image_name),
    ]
    for p in candidates:
        if p and os.path.exists(p):
            return p
    return ""


def visualize_annotations(project_id: str):
    """可视化标注结果 — 在图片上绘制标注框并返回 base64 图片。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}
    items = db.execute("SELECT * FROM annotate_items WHERE project_id=? ORDER BY image_name", (project_id,)).fetchall()
    classes = json.loads(proj["classes"]) if proj["classes"] else []
    task_type = proj["task_type"]
    db.close()

    try:
        import cv2
        import base64
        import numpy as np
    except ImportError:
        return {"ok": False, "error": "opencv not available"}

    results = []
    for item in items:
        anns = json.loads(item["annotations"])
        img_path = _resolve_image_path(item["image_path"], item["image_name"])
        if not img_path:
            results.append({
                "image_name": item["image_name"],
                "item_id": item["id"],
                "status": item["status"],
                "annotation_count": len(anns),
                "data_url": None,
                "error": "image not found",
            })
            continue

        img = cv2.imread(img_path)
        if img is None:
            results.append({
                "image_name": item["image_name"],
                "item_id": item["id"],
                "status": item["status"],
                "annotation_count": len(anns),
                "data_url": None,
                "error": "cannot read image",
            })
            continue

        h, w = img.shape[:2]
        for ann in anns:
            cid = ann.get("class_id", 0)
            color = _BOX_COLORS[cid % len(_BOX_COLORS)]
            label_text = classes[cid] if cid < len(classes) else f"class_{cid}"

            if "obb" in ann and ann["obb"]:
                pts = ann["obb"]
                if len(pts) >= 4:
                    poly = np.array([[int(p[0]), int(p[1])] for p in pts], dtype=np.int32)
                    cv2.polylines(img, [poly], True, color, 2)
                    cx = int(sum(p[0] for p in pts) / len(pts))
                    cy = int(sum(p[1] for p in pts) / len(pts))
                    cv2.putText(img, label_text, (cx - 20, cy), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
            elif "bbox" in ann:
                x, y, bw, bh = ann["bbox"]
                x, y, bw, bh = int(x), int(y), int(bw), int(bh)
                cv2.rectangle(img, (x, y), (x + bw, y + bh), color, 2)
                cv2.putText(img, label_text, (x, max(y - 5, 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)

            if "segmentation" in ann and ann["segmentation"]:
                # TODO(v1.1): RLE 分割掩码可视化绘制逻辑待开发，当前仅返回占位结构，不用于正式标注交付
                pass

        _, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        data_url = f"data:image/jpeg;base64,{base64.b64encode(buf.tobytes()).decode()}"

        results.append({
            "image_name": item["image_name"],
            "item_id": item["id"],
            "status": item["status"],
            "annotation_count": len(anns),
            "width": w,
            "height": h,
            "data_url": data_url,
            "annotations": anns,
        })

    annotated_count = sum(1 for r in results if r["annotation_count"] > 0)
    return {
        "ok": True,
        "project_id": project_id,
        "project_name": proj["name"],
        "task_type": task_type,
        "classes": classes,
        "total_images": len(results),
        "annotated_images": annotated_count,
        "results": results,
    }

def list_datasets_for_annotate():
    """扫描 workspace/datasets/ 目录，返回可用于标注导入的数据集列表。"""
    import yaml
    ds_root = Path(__file__).resolve().parent.parent / "workspace" / "datasets"
    if not ds_root.exists():
        return {"ok": True, "datasets": []}
    result = []
    for d in sorted(ds_root.iterdir()):
        if not d.is_dir():
            continue
        info = {"name": d.name, "path": str(d)}
        # 读取 data.yaml
        yaml_path = d / "data.yaml"
        classes = []
        if yaml_path.exists():
            try:
                with open(yaml_path, 'r') as yf:
                    yd = yaml.safe_load(yf)
                if yd:
                    nc = yd.get("nc", 0)
                    names = yd.get("names")
                    if isinstance(names, list):
                        classes = names
                    elif isinstance(names, dict):
                        classes = [names[k] for k in sorted(names.keys())]
                    info["nc"] = nc
                    info["task"] = yd.get("task", "detect")
            except Exception:
                pass
        info["classes"] = classes
        # 统计图片数
        img_dir = d / "images"
        train_count = 0
        val_count = 0
        if img_dir.exists():
            for split_dir in img_dir.iterdir():
                if split_dir.is_dir() and split_dir.name in ("train", "val", "test"):
                    cnt = sum(1 for _ in split_dir.glob("*.[jp][pn]g"))
                    if split_dir.name == "train":
                        train_count = cnt
                    elif split_dir.name == "val":
                        val_count = cnt
        info["train_count"] = train_count
        info["val_count"] = val_count
        info["total_count"] = train_count + val_count
        if info["total_count"] > 0:
            result.append(info)
    return {"ok": True, "datasets": result}


def import_from_dataset(dataset_name: str, split: str = "train", max_images: int = 50,
                        task_type: str = "detection", classes: list = None,
                        project_name: str = ""):
    """从服务器已有数据集导入图片到新建标注项目。"""
    import cv2
    init_db()
    ds_root = Path(__file__).resolve().parent.parent / "workspace" / "datasets"
    ds_dir = ds_root / dataset_name
    if not ds_dir.exists():
        return {"ok": False, "error": f"数据集 {dataset_name} 不存在"}

    # 从 data.yaml 读取类别
    if classes is None:
        classes = []
        yaml_path = ds_dir / "data.yaml"
        if yaml_path.exists():
            import yaml
            try:
                with open(yaml_path, 'r') as yf:
                    yd = yaml.safe_load(yf)
                if yd:
                    names = yd.get("names")
                    if isinstance(names, list):
                        classes = names
                    elif isinstance(names, dict):
                        classes = [names[k] for k in sorted(names.keys())]
            except Exception:
                pass
        if not classes:
            classes = ["object"]

    # 创建标注项目
    pname = project_name or f"import_{dataset_name}_{split}"
    cr = create_project(pname, task_type, classes)
    if not cr.get("ok"):
        return cr
    project_id = cr["project_id"]

    # 扫描图片
    img_dir = ds_dir / "images" / split
    if not img_dir.exists():
        # 尝试其他 split
        for alt in ("train", "val", "test"):
            alt_dir = ds_dir / "images" / alt
            if alt_dir.exists():
                img_dir = alt_dir
                break
    if not img_dir.exists():
        return {"ok": False, "error": f"数据集 {dataset_name} 中未找到图片目录 images/{split}"}

    images = sorted([f for f in img_dir.iterdir() if f.suffix.lower() in (".jpg", ".jpeg", ".png")])
    if max_images > 0:
        images = images[:max_images]

    db = _get_db()
    items = []
    for img_path in images:
        img = cv2.imread(str(img_path))
        if img is not None:
            h, w = img.shape[:2]
        else:
            h, w = 0, 0
        item_id = f"IMG-{int(time.time() * 1000) % 10000000}_{img_path.stem[:20]}"
        db.execute(
            "INSERT INTO annotate_items (id, project_id, image_name, image_path, width, height, annotations, status, created_at) VALUES (?,?,?,?,?,?,?,'pending',?)",
            (item_id, project_id, img_path.name, str(img_path), w, h, "[]", time.time()),
        )
        items.append({"id": item_id, "image_name": img_path.name, "width": w, "height": h, "annotations": "[]", "status": "pending"})

    db.execute("UPDATE annotate_projects SET image_count = ?, updated_at = ? WHERE id = ?", (len(items), time.time(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "project_id": project_id, "project_name": pname, "items": items, "imported": len(items)}


def update_description(item_id: str, description: str):
    """更新图片的文本描述。"""
    init_db()
    db = _get_db()
    row = db.execute("SELECT id FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "item not found"}
    db.execute("UPDATE annotate_items SET description=? WHERE id=?", (description, item_id))
    db.commit()
    db.close()
    return {"ok": True}


def auto_describe(item_id: str):
    """自动生成图片文本描述：结合已有标注和YOLO推理结果。"""
    init_db()
    db = _get_db()
    item = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    if not item:
        db.close()
        return {"ok": False, "error": "item not found"}
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (item["project_id"],)).fetchone()
    classes = json.loads(proj["classes"]) if proj and proj["classes"] else []
    anns = json.loads(item["annotations"]) if item["annotations"] else []
    img_path = _resolve_image_path(item["image_path"], item["image_name"])
    img_w = item["width"] or 640
    img_h = item["height"] or 640
    db.close()

    # 用YOLO推理获取具体类别名
    yolo_anns = []
    if img_path and os.path.exists(img_path):
        try:
            yolo_anns = _yolo_infer_for_description(img_path)
        except Exception:
            pass

    # 总是优先用YOLO推理结果（能给出具体类别名如car/person等）
    coco_names = _get_coco_names()
    if yolo_anns:
        use_anns = yolo_anns
        effective_classes = coco_names
    elif anns:
        use_anns = anns
        effective_classes = classes if classes else coco_names
    else:
        use_anns = []
        effective_classes = classes if classes else coco_names

    parts = []

    if use_anns:
        # 按类别分组统计
        class_details = {}
        for ann in use_anns:
            cid = ann.get("class_id", 0)
            cname = effective_classes[cid] if cid < len(effective_classes) else ann.get("class_name", f"class_{cid}")
            if cname not in class_details:
                class_details[cname] = {"count": 0, "sizes": [], "positions": []}
            class_details[cname]["count"] += 1
            bbox = ann.get("bbox")
            if bbox and len(bbox) >= 4:
                w, h = bbox[2], bbox[3]
                area = w * h
                class_details[cname]["sizes"].append(area)
                cx = (bbox[0] + w / 2) / img_w if img_w > 0 else 0.5
                cy = (bbox[1] + h / 2) / img_h if img_h > 0 else 0.5
                pos = _position_desc(cx, cy)
                class_details[cname]["positions"].append(pos)

        total = len(use_anns)
        obj_list = []
        for cname, info in sorted(class_details.items(), key=lambda x: -x[1]["count"]):
            count = info["count"]
            avg_area = sum(info["sizes"]) / len(info["sizes"]) if info["sizes"] else 0
            size_desc = _size_desc(avg_area, img_w * img_h)
            pos_set = list(set(info["positions"]))
            pos_str = "、".join(pos_set[:3])
            if count == 1:
                obj_list.append(f"1个{cname}（{size_desc}，位于图片{pos_str}）")
            else:
                obj_list.append(f"{count}个{cname}（{size_desc}，分布在图片{pos_str}）")

        scene = _infer_scene(class_details)

        parts.append(f"这是一张尺寸为{img_w}x{img_h}像素的图片。")
        source = "YOLO模型自动检测" if yolo_anns else "已有标注"
        parts.append(f"通过{source}，图片中共发现{total}个目标对象，分别是{'、'.join(obj_list)}。")
        if scene:
            parts.append(f"从检测结果来看，这是一张{scene}。")
    else:
        parts.append(f"这是一张尺寸为{img_w}x{img_h}像素的图片，暂未检测到任何目标对象，请手动标注。")

    description = " ".join(parts)

    # 保存到数据库
    db = _get_db()
    db.execute("UPDATE annotate_items SET description=? WHERE id=?", (description, item_id))
    db.commit()
    db.close()
    return {"ok": True, "description": description}


def _position_desc(cx: float, cy: float) -> str:
    h_pos = "左" if cx < 0.33 else ("右" if cx > 0.67 else "中")
    v_pos = "上" if cy < 0.33 else ("下" if cy > 0.67 else "中")
    if h_pos == "中" and v_pos == "中":
        return "中央"
    if h_pos == "中":
        return f"{v_pos}部"
    if v_pos == "中":
        return f"{h_pos}侧"
    return f"{v_pos}{h_pos}"


def _size_desc(area: float, img_area: float) -> str:
    ratio = area / img_area if img_area > 0 else 0
    if ratio < 0.01:
        return "小目标"
    elif ratio < 0.05:
        return "中等目标"
    elif ratio < 0.2:
        return "较大目标"
    else:
        return "大目标"


def _infer_scene(class_details: dict) -> str:
    names = set(class_details.keys())
    vehicle_types = {"car", "truck", "bus", "motorcycle", "bicycle", "train", "boat"}
    person_types = {"person", "pedestrian", "rider", "cyclist"}
    animal_types = {"bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"}
    indoor_types = {"chair", "couch", "bed", "dining table", "toilet", "tv", "laptop", "keyboard", "mouse", "remote", "cell phone", "microwave", "oven", "sink", "refrigerator"}

    if names & vehicle_types and names & person_types:
        return "交通场景，包含车辆和行人"
    elif names & vehicle_types:
        vehicle_count = sum(class_details[v]["count"] for v in names & vehicle_types)
        return f"交通场景，以车辆为主（共{vehicle_count}辆）"
    elif names & person_types:
        return "人物活动场景"
    elif names & animal_types:
        return "动物场景"
    elif names & indoor_types:
        return "室内场景"
    elif names & {"traffic light", "stop sign", "fire hydrant", "parking meter"}:
        return "交通设施场景"
    return ""


def _get_coco_names():
    return ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat",
        "traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog",
        "horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella",
        "handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite",
        "baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle",
        "wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich",
        "orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch",
        "potted plant","bed","dining table","toilet","tv","laptop","mouse","remote",
        "keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book",
        "clock","vase","scissors","teddy bear","hair drier","toothbrush"]


def _yolo_infer_for_description(img_path: str):
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:
        from tools.yolo_runner import do_infer
        result = do_infer(img_path, conf=0.25, imgsz=640, model_name="yolo11s.pt")
        if result.get("ok") and result.get("boxes"):
            anns = []
            for box in result["boxes"]:
                anns.append({
                    "class_id": box.get("cls", 0),
                    "class_name": box.get("label", ""),
                    "bbox": [box.get("x1", 0), box.get("y1", 0), box.get("x2", 0) - box.get("x1", 0), box.get("y2", 0) - box.get("y1", 0)],
                    "type": "box",
                })
            return anns
    except Exception:
        pass
    return []



def auto_annotate_images(project_id: str, model_name: str = "yolo11n.pt", conf: float = 0.25, imgsz: int = 640, iou: float = 0.45, only_pending: bool = True, username: str = "ai-auto"):
    """批量AI自动标注：用YOLO模型对项目内未标注图片自动检测并保存标注。"""
    init_db()
    db = _get_db()
    proj = db.execute("SELECT * FROM annotate_projects WHERE id=?", (project_id,)).fetchone()
    if not proj:
        db.close()
        return {"ok": False, "error": "project not found"}

    if only_pending:
        items = db.execute(
            "SELECT * FROM annotate_items WHERE project_id=? AND status='pending' ORDER BY created_at",
            (project_id,)
        ).fetchall()
    else:
        items = db.execute(
            "SELECT * FROM annotate_items WHERE project_id=? ORDER BY created_at",
            (project_id,)
        ).fetchall()
    db.close()

    if not items:
        return {"ok": False, "error": "没有待标注的图片（如需重新标注已标注图片，请勾选强制重新标注）"}

    # If not only_pending (force mode), clear existing annotations first
    if not only_pending:
        db = _get_db()
        for item in items:
            db.execute("DELETE FROM annotate_annotations WHERE item_id=?", (item["id"],))
            db.execute("UPDATE annotate_items SET status='pending' WHERE id=?", (item["id"],))
        db.commit()
        db.close()

    try:
        import sys as _sys
        _sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from tools.yolo_runner import do_infer
    except Exception as e:
        return {"ok": False, "error": f"无法加载推理模块: {e}"}

    project_classes = json.loads(proj["classes"]) if proj["classes"] else []
    task_type = proj["task_type"] or "detection"

    annotated_count = 0
    skipped_count = 0
    total_boxes = 0
    details = []
    errors = []

    for item in items:
        img_path = _resolve_image_path(item["image_path"], item["image_name"])
        if not img_path:
            skipped_count += 1
            errors.append({"image": item["image_name"], "error": "图片文件不存在"})
            continue

        try:
            result = do_infer(img_path, conf=conf, imgsz=imgsz, model_name=model_name, iou=iou)
            if not result.get("ok"):
                skipped_count += 1
                errors.append({"image": item["image_name"], "error": "推理失败"})
                continue

            boxes = result.get("boxes", [])
            is_obb = result.get("is_obb", False)

            annotations = []
            for box in boxes:
                x1, y1, x2, y2 = box["x1"], box["y1"], box["x2"], box["y2"]
                w = x2 - x1
                h = y2 - y1
                label = box.get("label", "unknown")
                cls_id = box.get("cls", 0)

                matched_class_id = cls_id
                if project_classes:
                    if label in project_classes:
                        matched_class_id = project_classes.index(label)
                    else:
                        continue

                ann = {
                    "class_id": matched_class_id,
                    "label": label,
                    "bbox": [round(x1, 1), round(y1, 1), round(w, 1), round(h, 1)],
                    "conf": box.get("conf", 0),
                }

                if is_obb and "obb" in box:
                    ann["obb"] = box["obb"]
                    ann["angle"] = 0

                annotations.append(ann)

            if annotations:
                save_result = save_annotation(item["id"], annotations, username=username)
                if save_result.get("ok"):
                    annotated_count += 1
                    total_boxes += len(annotations)
                    details.append({
                        "image": item["image_name"],
                        "boxes": len(annotations),
                        "labels": list(set(a["label"] for a in annotations))
                    })
                else:
                    skipped_count += 1
                    errors.append({"image": item["image_name"], "error": save_result.get("error", "保存失败")})
            else:
                skipped_count += 1
                details.append({"image": item["image_name"], "boxes": 0, "labels": []})

        except Exception as e:
            skipped_count += 1
            errors.append({"image": item["image_name"], "error": str(e)})

    return {
        "ok": True,
        "project_id": project_id,
        "model": model_name,
        "total_images": len(items),
        "annotated": annotated_count,
        "skipped": skipped_count,
        "total_boxes": total_boxes,
        "avg_boxes": round(total_boxes / annotated_count, 2) if annotated_count > 0 else 0,
        "details": details,
        "errors": errors,
    }
