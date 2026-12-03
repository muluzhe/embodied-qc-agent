#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成技术文档所用的灰度插图。

设计约束：
  - 纯灰度，不使用任何彩色
  - 线条统一宽度，填充使用浅灰
  - 中文使用思源黑体（Noto Sans CJK SC）

排版要点：
  画布纵轴 0-100，与画布高度（英寸）绑定，因此可以按“磅”精确推算文本块高度。
  所有多行文本一律用 stack() 自上而下堆叠，避免居中定位导致的行间侵入。
"""
import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

matplotlib.rcParams["font.sans-serif"] = ["Noto Sans CJK SC"]
matplotlib.rcParams["font.family"] = "sans-serif"
matplotlib.rcParams["axes.unicode_minus"] = False

OUT = os.path.dirname(os.path.abspath(__file__))

BLACK = "#000000"
D70 = "#4d4d4d"
D50 = "#808080"
L88 = "#e0e0e0"
L93 = "#ededed"
L97 = "#f7f7f7"
WHITE = "#ffffff"

_H = 6.0  # 当前画布高度（英寸）


def u(pt):
    """磅 -> 画布纵向单位。"""
    return pt / (72.0 * _H) * 100.0


def th(text, fs, ls_):
    """文本块高度（画布单位）。"""
    return (text.count("\n") + 1) * fs * ls_ / (72.0 * _H) * 100.0


def box(ax, x, y, w, h, fc=L97, ec=D70, lw=1.05, ls="solid", z=2):
    ax.add_patch(FancyBboxPatch(
        (x, y), w, h, boxstyle="round,pad=0,rounding_size=0.6",
        linewidth=lw, edgecolor=ec, facecolor=fc, linestyle=ls, zorder=z))


def txt(ax, x, y, s, fs=9, color=BLACK, weight="normal", ha="center",
        va="center", ls_=1.6, z=3, rotation=0):
    ax.text(x, y, s, fontsize=fs, color=color, weight=weight, ha=ha, va=va,
            linespacing=ls_, zorder=z, rotation=rotation)


def stack(ax, xc, top, items, pad=2.2, gap=1.5):
    """从 top 起自上而下排布文本块，返回结束位置。

    items: [{"t":文本, "fs":字号, "c":颜色, "w":字重, "ls":行距, "gap":块后间距}]
    """
    y = top - pad
    for it in items:
        text = it["t"]
        fs = it.get("fs", 9.0)
        ls_ = it.get("ls", 1.6)
        h = th(text, fs, ls_)
        y -= h / 2
        txt(ax, xc, y, text, fs=fs, color=it.get("c", BLACK),
            weight=it.get("w", "normal"), ls_=ls_)
        y -= h / 2 + it.get("gap", gap)
    return y


def arrow(ax, p1, p2, lw=1.1, color=D70, ls="solid", ms=8, style="-|>"):
    ax.add_patch(FancyArrowPatch(
        p1, p2, arrowstyle=style, mutation_scale=ms, linewidth=lw,
        color=color, linestyle=ls, shrinkA=1.0, shrinkB=1.0, zorder=4))


def new_ax(w, h):
    global _H
    _H = h
    fig, ax = plt.subplots(figsize=(w, h))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 100)
    ax.axis("off")
    fig.subplots_adjust(left=0.008, right=0.992, top=0.992, bottom=0.008)
    return fig, ax


def save(fig, name):
    p = os.path.join(OUT, name)
    fig.savefig(p, dpi=220, facecolor=WHITE, bbox_inches="tight",
                pad_inches=0.06)
    plt.close(fig)
    print("已生成", p)


# =====================================================================
# 图 1  系统分层架构
# =====================================================================
def fig1():
    """系统分层架构。画布加高，各带高度按文本实际高度计算，避免压框。"""
    fig, ax = new_ax(9.2, 9.6)
    L, W = 3.0, 94.0
    XC = L + W / 2
    PAD, GAP = 2.2, 1.2

    def band(y, h, items, fc=L97, ec=D70, lw=1.3):
        box(ax, L, y, W, h, fc=fc, ec=ec, lw=lw)
        stack(ax, XC, y + h, items, pad=PAD, gap=GAP)

    # 前端展示层（内容高 6.5u + 上下留白 4.4 + 间距 1.2 ≈ 12.1）
    band(87.5, 12.0, [
        {"t": "前端展示层", "fs": 11.5, "w": "bold"},
        {"t": "React 18 · TypeScript · Ant Design 5 · Recharts · Monaco",
         "fs": 8.8, "c": D70, "ls": 1.5},
        {"t": "设备上下文 DeviceProvider 统一全站展示口径 · 36 个功能页面",
         "fs": 8.8, "c": D70, "ls": 1.5},
    ])
    arrow(ax, (XC, 87.1), (XC, 85.6), lw=1.2)
    txt(ax, XC + 1.8, 86.4, "HTTP / WebSocket", fs=8.2, color=D50, ha="left")

    # 接口服务层
    band(73.0, 12.0, [
        {"t": "接口服务层", "fs": 11.5, "w": "bold"},
        {"t": "FastAPI · uvicorn · 端口 8001", "fs": 8.8, "c": D70, "ls": 1.5},
        {"t": "约 250 个 REST 端点 · 3 个 WebSocket · SQLite 指标库 · APScheduler 定时采集",
         "fs": 8.8, "c": D70, "ls": 1.5},
    ])
    arrow(ax, (XC, 72.6), (XC, 71.1), lw=1.2)

    # 业务模块层（标题 + 3×3 网格）
    BY, BH = 46.5, 24.0
    box(ax, L, BY, W, BH, fc=L97, ec=D70, lw=1.3)
    stack(ax, XC, BY + BH, [{"t": "业务模块层", "fs": 11.5, "w": "bold"}], pad=2.2)
    mods = ["训练作业管理", "算子工作台", "数据标注 / 标注 PK",
            "数据集广场", "模型压缩与部署", "MCP 工具网关",
            "权限 / 审批 / 审计", "任务监控", "多服务器管理"]
    x0, bw, bh, gx, gy = 6.0, 27.0, 4.4, 2.5, 1.2
    grid_top = BY + BH - u(40)
    for i, m in enumerate(mods):
        r, c = divmod(i, 3)
        y = grid_top - bh - r * (bh + gy)
        box(ax, x0 + c * (bw + gx), y, bw, bh, fc=WHITE, ec=D70, lw=0.95)
        txt(ax, x0 + c * (bw + gx) + bw / 2, y + bh / 2, m, fs=8.9)
    arrow(ax, (XC, 46.1), (XC, 44.6), lw=1.4)

    # 统一设备抽象层（标题 + 副标题 + 5 个模块）
    AY, AH = 23.5, 21.0
    box(ax, L, AY, W, AH, fc=L93, ec=BLACK, lw=1.6)
    stack(ax, XC, AY + AH, [
        {"t": "统一设备抽象层   accel/", "fs": 12.0, "w": "bold"},
        {"t": "上层唯一入口，屏蔽各类国产加速卡差异（1,932 行 / 12 个模块）",
         "fs": 8.7, "c": D70, "ls": 1.5},
    ], pad=2.2, gap=1.0)
    comp = [("registry", "探测 · 选择 · 热切换"), ("client", "统一门面"),
            ("torch_compat", "运行时适配"), ("store", "选择持久化"),
            ("base", "接口与能力声明")]
    cw, ch, cgap = 16.8, 7.8, 1.8
    cx0 = L + (W - (5 * cw + 4 * cgap)) / 2
    cy = AY + 2.2
    for i, (t1, t2) in enumerate(comp):
        x = cx0 + i * (cw + cgap)
        box(ax, x, cy, cw, ch, fc=WHITE, ec=D70, lw=1.0)
        stack(ax, x + cw / 2, cy + ch, [
            {"t": t1, "fs": 8.9, "w": "bold", "ls": 1.4},
            {"t": t2, "fs": 8.2, "c": D70, "ls": 1.4},
        ], pad=1.8, gap=0.8)

    # 后端实现
    bks = [("native 后端", "自研生态设备\n管理命令采集"),
           ("gpu 后端", "通用 GPU\n主用管理接口"),
           ("gpu_smi_alt 后端", "通用 GPU\n备用管理接口"),
           ("mock 后端", "无设备环境\n模拟数据兜底")]
    bwd, bht, bgp = 21.0, 10.0, 2.6
    bx0 = L + (W - (4 * bwd + 3 * bgp)) / 2
    byy = 11.0
    for i, (t, s) in enumerate(bks):
        x = bx0 + i * (bwd + bgp)
        box(ax, x, byy, bwd, bht, fc=WHITE, ec=D70, lw=1.05)
        stack(ax, x + bwd / 2, byy + bht, [
            {"t": t, "fs": 9.1, "w": "bold", "ls": 1.4},
            {"t": s, "fs": 8.0, "c": D70, "ls": 1.5},
        ], pad=1.8, gap=0.9)
        arrow(ax, (x + bwd / 2, AY - 0.4), (x + bwd / 2, byy + bht + 0.4),
              lw=1.0, color=D50, ls=(0, (2.5, 2)))

    txt(ax, XC, 9.6, "统一设备接口", fs=8.5, color=D50)

    # 加速卡硬件
    box(ax, L, 0.5, W, 7.6, fc=L97, ec=D70, lw=1.3)
    stack(ax, XC, 8.1, [
        {"t": "加速卡硬件", "fs": 11.0, "w": "bold", "ls": 1.4},
        {"t": "国产 GPU / NPU 加速卡 · 设备驱动 · 计算运行时（由服务器镜像预装）",
         "fs": 8.7, "c": D70, "ls": 1.5},
    ], pad=1.5, gap=0.7)
    for i in range(4):
        x = bx0 + i * (bwd + bgp) + bwd / 2
        arrow(ax, (x, byy - 0.4), (x, 8.4), lw=1.0, color=D50,
              ls=(0, (2.5, 2)))

    save(fig, "fig1_architecture.png")

# =====================================================================
# 图 2  设备抽象层内部结构
# =====================================================================
def fig2():
    fig, ax = new_ax(9.2, 6.8)
    L, W = 3.0, 94.0
    XC = L + W / 2

    box(ax, L, 90.0, W, 9.5, fc=L97, ec=D70, lw=1.2)
    stack(ax, XC, 99.5, [
        {"t": "上层调用方", "fs": 10.0, "w": "bold", "ls": 1.4},
        {"t": "api.py · collector.py · task_monitor.py · tools/yolo_runner.py · tools/op_runner.py",
         "fs": 8.3, "c": D70, "ls": 1.5},
    ], pad=1.9, gap=0.9)

    arrow(ax, (XC, 89.6), (XC, 86.6), lw=1.3)

    box(ax, L, 73.0, W, 13.5, fc=L93, ec=BLACK, lw=1.5)
    stack(ax, XC, 86.5, [
        {"t": "AccelClient   统一门面（进程内单例）", "fs": 10.8,
         "w": "bold", "ls": 1.4},
        {"t": "capabilities() · supports() · info() · get_npu_status() · get_npu_processes() · get_npu_health()",
         "fs": 8.3, "c": D70, "ls": 1.6},
        {"t": "devices_sync() / processes_sync() / health_sync() —— 同步封装，供后台线程与脚本调用",
         "fs": 8.3, "c": D70, "ls": 1.6},
    ], pad=2.0, gap=1.0)

    tri = [("registry   注册与调度",
            "探测优先级遍历\n自动选择策略\n签名比对与热重建\ninfo / capabilities 汇聚"),
           ("torch_compat   运行时适配",
            "device() 生成设备串\nprepare() 绑定计算设备\nsync / to_device / to_accel\nempty_cache / profiling_module"),
           ("store   选择持久化",
            "device_backend.json 落盘\nVALID_KEYS 合法性校验\nLEGACY_ALIASES 旧名映射\n环境变量覆盖优先")]
    TY, TH, TW, TGP = 45.5, 24.0, 28.6, 4.1
    TX0 = L + (W - (3 * TW + 2 * TGP)) / 2
    for i, (t, s) in enumerate(tri):
        x = TX0 + i * (TW + TGP)
        arrow(ax, (x + TW / 2, 72.6), (x + TW / 2, TY + TH + 0.4), lw=1.1)
        box(ax, x, TY, TW, TH, fc=WHITE, ec=D70, lw=1.05)
        stack(ax, x + TW / 2, TY + TH, [
            {"t": t, "fs": 9.2, "w": "bold", "ls": 1.4},
            {"t": s, "fs": 8.1, "c": D70, "ls": 1.65},
        ], pad=2.4, gap=1.4)

    arrow(ax, (XC, 45.1), (XC, 42.9), lw=1.3)
    txt(ax, XC + 1.8, 44.0, "按当前生效后端分发", fs=8.3, color=D50, ha="left")

    box(ax, L, 26.5, W, 16.0, fc=L93, ec=BLACK, lw=1.5)
    stack(ax, XC, 42.5, [
        {"t": "AcceleratorBackend   抽象基类（统一数据模型与能力声明）",
         "fs": 10.2, "w": "bold", "ls": 1.4},
        {"t": "AccelDevice / AccelProcess 数据模型（含 display_name 中性展示名）",
         "fs": 8.1, "c": D70, "ls": 1.6},
        {"t": "get_devices() · get_processes() · get_health() · probe() · info() · capabilities() 七项能力键",
         "fs": 8.1, "c": D70, "ls": 1.6},
        {"t": "torch_device / torch_prepare / torch_sync / to_device 计算运行时适配",
         "fs": 8.1, "c": D70, "ls": 1.6},
    ], pad=1.9, gap=0.7)

    impls = [("NativeBackend", "family = npu\ntool = npu-smi\n绑定 torch_npu"),
             ("GpuSmiBackend", "family = gpu\ntool = mx-smi\n绑定 torch.cuda"),
             ("GpuSmiAltBackend", "family = gpu\ntool = nvidia-smi\n绑定 torch.cuda"),
             ("MockBackend", "family = none\n无设备环境兜底\n设备串 = cpu")]
    iy, ih, iw, igp = 9.5, 15.0, 21.7, 2.4
    ix0 = L + (W - (4 * iw + 3 * igp)) / 2
    for i, (t, s) in enumerate(impls):
        x = ix0 + i * (iw + igp)
        box(ax, x, iy, iw, ih, fc=WHITE, ec=D70, lw=1.05)
        stack(ax, x + iw / 2, iy + ih, [
            {"t": t, "fs": 9.0, "w": "bold", "ls": 1.4},
            {"t": s, "fs": 8.0, "c": D70, "ls": 1.6},
        ], pad=1.9, gap=1.0)
        arrow(ax, (x + iw / 2, 26.0), (x + iw / 2, iy + ih + 0.4), lw=1.0,
              color=D50, style="-|>", ms=7)

    txt(ax, XC, 4.6,
        "扩展新设备：继承抽象基类实现采集接口 → 在 registry 注册构建器 → 声明能力键，上层调用方无需改动",
        fs=8.3, color=D50)

    save(fig, "fig2_accel_layer.png")


# =====================================================================
# 图 3  设备识别与切换流程
# =====================================================================
def fig3():
    fig, ax = new_ax(9.2, 10.4)
    CX, CW = 20.0, 54.0
    MX = CX + CW / 2
    PAD, GAP_IN = 1.7, 1.0

    # ---- 各流程框的内容 ----
    S = [
        ([{"t": "服务启动  或  触发一次设备采集", "fs": 9.0}], {}),
        ([{"t": "环境变量 ACCEL_BACKEND 是否已指定？", "fs": 9.0}],
         {"fc": WHITE, "ec": BLACK, "lw": 1.25}),
        ([{"t": "持久化配置 mode 是否为 manual？", "fs": 9.0}],
         {"fc": WHITE, "ec": BLACK, "lw": 1.25}),
        ([{"t": "按优先级遍历候选后端：native → gpu → gpu_alt → mock",
           "fs": 9.0},
          {"t": "native 面向自研生态设备，gpu / gpu_alt 面向通用加速卡",
           "fs": 8.5, "c": D70}], {"fc": L93}),
        ([{"t": "候选后端 available() 且计算运行时真实可用？", "fs": 9.0}],
         {"fc": WHITE, "ec": BLACK, "lw": 1.25}),
        ([{"t": "确定生效后端 → 构建后端实例并缓存签名 (mode, backend)",
           "fs": 9.0}], {}),
        ([{"t": "上层调用经 AccelClient 分发到该后端", "fs": 9.0, "w": "bold"},
          {"t": "采集 · 推理 · 训练 · 算子工作台", "fs": 8.6, "c": D70},
          {"t": "设备字符串由 torch_compat 生成：自研生态设备 npu:N，通用加速卡 cuda:N",
           "fs": 8.6, "c": D70}], {"fc": L93}),
        ([{"t": "能力裁剪：依据 capabilities() 七项能力键", "fs": 9.0},
          {"t": "接口层过滤不可用功能项，前端同步隐藏入口", "fs": 8.6,
           "c": D70}], {}),
    ]
    FINAL = ([{"t": "运行中手动切换", "fs": 9.5, "w": "bold", "ls": 1.4},
              {"t": "POST /api/device/select → 写入 device_backend.json → 清除实例缓存",
               "fs": 8.2, "c": D70, "ls": 1.6},
              {"t": "→ 下一次调用即时重建实例，无需重启服务", "fs": 8.2,
               "c": D70, "ls": 1.6}], {})

    def need(items, pad=PAD, gap=GAP_IN):
        h = 2 * pad
        for i, it in enumerate(items):
            h += th(it["t"], it.get("fs", 9.0), it.get("ls", 1.6))
            if i < len(items) - 1:
                h += it.get("gap", gap)
        return h + 0.5  # 余量

    blocks = S + [FINAL]
    hs = [need(it) for it, _ in blocks]

    TOP, BOT = 98.5, 1.5
    n_gap = len(blocks) - 1
    gap = (TOP - BOT - sum(hs)) / n_gap
    assert gap > 2.2, f"纵向空间不足，间距仅 {gap:.1f}"

    # ---- 绘制 ----
    ys, top = [], TOP
    for (items, sty), h in zip(blocks, hs):
        y = top - h
        ys.append((y, top))
        box(ax, CX, y, CW, h, fc=sty.get("fc", L97), ec=sty.get("ec", D70),
            lw=sty.get("lw", 1.05), ls=sty.get("ls", "solid"))
        stack(ax, MX, top, items, pad=PAD, gap=GAP_IN)
        top = y - gap

    # 连接箭头
    for i in range(len(blocks) - 1):
        y_from = ys[i][0] - 0.4
        y_to = ys[i + 1][1] + 0.5
        if i == len(blocks) - 2:
            arrow(ax, (MX, y_from), (MX, y_to), lw=1.2)
        else:
            arrow(ax, (MX, y_from), (MX, y_to), lw=1.2)

    def note(y, text, fs=8.1):
        txt(ax, CX + CW + 2.6, y, text, fs=fs, color=D50, ha="left",
            va="center", ls_=1.6)

    note(sum(ys[1]) / 2, "是 → 直接锁定该后端\n（部署侧强制，页面切换不生效）")
    note(sum(ys[2]) / 2, "是 → 校验目标后端\navailable() 后采用")
    note(sum(ys[4]) / 2, "否 → 跳过该候选，\n继续下一个优先级")

    # 回环：判定框左侧绕回上一流程框
    yd = sum(ys[4]) / 2
    arrow(ax, (CX - 0.4, yd), (CX - 6.0, yd), lw=1.0, color=D50, style="-")
    arrow(ax, (CX - 6.0, yd), (CX - 6.0, yd + 7.5), lw=1.0, color=D50,
          ls=(0, (3, 2)), style="-")
    arrow(ax, (CX - 6.0, yd + 7.5), (CX - 0.4, yd + 7.5), lw=1.0, color=D50)

    # 返回主流程的虚线（走最左侧，避开右侧注释）
    yf = sum(ys[-1]) / 2
    arrow(ax, (CX - 0.4, yf), (9.0, yf), lw=1.0, color=D50, ls=(0, (3, 2)),
          style="-")
    arrow(ax, (9.0, yf), (9.0, 97.5), lw=1.0, color=D50, ls=(0, (3, 2)),
          style="-")
    arrow(ax, (9.0, 97.5), (CX - 0.4, 97.5), lw=1.0, color=D50)
    txt(ax, 6.4, 50.0, "重新进入识别流程", fs=8.1, color=D50, rotation=90)

    save(fig, "fig3_device_flow.png")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    fig1()
    fig2()
    fig3()
    print("全部插图已生成")
