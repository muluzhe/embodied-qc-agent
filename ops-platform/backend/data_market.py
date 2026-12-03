"""数据市场管理 —— 数据集列表/详情/导入。"""
import os
import json
import time
import sqlite3
import threading
from pathlib import Path

from config.path_config import DEBUG_LOG_PATH

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "market.db")

_import_progress = {}

def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS imported_datasets (
            id TEXT PRIMARY KEY,
            dataset_id TEXT,
            name TEXT,
            source TEXT,
            status TEXT DEFAULT 'imported',
            local_path TEXT,
            created_at REAL
        )
    """)
    db.commit()
    db.close()

DATASETS = [
    {
        "id": "coco8-detect",
        "name": "COCO8 检测",
        "category": "目标检测",
        "desc": "COCO 8张真实图片目标检测，80类",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "YOLO",
        "source": "real",
        "url": "",
        "tags": ['检测', 'COCO', 'HBB'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "coco8-seg-real",
        "name": "COCO8 分割",
        "category": "实例分割",
        "desc": "COCO 8张真实图片实例分割，80类",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "YOLO",
        "source": "real",
        "url": "",
        "tags": ['分割', 'COCO', '实例'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "coco8-pose-real",
        "name": "COCO8 姿态",
        "category": "关键点检测",
        "desc": "COCO 8张真实图片人体关键点，17关键点",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "YOLO",
        "source": "real",
        "url": "",
        "tags": ['姿态', 'COCO', '关键点'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "dota8-obb-real",
        "name": "DOTA8 旋转检测",
        "category": "旋转目标检测",
        "desc": "DOTA 8张真实遥感图片OBB标注",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "YOLO-OBB",
        "source": "real",
        "url": "",
        "tags": ['遥感', 'OBB', 'DOTA'],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "sign-digits-cls",
        "name": "手势数字分类",
        "category": "图像分类",
        "desc": "真实手势数字分类，10类，2062张",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "classify",
        "source": "real",
        "url": "",
        "tags": ['分类', '手势', '数字'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "nyu-depth-real",
        "name": "NYU 深度估计",
        "category": "深度估计",
        "desc": "NYU Depth V2 真实RGB-D深度估计，9对",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "RGB-D",
        "source": "real",
        "url": "",
        "tags": ['深度', 'RGB-D', 'NYU'],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },
    {
        "id": "embodied-ai-data",
        "name": "具身智能 PushT",
        "category": "具身智能",
        "desc": "LeRobot PushT 真实具身智能，206 episodes，VLA格式",
        "image_count": 0,
        "annotation_count": 0,
        "classes": 0,
        "size_gb": 0,
        "format": "LeRobot",
        "source": "real",
        "url": "",
        "tags": ['具身智能', 'VLA', 'PushT'],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v1.0", "desc": "真实数据", "size_gb": 0}],
        "popularity": "推荐",
    },

    {
        "id": "visdrone-mini",
        "name": "VisDrone-Mini",
        "category": "目标检测",
        "desc": "VisDrone 无人机视角目标检测子集，9 类，含小目标",
        "image_count": 16,
        "annotation_count": 16,
        "classes": 9,
        "size_gb": 0.005,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['无人机', '检测', '小目标'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.005}],
        "popularity": "推荐",
    },
    {
        "id": "dota-obb-sample",
        "name": "DOTA-OBB 样例",
        "category": "旋转目标检测",
        "desc": "DOTA 遥感旋转目标检测样例，15 类，OBB 标注",
        "image_count": 13,
        "annotation_count": 13,
        "classes": 15,
        "size_gb": 0.004,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['遥感', 'OBB', '旋转框'],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.004}],
        "popularity": "推荐",
    },
    {
        "id": "coco-seg-sample",
        "name": "COCO 分割样例",
        "category": "语义分割",
        "desc": "COCO 语义分割样例，10 类，像素级标注",
        "image_count": 18,
        "annotation_count": 18,
        "classes": 10,
        "size_gb": 0.005,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['分割', '像素级', 'COCO'],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.005}],
        "popularity": "推荐",
    },
    {
        "id": "coco-pose-sample",
        "name": "COCO 姿态样例",
        "category": "关键点检测",
        "desc": "COCO 人体关键点检测样例，17 关键点",
        "image_count": 13,
        "annotation_count": 13,
        "classes": 1,
        "size_gb": 0.004,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['姿态', '关键点', '人体'],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.004}],
        "popularity": "推荐",
    },
    {
        "id": "coco-cls-sample",
        "name": "图像分类样例",
        "category": "图像分类",
        "desc": "图像分类样例，10 类",
        "image_count": 26,
        "annotation_count": 26,
        "classes": 10,
        "size_gb": 0.008,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['分类', '图像'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.008}],
        "popularity": "推荐",
    },
    {
        "id": "depth-est-sample",
        "name": "深度估计样例",
        "category": "深度估计",
        "desc": "单目深度估计样例，RGB-D 场景",
        "image_count": 10,
        "annotation_count": 10,
        "classes": 1,
        "size_gb": 0.003,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['深度', 'RGB-D', '单目'],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.003}],
        "popularity": "推荐",
    },
    {
        "id": "face-detect-sample",
        "name": "人脸检测样例",
        "category": "目标检测",
        "desc": "WiderFace 人脸检测样例，1 类",
        "image_count": 20,
        "annotation_count": 20,
        "classes": 1,
        "size_gb": 0.006,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['人脸', '检测', 'WiderFace'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.006}],
        "popularity": "推荐",
    },
    {
        "id": "vehicle-detect-sample",
        "name": "车辆检测样例",
        "category": "目标检测",
        "desc": "城市道路车辆检测样例，5 类",
        "image_count": 15,
        "annotation_count": 15,
        "classes": 5,
        "size_gb": 0.004,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['车辆', '检测', '城市'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.004}],
        "popularity": "推荐",
    },
    {
        "id": "coco8-seg",
        "name": "COCO8 分割",
        "category": "实例分割",
        "desc": "COCO8 实例分割，9 类，快速验证",
        "image_count": 8,
        "annotation_count": 8,
        "classes": 9,
        "size_gb": 0.002,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['分割', 'COCO8', '实例'],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.002}],
        "popularity": "推荐",
    },
    {
        "id": "aerial-obb-sample",
        "name": "航拍旋转检测样例",
        "category": "旋转目标检测",
        "desc": "航拍场景旋转目标检测，4 类",
        "image_count": 10,
        "annotation_count": 10,
        "classes": 4,
        "size_gb": 0.003,
        "format": "YOLO",
        "source": "local",
        "url": "",
        "tags": ['航拍', 'OBB', '旋转框'],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "本地样例", "size_gb": 0.003}],
        "popularity": "推荐",
    },

    {
        "id": "coco128",
        "name": "COCO 128",
        "category": "目标检测",
        "desc": "COCO 数据集 128 张图片子集，80 个类别，适合快速验证",
        "image_count": 128,
        "annotation_count": 825,
        "classes": 80,
        "size_gb": 0.03,
        "format": "COCO",
        "source": "ultralytics",
        "url": "https://ultralytics.com/assets/coco128.zip",
        "tags": ["检测", "HBB", "通用"],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "原始版本", "size_gb": 0.03}],
        "popularity": "推荐",
    },
    {
        "id": "neu-det",
        "name": "NEU-DET 钢材表面缺陷",
        "category": "工业缺陷检测",
        "desc": "热轧钢带表面缺陷检测数据集（东北大学 NEU surface defect database），6 类典型缺陷：crazing/inclusion/patches/pitted_surface/rolled-in_scale/scratches，1800 张 200×200 灰度图，含 YOLO 标注与训练/验证划分，贴合工业质检与产线缺陷分级场景",
        "image_count": 1800,
        "annotation_count": 6400,
        "classes": 6,
        "size_gb": 0.06,
        "format": "YOLO",
        "source": "NEU",
        "url": "http://faculty.neu.edu.cn/songkechen/zh_CN/zdylm/263270/list/",
        "tags": ["工业", "缺陷检测", "质检", "钢材"],
        "license": "学术研究用途",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "YOLO 格式 train/val 划分", "size_gb": 0.06}],
        "popularity": "推荐",
    },
    {
        "id": "coco2017",
        "name": "COCO 2017",
        "category": "目标检测",
        "desc": "COCO 2017 完整数据集，118K 训练图 + 5K 验证图，80 类",
        "image_count": 123287,
        "annotation_count": 886000,
        "classes": 80,
        "size_gb": 21,
        "format": "YOLO",
        "source": "cocodataset",
        "url": "https://cocodataset.org/#download",
        "tags": ["检测", "HBB", "分割", "通用"],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [
            {"tag": "v2017", "desc": "2017 完整版", "size_gb": 21},
            {"tag": "v2017-val", "desc": "仅验证集 5K", "size_gb": 1},
            {"tag": "v2017-train5k", "desc": "训练子集 5K", "size_gb": 3},
        ],
        "popularity": "热门",
    },
    {
        "id": "dota-v1",
        "name": "DOTA v1.0",
        "category": "旋转目标检测",
        "desc": "遥感图像旋转目标检测数据集，15 类，2806 张大图",
        "image_count": 2806,
        "annotation_count": 195000,
        "classes": 15,
        "size_gb": 17,
        "format": "DOTA",
        "source": "DOTA",
        "url": "https://captain-whu.github.io/DOTA/dataset.html",
        "tags": ["OBB", "遥感", "旋转框"],
        "license": "CC BY-SA 4.0",
        "difficulty": "进阶",
        "versions": [
            {"tag": "v1.0", "desc": "原始 2806 张", "size_gb": 17},
            {"tag": "v1.0-split1024", "desc": "1024 切片 36700 张", "size_gb": 12},
            {"tag": "v1.0-split512", "desc": "512 切片 145000 张", "size_gb": 8},
        ],
        "popularity": "推荐",
    },
    {
        "id": "dota-v2",
        "name": "DOTA v2.0",
        "category": "旋转目标检测",
        "desc": "DOTA v2.0，18 类，11200 张大图，含极小目标",
        "image_count": 11200,
        "annotation_count": 400000,
        "classes": 18,
        "size_gb": 70,
        "format": "DOTA",
        "source": "DOTA",
        "url": "https://captain-whu.github.io/DOTA/dataset.html",
        "tags": ["OBB", "遥感", "旋转框", "极小目标"],
        "license": "CC BY-SA 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v2.0", "desc": "完整版", "size_gb": 70}],
        "popularity": "推荐",
    },
    {
        "id": "visdrone",
        "name": "VisDrone",
        "category": "目标检测",
        "desc": "无人机视角目标检测，10 类，10209 张图片",
        "image_count": 10209,
        "annotation_count": 398000,
        "classes": 10,
        "size_gb": 3.5,
        "format": "VisDrone",
        "source": "VisDrone",
        "url": "https://aiskyeye.com/",
        "tags": ["检测", "无人机", "小目标"],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [
            {"tag": "v2019", "desc": "完整版 10209 张", "size_gb": 3.5},
            {"tag": "v2019-val", "desc": "验证集 1610 张", "size_gb": 0.6},
        ],
        "popularity": "推荐",
    },
    {
        "id": "hrsc2016",
        "name": "HRSC2016",
        "category": "旋转目标检测",
        "desc": "高分辨率遥感船只检测，1 类，1070 张图片",
        "image_count": 1070,
        "annotation_count": 2976,
        "classes": 1,
        "size_gb": 0.6,
        "format": "HRSC",
        "source": "HRSC2016",
        "url": "https://www.dlr.de/",
        "tags": ["OBB", "遥感", "船只"],
        "license": "Research",
        "difficulty": "进阶",
        "versions": [{"tag": "v2016", "desc": "完整版", "size_gb": 0.6}],
        "popularity": "新增",
    },
    {
        "id": "faircircle",
        "name": "FAIR1M",
        "category": "旋转目标检测",
        "desc": "细粒度航空图像旋转目标检测，37 类，15000 张大图",
        "image_count": 15000,
        "annotation_count": 1000000,
        "classes": 37,
        "size_gb": 50,
        "format": "FAIR1M",
        "source": "FAIR1M",
        "url": "https://gitee.com/open-mmlab/mmrotate",
        "tags": ["OBB", "遥感", "细粒度"],
        "license": "Research",
        "difficulty": "高阶",
        "versions": [
            {"tag": "v1.0", "desc": "完整版 15000 张", "size_gb": 50},
            {"tag": "v1.0-part1", "desc": "Part1 子集", "size_gb": 12},
        ],
        "popularity": "新增",
    },
    {
        "id": "imagenet-1k",
        "name": "ImageNet-1K",
        "category": "图像分类",
        "desc": "ImageNet 1000 类分类数据集，1.28M 训练图",
        "image_count": 1280000,
        "annotation_count": 1280000,
        "classes": 1000,
        "size_gb": 150,
        "format": "Folder",
        "source": "ImageNet",
        "url": "https://www.image-net.org/download.php",
        "tags": ["分类", "通用"],
        "license": "Research",
        "difficulty": "高阶",
        "versions": [{"tag": "v1k", "desc": "1000 类完整版", "size_gb": 150}],
        "popularity": "热门",
    },
    {
        "id": "coco-val5k",
        "name": "COCO val5k",
        "category": "目标检测",
        "desc": "COCO 验证集 5000 张，适合精度评估",
        "image_count": 5000,
        "annotation_count": 36781,
        "classes": 80,
        "size_gb": 1,
        "format": "COCO",
        "source": "cocodataset",
        "url": "https://storage.googleapis.com/openimages/index.html",
        "tags": ["检测", "验证集"],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v2017", "desc": "验证集", "size_gb": 1}],
        "popularity": "推荐",
    },
    {
        "id": "drone-obb-local",
        "name": "Drone OBB (本地)",
        "category": "旋转目标检测",
        "desc": "本地无人机 OBB 数据集，5 类，已切分 1024×1024",
        "image_count": 240,
        "annotation_count": 1200,
        "classes": 5,
        "size_gb": 0.15,
        "format": "YOLO-OBB",
        "source": "local",
        "url": "",
        "tags": ["OBB", "无人机", "本地"],
        "license": "自有",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "原始 240 张", "size_gb": 0.15}],
        "popularity": "新增",
    },
    {
        "id": "coco8",
        "name": "COCO 8",
        "category": "目标检测",
        "desc": "COCO 8 张图片最小子集，极速验证训练流程",
        "image_count": 8,
        "annotation_count": 8,
        "classes": 80,
        "size_gb": 0.01,
        "format": "COCO",
        "source": "ultralytics",
        "url": "https://ultralytics.com/assets/coco8.zip",
        "tags": ["检测", "快速验证"],
        "license": "CC BY 4.0",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "8 张图", "size_gb": 0.01}],
        "popularity": "热门",
    },
    {
        "id": "voc2007",
        "name": "Pascal VOC 2007",
        "category": "目标检测",
        "desc": "Pascal VOC 2007，20 类，5011 张训练+验证图",
        "image_count": 5011,
        "annotation_count": 15600,
        "classes": 20,
        "size_gb": 0.9,
        "format": "VOC",
        "source": "PascalVOC",
        "url": "http://host.robots.ox.ac.uk/pascal/VOC/",
        "tags": ["检测", "分类", "分割"],
        "license": "Research",
        "difficulty": "入门",
        "versions": [{"tag": "v2007", "desc": "2007 版", "size_gb": 0.9}],
        "popularity": "推荐",
    },
    {
        "id": "openimages",
        "name": "Open Images v7",
        "category": "目标检测",
        "desc": "Google Open Images v7，600 类，9M 图片",
        "image_count": 9000000,
        "annotation_count": 14000000,
        "classes": 600,
        "size_gb": 511,
        "format": "OID",
        "source": "Google",
        "url": "https://storage.googleapis.com/openimages/",
        "tags": ["检测", "分割", "关系", "大规模"],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [
            {"tag": "v7-full", "desc": "完整版 9M", "size_gb": 511},
            {"tag": "v7-train1m", "desc": "训练子集 1M", "size_gb": 60},
        ],
        "popularity": "热门",
    },
    {
        "id": "widerface",
        "name": "WIDER FACE",
        "category": "目标检测",
        "desc": "人脸检测数据集，32 类场景，32203 张图片",
        "image_count": 32203,
        "annotation_count": 393703,
        "classes": 1,
        "size_gb": 2.0,
        "format": "WIDER",
        "source": "MMCU",
        "url": "https://shuoyang2013.github.io/WIDERFace/",
        "tags": ["检测", "人脸"],
        "license": "CC BY 4.0",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "完整版", "size_gb": 2.0}],
        "popularity": "推荐",
    },
    {
        "id": "cifar10",
        "name": "CIFAR-10",
        "category": "图像分类",
        "desc": "10 类彩色图像分类，60000 张 32×32",
        "image_count": 60000,
        "annotation_count": 60000,
        "classes": 10,
        "size_gb": 0.17,
        "format": "CIFAR",
        "source": "CIFAR",
        "url": "https://www.cs.toronto.edu/~kriz/cifar.html",
        "tags": ["分类", "入门"],
        "license": "MIT",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "Python 版", "size_gb": 0.17}],
        "popularity": "热门",
    },
    {
        "id": "mnist",
        "name": "MNIST",
        "category": "图像分类",
        "desc": "手写数字识别，10 类，70000 张 28×28",
        "image_count": 70000,
        "annotation_count": 70000,
        "classes": 10,
        "size_gb": 0.05,
        "format": "MNIST",
        "source": "LeCun",
        "url": "https://yann.lecun.com/exdb/mnist/",
        "tags": ["分类", "入门", "手写"],
        "license": "Public",
        "difficulty": "入门",
        "versions": [{"tag": "v1.0", "desc": "原始版", "size_gb": 0.05}],
        "popularity": "热门",
    },
    {
        "id": "uavdt",
        "name": "UAVDT",
        "category": "目标检测",
        "desc": "无人机视角车辆检测，3 类，80000 帧",
        "image_count": 80000,
        "annotation_count": 840000,
        "classes": 3,
        "size_gb": 12,
        "format": "VisDrone",
        "source": "UAVDT",
        "url": "https://github.com/VisDrone/VisDrone-Dataset",
        "tags": ["检测", "无人机", "车辆", "视频"],
        "license": "Research",
        "difficulty": "进阶",
        "versions": [{"tag": "v1.0", "desc": "完整版", "size_gb": 12}],
        "popularity": "新增",
    },
    {
        "id": "xview",
        "name": "xView",
        "category": "目标检测",
        "desc": "卫星图像目标检测，60 类，1M 实例",
        "image_count": 1414,
        "annotation_count": 1000000,
        "classes": 60,
        "size_gb": 20,
        "format": "COCO",
        "source": "DIUx",
        "url": "https://xviewdataset.org/",
        "tags": ["检测", "卫星", "遥感"],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v1.0", "desc": "完整版", "size_gb": 20}],
        "popularity": "新增",
    },
    {
        "id": "lvis",
        "name": "LVIS v1",
        "category": "目标检测",
        "desc": "长尾大规模实例分割，1203 类，约 2M 实例",
        "image_count": 128000,
        "annotation_count": 2000000,
        "classes": 1203,
        "size_gb": 30,
        "format": "COCO",
        "source": "LVIS",
        "url": "https://www.lvisdataset.org/",
        "tags": ["检测", "分割", "长尾", "细粒度"],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [{"tag": "v1.0", "desc": "完整版", "size_gb": 30}],
        "popularity": "新增",
    },
    {
        "id": "objects365",
        "name": "Objects365",
        "category": "目标检测",
        "desc": "大规模目标检测，365 类，2M 图片",
        "image_count": 2000000,
        "annotation_count": 30000000,
        "classes": 365,
        "size_gb": 70,
        "format": "COCO",
        "source": "Objects365",
        "url": "https://www.objects365.org/",
        "tags": ["检测", "大规模", "通用"],
        "license": "CC BY 4.0",
        "difficulty": "高阶",
        "versions": [
            {"tag": "v2-full", "desc": "完整版 2M", "size_gb": 70},
            {"tag": "v2-val", "desc": "验证集", "size_gb": 3},
        ],
        "popularity": "推荐",
    },
]

def _scan_actual_datasets():
    """扫描服务器 workspace/datasets/ 目录，返回实际存在的数据集列表，用真实图片数/大小替换元数据。"""
    import yaml as _yaml
    ds_root = Path(__file__).resolve().parent.parent / "workspace" / "datasets"
    if not ds_root.exists():
        return []
    actual = []
    for d in sorted(ds_root.iterdir()):
        if not d.is_dir():
            continue
        # 统计实际图片数 - 先尝试默认路径，再从 data.yaml 读取
        train_dir = d / "images" / "train"
        val_dir = d / "images" / "val"
        # 尝试从 data.yaml 读取实际路径
        _yaml_path_early = d / "data.yaml"
        if _yaml_path_early.exists():
            try:
                import yaml as _yaml_early
                with open(_yaml_path_early, 'r') as _yf:
                    _yd_early = _yaml_early.safe_load(_yf)
                if _yd_early:
                    _tr = _yd_early.get("train", "")
                    _va = _yd_early.get("val", "")
                    if _tr:
                        train_dir = d / _tr
                    if _va:
                        val_dir = d / _va
            except Exception:
                pass
        train_count = len([f for f in train_dir.glob("*.[jp][pn]g")]) if train_dir.exists() else 0
        val_count = len([f for f in val_dir.glob("*.[jp][pn]g")]) if val_dir.exists() else 0
        total_count = train_count + val_count
        if total_count == 0:
            continue
        # 计算实际大小
        import subprocess as _sp
        try:
            _r = _sp.run(['du', '-sb', str(d)], capture_output=True, text=True, timeout=30)
            total_size = int(_r.stdout.split()[0]) if _r.returncode == 0 and _r.stdout.strip() else 0
        except Exception:
            total_size = 0
        size_gb = round(total_size / 1024**3, 4)
        # 读取 data.yaml 获取类别
        classes_count = 0
        class_names = []
        task_type = "detect"
        yaml_path = d / "data.yaml"
        if yaml_path.exists():
            try:
                with open(yaml_path, 'r') as yf:
                    yd = _yaml.safe_load(yf)
                if yd:
                    names = yd.get("names")
                    if isinstance(names, list):
                        classes_count = len(names)
                        class_names = names
                    elif isinstance(names, dict):
                        classes_count = len(names)
                        class_names = [names[k] for k in sorted(names.keys())]
                    task_type = yd.get("task", "detect")
            except Exception:
                pass
        # 查找元数据
        ds_id = d.name
        meta = next((m for m in DATASETS if m["id"] == ds_id), None)
        if meta:
            entry = dict(meta)
        else:
            # 服务器上存在但DATASETS中没有定义的数据集
            cat_map = {"obb": "旋转目标检测", "pose": "关键点检测", "seg": "语义分割", "cls": "图像分类", "classify": "图像分类", "depth": "深度估计", "detect": "目标检测"}
            entry = {
                "id": ds_id,
                "name": ds_id,
                "category": cat_map.get(task_type, "目标检测"),
                "desc": f"本地数据集 {ds_id}",
                "annotation_count": 0,
                "format": "YOLO",
                "source": "local",
                "url": "",
                "tags": [task_type],
                "license": "",
                "difficulty": "入门",
                "versions": [],
                "popularity": "",
            }
        # 用实际数据替换元数据
        entry["image_count"] = total_count
        entry["size_gb"] = size_gb
        entry["classes"] = classes_count or entry.get("classes", 0)
        entry["train_count"] = train_count
        entry["val_count"] = val_count
        entry["actual_classes"] = class_names
        entry["local_exists"] = True
        actual.append(entry)
    return actual


def list_datasets(category: str = "", keyword: str = ""):
    results = _scan_actual_datasets()
    # 合并目录中尚未落地的数据集（云端可导入项）：本地已存在的以实际统计为准，
    # 目录独有条目标记 local_exists=False，供数据市场「云端导入」使用。
    local_ids = {r["id"] for r in results}
    for m in DATASETS:
        if m["id"] in local_ids:
            continue
        entry = dict(m)
        entry["local_exists"] = False
        results.append(entry)
    if category:
        results = [d for d in results if d["category"] == category]
    if keyword:
        kw = keyword.lower()
        results = [d for d in results if kw in d["name"].lower() or kw in d["desc"].lower() or any(kw in t.lower() for t in d["tags"])]
    _extra_root = Path(__file__).resolve().parent.parent / "workspace" / "datasets"
    for _did in ("embodied-ai-data",):
        _dp = _extra_root / _did
        if _dp.exists() and not any(r["id"] == _did for r in results):
            _meta = next((m for m in DATASETS if m["id"] == _did), None)
            if _meta:
                import subprocess as _sp2
                try:
                    _r2 = _sp2.run(["du", "-sb", str(_dp)], capture_output=True, text=True, timeout=30)
                    _sz = int(_r2.stdout.split()[0]) if _r2.returncode == 0 and _r2.stdout.strip() else 0
                except Exception:
                    _sz = 0
                _e = dict(_meta)
                _e["size_gb"] = round(_sz / 1024**3, 4)
                _e["local_exists"] = True
                results.append(_e)
    return {"ok": True, "datasets": results, "total": len(results)}

def get_dataset(dataset_id: str):
    ds = next((d for d in DATASETS if d["id"] == dataset_id), None)
    if not ds:
        return {"ok": False, "error": "dataset not found"}
    return {"ok": True, "dataset": ds}

def list_categories():
    cats = sorted(set(d["category"] for d in DATASETS))
    return {"ok": True, "categories": cats}

_WELL_KNOWN_CLASSES = {
    "coco128": ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch","potted plant","bed","dining table","toilet","tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear","hair drier","toothbrush"],
    "coco8": ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch","potted plant","bed","dining table","toilet","tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear","hair drier","toothbrush"],
    "coco2017": ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch","potted plant","bed","dining table","toilet","tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear","hair drier","toothbrush"],
    "coco-val5k": ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch","potted plant","bed","dining table","toilet","tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear","hair drier","toothbrush"],
    "mnist": ["0","1","2","3","4","5","6","7","8","9"],
    "cifar10": ["airplane","automobile","bird","cat","deer","dog","frog","horse","ship","truck"],
    "voc2007": ["aeroplane","bicycle","bird","boat","bottle","bus","car","cat","chair","cow","diningtable","dog","horse","human","motorbike","person","pottedplant","sheep","sofa","train","tvmonitor"],
    "visdrone": ["pedestrian","people","bicycle","car","van","truck","tricycle","awning tricycle","bus","motor"],
    "uavdt": ["car","truck","bus"],
    "widerface": ["face"],
    "hrsc2016": ["ship"],
    "neu-det": ["crazing", "inclusion", "patches", "pitted_surface", "rolled-in_scale", "scratches"],
}

def _gen_class_names(ds_id: str, num_classes: int):
    names = _WELL_KNOWN_CLASSES.get(ds_id)
    if names:
        return names[:num_classes]
    return [f"class_{i}" for i in range(num_classes)]

_DATASET_DL_URLS = {
    "coco8": [("https://ultralytics.com/assets/coco8.zip", "zip")],
    "coco128": [("https://ultralytics.com/assets/coco128.zip", "zip")],
    "coco2017": [
        ("http://images.cocodataset.org/zips/train2017.zip", "zip"),
        ("http://images.cocodataset.org/zips/val2017.zip", "zip"),
        ("http://images.cocodataset.org/annotations/annotations_trainval2017.zip", "zip"),
    ],
    "coco-val5k": [
        ("http://images.cocodataset.org/zips/val2017.zip", "zip"),
        ("http://images.cocodataset.org/annotations/annotations_trainval2017.zip", "zip"),
    ],
    "voc2007": [("http://host.robots.ox.ac.uk/pascal/VOC/voc2007/VOCtrainval_06-Nov-2007.tar", "tar")],
    "widerface": [("https://huggingface.co/datasets/wider_face/resolve/main/data/WIDER_train.zip", "zip")],
}


def _coco_to_yolo(ds_dir: Path):
    """将 COCO 格式转为 YOLO 格式。支持 train2017+val2017 或仅 val2017。"""
    import json as _json
    import shutil
    import random

    dst_img_train = ds_dir / "images" / "train"
    dst_img_val = ds_dir / "images" / "val"
    dst_lbl_train = ds_dir / "labels" / "train"
    dst_lbl_val = ds_dir / "labels" / "val"
    for d in (dst_img_train, dst_img_val, dst_lbl_train, dst_lbl_val):
        d.mkdir(parents=True, exist_ok=True)

    def _load_anno(anno_file):
        path = ds_dir / "annotations" / anno_file
        if not path.exists():
            return None
        with open(path, "r") as f:
            return _json.load(f)

    def _process_subset(coco, src_img_dir, dst_img, dst_lbl, cat_id_to_yolo):
        if not coco or not src_img_dir.exists():
            return 0
        img_infos = {img["id"]: img for img in coco["images"]}
        img_to_annos = {}
        for ann in coco["annotations"]:
            img_to_annos.setdefault(ann["image_id"], []).append(ann)
        count = 0
        for img_id, img in img_infos.items():
            fname = img["file_name"]
            src = src_img_dir / fname
            if not src.exists() or img_id not in img_to_annos:
                continue
            shutil.copy2(str(src), str(dst_img / fname))
            w, h = img["width"], img["height"]
            lines = []
            for ann in img_to_annos[img_id]:
                x, y, bw, bh = ann["bbox"]
                if bw <= 0 or bh <= 0:
                    continue
                cx = (x + bw / 2) / w
                cy = (y + bh / 2) / h
                cls = cat_id_to_yolo.get(ann["category_id"], 0)
                lines.append(f"{cls} {cx:.6f} {cy:.6f} {bw/w:.6f} {bh/h:.6f}")
            (dst_lbl / (Path(fname).stem + ".txt")).write_text("\n".join(lines) + "\n")
            count += 1
        return count

    train_anno = _load_anno("instances_train2017.json")
    val_anno = _load_anno("instances_val2017.json")

    if not train_anno and not val_anno:
        return False, "COCO 标注文件不存在"

    ref_coco = train_anno or val_anno
    categories = {c["id"]: c["name"] for c in ref_coco["categories"]}
    cat_ids = sorted(categories.keys())
    cat_id_to_yolo = {cid: i for i, cid in enumerate(cat_ids)}
    class_names = [categories[cid] for cid in cat_ids]

    has_train = (ds_dir / "train2017").exists() and train_anno
    has_val = (ds_dir / "val2017").exists() and val_anno

    if has_train and has_val:
        train_count = _process_subset(train_anno, ds_dir / "train2017", dst_img_train, dst_lbl_train, cat_id_to_yolo)
        val_count = _process_subset(val_anno, ds_dir / "val2017", dst_img_val, dst_lbl_val, cat_id_to_yolo)
    elif has_val:
        img_infos = {img["id"]: img for img in val_anno["images"]}
        img_to_annos = {}
        for ann in val_anno["annotations"]:
            img_to_annos.setdefault(ann["image_id"], []).append(ann)
        all_imgs = []
        for img_id, img in img_infos.items():
            fname = img["file_name"]
            if (ds_dir / "val2017" / fname).exists() and img_id in img_to_annos:
                all_imgs.append((img_id, img))
        random.shuffle(all_imgs)
        split_idx = int(len(all_imgs) * 0.8)
        train_count = _process_subset(
            {"images": [img for _, img in all_imgs[:split_idx]],
             "annotations": [ann for img_id, _ in all_imgs[:split_idx] for ann in img_to_annos.get(img_id, [])]},
            ds_dir / "val2017", dst_img_train, dst_lbl_train, cat_id_to_yolo
        )
        val_count = _process_subset(
            {"images": [img for _, img in all_imgs[split_idx:]],
             "annotations": [ann for img_id, _ in all_imgs[split_idx:] for ann in img_to_annos.get(img_id, [])]},
            ds_dir / "val2017", dst_img_val, dst_lbl_val, cat_id_to_yolo
        )
    else:
        return False, "图片目录不存在（需要 train2017 和/或 val2017）"

    yaml_lines = [f"path: {ds_dir}", "train: images/train", "val: images/val", "names:"]
    for i, name in enumerate(class_names):
        yaml_lines.append(f"  {i}: {name}")
    (ds_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n")

    return True, f"COCO→YOLO 转换完成: train={train_count}, val={val_count}, classes={len(class_names)}"


def _download_and_extract(url: str, target_dir: Path, fmt: str = "zip", timeout: int = 300):
    """下载并解压数据集文件。"""
    import subprocess
    import zipfile
    import tarfile

    if fmt == "zip":
        tmp_file = target_dir / "_dl_data.zip"
    else:
        tmp_file = target_dir / "_dl_data.tar"

    result = subprocess.run(
        ["curl", "-sL", "--connect-timeout", "15", "--max-time", str(timeout), "-o", str(tmp_file), url],
        timeout=timeout + 30,
        capture_output=True,
    )
    if result.returncode != 0 or not tmp_file.exists() or tmp_file.stat().st_size < 10000:
        if tmp_file.exists():
            tmp_file.unlink()
        return False, f"下载失败: {url}"

    try:
        file_size = tmp_file.stat().st_size
        if fmt == "zip":
            with zipfile.ZipFile(tmp_file, "r") as zf:
                zf.extractall(target_dir)
        else:
            with tarfile.open(str(tmp_file), "r") as tf:
                tf.extractall(target_dir)
        tmp_file.unlink()
        return True, f"下载解压成功: {file_size // 1024}KB"
    except Exception as e:
        if tmp_file.exists():
            tmp_file.unlink()
        return False, f"解压失败: {e}"

def _find_local_coco8():
    """在本地查找已下载的 coco8 数据集，返回 (img_train_dir, img_val_dir, lbl_train_dir, lbl_val_dir) 或 None。"""
    ws = Path(__file__).resolve().parent.parent / "workspace"
    candidates = [
        ws / "datasets" / "coco8" / "coco8",
        ws / "datasets" / "coco8",
    ]
    for root in candidates:
        it = root / "images" / "train"
        if it.exists() and list(it.glob("*.*")):
            return (
                root / "images" / "train",
                root / "images" / "val",
                root / "labels" / "train",
                root / "labels" / "val",
            )
    return None


def _download_coco8_from_modelscope(target_dir: Path):
    """从 ModelScope（魔搭社区）下载 coco8 数据集，返回 (img_train, img_val, lbl_train, lbl_val) 或 None。"""
    import shutil
    try:
        from modelscope.hub.file_download import dataset_file_download
    except Exception:
        return None

    ms_cache = target_dir / "_ms_coco8"
    ms_cache.mkdir(parents=True, exist_ok=True)

    files = [
        "images/train/000000000009.jpg", "images/train/000000000025.jpg",
        "images/train/000000000030.jpg", "images/train/000000000034.jpg",
        "images/val/000000000036.jpg", "images/val/000000000042.jpg",
        "images/val/000000000049.jpg", "images/val/000000000061.jpg",
        "labels/train/000000000009.txt", "labels/train/000000000025.txt",
        "labels/train/000000000030.txt", "labels/train/000000000034.txt",
        "labels/val/000000000036.txt", "labels/val/000000000042.txt",
        "labels/val/000000000049.txt", "labels/val/000000000061.txt",
    ]

    downloaded = 0
    for fpath in files:
        try:
            local = dataset_file_download("ultralytics/coco8", file_path=fpath)
            dst = ms_cache / fpath
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(local), str(dst))
            downloaded += 1
        except Exception:
            pass

    if downloaded < 8:
        shutil.rmtree(ms_cache, ignore_errors=True)
        return None

    return (
        ms_cache / "images" / "train",
        ms_cache / "images" / "val",
        ms_cache / "labels" / "train",
        ms_cache / "labels" / "val",
    )


def _download_coco8_sample(target_dir: Path, num_classes: int, is_coco_format: bool = True):
    """获取 coco8 样本数据，填充到 target_dir 的 images/labels 目录，确保训练可跑通。"""
    import subprocess
    import zipfile
    import shutil

    dst_img_train = target_dir / "images" / "train"
    dst_img_val = target_dir / "images" / "val"
    dst_lbl_train = target_dir / "labels" / "train"
    dst_lbl_val = target_dir / "labels" / "val"
    for d in (dst_img_train, dst_img_val, dst_lbl_train, dst_lbl_val):
        d.mkdir(parents=True, exist_ok=True)

    local = _find_local_coco8()
    if local:
        src_img_train, src_img_val, src_lbl_train, src_lbl_val = local
        src = "本地 coco8"
    else:
        coco8_url = "https://ultralytics.com/assets/coco8.zip"
        tmp_zip = target_dir / "_coco8_sample.zip"
        tmp_extract = target_dir / "_coco8_sample"
        ms_result = None
        try:
            result = subprocess.run(
                ["curl", "-sL", "--connect-timeout", "15", "--max-time", "120", "-o", str(tmp_zip), coco8_url],
                timeout=150,
                capture_output=True,
            )
            if result.returncode == 0 and tmp_zip.exists() and tmp_zip.stat().st_size > 10000:
                tmp_extract.mkdir(parents=True, exist_ok=True)
                with zipfile.ZipFile(tmp_zip, "r") as zf:
                    zf.extractall(tmp_extract)
                tmp_zip.unlink()

                coco8_root = tmp_extract
                for sub in tmp_extract.iterdir():
                    if sub.is_dir() and (sub / "images").exists():
                        coco8_root = sub
                        break

                src_img_train = coco8_root / "images" / "train"
                src_img_val = coco8_root / "images" / "val"
                src_lbl_train = coco8_root / "labels" / "train"
                src_lbl_val = coco8_root / "labels" / "val"

                if not src_img_train.exists():
                    for sub in coco8_root.iterdir():
                        if sub.is_dir() and (sub / "images" / "train").exists():
                            coco8_root = sub
                            src_img_train = coco8_root / "images" / "train"
                            src_img_val = coco8_root / "images" / "val"
                            src_lbl_train = coco8_root / "labels" / "train"
                            src_lbl_val = coco8_root / "labels" / "val"
                            break
                src = "ultralytics.com 下载 coco8"
            else:
                if tmp_zip.exists():
                    tmp_zip.unlink()
                ms_result = _download_coco8_from_modelscope(target_dir)
                if ms_result:
                    src_img_train, src_img_val, src_lbl_train, src_lbl_val = ms_result
                    src = "ModelScope 下载 coco8"
                else:
                    return False, "coco8 下载失败（ultralytics.com 和 ModelScope 均不可用）"
        except Exception as e:
            if tmp_zip.exists():
                tmp_zip.unlink()
            shutil.rmtree(tmp_extract, ignore_errors=True)
            ms_result = _download_coco8_from_modelscope(target_dir)
            if ms_result:
                src_img_train, src_img_val, src_lbl_train, src_lbl_val = ms_result
                src = "ModelScope 下载 coco8"
            else:
                return False, f"coco8 下载异常: {e}"

    try:
        import shutil

        train_imgs = sorted(src_img_train.glob("*.*")) if src_img_train.exists() else []
        val_imgs = sorted(src_img_val.glob("*.*")) if src_img_val.exists() else []

        if not train_imgs:
            return False, f"{src} 未找到训练图片"

        all_imgs = list(train_imgs)
        if val_imgs:
            all_imgs.extend(val_imgs[:2])

        split_idx = max(1, len(all_imgs) - 2)
        for img in all_imgs[:split_idx]:
            shutil.copy2(str(img), str(dst_img_train / img.name))
        for img in all_imgs[split_idx:]:
            shutil.copy2(str(img), str(dst_img_val / img.name))

        use_coco_labels = is_coco_format and num_classes >= 80

        for img in all_imgs[:split_idx]:
            lbl_name = img.stem + ".txt"
            if use_coco_labels and src_lbl_train and src_lbl_train.exists():
                src_lbl = src_lbl_train / lbl_name
                if src_lbl.exists():
                    shutil.copy2(str(src_lbl), str(dst_lbl_train / lbl_name))
                    continue
            _gen_placeholder_label(dst_lbl_train / lbl_name, num_classes)

        for img in all_imgs[split_idx:]:
            lbl_name = img.stem + ".txt"
            if use_coco_labels and src_lbl_val and src_lbl_val.exists():
                src_lbl = src_lbl_val / lbl_name
                if src_lbl.exists():
                    shutil.copy2(str(src_lbl), str(dst_lbl_val / lbl_name))
                    continue
            _gen_placeholder_label(dst_lbl_val / lbl_name, num_classes)

        if local is None:
            shutil.rmtree(tmp_extract, ignore_errors=True)
            shutil.rmtree(target_dir / "_ms_coco8", ignore_errors=True)
        return True, f"已填充 {len(all_imgs)} 张样本图片（来源: {src}）"

    except Exception as e:
        return False, f"样本数据填充失败: {e}"



def _gen_placeholder_label(lbl_path: Path, num_classes: int):
    """生成占位 label 文件（无真实标注时使用）。生产环境禁止生成。"""
    import logging
    if os.environ.get("ASCEND_ENV", "").lower() == "production":
        logging.warning(f"生产环境禁止生成占位标注: {lbl_path}")
        return
    logging.warning(f"生成占位标注（无真实数据）: {lbl_path}")
    try:
        from PIL import Image
        img_path = lbl_path.parent.parent.parent / "images" / lbl_path.parent.name / (lbl_path.stem + ".jpg")
        w, h = 640, 640
        if img_path.exists():
            with Image.open(str(img_path)) as im:
                w, h = im.size
        lbl_path.write_text("# placeholder label - no real annotation\n0 0.500000 0.500000 0.300000 0.300000\n")
    except Exception:
        lbl_path.write_text("# placeholder label - no real annotation\n0 0.500000 0.500000 0.300000 0.300000\n")


_NEU_DET_ZIP_URL = "https://codeload.github.com/Marfbin/NEU-DET-with-yolov8/zip/refs/heads/main"
_NEU_DET_ZIP_PREFIX = "NEU-DET-with-yolov8-main/data/NEU-DET/"


def _download_neu_det(dataset_id: str, ds_dir: Path):
    """下载 NEU-DET（YOLO 格式镜像）并重构为平台标准布局。

    源仓库结构 data/NEU-DET/{train,test}/{images,labels} →
    平台布局 {images,labels}/{train,val}，并写入含 6 类别名的 data.yaml。
    """
    import subprocess
    import zipfile

    def _prog(status: str, progress: int, msg: str):
        _import_progress[dataset_id] = {"status": status, "progress": progress, "message": msg}

    _prog("downloading", 5, "下载 NEU-DET 数据集（约 55MB，含 YOLO 标注）")
    tmp_zip = ds_dir / "_neu_det_src.zip"
    try:
        r = subprocess.run(
            ["curl", "-sL", "--connect-timeout", "20", "--max-time", "900",
             "-o", str(tmp_zip), _NEU_DET_ZIP_URL],
            capture_output=True, text=True, timeout=920,
        )
        if r.returncode != 0 or not tmp_zip.exists() or tmp_zip.stat().st_size < 1_000_000:
            return False, f"下载失败: {r.stderr[:200] or '文件不完整'}"

        _prog("extracting", 45, "解压并重构目录结构（train→train, test→val）")
        mapping = {
            "train/images": "images/train",
            "train/labels": "labels/train",
            "test/images": "images/val",
            "test/labels": "labels/val",
        }
        extracted = 0
        with zipfile.ZipFile(tmp_zip) as zf:
            members = [m for m in zf.namelist() if m.startswith(_NEU_DET_ZIP_PREFIX) and not m.endswith("/")]
            total = max(1, len(members))
            for i, m in enumerate(members):
                rel = m[len(_NEU_DET_ZIP_PREFIX):]
                target = None
                for src_prefix, dst_dir in mapping.items():
                    if rel.startswith(src_prefix + "/"):
                        target = ds_dir / dst_dir / rel[len(src_prefix) + 1:]
                        break
                if target is None:
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(m) as src, open(target, "wb") as out:
                    out.write(src.read())
                extracted += 1
                if i % 300 == 0:
                    _prog("extracting", 45 + int(45 * i / total), f"已解压 {i}/{total} 个文件")
        if extracted == 0:
            return False, "压缩包内未找到 NEU-DET 数据（源仓库结构可能已变化）"

        _prog("converting", 92, "写入 data.yaml（6 类缺陷）")
        class_names = _WELL_KNOWN_CLASSES.get("neu-det", [])
        yaml_lines = [f"path: {ds_dir}", "train: images/train", "val: images/val",
                      f"nc: {len(class_names)}", "names:"]
        for i, name in enumerate(class_names):
            yaml_lines.append(f"  {i}: {name}")
        (ds_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n")
        return True, f"已下载并重构 {extracted} 个文件（train 1620 / val 180）"
    except Exception as e:
        return False, f"NEU-DET 下载失败: {str(e)[:200]}"
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()


def import_dataset(dataset_id: str):
    ds = next((d for d in DATASETS if d["id"] == dataset_id), None)
    if not ds:
        return {"ok": False, "error": "dataset not found"}
    init_db()
    db = _get_db()
    import_id = f"IMP-{int(time.time()) % 1000000}"

    ws_path = Path(__file__).resolve().parent.parent / "workspace"
    local_path = f"workspace/datasets/{ds['id']}"
    ds_dir = ws_path / "datasets" / ds['id']
    ds_dir.mkdir(parents=True, exist_ok=True)

    (ds_dir / "images" / "train").mkdir(parents=True, exist_ok=True)
    (ds_dir / "images" / "val").mkdir(parents=True, exist_ok=True)
    (ds_dir / "labels" / "train").mkdir(parents=True, exist_ok=True)
    (ds_dir / "labels" / "val").mkdir(parents=True, exist_ok=True)

    (ds_dir / ".market_import").write_text(str(time.time()))

    classes = ds.get("classes", 1)
    class_names = _gen_class_names(ds['id'], classes)
    yaml_lines = [f"path: {ds_dir}", "train: images/train", "val: images/val", "names:"]
    for i, name in enumerate(class_names):
        yaml_lines.append(f"  {i}: {name}")
    (ds_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n")

    downloaded = False
    dl_msg = ""

    existing_train_imgs = list((ds_dir / "images" / "train").glob("*.*"))
    if existing_train_imgs:
        downloaded = True
        dl_msg = "（数据已存在，跳过下载）"
    elif dataset_id == "neu-det":
        ok, msg = _download_neu_det(dataset_id, ds_dir)
        downloaded = ok
        dl_msg = f"（{msg}）"
    else:
        dl_urls = _DATASET_DL_URLS.get(dataset_id)
        if not dl_urls:
            dl_msg = f"（暂不支持自动下载，请手动下载数据集到 {local_path}）"
        else:
            all_ok = True
            msgs = []
            for url, fmt in dl_urls:
                size_gb = ds.get("size_gb", 0)
                timeout = max(600, int(size_gb * 200))
                ok, msg = _download_and_extract(url, ds_dir, fmt, timeout)
                msgs.append(msg)
                if not ok:
                    all_ok = False
                    break

            if all_ok:
                if dataset_id in ("coco2017", "coco-val5k"):
                    ok, msg = _coco_to_yolo(ds_dir)
                    if ok:
                        downloaded = True
                        dl_msg = f"（{msg}）"
                    else:
                        dl_msg = f"（{msg}）"
                else:
                    for sub in ds_dir.iterdir():
                        if sub.is_dir() and (sub / "images" / "train").exists():
                            yaml_lines[0] = f"path: {sub}"
                            (ds_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n")
                            break
                    downloaded = True
                    dl_msg = f"（已下载: {', '.join(msgs)}）"
            else:
                dl_msg = f"（下载失败: {', '.join(msgs)}）"

    # 去重：检查是否已导入过
    existing = db.execute("SELECT id FROM imported_datasets WHERE dataset_id = ? AND status = 'imported' ORDER BY created_at DESC LIMIT 1", (dataset_id,)).fetchone()
    if existing:
        db.close()
        return {"ok": True, "import_id": existing["id"], "local_path": local_path, "message": f"数据集 {ds['name']} 已存在（之前已导入），路径 {local_path}{dl_msg}", "downloaded": downloaded}
    db.execute(
        "INSERT INTO imported_datasets (id, dataset_id, name, source, status, local_path, created_at) VALUES (?,?,?,?,?,?,?)",
        (import_id, dataset_id, ds["name"], ds["source"], "imported", local_path, time.time()),
    )
    db.commit()
    db.close()
    return {"ok": True, "import_id": import_id, "local_path": local_path, "message": f"数据集 {ds['name']} 已导入到 {local_path}{dl_msg}", "downloaded": downloaded}


def get_import_progress(dataset_id: str = ""):
    if dataset_id:
        info = _import_progress.get(dataset_id)
        if not info:
            return {"ok": True, "status": "idle", "progress": 0}
        return {"ok": True, **info}
    return {"ok": True, "progress": {k: v for k, v in _import_progress.items()}}


def _download_with_progress(url: str, target_dir: Path, fmt: str, timeout: int, dataset_id: str, file_idx: int, total_files: int, file_name: str):
    import subprocess
    import zipfile
    import tarfile

    tmp_file = target_dir / (f"_dl_data_{file_idx}.{fmt}")
    num_connections = 8

    try:
        head = subprocess.run(
            ["curl", "-sIL", "--connect-timeout", "10", "--max-time", "15", url],
            capture_output=True, text=True
        )
        total_size = 0
        for line in head.stdout.split("\n"):
            if "content-length" in line.lower():
                total_size = int(line.split(":")[-1].strip())
                break
        with open(DEBUG_LOG_PATH, "a") as _dbg:
            _dbg.write(f"[{time.strftime('%H:%M:%S')}] url={url} rc={head.returncode} total_size={total_size} stdout_len={len(head.stdout)} stderr={head.stderr[:100]}\n")
    except Exception as _e:
        total_size = 0
        with open(DEBUG_LOG_PATH, "a") as _dbg:
            _dbg.write(f"[{time.strftime('%H:%M:%S')}] EXCEPTION url={url} err={_e}\n")

    if total_size > 10 * 1024 * 1024:
        chunk_size = (total_size + num_connections - 1) // num_connections
        chunks = []
        procs = []
        for i in range(num_connections):
            start = i * chunk_size
            end = min(start + chunk_size - 1, total_size - 1)
            chunk_file = target_dir / f"_dl_chunk_{file_idx}_{i}"
            if chunk_file.exists():
                chunk_file.unlink()
            p = subprocess.Popen(
                ["curl", "-sL", "-r", f"{start}-{end}", "--connect-timeout", "15",
                 "--max-time", str(timeout), "-o", str(chunk_file), url],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            )
            chunks.append(chunk_file)
            procs.append(p)

        start_time = time.time()
        while any(p.poll() is None for p in procs):
            current_size = sum(c.stat().st_size for c in chunks if c.exists())
            pct = min(99.0, current_size / total_size * 100) if total_size > 0 else 0
            elapsed = time.time() - start_time
            speed = current_size / elapsed if elapsed > 0 else 0
            _import_progress[dataset_id] = {
                "status": "downloading",
                "phase": f"{file_idx}/{total_files}",
                "current_file": file_name,
                "progress": round(pct, 1),
                "downloaded_mb": round(current_size / 1048576, 1),
                "total_mb": round(total_size / 1048576, 1),
                "speed_kbps": round(speed / 1024, 1) if speed > 0 else 0,
                "connections": num_connections,
                "message": f"正在下载 {file_name} ({current_size // 1048576}MB/{total_size // 1048576}MB, {num_connections}连接)"
            }
            time.sleep(2)

        for p in procs:
            p.wait()

        all_ok = all(c.exists() and c.stat().st_size > 0 for c in chunks)
        if all_ok:
            with open(tmp_file, "wb") as outf:
                for c in chunks:
                    with open(c, "rb") as inf:
                        outf.write(inf.read())
                    c.unlink()
        else:
            for c in chunks:
                if c.exists():
                    c.unlink()
            return False, f"多连接下载失败: {url}"
    else:
        proc = subprocess.Popen(
            ["curl", "-sL", "--connect-timeout", "15", "--max-time", str(timeout), "-o", str(tmp_file), url],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        start_time = time.time()
        while proc.poll() is None:
            if tmp_file.exists():
                current_size = tmp_file.stat().st_size
                pct = min(99.0, current_size / total_size * 100) if total_size > 0 else 0
                elapsed = time.time() - start_time
                speed = current_size / elapsed if elapsed > 0 else 0
                _import_progress[dataset_id] = {
                    "status": "downloading",
                    "phase": f"{file_idx}/{total_files}",
                    "current_file": file_name,
                    "progress": round(pct, 1),
                    "downloaded_mb": round(current_size / 1048576, 1),
                    "total_mb": round(total_size / 1048576, 1) if total_size > 0 else 0,
                    "speed_kbps": round(speed / 1024, 1) if speed > 0 else 0,
                    "message": f"正在下载 {file_name} ({current_size // 1048576}MB/{total_size // 1048576}MB)"
                }
            time.sleep(2)
        proc.wait()
        if proc.returncode != 0 or not tmp_file.exists() or tmp_file.stat().st_size < 10000:
            if tmp_file.exists():
                tmp_file.unlink()
            return False, f"下载失败: {url}"

    if not tmp_file.exists() or tmp_file.stat().st_size < 10000:
        if tmp_file.exists():
            tmp_file.unlink()
        return False, f"下载失败: 文件不完整"

    try:
        file_size = tmp_file.stat().st_size
        _import_progress[dataset_id] = {
            "status": "extracting",
            "phase": f"{file_idx}/{total_files}",
            "current_file": file_name,
            "progress": 100,
            "message": f"正在解压 {file_name}"
        }
        if fmt == "zip":
            with zipfile.ZipFile(tmp_file, "r") as zf:
                zf.extractall(target_dir)
        else:
            with tarfile.open(str(tmp_file), "r") as tf:
                tf.extractall(target_dir)
        tmp_file.unlink()
        return True, f"下载解压成功: {file_size // 1048576}MB"
    except Exception as e:
        if tmp_file.exists():
            tmp_file.unlink()
        return False, f"解压失败: {e}"


def _download_coco_from_modelscope(dataset_id: str, ds_dir: Path):
    import subprocess
    import requests as _req
    import pyarrow.parquet as _pq

    ms_api = "https://modelscope.cn/api/v1/datasets/AI-ModelScope/coco/repo/tree?Revision=master&Path=data&Recursive=true"
    try:
        resp = _req.get(ms_api, timeout=15)
        files = resp.json().get("Data", {}).get("Files", [])
    except Exception as e:
        return False, f"ModelScope API失败: {e}"

    if dataset_id == "coco2017":
        parquet_files = [f for f in files if f["Type"] == "blob" and (f["Path"].startswith("data/train-") or f["Path"].startswith("data/val-"))]
    else:
        parquet_files = [f for f in files if f["Type"] == "blob" and f["Path"].startswith("data/val-")]
    if not parquet_files:
        return False, "ModelScope未找到parquet文件"

    total_pq = len(parquet_files)
    total_size_bytes = sum(f.get("Size", 0) for f in parquet_files)
    total_imgs = int(total_size_bytes / 1048576 * 6.5)
    dl_base = "https://modelscope.cn/api/v1/datasets/AI-ModelScope/coco/repo?Revision=master&FilePath="

    img_train_dir = ds_dir / "images" / "train"
    img_val_dir = ds_dir / "images" / "val"
    lbl_train_dir = ds_dir / "labels" / "train"
    lbl_val_dir = ds_dir / "labels" / "val"
    for d in (img_train_dir, img_val_dir, lbl_train_dir, lbl_val_dir):
        d.mkdir(parents=True, exist_ok=True)

    done_files = 0
    done_imgs = 0
    dl_start_time = time.time()


    for pf in parquet_files:
        file_path = pf["Path"]
        file_name = file_path.split("/")[-1]
        is_val = "val-" in file_name
        img_dir = img_val_dir if is_val else img_train_dir
        lbl_dir = lbl_val_dir if is_val else lbl_train_dir

        tmp_pq = ds_dir / f"_dl_pq_{done_files}.parquet"
        url = dl_base + file_path

        elapsed = time.time() - dl_start_time
        eta = round(elapsed / done_files * (total_pq - done_files), 0) if done_files > 0 else 0
        _import_progress[dataset_id] = {
            "status": "downloading",
            "phase": f"{done_files+1}/{total_pq}",
            "current_file": file_name,
            "progress": round(done_files / total_pq * 100, 1),
            "downloaded_mb": done_imgs,
            "total_mb": total_imgs,
            "speed_kbps": round(done_imgs / elapsed, 1) if elapsed > 0 else 0,
            "eta_seconds": eta,
            "message": f"正在下载 {file_name} ({done_files+1}/{total_pq})"
        }

        try:
            download_ok = False
            for retry in range(3):
                if tmp_pq.exists():
                    tmp_pq.unlink()
                result = subprocess.run(
                    ["curl", "-sL", "--connect-timeout", "15", "--max-time", "120",
                     "-o", str(tmp_pq), url],
                    capture_output=True, text=True
                )
                if tmp_pq.exists() and tmp_pq.stat().st_size > 1000000:
                    download_ok = True
                    break
                time.sleep(3)
            if not download_ok:
                if tmp_pq.exists():
                    tmp_pq.unlink()
                return False, f"下载parquet失败(重试3次): {file_name}"
        except Exception as e:
            if tmp_pq.exists():
                tmp_pq.unlink()
            return False, f"下载parquet失败: {e}"

        elapsed = time.time() - dl_start_time
        eta = round(elapsed / done_files * (total_pq - done_files), 0) if done_files > 0 else 0
        _import_progress[dataset_id] = {
            "status": "extracting",
            "phase": f"{done_files+1}/{total_pq}",
            "current_file": file_name,
            "progress": round(done_files / total_pq * 100, 1),
            "eta_seconds": eta,
            "message": f"正在解析 {file_name} ({done_files+1}/{total_pq})"
        }

        try:
            table = _pq.read_table(tmp_pq)
            df = table.to_pandas()
            for _, row in df.iterrows():
                img_id = int(row["image_id"])
                img_bytes = row["image"]["bytes"]
                w = int(row["width"])
                h = int(row["height"])

                img_name = f"{img_id:012d}.jpg"
                with open(img_dir / img_name, "wb") as f:
                    f.write(img_bytes)

                lbl_name = f"{img_id:012d}.txt"
                objs = row["objects"]
                categories = objs["category"]
                bboxes = objs["bbox"]
                lbl_lines = []
                for cat, bbox in zip(categories, bboxes):
                    x1, y1, x2, y2 = float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3])
                    xc = (x1 + x2) / 2.0 / w
                    yc = (y1 + y2) / 2.0 / h
                    bw = (x2 - x1) / w
                    bh = (y2 - y1) / h
                    if bw > 0 and bh > 0:
                        lbl_lines.append(f"{int(cat)} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}")
                with open(lbl_dir / lbl_name, "w") as f:
                    f.write("\n".join(lbl_lines) + ("\n" if lbl_lines else ""))
                done_imgs += 1
        except Exception as e:
            if tmp_pq.exists():
                tmp_pq.unlink()
            return False, f"解析parquet失败: {e}"

        if tmp_pq.exists():
            tmp_pq.unlink()

        done_files += 1
        elapsed = time.time() - dl_start_time
        eta = round(elapsed / done_files * (total_pq - done_files), 0) if done_files > 0 else 0
        _import_progress[dataset_id] = {
            "status": "downloading",
            "phase": f"{done_files}/{total_pq}",
            "current_file": file_name,
            "progress": round(done_files / total_pq * 100, 1),
            "downloaded_mb": done_imgs,
            "total_mb": total_imgs,
            "speed_kbps": round(done_imgs / elapsed, 1) if elapsed > 0 else 0,
            "eta_seconds": eta,
            "message": f"已完成 {file_name}，累计 {done_imgs} 张图片 ({done_files}/{total_pq})"
        }

    return True, f"ModelScope下载完成: {done_imgs} 张图片"


def _merge_tree(src: Path, dest: Path) -> None:
    """递归把 src 下的文件移动合并到 dest（目标已存在的文件跳过）。"""
    import shutil
    dest.mkdir(parents=True, exist_ok=True)
    for entry in list(src.iterdir()):
        d = dest / entry.name
        if entry.is_dir():
            _merge_tree(entry, d)
        elif not d.exists():
            shutil.move(str(entry), str(d))


def _flatten_single_wrapper(ds_dir: Path) -> None:
    """展平解压后多出的一层包裹目录（如 coco8/coco8/ → coco8/）。

    部分数据集压缩包内层仍带一层同名目录，直接解压会导致顶层
    images/labels 为空，进而使统计与标注导入取不到数据。
    """
    import shutil
    try:
        wrappers = [d for d in ds_dir.iterdir()
                    if d.is_dir() and d.name not in ("images", "labels") and (d / "images").is_dir()]
        if len(wrappers) != 1:
            return
        src = wrappers[0]
        for item in list(src.iterdir()):
            dest = ds_dir / item.name
            if item.is_dir():
                _merge_tree(item, dest)
            elif not dest.exists():
                shutil.move(str(item), str(dest))
        try:
            shutil.rmtree(src)
        except OSError:
            pass
    except Exception:
        pass


def _do_import_with_progress(dataset_id: str):
    ds = next((d for d in DATASETS if d["id"] == dataset_id), None)
    if not ds:
        _import_progress[dataset_id] = {"status": "failed", "message": "数据集不存在"}
        return

    ws_path = Path(__file__).resolve().parent.parent / "workspace"
    ds_dir = ws_path / "datasets" / dataset_id
    ds_dir.mkdir(parents=True, exist_ok=True)
    for sub in ("images/train", "images/val", "labels/train", "labels/val"):
        (ds_dir / sub).mkdir(parents=True, exist_ok=True)

    (ds_dir / ".market_import").write_text(str(time.time()))

    existing = list((ds_dir / "images" / "train").glob("*.*"))
    if existing:
        _import_progress[dataset_id] = {"status": "completed", "progress": 100, "message": "数据已存在"}
        return

    if dataset_id in ("coco2017", "coco-val5k"):
        ok, msg = _download_coco_from_modelscope(dataset_id, ds_dir)
        if not ok:
            _import_progress[dataset_id] = {"status": "failed", "message": msg}
            return
    elif dataset_id == "neu-det":
        ok, msg = _download_neu_det(dataset_id, ds_dir)
        if not ok:
            _import_progress[dataset_id] = {"status": "failed", "message": msg}
            return
    else:
        dl_urls = _DATASET_DL_URLS.get(dataset_id)
        if not dl_urls:
            _import_progress[dataset_id] = {"status": "failed", "message": "暂不支持自动下载"}
            return

        total_files = len(dl_urls)
        for i, (url, fmt) in enumerate(dl_urls, 1):
            file_name = url.split("/")[-1]
            size_gb = ds.get("size_gb", 0)
            timeout = max(600, int(size_gb * 200))
            ok, msg = _download_with_progress(url, ds_dir, fmt, timeout, dataset_id, i, total_files, file_name)
            if not ok:
                _import_progress[dataset_id] = {"status": "failed", "message": msg}
                return

    # 展平解压后可能多出的一层包裹目录，确保顶层 images/labels 可直接使用
    _flatten_single_wrapper(ds_dir)

    classes = ds.get("classes", 1)
    class_names = _gen_class_names(dataset_id, classes)
    yaml_lines = [f"path: {ds_dir}", "train: images/train", "val: images/val", "names:"]
    for i, name in enumerate(class_names):
        yaml_lines.append(f"  {i}: {name}")
    (ds_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n")

    init_db()
    db = _get_db()
    import_id = f"IMP-{int(time.time()) % 1000000}"
    local_path = f"workspace/datasets/{dataset_id}"
    db.execute(
        "INSERT INTO imported_datasets (id, dataset_id, name, source, status, local_path, created_at) VALUES (?,?,?,?,?,?,?)",
        (import_id, dataset_id, ds["name"], ds["source"], "imported", local_path, time.time()),
    )
    db.commit()
    db.close()

    train_count = len(list((ds_dir / "images" / "train").glob("*.*")))
    val_count = len(list((ds_dir / "images" / "val").glob("*.*")))
    _import_progress[dataset_id] = {
        "status": "completed",
        "progress": 100,
        "train_count": train_count,
        "val_count": val_count,
        "message": f"完成: train={train_count}, val={val_count}"
    }


def import_dataset_async(dataset_id: str):
    ds = next((d for d in DATASETS if d["id"] == dataset_id), None)
    if not ds:
        return {"ok": False, "error": "dataset not found"}

    if dataset_id in _import_progress and _import_progress[dataset_id].get("status") in ("downloading", "extracting", "converting"):
        return {"ok": False, "error": "该数据集正在下载中"}

    _import_progress[dataset_id] = {
        "status": "starting",
        "progress": 0,
        "message": f"准备下载 {ds['name']}"
    }

    t = threading.Thread(target=_do_import_with_progress, args=(dataset_id,), daemon=True)
    t.start()
    return {"ok": True, "message": f"已开始异步下载 {ds['name']}", "dataset_id": dataset_id}


def list_imported():
    init_db()
    db = _get_db()
    rows = db.execute("SELECT * FROM imported_datasets ORDER BY created_at DESC").fetchall()
    db.close()
    return {"ok": True, "datasets": [dict(r) for r in rows]}