#!/usr/bin/env python3
"""合成人形机器人遥操作示教 episode 数据集 + 采集规范文档 + 本体定义。

场景：具身智能数据采集工厂的示教数据质检。
产出：
  data/episodes/EP-*.json     15 条示教 episode（轨迹+视觉+任务+指标）
  data/ontology.json          缺陷本体 V1 + 演化提案（反光跟踪丢失）
  data/qc_records.xlsx         历史 QC 记录（V1 口径）
  docs/采集规范-V1.0.docx      质检判定条款（V1：4 类缺陷）
  docs/采集规范-V2.0.docx      V2：新增 3.5 反光条款 + 4.3 关键段保护
  docs/值班交接记录.md
"""
import json
import math
import os
import random

import numpy as np
from docx import Document
from docx.shared import Pt
from openpyxl import Workbook

BASE = "/home/ma-user/work/embodied-qc"
EP_DIR = os.path.join(BASE, "data", "episodes")
DOC_DIR = os.path.join(BASE, "docs")
os.makedirs(EP_DIR, exist_ok=True)
os.makedirs(DOC_DIR, exist_ok=True)

random.seed(2026)
np.random.seed(2026)

HZ_STORE = 10          # 存储采样率
DUR = 24.0             # episode 时长（秒）
N_JOINTS = 14          # 双臂 7-DOF
JOINT_LIMITS = 150.0    # 关节限位（度）

# 任务段定义：接近/抓取/搬运/放置；抓取与放置为关键段
SEGMENTS = [
    {"name": "接近", "t_start": 0.0, "t_end": 8.0, "critical": False},
    {"name": "抓取", "t_start": 8.0, "t_end": 12.0, "critical": True},
    {"name": "搬运", "t_start": 12.0, "t_end": 20.0, "critical": False},
    {"name": "放置", "t_start": 20.0, "t_end": 24.0, "critical": True},
]


def min_jerk(p0, p1, t, T):
    """单段最小抖动插值。"""
    s = np.clip(t / T, 0, 1)
    return p0 + (p1 - p0) * (10 * s**3 - 15 * s**4 + 6 * s**5)


def build_trajectory(waypoints, jitter_sigma=0.0, limit_burst=None):
    """按段间路点生成 14 关节轨迹；可注入抖动噪声与关节超限。"""
    ts = np.arange(0, DUR, 1.0 / HZ_STORE)
    traj = np.zeros((len(ts), N_JOINTS))
    for j in range(N_JOINTS):
        pts = [w[j] for w in waypoints]
        for si in range(len(pts) - 1):
            t0, t1 = SEGMENTS[si]["t_start"], SEGMENTS[si]["t_end"]
            mask = (ts >= t0) & (ts < t1)
            traj[mask, j] = min_jerk(pts[si], pts[si + 1], ts[mask] - t0, t1 - t0)
        traj[ts >= SEGMENTS[-1]["t_end"], j] = pts[-1]
    if jitter_sigma > 0:
        noise = np.random.normal(0, jitter_sigma, traj.shape)
        # 高频抖动：相邻样本强噪声
        traj = traj + noise
    if limit_burst:
        j_id, t0, t1, peak_rad = limit_burst
        mask = (ts >= t0) & (ts <= t1)
        n = int(mask.sum())
        ramp = np.sin(np.linspace(0, np.pi, n)) ** 2
        start = traj[mask, j_id][0]
        # 从当前值平滑冲到目标角度再回落，确保峰值角度可控
        traj[mask, j_id] = start + ramp * (peak_rad - start)
    return ts, traj


def compute_motion_metrics(ts, traj):
    """从轨迹计算平滑度与限位指标（与规范 3.1/3.4 对齐）。"""
    dt = 1.0 / HZ_STORE
    vel = np.gradient(np.degrees(traj), dt, axis=0)      # deg/s
    acc = np.gradient(vel, dt, axis=0)
    jerk = np.gradient(acc, dt, axis=0)
    avg_jerk = float(np.abs(jerk).mean() / 1000.0)        # 归一化（千分位）
    peak_vel = float(np.abs(vel).max())
    violations = []
    over = np.degrees(np.abs(traj)) > JOINT_LIMITS
    for j in range(N_JOINTS):
        idx = np.where(over[:, j])[0]
        if len(idx):
            violations.append({
                "joint": j, "t_s": round(float(ts[idx[0]]), 2),
                "angle_deg": round(float(np.degrees(traj[idx[0], j])), 1),
                "limit_deg": JOINT_LIMITS,
            })
    return round(avg_jerk, 3), round(peak_vel, 1), violations


def build_vision(ts, base_quality=0.90, occlusion=None, reflection=None):
    """生成逐帧手部跟踪质量流；可注入遮挡段与反光段。"""
    q = np.clip(np.random.normal(base_quality, 0.02, len(ts)), 0.5, 0.99)
    flags_reflect = np.zeros(len(ts), dtype=int)
    flags_occl = np.zeros(len(ts), dtype=int)
    if occlusion:
        t0, t1, low = occlusion
        mask = (ts >= t0) & (ts <= t1)
        q[mask] = np.random.uniform(low, low + 0.15, mask.sum())
        flags_occl[mask] = 1
    if reflection:
        t0, t1, low = reflection
        mask = (ts >= t0) & (ts <= t1)
        q[mask] = np.random.uniform(low, low + 0.12, mask.sum())
        flags_reflect[mask] = 1
    return q, flags_occl, flags_reflect


def vision_metrics(ts, q, flags_occl, flags_reflect):
    """视觉指标：均值/最小值、连续遮挡段、反光段（与规范 3.3/3.5 对齐）。"""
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
    occl_segs = contiguous(flags_occl)
    refl_segs = contiguous(flags_reflect)
    max_occl = max((b - a for a, b in occl_segs), default=0.0)
    return {
        "avg_tracking_quality": round(float(q.mean()), 3),
        "min_tracking_quality": round(float(q.min()), 3),
        "occlusion_segments": [{"t_start": a, "t_end": b} for a, b in occl_segs],
        "max_continuous_occlusion_s": round(float(max_occl), 2),
        "reflection_segments": [{"t_start": a, "t_end": b,
                                 "min_quality": round(float(q[(ts >= a) & (ts <= b)].min()), 3)}
                                for a, b in refl_segs],
        "frames": int(len(ts)),
    }


def make_episode(ep_id, task, operator, defect=None):
    """生成单条 episode。defect ∈ {None, jitter, incomplete, occlusion, joint_limit,
    reflect_nc(非关键段反光), reflect_c(关键段反光)}"""
    wps = [np.random.uniform(-0.8, 0.8, N_JOINTS) for _ in range(len(SEGMENTS) + 1)]
    jitter_sigma = 0.0
    limit_burst = None
    occlusion = None
    reflection = None
    grasp_ok, place_ok = True, True

    if defect == "jitter":
        jitter_sigma = 0.055          # 高频噪声 → jerk 超标
    elif defect == "incomplete":
        place_ok = False              # 任务未完成（放置失败）
    elif defect == "occlusion":
        occlusion = (13.5, 16.8, 0.18)   # 搬运段连续遮挡 3.3s > 2.0s
    elif defect == "joint_limit":
        # 缓慢冲过限位：155°（刚超 150° 限位），峰值速度控制在 120°/s 内，
        # 保证 EP-015 只触发 3.4 关节超限，不连带触发 3.1。
        limit_burst = (3, 7.0, 12.0, math.radians(152.0))
    elif defect == "reflect_nc":
        reflection = (3.0, 4.8, 0.31)     # 接近段（非关键）反光，质量跌到 ~0.31
    elif defect == "reflect_c":
        reflection = (9.0, 10.5, 0.28)    # 抓取段（关键）反光

    ts, traj = build_trajectory(wps, jitter_sigma, limit_burst)
    avg_jerk, peak_vel, violations = compute_motion_metrics(ts, traj)
    base_q = 0.90 if defect not in ("reflect_nc", "reflect_c") else 0.91
    q, f_occl, f_refl = build_vision(ts, base_q, occlusion, reflection)
    vis = vision_metrics(ts, q, f_occl, f_refl)

    # 反光 episode 的均值质量仍需 ≥0.80（V1 判合格的关键）
    if defect in ("reflect_nc", "reflect_c"):
        boost = np.random.uniform(0.93, 0.97, len(ts))
        q = np.where(f_refl == 0, np.maximum(q, boost), q)
        vis = vision_metrics(ts, q, f_occl, f_refl)

    ep = {
        "episode_id": ep_id,
        "task_type": task,
        "robot": "HR-14 双臂人形机器人",
        "operator": operator,
        "duration_s": DUR,
        "sample_hz": HZ_STORE,
        "num_joints": N_JOINTS,
        "joint_limits_deg": JOINT_LIMITS,
        "segments": SEGMENTS,
        "motion": {
            "avg_jerk": avg_jerk,
            "peak_velocity_deg_s": peak_vel,
            "joint_limit_violations": violations,
        },
        "vision": vis,
        "task_result": {"grasp_success": grasp_ok, "place_success": place_ok},
        "trajectory_deg": np.degrees(traj).tolist(),  # 全精度存储，保证工具重算与摘要一致
        "tracking_quality": [round(float(x), 3) for x in q],
        "reflect_flags": f_refl.tolist(),
    }
    return ep


# ---------------- 生成 15 条 episode ----------------
DEFECTS = {
    "EP-20261201-009": "jitter",
    "EP-20261201-010": "incomplete",
    "EP-20261201-011": "reflect_nc",   # 演示主角：V1 合格 → V2 需补采
    "EP-20261201-012": "reflect_nc",   # 聚类证据 2
    "EP-20261201-013": "reflect_c",    # 关键段反光：V1 合格 → V2 不合格
    "EP-20261201-014": "occlusion",
    "EP-20261201-015": "joint_limit",
}
TASKS = ["抓取-圆柱工件入箱", "抓取-方块工件入箱", "抽屉取物"]
episodes = []
for i in range(1, 16):
    ep_id = f"EP-20261201-{i:03d}"
    defect = DEFECTS.get(ep_id)
    ep = make_episode(ep_id, TASKS[i % len(TASKS)], f"采集员{1 + i % 3:02d}", defect)
    episodes.append(ep)
    with open(os.path.join(EP_DIR, f"{ep_id}.json"), "w", encoding="utf-8") as f:
        json.dump(ep, f, ensure_ascii=False)
print(f"episodes: {len(episodes)}")

# ---------------- 本体（缺陷分类学）V1 + 演化提案 ----------------
ontology = {
    "version": "1.0.0",
    "updated_at": "2026-12-01T09:00:00+08:00",
    "entity_types": [
        "机器人", "示教Episode", "任务段", "缺陷类型", "采集规范条款",
        "质检记录", "补采方案", "采集员",
    ],
    "relation_types": ["包含", "属于", "判定为", "引用", "产生", "执行"],
    "defect_types": [
        {"id": "DT-01", "name": "轨迹抖动", "clause": "3.1", "status": "confirmed",
         "definition": "平均归一化jerk>0.60 或峰值速度>120°/s"},
        {"id": "DT-02", "name": "任务未完成", "clause": "3.2", "status": "confirmed",
         "definition": "任务标注存在失败项"},
        {"id": "DT-03", "name": "遮挡超时", "clause": "3.3", "status": "confirmed",
         "definition": "跟踪质量均值<0.80 或单次连续遮挡>2.0s"},
        {"id": "DT-04", "name": "关节超限", "clause": "3.4", "status": "confirmed",
         "definition": "任一关节角度超过限位"},
    ],
    "proposals": [
        {
            "proposal_id": "PROP-2026-001",
            "type": "new_defect_type",
            "name": "反光跟踪丢失",
            "suggested_id": "DT-05",
            "suggested_clause": "3.5",
            "definition": "反光标记段内手部跟踪质量<0.50，但全程均值指标不触发",
            "evidence_episodes": ["EP-20261201-011", "EP-20261201-012", "EP-20261201-013"],
            "pattern_basis": "聚类发现 3 条 episode 存在共同模式：非遮挡帧跟踪质量正常，"
                             "反光标记段质量跌至 0.28-0.43，均值仍≥0.80，现行条款无法覆盖",
            "status": "pending",
            "proposed_at": "2026-12-01T15:20:00+08:00",
            "proposed_by": "质检聚类管道",
        }
    ],
}
with open(os.path.join(BASE, "data", "ontology.json"), "w", encoding="utf-8") as f:
    json.dump(ontology, f, ensure_ascii=False, indent=2)
print("ontology: v1 + 1 pending proposal")

# ---------------- 历史 QC 记录（V1 口径） ----------------
wb = Workbook()
ws = wb.active
ws.title = "质检记录"
ws.append(["记录编号", "日期", "Episode", "任务", "判定", "依据条款", "缺陷类型", "处置", "质检员", "备注"])
qc_rows = []
for i, ep in enumerate(episodes, 1):
    m, v, tr = ep["motion"], ep["vision"], ep["task_result"]
    defect = DEFECTS.get(ep["episode_id"])
    if defect == "jitter":
        verdict, clause, dt = "需补采", "3.1", "轨迹抖动"
        note = "全程重采"
    elif defect == "incomplete":
        verdict, clause, dt = "不合格", "3.2", "任务未完成"
        note = "整条退回"
    elif defect == "occlusion":
        verdict, clause, dt = "需补采", "3.3", "遮挡超时"
        note = "遮挡段前后扩展2s补采"
    elif defect == "joint_limit":
        verdict, clause, dt = "不合格", "3.4", "关节超限"
        note = "整条退回并检查标定"
    else:
        # 干净 + 反光 episode 在 V1 口径下均判合格
        verdict, clause, dt = "合格", "3.1/3.2/3.3/3.4", "-"
        note = ""
        if defect in ("reflect_nc", "reflect_c"):
            note = "算法组反馈：反光段跟踪异常，待规范修订"
    qc_rows.append([f"QC-20261201-{i:03d}", "2026-12-01", ep["episode_id"],
                    ep["task_type"], verdict, clause, dt, note, "质检员A", note])
for r in qc_rows:
    ws.append(r)
for col, w in zip("ABCDEFGHIJ", [16, 12, 20, 20, 10, 16, 14, 26, 10, 30]):
    ws.column_dimensions[col].width = w
wb.save(os.path.join(BASE, "data", "qc_records.xlsx"))
print("qc_records.xlsx done")


# ---------------- 采集规范 V1.0 / V2.0 ----------------
def add_heading(doc, text, level=1):
    return doc.add_heading(text, level=level)


def add_para(doc, text, bold=False):
    p = doc.add_paragraph()
    r = p.add_run(text)
    r.font.size = Pt(11)
    r.bold = bold


def make_policy(version):
    doc = Document()
    add_heading(doc, "具身智能示教数据采集与质检规范", 0)
    add_para(doc, f"版本：{version}    生效日期：{'2026-11-01' if version == 'V1.0' else '2026-12-02'}    密级：内部",
             bold=True)
    add_para(doc, "适用范围：人形机器人遥操作示教数据采集工厂的全部示教 Episode 及其质检判定。")
    add_heading(doc, "第一章 总则", 1)
    add_para(doc, "1.1 示教数据质量直接决定策略训练效果，所有入训练集的 Episode 必须经质检判定。")
    add_para(doc, "1.2 每次判定必须引用本规范具体条款编号，并同步记录指标证据（数值、时间段、帧号）。")
    add_heading(doc, "第三章 质量判定条款", 1)
    add_heading(doc, "3.1 轨迹平滑度", 2)
    add_para(doc, "3.1.1 平均归一化 jerk ≤ 0.60，且峰值关节速度 ≤ 120°/s。违反视为「轨迹抖动」。")
    add_heading(doc, "3.2 任务完成", 2)
    add_para(doc, "3.2.1 任务标注必须全部成功（抓取成功、放置成功等）。任一失败视为「任务未完成」。")
    add_heading(doc, "3.3 视觉跟踪", 2)
    add_para(doc, "3.3.1 全程手部跟踪质量均值 ≥ 0.80，且单次连续遮挡时长 ≤ 2.0 秒。违反视为「遮挡超时」。")
    add_heading(doc, "3.4 关节限位", 2)
    add_para(doc, "3.4.1 全程任一关节角度不得超过限位（150°）。违反视为「关节超限」。")
    if version == "V2.0":
        add_heading(doc, "3.5 反光段跟踪丢失（V2.0 新增）", 2)
        add_para(doc, "3.5.1 反光标记段内手部跟踪质量 < 0.50 的片段，视为「反光跟踪丢失」。"
                      "该缺陷不影响 3.3 的均值判定，单独计。")
    add_heading(doc, "第四章 判定与补采", 1)
    add_para(doc, "4.1 判定输出：合格（全部条款通过）/ 不合格（3.2、3.4 违反，整条退回）/ 需补采（3.1、3.3 违反，可局部补采）。")
    add_para(doc, "4.2 补采规则：3.1 违反→全程重采；3.3 违反→遮挡段前后各扩展 2 秒补采。")
    if version == "V2.0":
        add_heading(doc, "4.3 关键任务段保护（V2.0 新增）", 2)
        add_para(doc, "4.3.1 关键任务段（抓取、放置）内出现任何缺陷（含 3.5），判定为不合格，整条重采。")
        add_para(doc, "4.3.2 非关键段出现 3.5 反光跟踪丢失，判定为需补采：重采该段并更换哑光工装。")
        add_para(doc, "4.4 版本切换：跨版本判定须同时记录新旧条款对照；生效日期前按原版本执行。")
    add_heading(doc, "第五章 记录与追溯", 1)
    add_para(doc, "5.1 每次判定归档：判定时间、引用条款、指标证据、处置动作、质检员。")
    add_para(doc, "5.2 质检助手建议与本规范冲突时，以本规范为准，并上报规范维护人修订。")
    doc.save(os.path.join(DOC_DIR, f"具身智能示教数据采集与质检规范-{version}.docx"))


make_policy("V1.0")
make_policy("V2.0")
print("policy V1.0/V2.0 done")

# ---------------- 值班交接记录 ----------------
with open(os.path.join(DOC_DIR, "值班交接记录.md"), "w", encoding="utf-8") as f:
    f.write("""# 数据采集工厂值班交接记录

## 2026-12-01 晚班交接（质检员A → 质检员B）

1. 今日共采集 15 条示教 Episode（EP-20261201-001 ~ 015），已按 V1.0 规范完成质检：
   8 条合格、2 条不合格（010 任务未完成、015 关节超限）、2 条需补采（009 轨迹抖动、014 遮挡超时）。
2. **重点关注**：EP-011 / 012 / 013 三条被算法组反馈"反光段手部跟踪异常"，
   但按现行 V1.0 条款（均值 ≥0.80）均判合格，已提交聚类分析。质检聚类管道生成了
   新缺陷类型提案 PROP-2026-001（反光跟踪丢失），**待人工确认**。
3. 规范 V2.0 征求意见稿已下发（新增 3.5 反光条款与 4.3 关键段保护），预计 12-02 生效。
   生效前仍按 V1.0 执行。
4. 采集线 3 号工位反光率偏高，建议更换哑光垫（已在工单系统报修）。
""")
print("handover.md done")
print("ALL_DATASET_OK ->", BASE)
