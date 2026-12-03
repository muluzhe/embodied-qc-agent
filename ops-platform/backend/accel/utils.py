"""同步/异步桥接工具 —— 让同步代码（后台线程、非 async 模块）也能复用采集接口。"""
from __future__ import annotations

import asyncio
import concurrent.futures
from typing import Any, Coroutine, TypeVar

T = TypeVar("T")


def in_event_loop() -> bool:
    """当前是否运行在事件循环线程内。"""
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


def run_sync(coro: Coroutine[Any, Any, T]) -> T:
    """在同步上下文中执行协程。

    - 无事件循环（后台线程）：直接 asyncio.run
    - 已在事件循环内（async 端点里调用同步函数）：放到独立线程执行，避免嵌套死锁
    """
    if not in_event_loop():
        return asyncio.run(coro)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
        return ex.submit(asyncio.run, coro).result()
