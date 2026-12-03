"""设备抽象层的诊断输出。

统一写 stderr 的原因：部分调用方（如 yolo_runner 的 serve 模式、op_runner）
使用 stdout 作为结构化通信协议，逐行读取结果标记。
任何诊断信息若写入 stdout 都会破坏协议，因此这里强制走 stderr。
"""
from __future__ import annotations

import sys


def log(msg: str) -> None:
    """输出一条设备层诊断信息（不影响 stdout 协议）。"""
    try:
        print(f"[accel] {msg}", file=sys.stderr, flush=True)
    except Exception:
        pass
