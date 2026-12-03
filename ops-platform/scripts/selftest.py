#!/usr/bin/env python3
"""平台端到端功能自检 —— 复现验收脚本。

前提：平台已运行（默认 http://127.0.0.1:8001），演示资源已准备
（见 scripts/prepare_demo_assets.sh）。

用法：
  python scripts/selftest.py                 # 基础功能自检
  python scripts/selftest.py --with-train    # 追加一次训练作业（较慢）
  API_BASE=http://127.0.0.1:8001 python scripts/selftest.py

退出码 0 表示全部通过。
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

RESULTS: list[tuple[str, bool, str]] = []
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # 禁用代理（容器内 localhost）


def _req(base: str, method: str, path: str, token: str = "", data=None, timeout: int = 120):
    url = base.rstrip("/") + path
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, method=method)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with _OPENER.open(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return 0, str(e).encode()


def check(name: str, cond: bool, detail: str = "") -> None:
    RESULTS.append((name, bool(cond), detail))
    print(("  [PASS] " if cond else "  [FAIL] ") + name + (f" — {detail}" if detail else ""))


def _j(raw):
    try:
        return json.loads(raw)
    except Exception:
        return None


def _find_val_image(datasets) -> str:
    for ds in datasets or []:
        p = (ds.get("path") or "")
        root = os.path.dirname(p) if p.endswith("data.yaml") else p
        for sub in ("images/val", "images/train"):
            d = os.path.join(root, sub)
            if os.path.isdir(d):
                for f in sorted(os.listdir(d)):
                    if f.lower().endswith((".jpg", ".jpeg", ".png", ".bmp")):
                        return os.path.join(d, f)
    return ""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=os.environ.get("API_BASE", "http://127.0.0.1:8001"))
    ap.add_argument("--user", default=os.environ.get("ADMIN_USER", "admin"))
    ap.add_argument("--password", default=os.environ.get("ADMIN_PASSWORD", "123456"))
    ap.add_argument("--with-train", action="store_true", help="追加一次训练作业（较慢）")
    args = ap.parse_args()
    b = args.base
    print(f"== 平台功能自检 @ {b} ==")

    st, _ = _req(b, "GET", "/api/health")
    check("健康检查 200", st == 200, f"got {st}")

    st, _ = _req(b, "GET", "/api/npu/status")
    check("未认证访问受保护接口 → 401", st == 401, f"got {st}")

    st, raw = _req(b, "POST", "/api/auth/login",
                   data={"username": args.user, "password": args.password})
    tok = (_j(raw) or {}).get("token", "") if st == 200 else ""
    check("管理员登录并获取 token", bool(tok), f"got {st}")

    # 普通用户（RBAC 用，可选）
    st2, raw2 = _req(b, "POST", "/api/auth/login",
                     data={"username": "u1", "password": args.password})
    tok_user = (_j(raw2) or {}).get("token", "") if st2 == 200 else ""

    if not tok:
        print("  (登录失败：请确认账号为展示模式 123456，或先运行 start.sh 初始化)")
        _summary()
        return

    st, raw = _req(b, "GET", "/api/npu/status", token=tok)
    devs = _j(raw)
    check("加速卡状态可读", st == 200 and isinstance(devs, list),
          f"got {st}, n={len(devs) if isinstance(devs, list) else '?'}")

    st, raw = _req(b, "GET", "/api/monitor/thresholds", token=tok)
    check("监控阈值配置可读", st == 200 and (_j(raw) or {}).get("ok") is True, f"got {st}")

    st, raw = _req(b, "GET", "/api/models", token=tok)
    models = _j(raw) or []
    check("模型库非空", st == 200 and len(models) > 0,
          f"n={len(models)}（可运行 scripts/prepare_demo_assets.sh 准备）")

    st, raw = _req(b, "GET", "/api/datasets", token=tok)
    dss = _j(raw) or []
    check("数据集非空", st == 200 and len(dss) > 0, f"n={len(dss)}")

    # 推理
    img = _find_val_image(dss)
    model_name = models[0].get("name", "yolov8n.pt") if models else "yolov8n.pt"
    st, raw = _req(b, "POST", "/api/yolo/infer", token=tok,
                   data={"model": model_name, "image_source": img or "random",
                         "conf": 0.25, "imgsz": 640}, timeout=240)
    inf = _j(raw) or {}
    check("YOLO 推理返回成功", st == 200 and inf.get("ok") is True,
          f"ok={inf.get('ok')} msg={inf.get('error', '')}")
    if img:
        check("真实图片推理有检出(>0 框)", (inf.get("num_boxes") or 0) > 0,
              f"boxes={inf.get('num_boxes')}")
    st, raw = _req(b, "POST", "/api/yolo/infer", token=tok,
                   data={"model": model_name, "image_source": "no/such/file.jpg", "imgsz": 320})
    bad = _j(raw) or {}
    check("无效图片路径 → 明确报错(不静默回退)",
          st == 200 and bad.get("ok") is False and "不存在" in (bad.get("error") or ""),
          f"got {st}, err={bad.get('error')}")

    # 导出
    st, raw = _req(b, "GET", "/api/export/audit?fmt=csv&limit=5", token=tok)
    check("审计日志导出 CSV", st == 200 and len(raw) > 0, f"got {st}, bytes={len(raw)}")
    st, _ = _req(b, "GET", "/api/export/monitor?fmt=xlsx&minutes=60", token=tok)
    check("监控数据导出 Excel", st == 200, f"got {st}")

    # RBAC
    if tok_user:
        st, _ = _req(b, "PUT", "/api/monitor/thresholds", token=tok_user, data={"temp_warn_c": 90})
        check("普通用户修改阈值 → 403", st == 403, f"got {st}")
        st, _ = _req(b, "GET", "/api/audit/logs", token=tok_user)
        check("普通用户查看审计 → 403", st == 403, f"got {st}")

    # 训练（可选）
    if args.with_train:
        if not (models and dss):
            check("训练作业提交（缺少模型/数据集跳过）", False, "先准备演示资源")
        else:
            dsid = dss[0].get("id") or (dss[0].get("name", "").split(" ")[0])
            st, raw = _req(b, "POST", "/api/jobs/submit", token=tok,
                           data={"model": model_name, "data": dsid, "epochs": 1,
                                 "batch": 4, "imgsz": 320, "model_name": "selftest_model"})
            jr = _j(raw) or {}
            jid = jr.get("job_id", "")
            check("训练作业提交", st == 200 and jr.get("ok") is True, f"job={jid}")
            status = ""
            for _ in range(72):
                time.sleep(5)
                _, raw = _req(b, "GET", "/api/jobs", token=tok)
                for j in (_j(raw) or []):
                    if j.get("job_id") == jid and j.get("status") in ("completed", "failed", "cancelled"):
                        status = j.get("status"); break
                if status:
                    break
            check("训练作业完成 (completed)", status == "completed", f"status={status}")

    _summary()


def _summary() -> None:
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    total = len(RESULTS)
    print(f"\n===== 结果: {passed} 通过, {total - passed} 失败 =====")
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()