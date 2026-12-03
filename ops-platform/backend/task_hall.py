"""任务大厅 —— 众包标注/采集任务发布、认领、提交、验收。"""
import os
import json
import time
import sqlite3
from pathlib import Path

from config.path_config import SEED_SAMPLES

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "task_hall.db")


def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            desc TEXT,
            task_type TEXT NOT NULL,
            category TEXT,
            budget REAL DEFAULT 0,
            deadline REAL,
            total_items INTEGER DEFAULT 0,
            completed_items INTEGER DEFAULT 0,
            status TEXT DEFAULT 'open',
            publisher TEXT DEFAULT 'anonymous',
            assignee TEXT,
            reward_per_item REAL DEFAULT 0,
            difficulty TEXT DEFAULT 'normal',
            tags TEXT,
            created_at REAL,
            assigned_at REAL,
            submitted_at REAL,
            reviewed_at REAL,
            review_comment TEXT,
            rating INTEGER
        )
    """)
    db.execute("""
        CREATE TABLE IF NOT EXISTS task_submissions (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            submitter TEXT NOT NULL,
            result_data TEXT,
            item_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'submitted',
            created_at REAL,
            reviewed_at REAL,
            review_comment TEXT,
            rating INTEGER
        )
    """)
    try:
        db.execute("ALTER TABLE tasks ADD COLUMN linked_module TEXT")
    except Exception:
        pass
    try:
        db.execute("ALTER TABLE tasks ADD COLUMN participants INTEGER DEFAULT 0")
    except Exception:
        pass
    try:
        db.execute("ALTER TABLE tasks ADD COLUMN max_participants INTEGER DEFAULT 1")
    except Exception:
        pass
    db.commit()
    db.close()


def seed_sample_tasks():
    """创建示例任务，覆盖标注/训练/算子/数据转换等多种类型。"""
    if not SEED_SAMPLES:
        return {"ok": True, "message": "示例任务已禁用（设置 ASCEND_SEED_SAMPLES=true 启用）", "count": 0}
    init_db()
    db = _get_db()
    existing = db.execute("SELECT COUNT(*) as cnt FROM tasks").fetchone()["cnt"]
    if existing >= 5:
        db.close()
        return {"ok": True, "message": "已有足够示例任务", "count": existing}
    now = time.time()
    samples = [
        {"title": "[示例] 无人机航拍目标检测标注", "desc": "标注无人机航拍图像中的车辆和行人，要求边界框紧贴目标，置信度>0.8", "task_type": "annotate_detection", "category": "目标检测", "budget": 500, "total_items": 200, "difficulty": "normal", "tags": ["无人机", "检测"], "linked_module": "data-annotate", "status": "assigned", "completed_items": 80},
        {"title": "[示例] COCO→YOLO 格式批量转换", "desc": "将 COCO JSON 标注格式转换为 YOLO TXT 格式，共 12800 张图片", "task_type": "data_convert", "category": "数据转换", "budget": 200, "total_items": 12800, "difficulty": "easy", "tags": ["COCO", "YOLO", "格式转换"], "linked_module": "data-convert", "status": "open", "completed_items": 0},
        {"title": "[示例] YOLOv8 模型训练", "desc": "在国产算力设备上训练 YOLOv8n 模型，数据集 COCO8，epochs=50", "task_type": "model_train", "category": "模型训练", "budget": 1000, "total_items": 50, "difficulty": "normal", "tags": ["YOLOv8", "国产算力", "训练"], "linked_module": "training", "status": "assigned", "completed_items": 30},
        {"title": "[示例] Add 算子 CANN 开发", "desc": "开发 Element-wise Add 自定义算子，支持 FP16/FP32，含 Tiling 策略", "task_type": "operator_dev", "category": "算子开发", "budget": 800, "total_items": 1, "difficulty": "hard", "tags": ["CANN", "Add", "算子"], "linked_module": "operator", "status": "open", "completed_items": 0},
        {"title": "[示例] 遥感图像旋转目标标注", "desc": "标注 DOTA 遥感图像中的飞机、船舶、车辆，使用旋转边界框", "task_type": "annotate_obb", "category": "旋转目标检测", "budget": 1200, "total_items": 500, "difficulty": "hard", "tags": ["遥感", "DOTA", "OBB"], "linked_module": "data-annotate", "status": "open", "completed_items": 0},
        {"title": "[示例] 模型量化压缩 INT8", "desc": "将 YOLOv8n 模型量化为 INT8 精度，目标推理速度提升 2x", "task_type": "model_compress", "category": "模型压缩", "budget": 300, "total_items": 1, "difficulty": "normal", "tags": ["量化", "INT8", "压缩"], "linked_module": "model-compress", "status": "submitted", "completed_items": 1},
        {"title": "[示例] 数据增强 Mosaic+MixUp", "desc": "对训练集执行 Mosaic 拼接和 MixUp 混合增强，扩充 5 倍数据量", "task_type": "data_convert", "category": "数据转换", "budget": 150, "total_items": 5000, "difficulty": "easy", "tags": ["增强", "Mosaic", "MixUp"], "linked_module": "data-convert", "status": "completed", "completed_items": 5000},
        {"title": "[示例] 端侧部署 Atlas 200 验证", "desc": "将训练好的模型转换为 OM 格式，在 Atlas 200 上验证推理性能", "task_type": "model_deploy", "category": "模型部署", "budget": 400, "total_items": 1, "difficulty": "expert", "tags": ["Atlas200", "OM", "部署"], "linked_module": "model-deploy", "status": "open", "completed_items": 0},
        {"title": "[示例] 标注质量 AI 审核", "desc": "使用 AI 自动检测标注质量：重叠框、超出边界、类别错误", "task_type": "review", "category": "数据审核", "budget": 100, "total_items": 600, "difficulty": "easy", "tags": ["AI审核", "质量"], "linked_module": "data-annotate", "status": "completed", "completed_items": 600},
        {"title": "[示例] NPU 仿真验证 mAP 测试", "desc": "在 NPU 上运行 model.val() 验证模型精度，目标 mAP50>0.5", "task_type": "sim_verify", "category": "仿真验证", "budget": 200, "total_items": 1, "difficulty": "normal", "tags": ["NPU", "mAP", "验证"], "linked_module": "model-deploy", "status": "assigned", "completed_items": 0},
    ]
    for i, s in enumerate(samples):
        task_id = f"SEED-{int(now) % 100000}-{i}"
        try:
            db.execute(
                """INSERT OR IGNORE INTO tasks (id, title, desc, task_type, category, budget, deadline,
                   total_items, completed_items, status, publisher, reward_per_item, difficulty,
                   tags, linked_module, created_at)
                   VALUES (?,?,?,?,?,?,0,?,?,?,'admin',0,?,?,?,?)""",
                (task_id, s["title"], s["desc"], s["task_type"], s["category"],
                 s["budget"], s["total_items"], s["completed_items"], s["status"],
                 s["difficulty"], json.dumps(s["tags"], ensure_ascii=False), s["linked_module"], now - i * 100),
            )
        except Exception:
            pass
    db.commit()
    count = db.execute("SELECT COUNT(*) as cnt FROM tasks").fetchone()["cnt"]
    db.close()
    return {"ok": True, "message": f"已创建示例任务", "count": count}


def seed_showcase_tasks():
    """创建6个展示用任务（幂等，固定ID直接覆盖），覆盖标注/算子/转换/训练等类别。"""
    init_db()
    db = _get_db()
    now = time.time()
    samples = [
        {"id": "SHOW-01", "title": "API一致性开发", "desc": "对标官方API行为，开发设备自研算子并验证与通用算子侧结果一致性（cosine>0.999）。", "task_type": "operator_dev", "category": "算子开发", "budget": 1600, "total_items": 3, "completed_items": 1, "difficulty": "expert", "tags": ["自研算子", "API", "一致性"], "linked_module": "operator", "status": "open", "participants": 1, "max_participants": 2, "publisher": "admin"},
        {"id": "SHOW-02", "title": "无人机航拍目标检测标注", "desc": "标注无人机航拍图像中的车辆、行人、建筑物，要求边界框紧贴目标，覆盖白天/夜晚场景。", "task_type": "annotate_detection", "category": "目标检测", "budget": 800, "total_items": 500, "completed_items": 120, "difficulty": "normal", "tags": ["无人机", "检测", "航拍"], "linked_module": "data-annotate", "status": "open", "participants": 2, "max_participants": 5, "publisher": "admin"},
        {"id": "SHOW-03", "title": "智能驾驶语义分割标注", "desc": "对自动驾驶场景图像做像素级语义分割标注，类别包含道路、车辆、行人、交通标志等。", "task_type": "annotate_segmentation", "category": "语义分割", "budget": 1400, "total_items": 800, "completed_items": 320, "difficulty": "hard", "tags": ["自动驾驶", "分割"], "linked_module": "data-annotate", "status": "open", "participants": 1, "max_participants": 3, "publisher": "admin"},
        {"id": "SHOW-04", "title": "COCO→YOLO 格式批量转换", "desc": "将 COCO JSON 标注批量转换为 YOLO TXT 格式，并自动划分 train/val 数据集。", "task_type": "data_convert", "category": "数据转换", "budget": 300, "total_items": 12800, "completed_items": 6400, "difficulty": "easy", "tags": ["COCO", "YOLO", "格式转换"], "linked_module": "data-convert", "status": "open", "participants": 3, "max_participants": 4, "publisher": "admin"},
        {"id": "SHOW-05", "title": "YOLOv8 训练调优", "desc": "在国产算力设备上训练 YOLOv8n 并调优超参：学习率、批大小、数据增强，目标 mAP50>0.85。", "task_type": "model_train", "category": "模型训练", "budget": 1500, "total_items": 120, "completed_items": 60, "difficulty": "hard", "tags": ["YOLOv8", "国产算力", "训练"], "linked_module": "training", "status": "open", "participants": 1, "max_participants": 2, "publisher": "admin"},
        {"id": "SHOW-06", "title": "Add 算子 CANN 开发", "desc": "开发 Element-wise Add 自定义算子，支持 FP16/FP32 双精度与 Tiling 策略，性能对标社区最优。", "task_type": "operator_dev", "category": "算子开发", "budget": 1000, "total_items": 2, "completed_items": 0, "difficulty": "hard", "tags": ["CANN", "Add", "算子"], "linked_module": "operator", "status": "open", "participants": 0, "max_participants": 4, "publisher": "admin"},
    ]
    for s in samples:
        db.execute(
            "INSERT OR REPLACE INTO tasks (id, title, desc, task_type, category, budget, deadline, "
            "total_items, completed_items, status, publisher, assignee, reward_per_item, difficulty, "
            "tags, linked_module, created_at, participants, max_participants) "
            "VALUES (?,?,?,?,?,?,0,?,?,?,?,NULL,0,?,?,?,?,?,?)",
            (s["id"], s["title"], s["desc"], s["task_type"], s["category"],
             s["budget"], s["total_items"], s["completed_items"], s["status"], s["publisher"],
             s["difficulty"], json.dumps(s["tags"], ensure_ascii=False), s["linked_module"],
             now - 600, s["participants"], s["max_participants"]),
        )
    db.commit()
    db.close()
    return {"ok": True, "message": "已创建6个展示任务", "count": len(samples)}


TASK_TYPES = [
    {"key": "annotate_detection", "name": "目标检测标注", "icon": "aim", "desc": "画水平边界框，标注目标位置和类别", "module": "data-annotate"},
    {"key": "annotate_obb", "name": "旋转目标标注", "icon": "border-outer", "desc": "画旋转边界框，适用于遥感/无人机图像", "module": "data-annotate"},
    {"key": "annotate_segmentation", "name": "语义分割标注", "icon": "highlight", "desc": "像素级分割标注", "module": "data-annotate"},
    {"key": "annotate_keypoint", "name": "关键点标注", "icon": "dot", "desc": "标注人体/物体关键点", "module": "data-annotate"},
    {"key": "annotate_classification", "name": "图像分类标注", "icon": "tags", "desc": "为图片分配类别标签", "module": "data-annotate"},
    {"key": "collect_images", "name": "图像采集", "icon": "camera", "desc": "按要求采集指定场景图像", "module": "data-market"},
    {"key": "collect_videos", "name": "视频采集", "icon": "video-camera", "desc": "按要求采集指定场景视频", "module": "data-annotate"},
    {"key": "review", "name": "数据审核", "icon": "audit", "desc": "审核标注结果质量", "module": "data-annotate"},
    {"key": "model_train", "name": "模型训练", "icon": "fire", "desc": "在 NPU 上训练 YOLO 检测模型", "module": "training"},
    {"key": "operator_dev", "name": "算子开发", "icon": "code", "desc": "CANN 自定义算子开发与优化", "module": "operator"},
    {"key": "data_convert", "name": "数据转换", "icon": "swap", "desc": "COCO/YOLO/DOTA 格式互转与增强", "module": "data-convert"},
    {"key": "model_compress", "name": "模型压缩", "icon": "compress", "desc": "量化/剪枝/蒸馏模型压缩", "module": "model-compress"},
    {"key": "model_deploy", "name": "模型部署", "icon": "rocket", "desc": "模型转换与端侧部署验证", "module": "model-deploy"},
    {"key": "sim_verify", "name": "仿真验证", "icon": "experiment", "desc": "NPU 推理测试与精度验证", "module": "model-deploy"},
]

MODULE_LINKS = {
    "data-annotate": {"name": "数据标注", "path": "/data-annotate", "desc": "跳转到数据标注模块进行标注作业"},
    "data-market": {"name": "数据集广场", "path": "/data-market", "desc": "跳转到数据集广场选择数据集"},
    "data-convert": {"name": "数据转换", "path": "/data-convert", "desc": "跳转到数据转换模块处理数据"},
    "training": {"name": "训练管理", "path": "/training", "desc": "跳转到训练管理启动模型训练"},
    "operator": {"name": "算子工作台", "path": "/operator", "desc": "跳转到算子工作台开发算子"},
    "model-compress": {"name": "模型压缩", "path": "/model-compress", "desc": "跳转到模型压缩模块"},
    "model-deploy": {"name": "模型部署", "path": "/model-deploy", "desc": "跳转到模型部署模块"},
}

CATEGORIES = ["目标检测", "旋转目标检测", "语义分割", "图像分类", "关键点", "图像采集", "视频采集", "数据审核", "模型训练", "算子开发", "数据转换", "模型压缩", "模型部署", "仿真验证", "其他"]


def list_tasks(status: str = "", task_type: str = "", category: str = "", keyword: str = "", sort: str = "newest") -> dict:
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM tasks ORDER BY created_at DESC").fetchall()
    db.close()
    tasks = [dict(r) for r in rows]
    if status:
        tasks = [t for t in tasks if t["status"] == status]
    if task_type:
        tasks = [t for t in tasks if t["task_type"] == task_type]
    if category:
        tasks = [t for t in tasks if t.get("category") == category]
    if keyword:
        kw = keyword.lower()
        tasks = [t for t in tasks if kw in t.get("title", "").lower() or kw in t.get("desc", "").lower()]
    if sort == "budget":
        tasks.sort(key=lambda t: t.get("budget", 0), reverse=True)
    elif sort == "deadline":
        tasks.sort(key=lambda t: t.get("deadline") or 9999999999)
    elif sort == "popular":
        tasks.sort(key=lambda t: t.get("completed_items", 0), reverse=True)
    for t in tasks:
        if t.get("tags"):
            try:
                t["tags_list"] = json.loads(t["tags"])
            except Exception:
                t["tags_list"] = []
        else:
            t["tags_list"] = []
        module_key = t.get("linked_module", "")
        if module_key and module_key in MODULE_LINKS:
            t["module_info"] = MODULE_LINKS[module_key]
        else:
            tt = next((tt for tt in TASK_TYPES if tt["key"] == t.get("task_type")), None)
            if tt and tt.get("module") in MODULE_LINKS:
                t["linked_module"] = tt["module"]
                t["module_info"] = MODULE_LINKS[tt["module"]]
            else:
                t["module_info"] = None
    return {"ok": True, "tasks": tasks, "total": len(tasks)}


def get_module_links() -> dict:
    return {"ok": True, "modules": MODULE_LINKS}


def get_task(task_id: str) -> dict:
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "task not found"}
    task = dict(row)
    if task.get("tags"):
        try:
            task["tags_list"] = json.loads(task["tags"])
        except Exception:
            task["tags_list"] = []
    else:
        task["tags_list"] = []
    return {"ok": True, "task": task}


def create_task(title: str, desc: str = "", task_type: str = "annotate_detection",
                category: str = "", budget: float = 0, total_items: int = 0,
                deadline: float = 0, reward_per_item: float = 0, difficulty: str = "normal",
                tags: list = None, publisher: str = "anonymous") -> dict:
    init_db()
    task_id = f"TASK-{int(time.time()) % 1000000}"
    now = time.time()
    db = _get_db()
    db.execute(
        """INSERT INTO tasks (id, title, desc, task_type, category, budget, deadline,
           total_items, completed_items, status, publisher, reward_per_item, difficulty,
           tags, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (task_id, title, desc, task_type, category or _infer_category(task_type),
         budget, deadline or 0, total_items, 0, "open", publisher,
         reward_per_item, difficulty, json.dumps(tags or [], ensure_ascii=False), now),
    )
    db.commit()
    db.close()
    return {"ok": True, "task_id": task_id, "message": f"任务 {title} 已发布"}


def assign_task(task_id: str, assignee: str = "current_user") -> dict:
    init_db()
    db = _get_db()
    row = db.execute("SELECT status FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "task not found"}
    if row["status"] != "open":
        db.close()
        return {"ok": False, "error": f"task is {row['status']}, cannot assign"}
    now = time.time()
    db.execute("UPDATE tasks SET status='assigned', assignee=?, assigned_at=? WHERE id=?",
               (assignee, now, task_id))
    db.commit()
    db.close()
    return {"ok": True, "task_id": task_id, "message": "任务已认领"}


def submit_task(task_id: str, result_data: str = "", item_count: int = 0, submitter: str = "current_user") -> dict:
    init_db()
    db = _get_db()
    row = db.execute("SELECT status FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "task not found"}
    if row["status"] != "assigned":
        db.close()
        return {"ok": False, "error": f"task is {row['status']}, cannot submit"}
    if not isinstance(result_data, str):
        result_data = json.dumps(result_data, ensure_ascii=False)
    now = time.time()
    sub_id = f"SUB-{int(now) % 1000000}"
    db.execute(
        "INSERT INTO task_submissions (id, task_id, submitter, result_data, item_count, status, created_at) VALUES (?,?,?,?,?,?,?)",
        (sub_id, task_id, submitter, result_data, item_count, "submitted", now),
    )
    db.execute("UPDATE tasks SET status='submitted', submitted_at=?, completed_items=? WHERE id=?",
               (now, item_count, task_id))
    db.commit()
    db.close()
    return {"ok": True, "submission_id": sub_id, "message": "任务已提交，等待验收"}


def review_task(task_id: str, passed: bool = True, comment: str = "", rating: int = 5) -> dict:
    init_db()
    db = _get_db()
    row = db.execute("SELECT status FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "task not found"}
    if row["status"] != "submitted":
        db.close()
        return {"ok": False, "error": f"task is {row['status']}, cannot review"}
    now = time.time()
    new_status = "completed" if passed else "rejected"
    db.execute("UPDATE tasks SET status=?, reviewed_at=?, review_comment=?, rating=? WHERE id=?",
               (new_status, now, comment, rating, task_id))
    db.execute("UPDATE task_submissions SET status=?, reviewed_at=?, review_comment=?, rating=? WHERE task_id=?",
               (new_status, now, comment, rating, task_id))
    db.commit()
    db.close()
    return {"ok": True, "task_id": task_id, "message": "验收完成"}


def list_submissions(task_id: str = "") -> dict:
    init_db()
    db = _get_db()
    if task_id:
        rows = db.execute("SELECT * FROM task_submissions WHERE task_id=? ORDER BY created_at DESC", (task_id,)).fetchall()
    else:
        rows = db.execute("SELECT * FROM task_submissions ORDER BY created_at DESC LIMIT 100").fetchall()
    db.close()
    return {"ok": True, "submissions": [dict(r) for r in rows]}


def task_stats() -> dict:
    init_db()
    db = _get_db()
    rows = db.execute("SELECT status, COUNT(*) as cnt, SUM(budget) as total_budget FROM tasks GROUP BY status").fetchall()
    db.close()
    stats = {}
    total_budget = 0
    for r in rows:
        stats[r["status"]] = r["cnt"]
        total_budget += r["total_budget"] or 0
    stats["total"] = sum(stats.values())
    stats["total_budget"] = total_budget
    return {"ok": True, "stats": stats}


def _infer_category(task_type: str) -> str:
    mapping = {
        "annotate_detection": "目标检测",
        "annotate_obb": "旋转目标检测",
        "annotate_segmentation": "语义分割",
        "annotate_classification": "图像分类",
        "annotate_keypoint": "关键点",
        "collect_images": "图像采集",
        "collect_videos": "视频采集",
        "review": "数据审核",
        "model_train": "模型训练",
        "operator_dev": "算子开发",
        "data_convert": "数据转换",
        "model_compress": "模型压缩",
        "model_deploy": "模型部署",
        "sim_verify": "仿真验证",
    }
    return mapping.get(task_type, "其他")