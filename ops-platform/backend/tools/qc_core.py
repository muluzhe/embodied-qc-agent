"""示教质检核心逻辑共享层。

被两端复用，保证口径一致：
- backend/mcp_server.py（9 个质检 MCP 工具，供 Nexent 智能体调用）
- backend/api.py（可视化大屏 / 演进详情页只读 API）

包含：episode 加载与指标重算、V1/V2 双版本判定引擎、
三角色评审 Memo 生成（只读回放）、质检台账读取、复检记录读取。
"""
from __future__ import annotations

import json
import os

QC_DATA_ROOT = os.environ.get("EMBODIED_QC_DATA", "/home/ma-user/work/embodied-qc/data")
QC_EPISODE_PREFIX = "EP-20261201-"

QC_THRESHOLDS = {
    "jerk_max": 0.60,          # 条款3.1 平均归一化jerk上限
    "peak_vel_max": 120.0,     # 条款3.1 峰值速度上限 °/s
    "avg_q_min": 0.80,         # 条款3.3 跟踪质量均值下限
    "max_occl_s": 2.0,         # 条款3.3 最长连续遮挡上限 s
    "reflect_q_min": 0.50,     # 条款3.5(提案) 反光段质量下限
    "occl_frame_q": 0.50,      # 重建遮挡帧的判定阈值（q<该值且非反光帧）
}


def norm_episode_id(episode_id: str) -> str:
    """容错归一化：011 / EP-011 / EP-20261201-011 → EP-20261201-011。"""
    eid = (episode_id or "").strip()
    if not eid:
        return ""
    if eid.startswith(QC_EPISODE_PREFIX):
        return eid
    digits = eid.replace("EP-", "").replace("ep-", "").strip()
    if digits.isdigit():
        return f"{QC_EPISODE_PREFIX}{int(digits):03d}"
    return eid


def load_episode(episode_id: str) -> dict:
    eid = norm_episode_id(episode_id)
    path = os.path.join(QC_DATA_ROOT, "episodes", f"{eid}.json")
    if not eid or not os.path.isfile(path):
        available = sorted(
            f[:-5] for f in os.listdir(os.path.join(QC_DATA_ROOT, "episodes"))
            if f.endswith(".json")
        ) if os.path.isdir(os.path.join(QC_DATA_ROOT, "episodes")) else []
        raise FileNotFoundError(
            f"episode 不存在: '{episode_id}'（归一化后 '{eid}'）。可用: {', '.join(available)}"
        )
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def recompute_motion(ep: dict) -> dict:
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


def recompute_vision(ep: dict) -> dict:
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
    f_occl = ((q < QC_THRESHOLDS["occl_frame_q"]) & (f_refl == 0)).astype(int)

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


def task_complete(ep: dict) -> bool:
    tr = ep.get("task_result", {})
    return bool(tr.get("grasp_success")) and bool(tr.get("place_success"))


# ---------------- V1 / V2 双版本判定引擎 ----------------

def compute_verdict(ep: dict, evolved: bool = False) -> dict:
    """按规范条款重算判定。evolved=False 走 V1.0（3.1~3.4），True 走 V2.0（+3.5/4.3）。

    返回 {verdict, clauses, defect, disposition, segment_defects}。
    4.3 关键段保护仅对段内缺陷（3.3 遮挡 / 3.5 反光）升级为不合格；
    全程性缺陷（3.1 抖动）保持需补采，与决议验收断言口径一致。
    """
    motion = recompute_motion(ep)
    vision = recompute_vision(ep)
    complete = task_complete(ep)
    critical = [(s["t_start"], s["t_end"]) for s in ep.get("segments", []) if s.get("critical")]

    def hits_critical(a: float, b: float) -> bool:
        return any(not (b < t0 or a > t1) for t0, t1 in critical)

    segment_defects = []   # 段内缺陷：{clause, name, t_start, t_end, in_critical}
    if not complete:
        return {"verdict": "不合格", "clauses": ["3.2"], "defect": "任务未完成",
                "disposition": "整条退回", "segment_defects": []}
    if motion["joint_limit_violations"]:
        return {"verdict": "不合格", "clauses": ["3.4"], "defect": "关节超限",
                "disposition": "整条退回并检查标定", "segment_defects": []}
    if motion["avg_jerk"] > QC_THRESHOLDS["jerk_max"] or motion["peak_velocity_deg_s"] > QC_THRESHOLDS["peak_vel_max"]:
        return {"verdict": "需补采", "clauses": ["3.1"], "defect": "轨迹抖动",
                "disposition": "全程重采", "segment_defects": []}
    if vision["avg_tracking_quality"] < QC_THRESHOLDS["avg_q_min"] or vision["max_continuous_occlusion_s"] > QC_THRESHOLDS["max_occl_s"]:
        for seg in vision["occlusion_segments"]:
            segment_defects.append({"clause": "3.3", "name": "遮挡超时",
                                    "t_start": seg["t_start"], "t_end": seg["t_end"],
                                    "in_critical": hits_critical(seg["t_start"], seg["t_end"])})
        if evolved and any(d["in_critical"] for d in segment_defects):
            return {"verdict": "不合格", "clauses": ["3.3", "4.3"], "defect": "遮挡超时（关键段）",
                    "disposition": "整条重采（关键段保护）", "segment_defects": segment_defects}
        return {"verdict": "需补采", "clauses": ["3.3"], "defect": "遮挡超时",
                "disposition": "遮挡段前后扩展2s补采", "segment_defects": segment_defects}
    if evolved:
        refl_hits = [r for r in vision["reflection_segments"]
                    if r["min_quality"] < QC_THRESHOLDS["reflect_q_min"]]
        if refl_hits:
            for r in refl_hits:
                segment_defects.append({"clause": "3.5", "name": "反光跟踪丢失",
                                        "t_start": r["t_start"], "t_end": r["t_end"],
                                        "in_critical": r["in_critical_segment"]})
            if any(d["in_critical"] for d in segment_defects):
                return {"verdict": "不合格", "clauses": ["3.5", "4.3"], "defect": "反光跟踪丢失（关键段）",
                        "disposition": "整条重采（依据4.3.1）", "segment_defects": segment_defects}
            return {"verdict": "需补采", "clauses": ["3.5"], "defect": "反光跟踪丢失",
                    "disposition": "局部补采反光段并更换哑光工装（依据4.3.2）",
                    "segment_defects": segment_defects}
    return {"verdict": "合格", "clauses": [], "defect": None,
            "disposition": "入训练集", "segment_defects": []}


# ---------------- 三角色评审 Memo（只读回放） ----------------

def build_review_memos(proposal: dict, evidences: list[dict]) -> dict:
    """基于证据 episode 实测数据生成三角色独立 Memo（确定性控制面，非 LLM 生成）。

    evidences: [{episode_id, avg_tracking_quality, reflection_segments, task_complete}]
    与 MCP 工具 collect_review_memos 同一实现，供演进详情页只读回放
    （提案确认后仍可重现评审现场）。
    """
    affected = [e["episode_id"] for e in evidences]
    critical_hits = [e["episode_id"] for e in evidences
                     if any(r["in_critical_segment"] for r in e["reflection_segments"])]
    worst_q = min((r["min_quality"] for e in evidences for r in e["reflection_segments"]), default=None)
    memos = [
        {
            "role": "数据质量工程师",
            "stance": "支持",
            "key_points": [
                f"{len(affected)}条证据episode呈现同一模式：全程均值合格（≥{QC_THRESHOLDS['avg_q_min']}）"
                f"但反光段最低跟踪质量仅{worst_q}（阈值提案{QC_THRESHOLDS['reflect_q_min']}）",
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
    return {
        "protocol": "各角色独立评审（互不可见），由质检主管综合分歧后决策",
        "evidence_facts": {
            "affected_episodes": affected,
            "critical_segment_hits": critical_hits,
            "worst_reflection_quality": worst_q,
        },
        "memos": memos,
    }


def collect_evidence(proposal: dict) -> list[dict]:
    """加载提案证据 episode 的实测数据事实（供 Memo 生成与详情页汇总）。"""
    evidences = []
    for eid in proposal.get("evidence_episodes", []):
        try:
            ep = load_episode(eid)
        except FileNotFoundError:
            continue
        v = recompute_vision(ep)
        evidences.append({
            "episode_id": ep["episode_id"],
            "avg_tracking_quality": v["avg_tracking_quality"],
            "reflection_segments": v["reflection_segments"],
            "task_complete": task_complete(ep),
        })
    return evidences


# ---------------- 质检台账 / 复检记录 ----------------

def load_qc_ledger(episode_id: str = "") -> list[dict]:
    """读取历史质检台账 qc_records.xlsx（旧判定来源）。episode_id 为空返回全部。"""
    import openpyxl
    path = os.path.join(QC_DATA_ROOT, "qc_records.xlsx")
    if not os.path.isfile(path):
        return []
    wb = openpyxl.load_workbook(path, read_only=True)
    ws = wb["质检记录"]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()
    header = [str(h) for h in rows[0]]
    eid = norm_episode_id(episode_id)
    records = []
    for r in rows[1:]:
        if not r or not r[0]:
            continue
        rec = dict(zip(header, r))
        if eid and rec.get("Episode") != eid:
            continue
        records.append({k: (v if v is not None else "") for k, v in rec.items()})
    return records


def load_recheck_records(episode_id: str = "") -> list[dict]:
    """读取复检记录 recheck_records.json（实际重判来源）。episode_id 为空返回全部。

    记录结构：{record_id, episode_id, original_verdict, revision_id, new_verdict,
    disposition, basis, checked_at, checked_by, run_id}
    """
    data = _read_json("recheck_records.json") or {"records": []}
    records = data.get("records", [])
    eid = norm_episode_id(episode_id)
    return [r for r in records if not eid or r.get("episode_id") == eid]


def load_ontology(name: str = "ontology.json") -> dict | None:
    return _read_json(name)


def _read_json(path_rel: str):
    path = os.path.join(QC_DATA_ROOT, path_rel)
    if not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)
