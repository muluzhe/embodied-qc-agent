"""FastAPI 后端 —— 端口 8000，供 Web 面板。

REST + WebSocket，通过 mcp_gateway 代理调 MCP Server。
"""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import re
import sys
from urllib.parse import parse_qs
from contextlib import asynccontextmanager
from typing import Any

from config.path_config import TEMP_DIR, DEPLOY_ROOT
from config.path_config import _PROJECT_ROOT as PROJECT_ROOT

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, Depends, HTTPException, UploadFile, File, Form, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse, StreamingResponse, Response, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from devkit.parser import DevKitClient  # noqa: F401  保留：accel/native.py 仍在复用
from accel import get_client
from accel import registry as accel_registry
from accel import torch_compat as accel_torch
from accel.client import public_device as accel_public_device
from accel.client import public_process as accel_public_process
from mcp_gateway import call_mcp_tool, MCPGateway
from db.monitor_config import get_thresholds as get_monitor_thresholds
from db.monitor_config import update_thresholds as update_monitor_thresholds
from task_monitor import start_task, end_task, get_active_tasks, get_recent_tasks, get_task_snapshots
import auth
from resources_api import router as resources_router
from annotate_pk import router as annotate_pk_router

# 设备采集门面：按当前生效后端（NPU / GPU）自动分发，支持运行时热切换。
# 方法名与历史采集客户端完全一致，因此下方所有 _npu.xxx 调用点无需改动。
_npu = get_client()

_API_KEY = (os.environ.get("PLATFORM_API_KEY")
            or os.environ.get("ASCEND_API_KEY")
            or "")
_security = HTTPBearer(auto_error=False)


def _safe_int(v: Any, default: int = 0) -> int:
    try:
        return int(v)
    except (ValueError, TypeError):
        return default


def _safe_float(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (ValueError, TypeError):
        return default


async def verify_auth(credentials: HTTPAuthorizationCredentials | None = Depends(_security)):
    if not _API_KEY:
        return
    token = credentials.credentials if credentials else ""
    if not hmac.compare_digest(token, _API_KEY):
        raise HTTPException(status_code=401, detail="invalid or missing API key")



@asynccontextmanager
def _kill_orphan_yolo_serve():
    """清理上次平台实例遗留的孤儿推理常驻进程（父 uvicorn 已退出、被 init 收养）。

    平台重启后若旧 serve 进程残留，其工作区视图与请求状态会与新实例错位，
    导致推理结果串台（如正常图片返回上一次的无效路径报错）。
    仅清理 ppid==1 的孤儿，不影响其他正在运行实例的 serve 子进程。
    """
    import subprocess
    try:
        r = subprocess.run(["pgrep", "-f", "yolo_runner.py serve"],
                           capture_output=True, text=True, timeout=10)
        for pid_s in (r.stdout or "").split():
            try:
                pid = int(pid_s)
                with open(f"/proc/{pid}/stat") as f:
                    ppid = int(f.read().split()[3])
                if ppid == 1:
                    os.kill(pid, 15)
                    print(f"[ops-platform] 已清理孤儿推理进程 pid={pid}")
            except (ValueError, FileNotFoundError, ProcessLookupError, PermissionError, IndexError):
                continue
    except Exception as e:
        print(f"[ops-platform] 孤儿推理进程清理跳过: {e}")


async def _yolo_serve_shutdown():
    """平台优雅退出时通知常驻推理进程退出（防止管道 fd 被其他子进程继承导致残留）。"""
    global _yolo_proc
    pl = _yolo_proc
    if pl is None:
        return
    proc, _ = pl
    try:
        if proc.returncode is None:
            try:
                proc.stdin.write(b'{"cmd": "quit"}\n')
                await proc.stdin.drain()
                try:
                    await asyncio.wait_for(proc.wait(), timeout=10)
                except asyncio.TimeoutError:
                    proc.kill()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
    finally:
        _yolo_proc = None


async def lifespan(app: FastAPI):
    _b = _npu.backend
    print(f"[ops-platform] FastAPI 启动 | 设备后端: {_b.label} "
          f"| 采集方式: {_b.mode_label} | 能力: {_npu.capabilities()}")
    _kill_orphan_yolo_serve()
    from collector import start_collector, stop_collector
    await start_collector(interval_seconds=5)
    # 后台预热 torch 可用性探测，避免首次导入 torch 阻塞服务就绪
    accel_registry.warmup_torch(blocking=False)
    yield
    await _yolo_serve_shutdown()
    await stop_collector()


app = FastAPI(title="Ops Platform API", lifespan=lifespan)


# ── 全局认证中间件（安全修复核心）──────────────────────────────
# 修复：原先 229 个路由中仅 22 个有认证，/api/servers/*/exec（远程命令执行）、
# /api/servers/*/rm（远程删文件）、/ws/terminal/*（交互式 SSH 终端）等
# 高危接口完全未授权。现统一在 ASGI 层强制认证，并按路径规则要求管理员角色。
_PUBLIC_PATHS = {"/api/auth/login", "/api/health"}
# 反向代理子路径前缀（如 ModelArts Notebook 的 /<实例UUID>/proxy/<端口>/）
_PROXY_PREFIX_RE = re.compile(r"^/[^/]+/proxy/\d+")
_ADMIN_PATH_PREFIXES = (
    "/api/transfer/",
    "/api/auth/users",
    "/api/audit/",
    "/api/system/",
)
_ADMIN_SERVER_SEGMENTS = (
    "/exec", "/rm", "/upload", "/download", "/deploy", "/test", "/files", "/shell",
)


def _path_requires_admin(path: str, method: str) -> bool:
    if path.startswith(_ADMIN_PATH_PREFIXES):
        return True
    if path.startswith("/api/servers"):
        if method in ("POST", "PUT", "DELETE"):
            return True
        if any(seg in path for seg in _ADMIN_SERVER_SEGMENTS):
            return True
    if path.startswith("/ws/terminal"):
        return True
    return False


def _to_int_level(v: Any) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return 3


def _path_required_perm(path: str, method: str) -> str | None:
    """路径 → 所需权限点（对齐 auth._PERM_MATRIX 的 37 项）。

    仅用于**普通用户**的细粒度判定；管理员为超级角色在中间件上层直接放行。
    GET 默认不额外限制（已登录即可），写操作按模块映射权限点。
    """
    m = method.upper()
    if m == "GET":
        if path.startswith("/api/audit/"):
            return "audit:view"
        return None
    if path.startswith("/api/train"):
        if "cancel" in path:
            return "train:cancel"
        if m == "DELETE":
            return "train:delete"
        return "train:submit"
    if path.startswith("/api/jobs"):
        if "cancel" in path:
            return "train:cancel"
        return "train:submit"
    if path.startswith("/api/yolo"):
        if "benchmark" in path:
            return "vision:benchmark"
        if path.endswith("/val"):
            return "vision:val"
        if "sim-verify" in path:
            return "vision:sim_verify"
        if "train" in path:
            return "train:submit"
        return "vision:infer"
    if path.startswith("/api/op"):
        if "prs" in path:
            return "cann:pr_merge" if "merge" in path else "cann:pr_create"
        if "issues" in path:
            return "cann:issue"
        if any(k in path for k in ("cann-compile", "cann-run", "register-cann")):
            return "op:cann_compile"
        if "compile" in path:
            return "op:compile"
        if "profile" in path:
            return "op:profile"
        if any(k in path for k in ("analyze", "check", "suggest", "optimize")):
            return "op:analyze"
        return "op:run"
    if path.startswith("/api/models"):
        return "model:delete" if m == "DELETE" else "model:upload"
    if path.startswith("/api/datasets"):
        return "data:delete" if m == "DELETE" else "data:upload"
    if path.startswith("/api/annotate"):
        return "data:annotate"
    if path.startswith("/api/convert"):
        return "convert:run"
    if path.startswith("/api/market"):
        return "data:market"
    if path.startswith("/api/compress"):
        return "compress:run"
    if path.startswith("/api/deploy"):
        if "stop" in path:
            return "deploy:stop"
        if "convert" in path:
            return "deploy:convert"
        return "deploy:service"
    if path.startswith("/api/tasks"):
        return "hall:submit"
    if path.startswith("/api/monitor/thresholds"):
        return "monitor:config"
    if path.startswith("/api/system"):
        return "system:settings"
    if path.startswith("/api/auth/users"):
        return "user:reset_pwd" if "reset" in path else "user:manage"
    if path.startswith("/api/approval"):
        return "approval:handle"
    return None


def _extract_bearer_token(scope: dict) -> str:
    """从 HTTP Header 或 WebSocket query 参数中提取 Bearer token。"""
    for k, v in scope.get("headers", []):
        if k == b"authorization":
            val = v.decode("latin-1", errors="replace")
            if val.lower().startswith("bearer "):
                return val[7:].strip()
            return val.strip()
    qs = parse_qs(scope.get("query_string", b"").decode("latin-1", errors="replace"))
    tok = qs.get("token", [""])[0]
    return tok.strip()


def _resolve_token_payload(token: str) -> dict | None:
    """校验 token：优先 JWT，其次平台 API Key（服务间集成用）。"""
    if not token:
        return None
    payload = auth.verify_token(token)
    if payload:
        return payload
    if _API_KEY and hmac.compare_digest(token, _API_KEY):
        return {"user_id": 0, "username": "api-key", "role": "admin", "level": 1}
    return None


class _AuthMiddleware:
    """纯 ASGI 认证中间件：同时覆盖 HTTP 与 WebSocket。

    同时负责代理前缀归一化：当平台部署在反向代理子路径下
    （如 ModelArts Notebook 的 /<实例>/proxy/<端口>/）时，
    若网关未剥离该前缀，则在此剥离，保证路由与静态资源正确匹配。
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        stype = scope.get("type")
        if stype not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        path = scope.get("path", "")
        m = _PROXY_PREFIX_RE.match(path)
        if m:
            # 仅剥离 path（不改 root_path，避免与 Starlette 路由路径推导冲突）
            path = path[m.end():] or "/"
            scope["path"] = path
        if not (path.startswith("/api/") or path.startswith("/ws/")):
            await self.app(scope, receive, send)
            return
        if stype == "http" and path in _PUBLIC_PATHS:
            await self.app(scope, receive, send)
            return
        payload = _resolve_token_payload(_extract_bearer_token(scope))
        if payload is None:
            if stype == "http":
                resp = JSONResponse({"detail": "未认证：请先登录获取 token"}, status_code=401)
                await resp(scope, receive, send)
            else:
                await send({"type": "websocket.close", "code": 4401, "reason": "unauthorized"})
            return
        method = scope.get("method", "GET")
        if _path_requires_admin(path, method) and payload.get("role") != "admin":
            if stype == "http":
                resp = JSONResponse({"detail": "需要管理员权限"}, status_code=403)
                await resp(scope, receive, send)
            else:
                await send({"type": "websocket.close", "code": 4403, "reason": "forbidden"})
            return
        # 细粒度 RBAC：普通用户按 37 项权限矩阵判定；管理员为超级角色，放行
        if payload.get("role") != "admin":
            perm_key = _path_required_perm(path, method)
            if perm_key:
                result = auth.check_permission(
                    payload.get("role", "user"), _to_int_level(payload.get("level")), perm_key)
                if result != "allow":
                    detail = ("该操作需审批：请在审批中心提交后由管理员处理"
                              if result == "approval" else "权限不足")
                    if stype == "http":
                        resp = JSONResponse({"detail": detail, "perm": perm_key}, status_code=403)
                        await resp(scope, receive, send)
                    else:
                        await send({"type": "websocket.close", "code": 4403, "reason": "forbidden"})
                    return
        scope.setdefault("state", {})
        scope["state"]["user"] = payload
        await self.app(scope, receive, send)


app.add_middleware(_AuthMiddleware)

# 修复：CORS 由全开放（allow_origins=["*"]）改为可配置白名单。
# 通过 PLATFORM_CORS_ORIGINS 设置（逗号分隔），默认仅允许本机前端开发地址。
_cors_env = os.environ.get("PLATFORM_CORS_ORIGINS", "")
if _cors_env.strip() == "*":
    _cors_origins = ["*"]
else:
    _cors_origins = [o.strip() for o in _cors_env.split(",") if o.strip()] or [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
    allow_credentials=False,
)

app.include_router(resources_router)
app.include_router(annotate_pk_router)

# ── 具身智能数据转换 (独立模块，最小侵入) ──
try:
    from embodied_convert.api_routes import router as embodied_router
    app.include_router(embodied_router, prefix="/api/embodied")
except Exception as _e:
    print(f"[ops-platform] embodied_convert 模块加载失败: {_e}")


def _current_user(request: Request) -> dict | None:
    """从 Authorization: Bearer <token> 提取并校验当前用户。"""
    h = request.headers.get("authorization", "")
    if not h.startswith("Bearer "):
        return None
    payload = auth.verify_token(h[7:])
    return payload


def _require_user(request: Request) -> dict:
    """要求当前请求已登录，否则 401。返回用户 payload。"""
    u = _current_user(request)
    if not u:
        raise HTTPException(status_code=401, detail="未登录或 token 已过期")
    return u


def _require_admin(request: Request) -> dict:
    """要求当前用户是管理员，否则 403。"""
    u = _require_user(request)
    if u.get("role") != "admin":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return u


@app.post("/api/auth/login")
async def auth_login(body: dict[str, Any] | None = None) -> dict:
    """用户登录接口：校验用户名密码，返回 JWT token + 角色/等级。"""
    body = body or {}
    username = body.get("username", "")
    password = body.get("password", "")
    user = auth.authenticate(username, password)
    if not user:
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    if user.get("locked"):
        raise HTTPException(
            status_code=429,
            detail=f"登录失败次数过多，请 {user.get('retry_after', 60)} 秒后重试",
        )
    token = auth.generate_token(user)
    auth.audit_log(user_id=user["id"], username=username, action="login", perm_key="auth", detail={"msg": "登录成功"})
    return {
        "token": token,
        "username": user["username"],
        "role": user["role"],
        "level": user["level"],
        "display_name": user.get("display_name") or user["username"],
    }


@app.get("/api/auth/me")
async def auth_me(request: Request) -> dict:
    """获取当前登录用户信息 + 权限/配额概览。"""
    u = _require_user(request)
    info = auth.get_user_quota_info(u["user_id"], u["role"], u["level"])
    return {"user": u, "quota": info}


@app.get("/api/auth/users")
async def auth_list_users(request: Request) -> dict:
    """用户列表（管理员）。"""
    _require_admin(request)
    return {"users": auth.list_users()}


@app.post("/api/auth/users")
async def auth_create_user(request: Request, body: dict[str, Any] | None = None) -> dict:
    """创建用户（管理员）。"""
    admin = _require_admin(request)
    body = body or {}
    result = auth.create_user(
        username=body.get("username", ""),
        password=body.get("password", ""),
        role=body.get("role", "user"),
        level=int(body.get("level", 3)),
    )
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("error", "创建失败"))
    auth.audit_log(user_id=admin["user_id"], username=admin.get("username",""), action="create_user", perm_key="user:manage", detail={"target": body.get("username","")})
    return result


@app.put("/api/auth/users/{uid}")
async def auth_update_user(uid: int, request: Request, body: dict[str, Any] | None = None) -> dict:
    """更新用户角色/等级/状态（管理员）。"""
    admin = _require_admin(request)
    body = body or {}
    result = auth.update_user(
        uid,
        role=body.get("role"),
        level=int(body["level"]) if body.get("level") is not None else None,
        status=body.get("status"),
    )
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("error", "更新失败"))
    auth.audit_log(user_id=admin["user_id"], username=admin.get("username",""), action="update_user", perm_key="user:manage", detail={"target_uid": uid, "body": body})
    return result


@app.post("/api/auth/users/{uid}/reset")
async def auth_reset_password(uid: int, request: Request, body: dict[str, Any] | None = None) -> dict:
    """重置用户密码（管理员）。"""
    admin = _require_admin(request)
    body = body or {}
    new_pwd = body.get("password", "")
    if not new_pwd:
        raise HTTPException(status_code=400, detail="密码不能为空")
    auth.reset_password(uid, new_pwd)
    auth.audit_log(user_id=admin["user_id"], username=admin.get("username",""), action="reset_password", perm_key="user:reset_pwd", detail={"target_uid": uid})
    return {"ok": True}


@app.get("/api/auth/permissions")
async def auth_permissions(request: Request) -> dict:
    """权限点列表 + 权限矩阵 + 配额矩阵。"""
    _require_user(request)
    return {
        "permissions": auth.list_permissions(),
        "permission_matrix": auth.get_permission_matrix(),
        "quota_matrix": auth.get_quota_matrix(),
    }


@app.get("/api/auth/check")
async def auth_check_perm(request: Request, perm: str) -> dict:
    """校验当前用户是否拥有指定权限。"""
    u = _require_user(request)
    result = auth.check_permission(u["role"], u["level"], perm)
    return {"perm": perm, "result": result, "allowed": result == "allow"}


@app.get("/api/approval/pending")
async def approval_pending(request: Request) -> dict:
    """待审批列表（管理员）。"""
    _require_admin(request)
    return {"items": auth.list_pending_approvals()}


@app.post("/api/approval/{aid}/handle")
async def approval_handle(aid: int, request: Request, body: dict[str, Any] | None = None) -> dict:
    """处理审批（管理员）：approve / reject。"""
    admin = _require_admin(request)
    body = body or {}
    action = body.get("action", "")
    comment = body.get("comment", "")
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="action 必须为 approve 或 reject")
    decision = "approved" if action == "approve" else "rejected"
    result = auth.handle_approval(aid, admin["user_id"], decision, comment)
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("error", "审批处理失败"))
    auth.audit_log(user_id=admin["user_id"], username=admin.get("username",""), action=f"approval_{action}", perm_key="approval:handle", detail={"approval_id": aid, "comment": comment})
    return result


@app.get("/api/audit/logs")
async def audit_logs(request: Request, limit: int = 100) -> dict:
    """审计日志（管理员）。"""
    _require_admin(request)
    rows = auth.list_audit_logs(limit=limit)
    return {"logs": rows}


# ==================== 报表导出（管理员） ====================

@app.get("/api/export/audit")
async def export_audit(request: Request, fmt: str = "csv", limit: int = 5000):
    """导出审计日志为 CSV / Excel（管理员）。"""
    _require_admin(request)
    from export_report import collect_audit, build, _timestamp
    headers, rows = collect_audit(limit=limit)
    content, mime, ext = build(headers, rows, fmt)
    return Response(content, media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="audit-{_timestamp()}.{ext}"'})


@app.get("/api/export/monitor")
async def export_monitor(request: Request, fmt: str = "csv", minutes: int = 1440, chip: int = -1):
    """导出设备监控历史为 CSV / Excel（管理员）。"""
    _require_admin(request)
    from export_report import collect_monitor, build, _timestamp
    headers, rows = await collect_monitor(minutes=minutes, chip_index=chip)
    content, mime, ext = build(headers, rows, fmt)
    return Response(content, media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="monitor-{_timestamp()}.{ext}"'})


@app.get("/api/export/tasks")
async def export_tasks(request: Request, fmt: str = "csv", limit: int = 1000):
    """导出任务监控列表为 CSV / Excel（管理员）。"""
    _require_admin(request)
    from export_report import collect_tasks, build, _timestamp
    headers, rows = collect_tasks(limit=limit)
    content, mime, ext = build(headers, rows, fmt)
    return Response(content, media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="tasks-{_timestamp()}.{ext}"'})


@app.get("/api/export/inference")
async def export_inference(request: Request, fmt: str = "csv", limit: int = 5000, source: str = ""):
    """导出推理结果记录为 CSV / Excel / JSON（检测结果、缺陷等级、抓取位姿）。"""
    import inference_store
    if (fmt or "csv").lower() == "json":
        rows = inference_store.list_records(limit=limit, source=source)
        from export_report import _timestamp
        content = json.dumps({"ok": True, "total": len(rows), "records": rows},
                             ensure_ascii=False, indent=2).encode("utf-8")
        return Response(content, media_type="application/json", headers={
            "Content-Disposition": f'attachment; filename="inference-{_timestamp()}.json"'})
    from export_report import build, _timestamp
    headers, rows = inference_store.collect_records(limit=limit, source=source)
    content, mime, ext = build(headers, rows, fmt)
    return Response(content, media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="inference-{_timestamp()}.{ext}"'})


@app.middleware("http")
async def global_exception_handler(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception as e:
        import logging
        logging.exception(f"Unhandled error on {request.method} {request.url.path}: {e}")
        return JSONResponse(
            {"ok": False, "error": f"服务器内部错误: {str(e)[:200]}"},
            status_code=500,
        )


@app.get("/api/health")
async def health() -> dict:
    b = _npu.backend
    return {
        "ok": True,
        "npu_mode": _npu.mode_label,        # 兼容旧字段：仅返回采集方式
        "device_backend": b.key,
        "device_family": b.family,
        "device_label": b.label,
    }


@app.get("/api/npu/status")
async def npu_status(chip: int = -1) -> Any:
    """加速卡实时状态。字段与历史一致，额外附中性展示名（默认隐藏厂商型号）。"""
    gpus = await _npu.get_npu_status(chip)
    return [accel_public_device(g) for g in gpus]


@app.get("/api/npu/processes")
async def npu_processes(chip: int = -1) -> Any:
    procs = await _npu.get_npu_processes(chip)
    return [accel_public_process(p) for p in procs]


@app.get("/api/npu/health")
async def npu_health() -> dict:
    """设备健康告警：基于可配置阈值评估（阈值见 /api/monitor/thresholds）。"""
    return await _evaluate_health(get_monitor_thresholds())


async def _evaluate_health(th: dict[str, float]) -> dict:
    """按可配置阈值对全部设备做告警评估。"""
    gpus = await _npu.get_npu_status(-1)
    alerts: list[dict[str, Any]] = []
    for g in gpus:
        used_pct = (g.memory_used_mb / g.memory_total_mb * 100) if g.memory_total_mb else 0.0
        if g.health and str(g.health).upper() not in ("OK", "HEALTHY", "AVAILABLE", ""):
            alerts.append({"chip": g.index, "level": "critical",
                           "msg": f"设备状态异常: {g.health}"})
        if th["temp_warn_c"] and g.temperature_c and g.temperature_c >= th["temp_warn_c"]:
            alerts.append({"chip": g.index, "level": "warning",
                           "msg": f"温度过高: {g.temperature_c}°C（阈值 {th['temp_warn_c']:g}°C）"})
        if th["power_warn_w"] and g.power_w and g.power_w >= th["power_warn_w"]:
            alerts.append({"chip": g.index, "level": "warning",
                           "msg": f"功耗过高: {g.power_w}W（阈值 {th['power_warn_w']:g}W）"})
        if th["mem_warn_pct"] and used_pct >= th["mem_warn_pct"]:
            alerts.append({"chip": g.index, "level": "warning",
                           "msg": f"显存接近满载: {used_pct:.0f}%（阈值 {th['mem_warn_pct']:g}%）"})
    b = _npu.backend
    return {"ok": len(alerts) == 0, "alerts": alerts,
            "mode": _npu.mode_label, "family": b.family}


@app.get("/api/monitor/thresholds")
async def monitor_thresholds_get() -> dict:
    """查询监控告警阈值（含设备层默认值供参考）。"""
    b = _npu.backend
    return {
        "ok": True,
        "thresholds": get_monitor_thresholds(),
        "device_defaults": {
            "temp_warn_c": b.temp_warn_c,
            "power_warn_w": b.power_warn_w,
            "mem_warn_pct": b.mem_warn_pct,
        },
    }


@app.put("/api/monitor/thresholds")
async def monitor_thresholds_put(request: Request, body: dict[str, Any] | None = None) -> dict:
    """更新监控告警阈值（管理员）。"""
    admin = _require_admin(request)
    data = update_monitor_thresholds(body or {})
    try:
        auth.audit_log(user_id=admin["user_id"], username=admin.get("username", ""),
                       action="monitor_thresholds_update", perm_key="monitor:config",
                       detail={"thresholds": data})
    except Exception:
        pass
    return {"ok": True, "thresholds": data}


# ========== 设备后端识别与切换 ==========

@app.get("/api/device/info")
async def device_info() -> dict:
    """当前设备信息 + 自动识别结果 + 切换模式（中性化，不含厂商型号）。"""
    return _npu.info()


@app.get("/api/device/backends")
async def device_backends() -> dict:
    """可选的设备后端列表（供手动切换下拉）。"""
    info = _npu.info()
    return {"ok": True, "supported": info["supported"],
            "detected": [{"key": d["key"], "available": d["available"],
                          "family_label": d["family_label"], "label": d["label"]}
                         for d in info["detected"]],
            "selection": info["selection"]}


@app.get("/api/device/capabilities")
async def device_capabilities() -> dict:
    """当前设备支持的功能能力（供前端按设备类型裁剪页面）。"""
    b = _npu.backend
    return {"ok": True, "backend": b.key, "family": b.family,
            "family_label": b.family_label, "label": b.label,
            "capabilities": _npu.capabilities()}


@app.post("/api/device/select")
async def device_select(body: dict[str, Any] | None = None) -> dict:
    """手动切换设备后端，或恢复自动识别。

    body: {"mode": "auto" | "manual", "backend": "native" | "gpu" | "gpu_alt" | "auto"}
    切换后立即生效，无需重启服务。
    """
    body = body or {}
    mode = str(body.get("mode", "auto")).strip().lower()
    backend = str(body.get("backend", "auto")).strip().lower()
    user = _current_user_by_body(body)
    result = accel_registry.select(mode=mode, backend=backend, updated_by=user)
    if result.get("ok"):
        try:
            auth.audit_log(user_id=0, username=user or "system", action="device_switch",
                           perm_key="device",
                           detail={"mode": mode, "backend": backend})
        except Exception:
            pass
    return result


def _current_user_by_body(body: dict[str, Any]) -> str:
    """从请求体或当前登录态推断操作人（用于审计）。"""
    for k in ("username", "user"):
        v = body.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


@app.post("/api/device/refresh")
async def device_refresh() -> dict:
    """重新探测本机设备（用于人工触发重新识别）。"""
    accel_registry.reset_cache()
    inst = accel_registry.current()
    try:
        detail = await inst.probe()
    except Exception as e:
        detail = {"probe_error": str(e)[:200]}
    return {"ok": True, "active": detail, "info": _npu.info()}


@app.get("/api/npu/history")
async def npu_history(metric: str = "utilization", minutes: int = 60, chip: int = -1) -> Any:
    """历史指标查询（供监控大盘曲线图）。"""
    from db.metrics_db import query_history
    points = await query_history(metric=metric, minutes=minutes, chip_index=chip)
    return {"metric": metric, "minutes": minutes, "count": len(points), "points": points[-500:]}


# ---------- 自研生态设备算力规格表 ----------
# 数据来源：设备官方公开规格
# 不同精度算力不同：FP32 < FP16 < INT8，达芬奇架构下大致 1:2:4
_CHIP_COMPUTE_SPEC: dict[str, dict[str, float]] = {
    "910":   {"fp32": 16.0,  "fp16": 32.0,  "int8": 64.0,  "hbm_gb": 32},
    "910B1": {"fp32": 24.0,  "fp16": 48.0,  "int8": 96.0,  "hbm_gb": 64},
    "910B4": {"fp32": 19.5,  "fp16": 39.0,  "int8": 78.0,  "hbm_gb": 64},
    "910A":  {"fp32": 16.0,  "fp16": 32.0,  "int8": 64.0,  "hbm_gb": 32},
    "310P":  {"fp32": 8.0,   "fp16": 16.0,  "int8": 32.0,  "hbm_gb": 24},
    "310":   {"fp32": 4.0,   "fp16": 8.0,   "int8": 16.0,  "hbm_gb": 16},
}


def _match_chip_spec(name: str) -> dict[str, float] | None:
    """根据 NPU 名称模糊匹配算力规格。"""
    upper = name.upper().replace("ASCEND", "").strip()
    for key in sorted(_CHIP_COMPUTE_SPEC.keys(), key=len, reverse=True):
        if key.upper() in upper:
            return _CHIP_COMPUTE_SPEC[key]
    return None


@app.get("/api/npu/compute")
async def npu_compute() -> dict:
    """实时获取加速卡算力规格（FP32/FP16/INT8 三种精度）。

    NPU 后端：从设备管理接口取真实型号，查表返回对应算力；
             型号不在规格表中时按显存容量估算。
    GPU 后端：不做规格推测（避免给出不实数据），返回 supported=False，
             前端展示为"—"，仅保留显存等真实可测指标。
    """
    b = _npu.backend
    try:
        gpus = await _npu.get_npu_status(-1)
    except Exception:
        gpus = []

    if not gpus:
        return {"ok": False, "error": "未检测到加速卡设备",
                "mode": _npu.mode_label, "family": b.family}

    g = gpus[0]
    mem_gb = round(g.memory_total_mb / 1024, 1) if g.memory_total_mb else 0

    if b.family != "npu":
        # GPU 后端：不提供厂商规格表，避免虚构算力数据
        return {
            "ok": True,
            "supported": False,
            "chip_name": g.display_name,
            "chip_index": g.index,
            "mode": _npu.mode_label,
            "family": b.family,
            "family_label": b.family_label,
            "hbm_total_gb": mem_gb,
            "compute": {},
            "ratio": {},
            "note": "当前设备类型未提供算力规格数据",
        }

    spec = _match_chip_spec(g.name)

    if spec is None:
        # 未知芯片：根据显存容量粗略估算（以 64GB → 910B4 为基准）
        hbm_gb = g.memory_total_mb / 1024 if g.memory_total_mb else 64
        ratio = hbm_gb / 64
        spec = {
            "fp32": round(19.5 * ratio, 1),
            "fp16": round(39.0 * ratio, 1),
            "int8": round(78.0 * ratio, 1),
            "hbm_gb": int(hbm_gb),
        }

    return {
        "ok": True,
        "supported": True,
        "chip_name": g.display_name,
        "chip_index": g.index,
        "mode": _npu.mode_label,
        "family": b.family,
        "family_label": b.family_label,
        "hbm_total_gb": mem_gb or spec["hbm_gb"],
        "compute": {
            "fp32": {"value": spec["fp32"], "unit": "TFLOPS"},
            "fp16": {"value": spec["fp16"], "unit": "TFLOPS"},
            "int8": {"value": spec["int8"], "unit": "TOPS"},
        },
        "ratio": {
            "fp32_to_fp16": round(spec["fp16"] / spec["fp32"], 2) if spec["fp32"] else 0,
            "fp16_to_int8": round(spec["int8"] / spec["fp16"], 2) if spec["fp16"] else 0,
        },
    }


@app.get("/api/mcp/tools")
async def mcp_tools() -> Any:
    """列出 MCP Server 所有工具（供工具目录页）。"""
    try:
        async with MCPGateway() as gw:
            await gw.initialize()
            return await gw.list_tools()
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=502)


@app.post("/api/mcp/call")
async def mcp_call(name: str, arguments: dict[str, Any] | None = None) -> dict:
    """在线试调 MCP 工具（供工具目录页）。"""
    try:
        result = await call_mcp_tool(name, arguments or {})
        return {"ok": True, "result": result}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.websocket("/ws/npu")
async def ws_npu(ws: WebSocket) -> None:
    """WebSocket 实时推送 NPU 状态（供监控大盘页）。"""
    await ws.accept()
    try:
        while True:
            gpus = await _npu.get_npu_status(-1)
            health = await _npu.get_npu_health()
            await ws.send_json({
                "ts": asyncio.get_event_loop().time(),
                "gpus": [g.__dict__ for g in gpus],
                "health": health,
            })
            await asyncio.sleep(2.0)
    except WebSocketDisconnect:
        pass
    except Exception:
        await ws.close()


# ========== 算子工作台端点 ==========

_OP_RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools", "op_runner.py")


async def _run_op(cmd: str, *args: str, server_id: str = "") -> dict:
    if server_id:
        from server_manager import remote_exec_script
        r = remote_exec_script(server_id, "op_runner.py", cmd, *args, timeout=120)
        if not r["ok"]:
            return {"ok": False, "error": r.get("error", r.get("stderr", "")[:1500])}
        out = r["stdout"]
        import re
        m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
        if m:
            return json.loads(m.group(1))
        return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}
    proc = await asyncio.create_subprocess_exec(
        sys.executable, _OP_RUNNER, cmd, *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=120)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return {"ok": False, "error": "操作超时（120s），子进程已终止"}
    out = stdout.decode(errors="replace")
    if proc.returncode != 0:
        return {"ok": False, "error": (stderr.decode(errors="replace")[:1500] + out[-500:])}
    import re
    m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
    if m:
        return json.loads(m.group(1))
    return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}


def _capability_error(cap: str, feature: str) -> dict | None:
    """按设备能力裁剪功能：当前设备不支持时返回统一口径的错误结构。

    前端依据 unsupported/feature 字段展示提示并隐藏或禁用对应入口，
    错误文案不含厂商、型号与设备类别。
    """
    if _npu.supports(cap):
        return None
    b = _npu.backend
    return {
        "ok": False,
        "unsupported": True,
        "capability": cap,
        "feature": feature,
        "device_family": b.family,
        "device_family_label": b.family_label,
        "error": (
            f"当前设备不支持{feature}。"
            f"该功能依赖设备自研算子工具链，请在支持该能力的设备上使用；"
            f"通用 PyTorch 算子流程不受影响。"
        ),
    }


@app.post("/api/op/compile")
async def op_compile(project: str = "add_dsl", chip: str = "910B4", shape: str = "", server_id: str = "") -> dict:
    """编译算子（JIT trace → TorchScript）。shape 为 JSON 字符串如 '[4096,4096]'。"""
    try:
        args = [project, chip]
        if shape:
            args.append(shape)
        return await _run_op("compile", *args, server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/profile")
async def op_profile(body: dict[str, Any] | None = None) -> dict:
    """剖析算子性能。"""
    body = body or {}
    project = body.get("project", "add_dsl")
    shape = body.get("shape", [1024, 1024])
    try:
        return await _run_op("profile", project, json.dumps(shape), server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/run")
async def op_run(body: dict[str, Any] | None = None) -> dict:
    """跑算子 + 对拍验证（NPU vs CPU）。"""
    body = body or {}
    project = body.get("project", "add_dsl")
    shape = body.get("shape", [1024, 1024])
    try:
        return await _run_op("run", project, json.dumps(shape), server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/suggest")
async def op_suggest(body: dict[str, Any] | None = None) -> dict:
    """基于剖析结果给优化建议。"""
    body = body or {}
    avg_us = float(body.get("avg_kernel_us", 0))
    bw = float(body.get("bandwidth_gbs", 0))
    try:
        return await _run_op("suggest", str(avg_us), str(bw), server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/op/presets")
async def op_presets(server_id: str = "") -> dict:
    """返回预置算子库列表。"""
    try:
        return await _run_op("presets", server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/op/preset/{key}")
async def op_preset_code(key: str, server_id: str = "") -> dict:
    """返回指定预置算子的代码。"""
    try:
        return await _run_op("preset_code", key, server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/analyze")
async def op_analyze(body: dict[str, Any] | None = None) -> dict:
    """分析算子代码，返回详细分析报告 + 分类优化建议。"""
    body = body or {}
    code = body.get("code", "")
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".py")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        return await _run_op("analyze", tmp_path, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

@app.post("/api/op/analyze-cann")
async def op_analyze_cann(body: dict[str, Any] | None = None) -> dict:
    """分析自研算子语言代码，返回工具链特定分析报告 + 优化建议。"""
    err = _capability_error("vendor_kernel_dev", "自研算子语言分析")
    if err:
        return err
    body = body or {}
    code = body.get("code", "")
    if not code:
        return {"ok": False, "error": "no code provided"}
    from tools.op_runner import do_analyze_cann
    return do_analyze_cann(code)

@app.post("/api/op/check")
async def op_check(body: dict[str, Any] | None = None) -> dict:
    """四层代码正确性检测：语法/静态/运行时/数值对拍。"""
    body = body or {}
    code = body.get("code", "")
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".py")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        return await _run_op("check", tmp_path, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

@app.post("/api/op/optimize")
async def op_optimize(body: dict[str, Any] | None = None) -> dict:
    """自动生成优化后的代码。"""
    body = body or {}
    code = body.get("code", "")
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".py")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        return await _run_op("optimize", tmp_path, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/op/cann-compile")
async def op_cann_compile(body: dict[str, Any] | None = None) -> dict:
    """自研算子语言 C++ 代码编译检查。"""
    err = _capability_error("vendor_kernel_dev", "自研算子编译")
    if err:
        return err
    body = body or {}
    code = body.get("code", "")
    chip = body.get("chip", "910B1")
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    tm_id = start_task("算子编译", f"CANN Compile ({chip})", detail=f"chip={chip}")
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".cpp")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        result = await _run_op("cann_compile", tmp_path, chip, server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/op/cann-profile")
async def op_cann_profile(body: dict[str, Any] | None = None) -> dict:
    """自研算子性能剖析。"""
    err = _capability_error("vendor_kernel_dev", "自研算子性能剖析")
    if err:
        return err
    body = body or {}
    code = body.get("code", "")
    shape = body.get("shape", [4096, 4096])
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    tm_id = start_task("算子剖析", f"CANN Profile shape={shape}", detail=f"shape={shape}")
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".cpp")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        result = await _run_op("cann_profile", tmp_path, json.dumps(shape), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/op/cann-run")
async def op_cann_run(body: dict[str, Any] | None = None) -> dict:
    """自研算子对拍验证。"""
    err = _capability_error("vendor_kernel_dev", "自研算子对拍验证")
    if err:
        return err
    body = body or {}
    code = body.get("code", "")
    shape = body.get("shape", [4096, 4096])
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    tm_id = start_task("算子对拍", f"CANN Run shape={shape}", detail=f"shape={shape}")
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".cpp")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        result = await _run_op("cann_run", tmp_path, json.dumps(shape), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/op/generate-tiling")
async def op_generate_tiling(body: dict[str, Any] | None = None) -> dict:
    """根据输入 shape 和设备规格生成 Tiling 策略代码。"""
    err = _capability_error("vendor_kernel_dev", "Tiling 策略生成")
    if err:
        return err
    body = body or {}
    shape = body.get("shape", [4096, 4096])
    chip = body.get("chip", "910B1")
    op_type = body.get("op_type", "elementwise")
    try:
        return await _run_op("generate_tiling", json.dumps(shape), chip, op_type, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/register-cann")
async def op_register_cann(body: dict[str, Any] | None = None) -> dict:
    """生成自研算子注册/部署所需的全部文件（.info + PyTorch binding + 注册脚本 + CMake）。"""
    err = _capability_error("vendor_kernel_dev", "自研算子注册部署")
    if err:
        return err
    body = body or {}
    code = body.get("code", "")
    chip = body.get("chip", "910B1")
    op_name = body.get("op_name", "")
    if not code:
        return {"ok": False, "error": "no code provided"}
    import tempfile
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".cpp")
        with os.fdopen(fd, "w") as f:
            f.write(code)
        return await _run_op("register_cann", tmp_path, chip, op_name, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.get("/api/op/projects")
async def op_list_projects(server_id: str = "") -> dict:
    """列出所有 CANN 算子项目。"""
    try:
        return await _run_op("list_projects", server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/projects/create")
async def op_create_project(body: dict[str, Any] | None = None) -> dict:
    """创建新的 CANN 算子项目。"""
    body = body or {}
    op_name = body.get("op_name", "")
    chip = body.get("chip", "910B1")
    code = body.get("code", "")
    if not op_name:
        return {"ok": False, "error": "op_name is required"}
    try:
        return await _run_op("create_project", op_name, chip, code, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/op/projects/{op_name}/files")
async def op_get_project_files(op_name: str, server_id: str = "") -> dict:
    """获取项目内所有文件列表和内容。"""
    try:
        return await _run_op("get_project_files", op_name, server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/projects/{op_name}/save")
async def op_save_project_file(op_name: str, body: dict[str, Any] | None = None) -> dict:
    """保存项目内某个文件。"""
    body = body or {}
    filepath = body.get("filepath", "")
    content = body.get("content", "")
    if not filepath:
        return {"ok": False, "error": "filepath is required"}
    try:
        return await _run_op("save_project_file", op_name, filepath, content, server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.delete("/api/op/projects/{op_name}")
async def op_delete_project(op_name: str, server_id: str = "") -> dict:
    """删除整个项目。"""
    try:
        return await _run_op("delete_project", op_name, server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/benchmark")
async def op_benchmark(body: dict[str, Any] | None = None) -> dict:
    """多形状基准测试，支持自定义代码 + Roofline + 跨芯片对比。"""
    body = body or {}
    project = body.get("project", "add_dsl")
    shapes = body.get("shapes", None)
    runs = _safe_int(body.get("runs", 10), 10)
    code = body.get("code", "")
    compare_chips = bool(body.get("compare_chips", False))
    import tempfile
    tmp_path = None
    try:
        shapes_arg = json.dumps(shapes) if shapes else "null"
        code_arg = ""
        if code:
            fd, tmp_path = tempfile.mkstemp(suffix=".py")
            with os.fdopen(fd, "w") as f:
                f.write(code)
            code_arg = tmp_path
        return await _run_op("benchmark", project, shapes_arg, str(runs), code_arg, "true" if compare_chips else "false", server_id=body.get("server_id", ""))
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/op/upload")
async def op_upload(body: dict[str, Any] | None = None) -> dict:
    """上传代码包（base64 编码的 zip/tar）或单个 .py 文件。
    
    请求体:
    - file_data: base64 编码的文件内容
    - filename: 文件名（.py / .zip / .tar.gz）
    """
    body = body or {}
    file_data = body.get("file_data", "")
    filename = body.get("filename", "uploaded.py")
    if not file_data:
        return {"ok": False, "error": "no file data provided"}

    import base64 as b64mod
    import tempfile
    import zipfile
    import tarfile
    import glob as globmod

    try:
        file_bytes = b64mod.b64decode(file_data.split(",")[-1] if "," in file_data else file_data)
    except Exception as e:
        return {"ok": False, "error": f"base64 decode failed: {e}"}

    tmp_dir = tempfile.mkdtemp(prefix="op_upload_")
    try:
        if filename.endswith(".py"):
            py_path = os.path.join(tmp_dir, filename)
            with open(py_path, "wb") as f:
                f.write(file_bytes)
            with open(py_path, "r", errors="replace") as f:
                code = f.read()
            return {
                "ok": True,
                "filename": filename,
                "files": [{"name": filename, "is_entry": True}],
                "entry_code": code,
                "entry_file": filename,
            }

        elif filename.endswith(".zip"):
            zip_path = os.path.join(tmp_dir, filename)
            with open(zip_path, "wb") as f:
                f.write(file_bytes)
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(tmp_dir)

        elif filename.endswith((".tar.gz", ".tar", ".tgz")):
            tar_path = os.path.join(tmp_dir, filename)
            with open(tar_path, "wb") as f:
                f.write(file_bytes)
            with tarfile.open(tar_path, "r:*") as tf:
                tf.extractall(tmp_dir)

        else:
            return {"ok": False, "error": f"unsupported file type: {filename}"}

        py_files = []
        for path in globmod.glob(os.path.join(tmp_dir, "**", "*.py"), recursive=True):
            rel = os.path.relpath(path, tmp_dir)
            try:
                with open(path, "r", errors="replace") as f:
                    content = f.read()
                has_module = "torch.nn.Module" in content or "nn.Module" in content
                has_forward = "def forward" in content
                py_files.append({
                    "name": rel,
                    "is_entry": has_module and has_forward,
                    "lines": len(content.split("\n")),
                })
            except Exception:
                pass

        entry_file = None
        entry_code = ""
        for pf in py_files:
            if pf["is_entry"]:
                entry_path = os.path.join(tmp_dir, pf["name"])
                with open(entry_path, "r", errors="replace") as f:
                    entry_code = f.read()
                entry_file = pf["name"]
                break

        if not entry_file and py_files:
            entry_path = os.path.join(tmp_dir, py_files[0]["name"])
            with open(entry_path, "r", errors="replace") as f:
                entry_code = f.read()
            entry_file = py_files[0]["name"]

        return {
            "ok": True,
            "filename": filename,
            "files": py_files,
            "entry_code": entry_code,
            "entry_file": entry_file,
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        import shutil
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/api/op/upload-analyze")
async def op_upload_analyze(file: UploadFile = File(...), mode: str = Form("pytorch")) -> dict:
    """上传代码包，批量扫描所有算子文件并逐个分析，返回汇总报告。"""
    import tempfile, shutil, zipfile, tarfile, glob as globmod

    content = await file.read()
    tmp_dir = tempfile.mkdtemp(prefix="op_batch_")
    try:
        suffix = os.path.splitext(file.filename or "")[1]
        if file.filename and file.filename.endswith(".tar.gz"):
            suffix = ".tar.gz"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        try:
            if tmp_path.endswith(".zip"):
                with zipfile.ZipFile(tmp_path, "r") as zf:
                    zf.extractall(tmp_dir)
            elif tmp_path.endswith((".tar.gz", ".tgz")):
                with tarfile.open(tmp_path, "r:gz") as tf:
                    tf.extractall(tmp_dir)
            elif tmp_path.endswith(".tar"):
                with tarfile.open(tmp_path, "r:") as tf:
                    tf.extractall(tmp_dir)
            else:
                os.unlink(tmp_path)
                return {"ok": False, "error": "unsupported format, use .zip or .tar.gz"}
        except Exception as e:
            os.unlink(tmp_path)
            return {"ok": False, "error": f"extract failed: {e}"}
        os.unlink(tmp_path)

        from tools.op_runner import do_check, do_analyze, do_analyze_cann, do_optimize, _is_ascend_c_code

        results = []
        if mode == "ascend_c":
            patterns = ["**/*.cpp", "**/*.cc", "**/*.h"]
            is_target = lambda c: ("kernel_operator.h" in c or "__aicore__" in c or "using namespace AscendC" in c)
        else:
            patterns = ["**/*.py"]
            is_target = lambda c: ("torch.nn.Module" in c or "nn.Module" in c or "def forward" in c or "torch.matmul" in c or "torch.conv" in c.lower())

        files_found = []
        for pat in patterns:
            for path in globmod.glob(os.path.join(tmp_dir, pat), recursive=True):
                rel = os.path.relpath(path, tmp_dir)
                try:
                    with open(path, "r", errors="replace") as f:
                        code = f.read()
                    if is_target(code):
                        files_found.append((rel, code))
                except Exception:
                    pass

        for rel, code in files_found:
            is_cann = _is_ascend_c_code(code)
            try:
                if is_cann:
                    check_r = do_check(code)
                    analyze_r = do_analyze_cann(code)
                    optimize_r = do_optimize(code)
                    lang = "ascend_c"
                else:
                    check_r = do_check(code)
                    analyze_r = do_analyze(code)
                    optimize_r = do_optimize(code)
                    lang = "python"
            except Exception as e:
                check_r = {"ok": False, "error": str(e)}
                analyze_r = {"ok": False, "error": str(e)}
                optimize_r = {"ok": False, "error": str(e)}
                lang = "unknown"

            critical = sum(1 for iss in check_r.get("issues", []) if iss.get("level") == "error")
            medium = sum(1 for iss in check_r.get("issues", []) if iss.get("level") == "warn")
            passed_count = sum(1 for l in check_r.get("layers", []) if l.get("status") == "pass")

            sug = analyze_r.get("suggestions", {}) if analyze_r.get("ok") else {}
            normal = sum(1 for v in sug.values() for s in v if s.get("severity", "low") == "low")
            critical += sum(1 for v in sug.values() for s in v if s.get("severity") == "high")
            medium += sum(1 for v in sug.values() for s in v if s.get("severity") == "medium")

            file_severity = "high" if critical > 0 else "medium" if medium > 0 else "low" if normal > 0 else "passed"

            results.append({
                "file": rel,
                "language": lang,
                "lines": len(code.split("\n")),
                "severity": file_severity,
                "check": check_r,
                "analyze": analyze_r if analyze_r.get("ok") else None,
                "optimize": optimize_r if optimize_r.get("ok") else None,
                "summary": {
                    "critical": critical,
                    "medium": medium,
                    "normal": normal,
                    "passed": passed_count,
                    "fixable": optimize_r.get("changed", False) if optimize_r.get("ok") else False,
                },
            })

        results.sort(key=lambda r: {"high": 0, "medium": 1, "low": 2, "passed": 3}.get(r["severity"], 9))

        total_critical = sum(r["summary"]["critical"] for r in results)
        total_medium = sum(r["summary"]["medium"] for r in results)
        total_normal = sum(r["summary"]["normal"] for r in results)
        total_passed = sum(r["summary"]["passed"] for r in results)
        total_issues = total_critical + total_medium + total_normal
        all_scores = [r["check"].get("score", 0) for r in results if r["check"].get("ok")]
        overall_score = round(sum(all_scores) / len(all_scores)) if all_scores else 0

        if total_critical > 0:
            recommendation = f"有 {total_critical} 个高优先级问题需修复"
        elif total_medium > 0:
            recommendation = f"有 {total_medium} 个中等优先级问题建议修复"
        elif total_normal > 0:
            recommendation = f"有 {total_normal} 个可选优化建议"
        else:
            recommendation = "所有文件检测通过"

        return {
            "ok": True,
            "package_name": file.filename,
            "mode": mode,
            "total_files": len(results),
            "results": results,
            "overall_summary": {
                "total_issues": total_issues,
                "critical": total_critical,
                "medium": total_medium,
                "normal": total_normal,
                "passed": total_passed,
                "overall_score": overall_score,
                "recommendation": recommendation,
            },
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/api/op/upload-fix")
async def op_upload_fix(file: UploadFile = File(...), mode: str = Form("pytorch")):
    """上传代码包，自动修复所有文件并返回修复后的 zip 包。"""
    import tempfile, shutil, zipfile, tarfile, glob as globmod, io
    from fastapi.responses import Response

    content = await file.read()
    tmp_dir = tempfile.mkdtemp(prefix="op_fix_")
    try:
        suffix = os.path.splitext(file.filename or "")[1]
        if file.filename and file.filename.endswith(".tar.gz"):
            suffix = ".tar.gz"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        if tmp_path.endswith(".zip"):
            with zipfile.ZipFile(tmp_path, "r") as zf:
                zf.extractall(tmp_dir)
        elif tmp_path.endswith((".tar.gz", ".tgz")):
            with tarfile.open(tmp_path, "r:gz") as tf:
                tf.extractall(tmp_dir)
        else:
            os.unlink(tmp_path)
            return {"ok": False, "error": "unsupported format"}
        os.unlink(tmp_path)

        from tools.op_runner import do_optimize, _is_ascend_c_code

        if mode == "ascend_c":
            patterns = ["**/*.cpp", "**/*.cc", "**/*.h"]
            is_target = lambda c: ("kernel_operator.h" in c or "__aicore__" in c or "using namespace AscendC" in c)
        else:
            patterns = ["**/*.py"]
            is_target = lambda c: ("torch.nn.Module" in c or "nn.Module" in c or "def forward" in c)

        fixed_count = 0
        total_count = 0
        for pat in patterns:
            for path in globmod.glob(os.path.join(tmp_dir, pat), recursive=True):
                try:
                    with open(path, "r", errors="replace") as f:
                        code = f.read()
                    if not is_target(code):
                        continue
                    total_count += 1
                    opt_r = do_optimize(code)
                    if opt_r.get("ok") and opt_r.get("changed"):
                        with open(path, "w") as f:
                            f.write(opt_r["optimized_code"])
                        fixed_count += 1
                except Exception:
                    pass

        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            for root, _, files in os.walk(tmp_dir):
                for fname in files:
                    fpath = os.path.join(root, fname)
                    arcname = os.path.relpath(fpath, tmp_dir)
                    zf.write(fpath, arcname)

        return Response(
            content=zip_buffer.getvalue(),
            media_type="application/zip",
            headers={"Content-Disposition": f"attachment; filename=fixed_{file.filename or 'package.zip'}",
                     "X-Fixed-Count": str(fixed_count), "X-Total-Count": str(total_count)},
        )
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get("/api/op/chip-specs")
async def op_chip_specs(server_id: str = "") -> dict:
    """返回设备规格数据（用于跨设备对比）。"""
    err = _capability_error("vendor_kernel_dev", "设备规格对比")
    if err:
        return err
    try:
        return await _run_op("chip_specs", server_id=server_id)
    except Exception as e:
        return {"ok": False, "error": str(e)}


# ========== 自研算子开发流程端点 ==========

@app.get("/api/op/cann-flow")
async def cann_flow() -> dict:
    """返回自研算子开发流程（8 步）。"""
    err = _capability_error("vendor_kernel_dev", "自研算子开发流程")
    if err:
        return err
    from native_dev import DEV_FLOW
    return {"ok": True, "flow": DEV_FLOW}


@app.get("/api/op/cann-samples")
async def cann_samples() -> dict:
    """返回自研算子样例列表。"""
    err = _capability_error("vendor_kernel_dev", "自研算子样例")
    if err:
        return err
    from native_dev import NATIVE_OP_SAMPLES
    samples = {k: {
        "name": v["name"], "category": v["category"],
        "difficulty": v["difficulty"], "desc": v["desc"],
        "files": [f["path"] for f in v["files"]],
    } for k, v in NATIVE_OP_SAMPLES.items()}
    return {"ok": True, "samples": samples}


@app.get("/api/op/cann-samples/{key}")
async def cann_sample_detail(key: str) -> dict:
    """返回指定自研算子样例的完整代码。"""
    err = _capability_error("vendor_kernel_dev", "自研算子样例")
    if err:
        return err
    from native_dev import NATIVE_OP_SAMPLES
    if key in NATIVE_OP_SAMPLES:
        return {"ok": True, "key": key, **NATIVE_OP_SAMPLES[key]}
    return JSONResponse({"ok": False, "error": "sample not found"}, status_code=404)


@app.get("/api/op/cann-repos")
async def cann_repos() -> dict:
    """返回 CANN Gitee 仓库信息。"""
    from native_dev import NATIVE_REPOS
    return {"ok": True, "repos": NATIVE_REPOS}


# ========== PR 管理端点 ==========

@app.get("/api/op/prs")
async def prs_list(status: str = "") -> Any:
    """PR 列表。"""
    from native_dev import list_prs
    return list_prs(status=status)


@app.post("/api/op/prs/create")
async def prs_create(body: dict[str, Any] | None = None) -> dict:
    """创建 PR。"""
    body = body or {}
    from native_dev import create_pr
    try:
        return create_pr(
            title=body.get("title", ""),
            description=body.get("description", ""),
            source_branch=body.get("source_branch", ""),
            target_branch=body.get("target_branch", ""),
            linked_op=body.get("linked_op", ""),
            linked_issue=body.get("linked_issue", ""),
        )
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/prs/{pr_id}/status")
async def prs_update_status(pr_id: str, body: dict[str, Any] | None = None) -> dict:
    """更新 PR 状态。"""
    body = body or {}
    from native_dev import update_pr_status
    return update_pr_status(pr_id, body.get("status", "open"))


# ========== Issue 管理端点 ==========

@app.get("/api/op/issues")
async def issues_list(status: str = "", type: str = "") -> Any:
    """Issue 列表。"""
    from native_dev import list_issues
    return list_issues(status=status, type_filter=type)


@app.post("/api/op/issues/create")
async def issues_create(body: dict[str, Any] | None = None) -> dict:
    """创建 Issue。"""
    body = body or {}
    from native_dev import create_issue
    try:
        return create_issue(
            title=body.get("title", ""),
            description=body.get("description", ""),
            type=body.get("type", "feature"),
            priority=body.get("priority", "medium"),
            linked_op=body.get("linked_op", ""),
        )
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/op/issues/{issue_id}/status")
async def issues_update_status(issue_id: str, body: dict[str, Any] | None = None) -> dict:
    """更新 Issue 状态。"""
    body = body or {}
    from native_dev import update_issue_status
    return update_issue_status(issue_id, body.get("status", "open"))


# ========== YOLO 端点 ==========

_YOLO_RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools", "yolo_runner.py")

# ========== YOLO 常驻进程池（模型常驻内存，避免每次推理重新加载） ==========
_yolo_proc = None  # (proc, asyncio.Lock)
_yolo_proc_lock = asyncio.Lock()
_YOLO_SERVE_CMDS = {"infer", "benchmark", "val", "infer_real", "infer_batch", "model_info"}


async def _get_yolo_serve_proc():
    """获取或启动常驻 yolo_runner serve 子进程。返回 (proc, lock)。"""
    global _yolo_proc
    if _yolo_proc is not None:
        proc, lock = _yolo_proc
        if proc.returncode is None:
            return _yolo_proc
        # 进程已退出，清理
        _yolo_proc = None
    proc = await asyncio.create_subprocess_exec(
        sys.executable, _YOLO_RUNNER, "serve",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    # 等待 READY 标记
    try:
        ready_line = await asyncio.wait_for(proc.stdout.readline(), timeout=120)
        if b"<<<READY>>>" not in ready_line:
            _yolo_proc = None
            return None
    except asyncio.TimeoutError:
        proc.kill()
        _yolo_proc = None
        return None
    lock = asyncio.Lock()
    _yolo_proc = (proc, lock)
    return _yolo_proc


async def _yolo_serve_call(cmd: str, args: list) -> dict:
    """通过常驻进程执行一次命令。失败返回 None（调用方可回退到子进程模式）。"""
    global _yolo_proc
    async with _yolo_proc_lock:
        pl = await _get_yolo_serve_proc()
        if pl is None:
            return None
        proc, lock = pl
    async with lock:
        # 进程崩溃检测
        if proc.returncode is not None:
            _yolo_proc = None
            return None
        req_line = json.dumps({"cmd": cmd, "args": args}) + "\n"
        try:
            proc.stdin.write(req_line.encode())
            await proc.stdin.drain()
        except (BrokenPipeError, ConnectionResetError):
            _yolo_proc = None
            return None
        # 读取响应行
        try:
            resp_line = await asyncio.wait_for(proc.stdout.readline(), timeout=170)
        except asyncio.TimeoutError:
            _yolo_proc = None
            return None
        if not resp_line:
            _yolo_proc = None
            return None
        import re
        m = re.search(rb"<<<RESULT>>>(.*)<<<END>>>", resp_line, re.DOTALL)
        if m:
            try:
                return json.loads(m.group(1).decode())
            except Exception:
                return None
        return None


async def _run_yolo(cmd: str, *args: str, server_id: str = "") -> dict:
    if server_id:
        from server_manager import remote_exec_script
        r = remote_exec_script(server_id, "yolo_runner.py", cmd, *args, timeout=180)
        if not r["ok"]:
            return {"ok": False, "error": r.get("error", r.get("stderr", "")[:1500])}
        out = r["stdout"]
        import re
        m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
        if m:
            return json.loads(m.group(1))
        return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}
    # 优先使用常驻进程（模型常驻内存，推理速度提升 5-10 倍）
    if cmd in _YOLO_SERVE_CMDS:
        try:
            res = await _yolo_serve_call(cmd, list(args))
            if res is not None:
                return res
        except Exception:
            pass
        # 回退到子进程模式
    proc = await asyncio.create_subprocess_exec(
        sys.executable, _YOLO_RUNNER, cmd, *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=180)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return {"ok": False, "error": "YOLO 操作超时（180s），子进程已终止"}
    out = stdout.decode(errors="replace")
    if proc.returncode != 0:
        return {"ok": False, "error": (stderr.decode(errors="replace")[:1500] + out[-500:])}
    import re
    m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
    if m:
        return json.loads(m.group(1))
    return {"ok": False, "error": "no result marker found", "raw_tail": out[-500:]}


@app.post("/api/yolo/infer")
async def yolo_infer(body: dict[str, Any] | None = None) -> dict:
    """YOLO 推理（支持 random/base64/文件路径，可选模型）。

    结果自动补充缺陷等级与抓取位姿，并写入推理记录（可导出）。
    """
    body = body or {}
    image_source = body.get("image_source", "random")
    conf = _safe_float(body.get("conf", 0.25), 0.25)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    model_name = body.get("model", "")
    iou = _safe_float(body.get("iou", 0.45), 0.45)
    tmp_path = None
    try:
        if image_source.startswith("data:"):
            import base64 as b64mod
            import tempfile
            header, b64data = image_source.split(",", 1)
            img_bytes = b64mod.b64decode(b64data)
            fd, tmp_path = tempfile.mkstemp(suffix=".jpg")
            with os.fdopen(fd, "wb") as f:
                f.write(img_bytes)
            image_source = tmp_path
        res = await _run_yolo("infer", image_source, str(conf), str(imgsz), model_name, str(iou), server_id=body.get("server_id", ""))
        if isinstance(res, dict) and res.get("ok"):
            import inference_store
            img_name = "uploaded.jpg" if tmp_path else os.path.basename(image_source)
            inference_store.enrich_result(res, img_name)
            res["record_id"] = inference_store.save_record(res, source="single", conf=conf, imgsz=imgsz)
        return res
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/yolo/infer/batch")
async def yolo_infer_batch(
    files: list[UploadFile] | None = File(None),
    image_dir: str = Form(""),
    conf: float = Form(0.25),
    imgsz: int = Form(640),
    model: str = Form(""),
    iou: float = Form(0.45),
    max_count: int = Form(20),
    server_id: str = Form(""),
) -> dict:
    """YOLO 批量推理：多张图片上传（或指定服务器目录）→ 逐图检测结果。

    - 上传模式：multipart 文件列表，保存到 workspace/infer_batch/<时间戳>/ 后批量推理
    - 目录模式：image_dir 指定服务器本地目录（相对路径按工作区根/项目根解析）
    逐图结果含检测框、缺陷等级、抓取位姿与可视化图，并写入推理记录。
    """
    import time as _time
    import inference_store
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")

    batch_dir = ""
    if files:
        batch_dir = os.path.join(ws, "infer_batch", str(int(_time.time())))
        os.makedirs(batch_dir, exist_ok=True)
        seen = set()
        saved = 0
        for f in files:
            name = os.path.basename(f.filename or f"img_{saved}.jpg")
            name = name.replace(" ", "_").replace("/", "_")
            if name in seen:
                stem, ext = os.path.splitext(name)
                name = f"{stem}_{saved}{ext}"
            seen.add(name)
            content = await f.read()
            with open(os.path.join(batch_dir, name), "wb") as out:
                out.write(content)
            saved += 1
        if saved == 0:
            return {"ok": False, "error": "未收到任何图片文件"}
    elif image_dir:
        cands = [image_dir]
        if not os.path.isabs(image_dir):
            cands.append(os.path.join(ws, image_dir))
            cands.append(os.path.join(os.path.dirname(ws), image_dir))
        batch_dir = next((c for c in cands if os.path.isdir(c)), "")
        if not batch_dir:
            return {"ok": False, "error": f"图片目录不存在: {image_dir}"}
    else:
        return {"ok": False, "error": "请上传图片文件或指定 image_dir"}

    try:
        res = await _run_yolo("infer_batch", batch_dir, str(conf), str(imgsz),
                              model, str(iou), str(max_count), server_id=server_id)
        if isinstance(res, dict) and res.get("ok"):
            record_ids = []
            for item in res.get("results", []):
                inference_store.enrich_result(item, item.get("image", ""))
                record_ids.append(inference_store.save_record(
                    {**item, "model": res.get("model", ""), "device": res.get("device", "")},
                    source="batch", conf=conf, imgsz=imgsz))
            res["record_ids"] = record_ids
        return res
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/inference/records")
async def inference_records(limit: int = 100, source: str = "", model: str = "") -> dict:
    """推理记录列表（单张/批量推理的历史结果，供结果可视化与导出）。"""
    import inference_store
    rows = inference_store.list_records(limit=min(max(1, limit), 1000), source=source, model=model)
    return {"ok": True, "records": rows, "total": len(rows)}


@app.post("/api/yolo/compare")
async def yolo_compare(body: dict[str, Any] | None = None) -> dict:
    """多模型对比选型：同一验证集上对比 mAP/精确率/召回率/参数量/体积，给出选型推荐。"""
    body = body or {}
    models = [m for m in (body.get("models") or []) if isinstance(m, str) and m.strip()]
    if len(models) < 2:
        return {"ok": False, "error": "请至少选择 2 个模型进行对比"}
    if len(models) > 6:
        models = models[:6]
    data_yaml = body.get("data_yaml", "")
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    conf = _safe_float(body.get("conf", 0.25), 0.25)
    server_id = body.get("server_id", "")

    results = []
    for m in models:
        item: dict[str, Any] = {"model": m, "ok": False}
        try:
            info = await _run_yolo("model_info", m, server_id=server_id)
            if isinstance(info, dict) and info.get("ok"):
                item["params_M"] = info.get("total_params_M", 0)
                item["size_mb"] = info.get("file_size_mb", 0)
                item["task"] = info.get("task", "")
            val = await _run_yolo("val", m, data_yaml, str(imgsz), str(conf), server_id=server_id)
            # 瞬态保护：常驻进程偶发返回空指标（0 秒 0 mAP）时重试一次
            if isinstance(val, dict) and val.get("ok") \
                    and _safe_float(val.get("val_time_s"), 0) < 0.1 \
                    and _safe_float(val.get("map50"), 0) == 0:
                val = await _run_yolo("val", m, data_yaml, str(imgsz), str(conf), server_id=server_id)
            if isinstance(val, dict) and val.get("ok"):
                item["ok"] = True
                item["map50"] = val.get("map50", 0)
                item["map5095"] = val.get("map5095", 0)
                item["precision"] = val.get("precision", 0)
                item["recall"] = val.get("recall", 0)
                item["val_time_s"] = val.get("val_time_s", 0)
                item["device"] = val.get("device", "")
            else:
                item["error"] = (val or {}).get("error", "验证失败") if isinstance(val, dict) else "验证失败"
        except Exception as e:
            item["error"] = str(e)[:200]
        results.append(item)

    ok_items = [r for r in results if r.get("ok")]
    recommendation = None
    if ok_items:
        best = max(ok_items, key=lambda r: _safe_float(r.get("map50"), 0))
        fastest = min(ok_items, key=lambda r: _safe_float(r.get("val_time_s"), 0))
        smallest = min(ok_items, key=lambda r: _safe_float(r.get("size_mb"), 0))
        recommendation = {
            "best_model": best["model"],
            "best_map50": best.get("map50"),
            "reason": f"mAP50 最高（{best.get('map50', 0)}）",
            "fastest_model": fastest["model"],
            "fastest_time_s": fastest.get("val_time_s"),
            "smallest_model": smallest["model"],
            "smallest_size_mb": smallest.get("size_mb"),
        }
    return {"ok": True, "results": results, "recommendation": recommendation,
            "data_yaml": data_yaml, "imgsz": imgsz, "conf": conf}


@app.get("/api/yolo/samples")
async def yolo_samples() -> dict:
    """返回可用示例图片列表（ultralytics assets + workspace/samples/）。"""
    import base64 as b64mod
    import glob as globmod

    samples = []
    seen = set()
    desc_map = {
        "bus.jpg": "公交车街道场景（COCO 80类）",
        "zidane.jpg": "人物特写场景",
        "airport.jpg": "机场全景场景",
    }

    try:
        import ultralytics
        assets_dir = os.path.join(os.path.dirname(ultralytics.__file__), "assets")
        for name in ["bus.jpg", "zidane.jpg", "airport.jpg"]:
            path = os.path.join(assets_dir, name)
            if os.path.exists(path) and name not in seen:
                with open(path, "rb") as f:
                    b64 = b64mod.b64encode(f.read()).decode()
                samples.append({
                    "name": name,
                    "description": desc_map.get(name, ""),
                    "data_url": f"data:image/jpeg;base64,{b64}",
                })
                seen.add(name)
    except Exception:
        pass

    samples_dir = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace", "samples"
    )
    if os.path.isdir(samples_dir):
        for path in sorted(globmod.glob(os.path.join(samples_dir, "*"))):
            if not path.lower().endswith((".jpg", ".jpeg", ".png")):
                continue
            name = os.path.basename(path)
            if name in seen:
                continue
            try:
                with open(path, "rb") as f:
                    b64 = b64mod.b64encode(f.read()).decode()
                ext = "png" if path.lower().endswith(".png") else "jpeg"
                samples.append({
                    "name": name,
                    "description": "",
                    "data_url": f"data:image/{ext};base64,{b64}",
                })
                seen.add(name)
            except Exception:
                pass

    return {"ok": True, "samples": samples}


@app.post("/api/yolo/analyze")
async def yolo_analyze(body: dict[str, Any] | None = None) -> dict:
    """分析图片特征，自动推荐检测模型和参数。"""
    body = body or {}
    image_source = body.get("image_source", "")
    if not image_source:
        return {"ok": False, "error": "no image provided"}

    tmp_path = None
    try:
        from PIL import Image
        import numpy as np

        if image_source.startswith("data:"):
            import base64 as b64mod
            import tempfile
            header, b64data = image_source.split(",", 1)
            img_bytes = b64mod.b64decode(b64data)
            fd, tmp_path = tempfile.mkstemp(suffix=".jpg")
            with os.fdopen(fd, "wb") as f:
                f.write(img_bytes)
            img = Image.open(tmp_path)
        elif os.path.exists(image_source):
            img = Image.open(image_source)
        else:
            return {"ok": False, "error": "image not found"}

        from PIL import ImageOps
        img = ImageOps.exif_transpose(img)

        w, h = img.size
        ratio = w / h

        thumb = img.convert("RGB").resize((256, 256))
        arr = np.array(thumb, dtype=np.float32)
        R, G, B = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

        r_mean, g_mean, b_mean = R.mean(), G.mean(), B.mean()
        r_std, g_std, b_std = R.std(), G.std(), B.std()
        color_std = (r_std + g_std + b_std) / 3

        gray = (R + G + B) / 3
        gray_std = gray.std()

        sky_mask = (B > R + 25) & (B > 80)
        sky_ratio = sky_mask.sum() / sky_mask.size

        green_mask = (G > R + 15) & (G > B + 15)
        green_ratio = green_mask.sum() / green_mask.size

        gray_small = gray[::4, ::4]
        diff_h = np.abs(np.diff(gray_small, axis=1))
        diff_v = np.abs(np.diff(gray_small, axis=0))
        edge_density = (diff_h.mean() + diff_v.mean()) / 2

        skin_mask = (R > 95) & (G > 40) & (B > 20) & (R > G) & (R > B) & (np.abs(R - G) > 15)
        skin_ratio = skin_mask.sum() / skin_mask.size

        features = {
            "width": int(w), "height": int(h), "aspect_ratio": float(round(ratio, 2)),
            "color_std": float(round(color_std, 1)), "gray_std": float(round(gray_std, 1)),
            "sky_ratio": float(round(sky_ratio, 3)), "green_ratio": float(round(green_ratio, 3)),
            "edge_density": float(round(edge_density, 1)), "skin_ratio": float(round(skin_ratio, 3)),
        }

        scores = {"aerial": 0.0, "street": 0.0, "portrait": 0.0}
        reasons = []

        if skin_ratio > 0.03:
            scores["portrait"] += 0.4
            reasons.append(f"肤色区域 {skin_ratio*100:.0f}%（人物特征）")
        if ratio < 0.85:
            scores["portrait"] += 0.3
            reasons.append("竖版构图（人物特征）")
        if skin_ratio > 0.08:
            scores["portrait"] += 0.2
            reasons.append("肤色区域显著")

        if 0.8 <= ratio <= 1.3 and skin_ratio < 0.03:
            scores["aerial"] += 0.35
            reasons.append("宽高比接近1:1且无肤色（俯视特征）")
        if color_std < 55 and skin_ratio < 0.02:
            scores["aerial"] += 0.25
            reasons.append("色彩方差小且无肤色（均匀地面/水面）")
        if green_ratio > 0.15 or (b_mean > 100 and color_std < 60 and skin_ratio < 0.02):
            scores["aerial"] += 0.2
            reasons.append("大面积绿色或蓝色均匀区域")
        if edge_density > 15 and color_std < 70 and skin_ratio < 0.02:
            scores["aerial"] += 0.15
            reasons.append("边缘密集且色彩均匀（密集小目标）")

        if ratio > 1.2 and skin_ratio < 0.05:
            scores["street"] += 0.2
            reasons.append("横版构图且无显著肤色（街景特征）")
        if sky_ratio > 0.1:
            scores["street"] += 0.35
            reasons.append(f"蓝色天空区域 {sky_ratio*100:.0f}%")
        if color_std > 55 and sky_ratio > 0.05:
            scores["street"] += 0.2
            reasons.append("色彩丰富且有天空（街景多样性）")

        best_type = max(scores, key=scores.get)
        best_score = scores[best_type]

        if best_score < 0.25:
            best_type = "street"
            reasons.append("特征不明显，默认街景")

        type_map = {
            "aerial": {
                "label": "航拍俯视图",
                "model": "yolo26n-obb.pt",
                "conf": 0.05,
                "desc": "DOTA 15类 OBB旋转框检测（plane/ship/vehicle等）",
            },
            "street": {
                "label": "街景/通用图",
                "model": "yolov8n.pt",
                "conf": 0.25,
                "desc": "COCO 80类目标检测（person/car/bus等）",
            },
            "portrait": {
                "label": "人物特写",
                "model": "yolov8n.pt",
                "conf": 0.3,
                "desc": "COCO 80类，侧重person检测",
            },
        }

        rec = type_map[best_type]

        return {
            "ok": True,
            "image_type": best_type,
            "type_label": rec["label"],
            "recommended_model": rec["model"],
            "recommended_conf": rec["conf"],
            "model_desc": rec["desc"],
            "score": round(best_score, 2),
            "scores": {k: round(v, 2) for k, v in scores.items()},
            "reasons": reasons,
            "features": features,
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/yolo/benchmark")
async def yolo_benchmark(body: dict[str, Any] | None = None) -> dict:
    """YOLO NPU 性能基准测试。"""
    body = body or {}
    runs = _safe_int(body.get("runs", 10), 10)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    model_name = body.get("model", "")
    tm_id = start_task("仿真验证", f"NPU Benchmark {model_name} runs={runs}", detail=f"model={model_name},imgsz={imgsz}")
    try:
        result = await _run_yolo("benchmark", str(runs), str(imgsz), model_name, server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


@app.post("/api/yolo/val")
async def yolo_val(body: dict[str, Any] | None = None) -> dict:
    """YOLO 模型验证 — 在 NPU 上运行 model.val() 获取真实 mAP。"""
    body = body or {}
    model_name = body.get("model", "")
    data_yaml = body.get("data_yaml", "")
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    conf = _safe_float(body.get("conf", 0.25), 0.25)
    tm_id = start_task("仿真验证", f"NPU Val {model_name} conf={conf}", detail=f"model={model_name},imgsz={imgsz},conf={conf}")
    try:
        result = await _run_yolo("val", model_name, data_yaml, str(imgsz), str(conf), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


@app.post("/api/yolo/infer_real")
async def yolo_infer_real(body: dict[str, Any] | None = None) -> dict:
    """YOLO 真实图片推理 — 用数据集中的真实图片测试检测能力。"""
    body = body or {}
    model_name = body.get("model", "")
    conf = _safe_float(body.get("conf", 0.25), 0.25)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    max_images = _safe_int(body.get("max_images", 10), 10)
    tm_id = start_task("仿真验证", f"NPU Infer {model_name} imgs={max_images}", detail=f"model={model_name},conf={conf},imgsz={imgsz},max_images={max_images}")
    try:
        result = await _run_yolo("infer_real", model_name, str(conf), str(imgsz), str(max_images), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


_sim_verify_results: dict[str, dict] = {}
_sim_verify_progress: dict[str, str] = {}
_sim_verify_timestamps: dict[str, float] = {}

def _cleanup_sim_verify():
    import time
    now = time.time()
    expired = [tid for tid, ts in _sim_verify_timestamps.items() if now - ts > 600]
    for tid in expired:
        _sim_verify_results.pop(tid, None)
        _sim_verify_progress.pop(tid, None)
        _sim_verify_timestamps.pop(tid, None)

@app.post("/api/yolo/sim-verify")
async def yolo_sim_verify(body: dict[str, Any] | None = None) -> dict:
    """统一仿真验证 — 异步执行，立即返回 task_id，前端轮询状态。"""
    body = body or {}
    model_name = body.get("model", "")
    conf = _safe_float(body.get("conf", 0.25), 0.25)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    max_images = _safe_int(body.get("max_images", 10), 10)
    bench_runs = _safe_int(body.get("bench_runs", 5), 5)
    server_id = body.get("server_id", "")

    tm_id = start_task("仿真验证", f"NPU SimVerify {model_name}", detail=f"model={model_name},conf={conf},imgsz={imgsz},imgs={max_images}")
    _sim_verify_results[tm_id] = {}
    _sim_verify_progress[tm_id] = "启动中..."

    async def _run_sim_verify():
        try:
            _sim_verify_progress[tm_id] = "步骤 1/3: 精度验证 (val)"
            val_res = await _run_yolo("val", model_name, "", str(imgsz), str(conf), server_id=server_id)
            _sim_verify_progress[tm_id] = "步骤 2/3: 真实图片推理 (infer_real)"
            infer_res = await _run_yolo("infer_real", model_name, str(conf), str(imgsz), str(max_images), server_id=server_id)
            _sim_verify_progress[tm_id] = "步骤 3/3: 性能基准测试 (benchmark)"
            bench_res = await _run_yolo("benchmark", str(bench_runs), str(imgsz), model_name, server_id=server_id)

            # 设备快照：走设备抽象层，自动适配当前设备类型
            try:
                npu_list = [accel_public_device(d) for d in await _npu.get_devices(-1)]
            except Exception:
                npu_list = []

            end_task(tm_id, "completed")
            _sim_verify_progress[tm_id] = "已完成"
            _sim_verify_results[tm_id] = {
                "ok": True, "task_id": tm_id,
                "val": val_res, "infer": infer_res, "bench": bench_res, "npu": npu_list,
            }
            import time as _time; _sim_verify_timestamps[tm_id] = _time.time()
        except Exception as e:
            end_task(tm_id, "failed")
            _sim_verify_progress[tm_id] = f"失败: {e}"
            _sim_verify_results[tm_id] = {"ok": False, "error": str(e), "task_id": tm_id}
            import time as _time; _sim_verify_timestamps[tm_id] = _time.time()

    import threading
    def _run_in_thread():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            loop.run_until_complete(_run_sim_verify())
        finally:
            loop.close()
    threading.Thread(target=_run_in_thread, daemon=True).start()

    return {"ok": True, "task_id": tm_id, "async": True, "progress": "启动中..."}


@app.get("/api/yolo/sim-verify-status/{task_id}")
async def yolo_sim_verify_status(task_id: str) -> dict:
    """查询仿真验证任务状态和结果。"""
    _cleanup_sim_verify()
    progress = _sim_verify_progress.get(task_id, "未知")
    result = _sim_verify_results.get(task_id, {})
    done = bool(result)
    return {"ok": True, "task_id": task_id, "progress": progress, "done": done, "result": result}


@app.post("/api/yolo/train")
async def yolo_train(body: dict[str, Any] | None = None) -> dict:
    """YOLO 在 NPU 上训练。"""
    body = body or {}
    epochs = _safe_int(body.get("epochs", 50), 50)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    batch = _safe_int(body.get("batch", 8), 8)
    tm_id = start_task("模型训练", f"YOLO train epochs={epochs} batch={batch}", detail=f"epochs={epochs},imgsz={imgsz},batch={batch}")
    try:
        result = await _run_yolo("train", str(epochs), str(imgsz), str(batch), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


# ========== 作业管理端点 ==========

@app.get("/api/jobs")
async def jobs_list(status: str = "", keyword: str = "") -> Any:
    """训练作业列表。"""
    from jobs import list_jobs
    return list_jobs(status=status, keyword=keyword)


@app.get("/api/jobs/{job_id}")
async def job_detail(job_id: str) -> dict:
    """作业详情。"""
    from jobs import get_job
    job = get_job(job_id)
    if not job:
        return JSONResponse({"ok": False, "error": "not found"}, status_code=404)
    return {"ok": True, "job": job}


@app.post("/api/jobs/submit")
async def job_submit(body: dict[str, Any] | None = None) -> dict:
    """提交训练作业。"""
    body = body or {}
    from jobs import submit_job
    model = body.get("model", "yolov8n.pt")
    data = body.get("data") or ""
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    if not data:
        cand = os.path.join(ws, "yolo_data.yaml")
        data = cand if os.path.exists(cand) else "coco8.yaml"
    elif not os.path.exists(data):
        ds_yaml = os.path.join(ws, "datasets", data, "data.yaml")
        if os.path.exists(ds_yaml):
            data = ds_yaml
        else:
            cand = os.path.join(ws, data if data.endswith(".yaml") else f"{data}.yaml")
            if os.path.exists(cand):
                data = cand
    epochs = _safe_int(body.get("epochs", 50), 50)
    batch = _safe_int(body.get("batch", 8), 8)
    imgsz = _safe_int(body.get("imgsz", 640), 640)
    workers = _safe_int(body.get("workers", 8), 8)
    model_name = body.get("model_name", "")
    server_id = body.get("server_id", "")
    tm_id = start_task("训练作业", f"{model} epochs={epochs}", detail=f"model={model},epochs={epochs},batch={batch}")
    try:
        result = {"ok": True, **submit_job(model, data, epochs, batch, imgsz, model_name, workers=workers, tm_id=tm_id)}
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


@app.post("/api/jobs/{job_id}/cancel")
async def job_cancel(job_id: str) -> dict:
    """取消作业。"""
    from jobs import cancel_job
    return cancel_job(job_id)


@app.post("/api/jobs/{job_id}/rename")
async def job_rename(job_id: str, body: dict[str, Any] | None = None) -> dict:
    """重命名训练作业的模型。"""
    body = body or {}
    new_name = body.get("model_name", "").strip()
    if not new_name:
        return {"ok": False, "error": "model_name is required"}
    from jobs import get_job, _DB_PATH
    import sqlite3, shutil
    job = get_job(job_id)
    if not job:
        return {"ok": False, "error": "job not found"}
    conn = sqlite3.connect(_DB_PATH)
    conn.execute("UPDATE yolo_jobs SET model_name = ? WHERE job_id = ?", (new_name, job_id))
    conn.commit()
    conn.close()
    save_dir = job.get("save_dir", "")
    if save_dir:
        best_pt = os.path.join(save_dir, "train", "weights", "best.pt")
        if os.path.exists(best_pt):
            ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
            dest = os.path.join(ws, f"{new_name}.pt")
            shutil.copy2(best_pt, dest)
    return {"ok": True, "model_name": new_name}


@app.get("/api/jobs/{job_id}/logs")
async def job_logs(job_id: str, tail: int = 200) -> dict:
    """作业日志。"""
    from jobs import get_job_logs
    return get_job_logs(job_id, tail)


@app.get("/api/jobs/{job_id}/metrics")
async def job_metrics(job_id: str) -> dict:
    """训练指标（解析 results.csv）。"""
    from jobs import get_job_metrics
    return get_job_metrics(job_id)


@app.get("/api/jobs/{job_id}/artifacts")
async def job_artifacts(job_id: str) -> dict:
    """列出训练产物文件。"""
    from jobs import list_artifacts
    return list_artifacts(job_id)


@app.get("/api/jobs/{job_id}/artifacts/file")
async def job_artifact_file(job_id: str, path: str = "") -> Any:
    """获取训练产物文件内容（图片/模型返回 FileResponse，文本返回 JSON）。"""
    from jobs import get_artifact
    result = get_artifact(job_id, path)
    if not result.get("ok"):
        return JSONResponse(result, status_code=404)
    category = result.get("category", "")
    if category in ("image", "model", "other"):
        return FileResponse(result["full_path"], filename=result["rel_path"].split("/")[-1])
    return result


# ========== 模型库端点 ==========

@app.get("/api/models")
async def models_list() -> Any:
    """模型列表（预置模型 + 已训练模型）。"""
    import glob
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    models = []

    # 先获取已完成作业，提取 model_name 用于排除自定义命名文件
    completed_jobs = []
    trained_model_names = set()
    try:
        from jobs import list_jobs
        completed_jobs = [j for j in list_jobs() if j.get("status") == "completed"]
        for job in completed_jobs:
            mn = job.get("model_name", "")
            if mn:
                trained_model_names.add(f"{mn}.pt")
    except Exception:
        pass

    for pt in glob.glob(os.path.join(ws, "*.pt")):
        name = os.path.basename(pt)
        if name in trained_model_names:
            continue
        try:
            size = os.path.getsize(pt)
        except OSError:
            size = 0
        lower = name.lower()
        if "obb" in lower:
            task = "obb"
        elif "-seg" in lower:
            task = "segment"
        elif "-pose" in lower:
            task = "pose"
        elif "-cls" in lower:
            task = "classify"
        else:
            task = "detect"
        models.append({
            "id": name.replace(".pt", ""),
            "name": name,
            "path": pt,
            "size_mb": round(size / 1024 / 1024, 2),
            "task": task,
            "ready": True,
            "source": "preset",
            "job_id": "",
        })
    try:
        for job in completed_jobs:
            save_dir = job.get("save_dir", "")
            job_id = job.get("job_id", "")
            model_name = job.get("model_name", "")
            for wname in ["best.pt", "last.pt"]:
                hits = []
                if save_dir:
                    hits = glob.glob(os.path.join(save_dir, "*", "weights", wname))
                    if not hits:
                        cand = os.path.join(save_dir, "train", "weights", wname)
                        if os.path.exists(cand):
                            hits = [cand]
                for wpath in hits:
                    try:
                        size = os.path.getsize(wpath)
                    except OSError:
                        size = 0
                    if model_name:
                        display_name = f"{model_name} ({wname.replace('.pt', '')})"
                    else:
                        display_name = f"{wname} ({job_id[:20]})"
                    models.append({
                        "id": f"{job_id}_{wname.replace('.pt', '')}",
                        "name": display_name,
                        "path": wpath,
                        "size_mb": round(size / 1024 / 1024, 2),
                        "task": "trained",
                        "ready": True,
                        "source": "trained",
                        "job_id": job_id,
                    })
    except Exception:
        pass
    return models



@app.get("/api/models/yolo-presets")
async def yolo_presets():
    """返回 YOLO 推理预设和模型系列列表，消除前端硬编码。"""
    presets = [
        {"label": "通用检测", "conf": 0.25, "iou": 0.45, "imgsz": 640},
        {"label": "高精度", "conf": 0.5, "iou": 0.5, "imgsz": 640},
        {"label": "宽松检测", "conf": 0.1, "iou": 0.3, "imgsz": 640},
        {"label": "大图高清", "conf": 0.25, "iou": 0.45, "imgsz": 1280},
        {"label": "航拍 OBB", "conf": 0.05, "iou": 0.5, "imgsz": 640},
    ]
    series = [
        {"label": "YOLOv26 系列（最新）", "prefix": "yolo26", "sizes": ["n", "s", "m", "l", "x"], "tasks": ["COCO"], "obb_sizes": ["n", "s", "m"]},
        {"label": "YOLOv13 系列", "prefix": "yolo13", "sizes": ["n", "s", "m", "l", "x"], "tasks": ["COCO"], "obb_sizes": ["n", "s", "m"]},
        {"label": "YOLOv11 系列", "prefix": "yolo11", "sizes": ["n", "s", "m", "l", "x"], "tasks": ["COCO"], "obb_sizes": ["n", "s", "m"]},
        {"label": "YOLOv10 系列", "prefix": "yolo10", "sizes": ["n", "s", "m", "l", "x"], "tasks": ["COCO"], "obb_sizes": []},
        {"label": "YOLOv8 系列", "prefix": "yolov8", "sizes": ["n", "s", "m", "l", "x"], "tasks": ["COCO"], "obb_sizes": ["n", "s", "m"]},
    ]
    return {"ok": True, "presets": presets, "series": series}


@app.get("/api/models/{model_id}")
async def model_detail(model_id: str) -> dict:
    """模型详情。"""
    import glob
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    for pt in glob.glob(os.path.join(ws, "*.pt")) + glob.glob(os.path.join(ws, "**", "best.pt"), recursive=True):
        if os.path.basename(pt).replace(".pt", "") == model_id:
            return {
                "ok": True,
                "id": model_id,
                "name": os.path.basename(pt),
                "path": pt,
                "size_mb": round(os.path.getsize(pt) / 1024 / 1024, 2),
            }
    return JSONResponse({"ok": False, "error": "not found"}, status_code=404)


# ========== 数据集端点 ==========

@app.get("/api/datasets")
async def datasets_list() -> Any:
    """数据集列表（workspace 下的 .yaml + datasets/ 目录）。"""
    import glob
    import yaml as _yaml
    cat_map = {"obb": "旋转目标检测", "pose": "关键点检测", "seg": "语义分割", "segment": "实例分割", "cls": "图像分类", "classify": "图像分类", "depth": "深度估计", "detect": "目标检测", "vla": "具身智能"}
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    datasets = []
    for yml in glob.glob(os.path.join(ws, "*.yaml")):
        datasets.append({
            "id": os.path.basename(yml).replace(".yaml", ""),
            "name": os.path.basename(yml),
            "path": yml,
            "category": "目标检测",
            "task": "detect",
        })
    ds_dir = os.path.join(ws, "datasets")
    if os.path.isdir(ds_dir):
        for d in sorted(os.listdir(ds_dir)):
            yml = os.path.join(ds_dir, d, "data.yaml")
            if os.path.exists(yml):
                marker = os.path.join(ds_dir, d, ".market_import")
                label = "广场" if os.path.exists(marker) else "上传"
                task_type = "detect"
                category = "目标检测"
                try:
                    with open(yml, 'r') as yf:
                        yd = _yaml.safe_load(yf)
                    if yd and "task" in yd:
                        task_type = yd["task"]
                        category = cat_map.get(task_type, "目标检测")
                except Exception:
                    pass
                datasets.append({
                    "id": d,
                    "name": f"{d} ({label})",
                    "path": yml,
                    "category": category,
                    "task": task_type,
                })
    return datasets


@app.post("/api/datasets/upload")
async def datasets_upload(file: UploadFile = File(...), dataset_name: str = "") -> dict:
    """上传数据集压缩包（.zip/.tar.gz），自动解压并生成 data.yaml。"""
    import tempfile, shutil, zipfile, tarfile
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    ds_dir = os.path.join(ws, "datasets")
    os.makedirs(ds_dir, exist_ok=True)

    raw_name = dataset_name or (file.filename.rsplit(".", 1)[0] if file.filename else "custom_dataset")
    name = raw_name.replace(" ", "_").replace("/", "_")
    dest_dir = os.path.join(ds_dir, name)
    if os.path.exists(dest_dir):
        shutil.rmtree(dest_dir)
    os.makedirs(dest_dir, exist_ok=True)

    content = await file.read()
    suffix = os.path.splitext(file.filename or "")[1]
    if not suffix and file.filename and file.filename.endswith(".tar.gz"):
        suffix = ".tar.gz"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(content)
        tmp_path = tmp.name

    try:
        if tmp_path.endswith(".zip"):
            with zipfile.ZipFile(tmp_path, "r") as zf:
                zf.extractall(dest_dir)
        elif tmp_path.endswith((".tar.gz", ".tgz")):
            with tarfile.open(tmp_path, "r:gz") as tf:
                tf.extractall(dest_dir)
        elif tmp_path.endswith(".tar"):
            with tarfile.open(tmp_path, "r:") as tf:
                tf.extractall(dest_dir)
        else:
            os.unlink(tmp_path)
            return {"ok": False, "error": "unsupported format, use .zip or .tar.gz"}
    except Exception as e:
        os.unlink(tmp_path)
        return {"ok": False, "error": f"extract failed: {e}"}
    os.unlink(tmp_path)

    root = dest_dir
    for d in os.listdir(dest_dir):
        sub = os.path.join(dest_dir, d)
        if os.path.isdir(sub) and any(os.path.isdir(os.path.join(sub, x)) for x in ["images", "labels"]):
            root = sub
            break

    yaml_path = os.path.join(dest_dir, "data.yaml")
    yaml_content = f"""path: {root}
train: images/train
val: images/val
names:
  0: class_0
"""
    with open(yaml_path, "w") as f:
        f.write(yaml_content)

    img_count = 0
    for sub in ["images/train", "images/val"]:
        p = os.path.join(root, sub)
        if os.path.isdir(p):
            img_count += len([f for f in os.listdir(p) if f.endswith((".jpg", ".png", ".jpeg"))])

    return {"ok": True, "name": name, "yaml_path": yaml_path, "image_count": img_count, "dest_dir": dest_dir}


@app.post("/api/datasets/create")
async def datasets_create(body: dict = Body(...)) -> dict:
    """创建自定义数据集：生成目录结构 + data.yaml。"""
    import yaml as _yaml
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    ds_dir = os.path.join(ws, "datasets")
    os.makedirs(ds_dir, exist_ok=True)

    name = (body.get("name") or "custom_dataset").strip().replace(" ", "_").replace("/", "_")
    classes = body.get("classes") or []
    classes = [c.strip() for c in classes if c.strip()]
    if not classes:
        return {"ok": False, "error": "请至少指定一个类别"}
    train_dir = body.get("train_dir", "").strip()
    val_dir = body.get("val_dir", "").strip()

    dest_dir = os.path.join(ds_dir, name)
    os.makedirs(dest_dir, exist_ok=True)
    for sub in ["images/train", "images/val", "labels/train", "labels/val"]:
        os.makedirs(os.path.join(dest_dir, sub), exist_ok=True)

    if train_dir and os.path.isdir(train_dir):
        import shutil
        for f in os.listdir(train_dir):
            if f.endswith((".jpg", ".png", ".jpeg", ".bmp")):
                shutil.copy2(os.path.join(train_dir, f), os.path.join(dest_dir, "images/train", f))
    if val_dir and os.path.isdir(val_dir):
        import shutil
        for f in os.listdir(val_dir):
            if f.endswith((".jpg", ".png", ".jpeg", ".bmp")):
                shutil.copy2(os.path.join(val_dir, f), os.path.join(dest_dir, "images/val", f))

    names_dict = {i: c for i, c in enumerate(classes)}
    yaml_data = {
        "path": dest_dir,
        "train": "images/train",
        "val": "images/val",
        "nc": len(classes),
        "names": names_dict,
    }
    yaml_path = os.path.join(dest_dir, "data.yaml")
    with open(yaml_path, "w") as f:
        _yaml.dump(yaml_data, f, allow_unicode=True, default_flow_style=False, sort_keys=False)

    img_count = 0
    for sub in ["images/train", "images/val"]:
        p = os.path.join(dest_dir, sub)
        if os.path.isdir(p):
            img_count += len([f for f in os.listdir(p) if f.endswith((".jpg", ".png", ".jpeg"))])

    return {
        "ok": True,
        "name": name,
        "yaml_path": yaml_path,
        "dest_dir": dest_dir,
        "num_classes": len(classes),
        "classes": classes,
        "image_count": img_count,
        "yaml_content": _yaml.dump(yaml_data, allow_unicode=True, default_flow_style=False, sort_keys=False),
    }


@app.get("/api/datasets/{ds_id}/stats")
async def dataset_stats(ds_id: str) -> dict:
    """数据集统计：每类样本标注数量分布 + 训练/验证集划分统计（可视化数据源）。

    扫描 data.yaml 与 labels 目录，统计各 split 的图片数与逐类标注实例数。
    """
    import yaml as _yaml
    ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")

    # 定位数据集根目录与 data.yaml（兼容 datasets/<id>/ 与 workspace/<id>.yaml 两种形态）
    yaml_path = ""
    ds_root = ""
    cand_yaml = os.path.join(ws, "datasets", ds_id, "data.yaml")
    if os.path.exists(cand_yaml):
        yaml_path = cand_yaml
        ds_root = os.path.dirname(cand_yaml)
    else:
        cand_yaml = os.path.join(ws, f"{ds_id}.yaml")
        if os.path.exists(cand_yaml):
            yaml_path = cand_yaml
    if not yaml_path:
        return {"ok": False, "error": f"数据集不存在: {ds_id}"}

    try:
        with open(yaml_path, "r") as yf:
            yd = _yaml.safe_load(yf) or {}
    except Exception as e:
        return {"ok": False, "error": f"data.yaml 解析失败: {e}"}

    names = yd.get("names") or {}
    if isinstance(names, list):
        names = {i: n for i, n in enumerate(names)}
    base = yd.get("path") or ds_root
    if base and not os.path.isabs(base):
        base = os.path.join(os.path.dirname(yaml_path), base)
    if not base or not os.path.isdir(base):
        base = ds_root or os.path.dirname(yaml_path)

    img_exts = (".jpg", ".jpeg", ".png", ".bmp")
    splits = []
    class_counts: dict[str, int] = {}
    total_images = 0
    total_instances = 0
    for split_key in ("train", "val", "test"):
        rel = yd.get(split_key)
        if not rel:
            continue
        img_dir = rel if os.path.isabs(rel) else os.path.join(base, rel)
        if not os.path.isdir(img_dir):
            continue
        n_images = len([f for f in os.listdir(img_dir) if f.lower().endswith(img_exts)])
        # 标注目录：YOLO 布局 <root>/images/<split> ↔ <root>/labels/<split>
        norm = os.path.normpath(img_dir)
        parent = os.path.dirname(norm)
        if os.path.basename(parent) == "images":
            lbl_dir = os.path.join(os.path.dirname(parent), "labels", os.path.basename(norm))
        else:
            lbl_dir = os.path.join(parent, "labels", os.path.basename(norm))
        n_instances = 0
        if os.path.isdir(lbl_dir):
            for lf in os.listdir(lbl_dir):
                if not lf.endswith(".txt"):
                    continue
                try:
                    with open(os.path.join(lbl_dir, lf), "r") as fh:
                        for line in fh:
                            parts = line.split()
                            if not parts:
                                continue
                            n_instances += 1
                            cname = str(names.get(_safe_int(parts[0], -1), f"class_{parts[0]}"))
                            class_counts[cname] = class_counts.get(cname, 0) + 1
                except Exception:
                    continue
        splits.append({"split": split_key, "images": n_images, "instances": n_instances})
        total_images += n_images
        total_instances += n_instances

    classes = sorted(
        ({"name": k, "count": v} for k, v in class_counts.items()),
        key=lambda c: -c["count"],
    )
    return {
        "ok": True,
        "id": ds_id,
        "yaml_path": yaml_path,
        "names": names,
        "splits": splits,
        "classes": classes,
        "total_images": total_images,
        "total_instances": total_instances,
        "class_count": len(names) or len(class_counts),
    }


# ========== 系统指标端点 ==========

@app.get("/api/system")
async def system_metrics() -> dict:
    """系统指标（CPU/内存/磁盘）。"""
    import shutil
    try:
        import psutil
        cpu_percent = psutil.cpu_percent(interval=1)
        mem = psutil.virtual_memory()
        cpu_count = psutil.cpu_count()
    except ImportError:
        cpu_percent = 0
        mem = None
        cpu_count = 0
    disk = shutil.disk_usage("/")
    return {
        "cpu_percent": cpu_percent,
        "cpu_count": cpu_count,
        "mem_total_gb": round(mem.total / 1024**3, 2) if mem else 0,
        "mem_used_gb": round(mem.used / 1024**3, 2) if mem else 0,
        "mem_percent": mem.percent if mem else 0,
        "disk_total_gb": round(disk.total / 1024**3, 2),
        "disk_used_gb": round(disk.used / 1024**3, 2),
        "disk_percent": round(disk.used / disk.total * 100, 1),
    }


@app.get("/api/system/env")
async def system_env() -> dict:
    """动态环境信息：Python / 依赖包 / 底层工具链 / 当前加速卡后端。

    说明：cann_* 字段为历史兼容字段，现在承载"底层工具链"信息；
    对 GPU 后端，工具链信息取 GPU 工具链版本，不再返回 NPU 专有路径。
    """
    import importlib
    pkgs = ["torch", "torch_npu", "ultralytics", "numpy", "cv2", "PIL",
            "yaml", "psutil", "fastapi", "fastmcp"]
    pkg_info = {}
    for pkg in pkgs:
        try:
            mod = importlib.import_module(pkg)
            pkg_info[pkg] = getattr(mod, "__version__", "unknown")
        except ImportError:
            pkg_info[pkg] = "NOT INSTALLED"

    b = _npu.backend
    binfo = b.info()
    toolkit_version = binfo.get("toolkit_version", "") or "unknown"

    cann_path = ""
    cann_ver = toolkit_version
    if b.family == "npu":
        # NPU 后端保留历史路径探测逻辑，行为不变
        cann_path = "/usr/local/Ascend/cann-8.5.2"
        if os.path.isdir(cann_path):
            try:
                for d in os.listdir(cann_path):
                    if d.startswith("aarch64"):
                        cann_ver = toolkit_version if toolkit_version != "unknown" else "8.5.2"
                        break
            except Exception:
                pass

    import platform
    device_count = 0
    try:
        _gpus = await _npu.get_npu_status(-1)
        device_count = len(_gpus)
    except Exception:
        pass

    return {
        "python_version": sys.version.split()[0],
        "packages": pkg_info,
        "cann_version": cann_ver,                 # 兼容旧字段：底层工具链版本
        "cann_path": cann_path,
        "cann_exists": os.path.isdir(cann_path) if cann_path else False,
        "toolkit_version": cann_ver,
        "toolkit_label": "底层工具链版本",
        "driver_version": binfo.get("driver_version", ""),
        "os": f"{platform.system()} {platform.release()} {platform.machine()}",
        "npu_mode": b.label,                      # 中性展示名，不含厂商型号
        "device_backend": b.key,
        "device_family": b.family,
        "device_family_label": b.family_label,
        "device_label": b.label,
        "device_count": device_count,
        "torch_device": accel_torch.device(0),
        "capabilities": _npu.capabilities(),
    }


# ========== 任务监控端点 ==========

@app.get("/api/monitor/active-tasks")
async def monitor_active_tasks() -> dict:
    """获取当前运行中的任务及最新资源快照。"""
    return {"ok": True, "tasks": get_active_tasks()}


@app.get("/api/monitor/recent-tasks")
async def monitor_recent_tasks(limit: int = 20) -> dict:
    """获取最近的任务列表。"""
    return {"ok": True, "tasks": get_recent_tasks(limit)}


@app.get("/api/monitor/task/{task_id}/snapshots")
async def monitor_task_snapshots(task_id: str, limit: int = 100) -> dict:
    """获取某个任务的资源快照历史。"""
    return {"ok": True, "snapshots": get_task_snapshots(task_id, limit)}


# ========== 服务日志端点 ==========

@app.get("/api/logs/{service}")
async def service_logs(service: str, tail: int = 200) -> dict:
    """服务日志尾部。"""
    log_map = {
        "api": os.path.join(str(PROJECT_ROOT), "api.log"),
        "mcp": os.path.join(DEPLOY_ROOT, "mcp_server.log"),
    }
    path = log_map.get(service, "")
    if not path or not os.path.exists(path):
        return {"ok": True, "logs": "", "service": service}
    with open(path, "r", errors="replace") as f:
        lines = f.readlines()
    return {"ok": True, "logs": "".join(lines[-tail:]), "total_lines": len(lines), "service": service}


# ========== 模型压缩 ==========
# 依赖设备专有工具链的压缩/部署工具标识
_VENDOR_TOOLS_EXACT = {
    "amct_pytorch", "torch_npu", "mindstudio", "msit", "msit_llm",
    "atc", "acl", "acllite", "cann",
}
_VENDOR_TOOL_PREFIXES = (
    "torch_npu.", "amct", "ascend", "mindstudio", "msit", "cann.", "atc.",
)


def _vendor_tool_supported(tool: str, capability: str) -> bool:
    """工具是否在当前设备上可用（通用工具始终可用）。

    判定为"设备专有工具"时，按当前设备能力决定是否可用；
    其余（如 torch.onnx.export、torch_pruning）视为通用工具，始终可用。
    """
    t = str(tool or "").strip().lower()
    if not t:
        return True
    is_vendor = t in _VENDOR_TOOLS_EXACT or t.startswith(_VENDOR_TOOL_PREFIXES)
    if is_vendor:
        return _npu.supports(capability)
    return True


@app.get("/api/compress/strategies")
async def compress_strategies() -> dict:
    """压缩策略列表。依赖设备专有工具链的策略在当前设备上会被过滤，只展示可用项。"""
    from model_compress import list_strategies
    return _filter_by_capability(list_strategies(), "strategies", "vendor_quant")

@app.get("/api/compress/tasks")
async def compress_tasks() -> dict:
    from model_compress import list_tasks
    return list_tasks()

@app.post("/api/compress/create")
async def compress_create(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from model_compress import create_task, COMPRESS_STRATEGIES
    # 按设备能力拦截依赖专有工具链的压缩策略
    try:
        _hit = next((s for s in COMPRESS_STRATEGIES
                     if s.get("key") == body.get("strategy_key")), None)
        if _hit is not None and not _vendor_tool_supported(_hit.get("tool", ""), "vendor_quant"):
            err = _capability_error("vendor_quant", "该量化/压缩策略")
            if err:
                err["strategy_key"] = body.get("strategy_key", "")
                return err
    except Exception:
        pass
    tm_id = start_task("模型压缩", f"{body.get('strategy_key','')} {body.get('model_name','')}", detail=f"strategy={body.get('strategy_key','')}")
    try:
        result = create_task(body.get("model_name", ""), body.get("strategy_key", ""), body.get("config"), server_id=body.get("server_id", ""))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.get("/api/compress/{task_id}")
async def compress_get(task_id: str) -> dict:
    from model_compress import get_task
    return get_task(task_id)

@app.delete("/api/compress/{task_id}")
async def compress_delete(task_id: str) -> dict:
    from model_compress import delete_task
    return delete_task(task_id)

# ========== 模型部署 ==========
def _filter_by_capability(data: dict, key: str, capability: str) -> dict:
    """按设备能力过滤列表项：不可用项在当前设备上不展示，避免误导。"""
    items = data.get(key) if isinstance(data, dict) else None
    if isinstance(items, list):
        kept = []
        for it in items:
            ok = _vendor_tool_supported(it.get("tool", ""), capability)
            it["supported"] = ok
            if ok or _npu.supports(capability):
                kept.append(it)
        data[key] = kept
        data["filtered"] = len(items) - len(kept)
    if isinstance(data, dict):
        data["device_family"] = _npu.backend.family
        data["device_family_label"] = _npu.backend.family_label
    return data


@app.get("/api/deploy/types")
async def deploy_types() -> dict:
    """部署类型列表。当前设备不支持离线模型部署时返回空列表 + 中性说明。"""
    from model_deploy import list_deploy_types
    data = list_deploy_types()
    if not _npu.supports("vendor_offline_model"):
        data["types"] = []
        data["note"] = "当前设备类型不支持离线模型部署，请在支持该能力的设备上使用"
    data["device_family"] = _npu.backend.family
    data["device_family_label"] = _npu.backend.family_label
    data["supported"] = _npu.supports("vendor_offline_model")
    return data

@app.get("/api/deploy/formats")
async def deploy_formats() -> dict:
    """模型转换格式列表。当前设备不支持的格式会被过滤，只展示可用项。"""
    from model_deploy import list_convert_formats
    return _filter_by_capability(list_convert_formats(), "formats", "vendor_offline_model")

@app.get("/api/deploy/services")
async def deploy_services() -> dict:
    from model_deploy import list_services
    return list_services()

@app.post("/api/deploy/create")
async def deploy_create(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from model_deploy import create_service
    # 离线模型部署链路依赖设备专有工具链
    err = _capability_error("vendor_offline_model", "离线模型部署")
    if err:
        return err
    tm_id = start_task("模型部署", f"deploy {body.get('model_name','')} ({body.get('deploy_type','')})", detail=f"model={body.get('model_name','')},type={body.get('deploy_type','')}")
    try:
        result = create_service(body.get("name", ""), body.get("model_name", ""), body.get("deploy_type", ""), body.get("config"))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.post("/api/deploy/{service_id}/stop")
async def deploy_stop(service_id: str) -> dict:
    from model_deploy import stop_service
    return stop_service(service_id)

@app.delete("/api/deploy/{service_id}")
async def deploy_delete(service_id: str) -> dict:
    from model_deploy import delete_service
    return delete_service(service_id)

@app.get("/api/deploy/convert-tasks")
async def deploy_convert_tasks() -> dict:
    from model_deploy import list_convert_tasks
    return list_convert_tasks()

@app.post("/api/deploy/convert")
async def deploy_convert(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from model_deploy import create_convert_task, CONVERT_FORMATS
    # 依赖设备专有工具链的转换格式在当前设备上不可用
    _hit = next((f for f in CONVERT_FORMATS if f.get("key") == body.get("format_key")), None)
    if _hit is not None and not _vendor_tool_supported(_hit.get("tool", ""), "vendor_offline_model"):
        err = _capability_error("vendor_offline_model", "该模型转换格式")
        if err:
            return err
    return create_convert_task(body.get("model_name", ""), body.get("format_key", ""), body.get("config"))

# ========== 数据标注 ==========
@app.get("/api/annotate/datasets")
async def annotate_datasets() -> dict:
    """列出服务器上可用于标注导入的数据集。"""
    from data_annotate import list_datasets_for_annotate
    return list_datasets_for_annotate()


@app.post("/api/annotate/import-dataset")
async def annotate_import_dataset(body: dict[str, Any] | None = None) -> dict:
    """从服务器已有数据集导入图片到新建标注项目。"""
    from data_annotate import import_from_dataset
    if not body:
        body = {}
    result = import_from_dataset(
        body.get("dataset_name", ""),
        body.get("split", "train"),
        body.get("max_images", 50),
        body.get("task_type", "detection"),
        body.get("classes"),
        body.get("project_name", ""),
    )
    return result


@app.get("/api/annotate/types")
async def annotate_types() -> dict:
    from data_annotate import list_task_types
    return list_task_types()

@app.get("/api/annotate/projects")
async def annotate_projects() -> dict:
    from data_annotate import list_projects
    return list_projects()

@app.post("/api/annotate/create")
async def annotate_create(request: Request, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    u = _current_user(request)
    username = u.get("username", "") if u else ""
    from data_annotate import create_project
    return create_project(body.get("name", ""), body.get("task_type", ""), body.get("classes", []),
                          owner=username, assign_mode=body.get("assign_mode", "free"))

@app.get("/api/annotate/{project_id}")
async def annotate_get(project_id: str, request: Request) -> dict:
    u = _current_user(request)
    username = u.get("username", "") if u else ""
    from data_annotate import get_project_collab
    return get_project_collab(project_id, username)

@app.post("/api/annotate/{project_id}/image")
async def annotate_add_image(project_id: str, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_annotate import add_image
    return add_image(project_id, body.get("image_name", ""), body.get("width", 0), body.get("height", 0))

@app.post("/api/annotate/item/{item_id}/description")
async def annotate_update_description(item_id: str, body: dict[str, Any] | None = None) -> dict:
    """更新图片的文本描述。"""
    from data_annotate import update_description
    if not body:
        body = {}
    return update_description(item_id, body.get("description", ""))


@app.post("/api/annotate/item/{item_id}/auto-describe")
async def annotate_auto_describe(item_id: str) -> dict:
    """自动生成图片文本描述。"""
    from data_annotate import auto_describe
    return auto_describe(item_id)


@app.post("/api/annotate/item/{item_id}")
async def annotate_save(item_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    u = _current_user(request)
    username = u.get("username", "") if u else ""
    from data_annotate import save_annotation
    return save_annotation(item_id, body.get("annotations", []), username=username)

@app.post("/api/annotate/{project_id}/export")
async def annotate_export(project_id: str, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_annotate import export_project
    return export_project(project_id, body.get("format", "coco"))


@app.post("/api/annotate/{project_id}/auto-annotate")
async def annotate_auto_annotate(project_id: str, body: dict[str, Any] | None = None) -> dict:
    """批量AI自动标注：用YOLO模型对项目内未标注图片自动检测。"""
    body = body or {}
    from data_annotate import auto_annotate_images
    return auto_annotate_images(
        project_id,
        model_name=body.get("model_name", "yolo11n.pt"),
        conf=float(body.get("conf", 0.25)),
        imgsz=int(body.get("imgsz", 640)),
        iou=float(body.get("iou", 0.45)),
        only_pending=body.get("only_pending", True),
        username=body.get("username", "ai-auto"),
    )

@app.get("/api/annotate/{project_id}/export-yolo")
async def annotate_export_yolo(project_id: str):
    from data_annotate import export_yolo_zip
    from fastapi.responses import Response
    zip_bytes = export_yolo_zip(project_id)
    if not zip_bytes:
        return {"ok": False, "error": "project not found"}
    return Response(content=zip_bytes, media_type="application/zip",
                     headers={"Content-Disposition": f"attachment; filename=yolo_{project_id}.zip"})

@app.delete("/api/annotate/{project_id}")
async def annotate_delete(project_id: str) -> dict:
    from data_annotate import delete_project
    return delete_project(project_id)


# ==================== 数据标注协作路由 ====================

# WebSocket 实时协作：连接管理器
class _CollabHub:
    """按项目维护 WebSocket 连接，用于广播协作事件。"""

    def __init__(self):
        self.rooms: dict[str, set] = {}

    async def join(self, project_id: str, ws: WebSocket):
        self.rooms.setdefault(project_id, set()).add(ws)

    async def leave(self, project_id: str, ws: WebSocket):
        self.rooms.get(project_id, set()).discard(ws)

    async def broadcast(self, project_id: str, message: dict):
        dead = []
        for ws in self.rooms.get(project_id, set()):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.rooms.get(project_id, set()).discard(ws)


_collab_hub = _CollabHub()


async def _notify_collab(project_id: str, msg_type: str, username: str = "", item_id: str = ""):
    """协作事件广播：附带最新锁定快照。"""
    from data_annotate import get_collab_snapshot
    await _collab_hub.broadcast(project_id, {
        "type": msg_type,
        "username": username,
        "item_id": item_id,
        "snapshot": get_collab_snapshot(project_id),
    })


@app.post("/api/annotate/{project_id}/claim")
async def annotate_claim(project_id: str, request: Request) -> dict:
    """领取下一张待标注图片。"""
    u = _require_user(request)
    from data_annotate import claim_next
    result = claim_next(project_id, u.get("username", ""))
    if result.get("ok") and result.get("item"):
        await _notify_collab(project_id, "claim", u.get("username", ""), result["item"]["id"])
    return result


@app.post("/api/annotate/item/{item_id}/release")
async def annotate_release(item_id: str, request: Request) -> dict:
    """释放锁定的图片。"""
    u = _require_user(request)
    from data_annotate import release_item
    result = release_item(item_id, u.get("username", ""))
    if result.get("ok"):
        await _notify_collab(result.get("project_id", ""), "release", u.get("username", ""), item_id)
    return result


@app.post("/api/annotate/item/{item_id}/submit")
async def annotate_submit(item_id: str, request: Request) -> dict:
    """提交标注进入审核。"""
    u = _require_user(request)
    from data_annotate import submit_item
    result = submit_item(item_id, u.get("username", ""))
    if result.get("ok"):
        await _notify_collab(result.get("project_id", ""), "submit", u.get("username", ""), item_id)
    return result


@app.post("/api/annotate/item/{item_id}/review")
async def annotate_review(item_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    """审核标注：approve/reject。"""
    u = _require_user(request)
    body = body or {}
    from data_annotate import review_item
    result = review_item(item_id, u.get("username", ""), body.get("action", ""), body.get("note", ""))
    if result.get("ok"):
        await _notify_collab(result.get("project_id", ""), "review", u.get("username", ""), item_id)
    return result


@app.post("/api/annotate/{project_id}/assign")
async def annotate_assign(project_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    """任务分配：manual/auto/reset。"""
    u = _require_user(request)
    body = body or {}
    from data_annotate import assign_items
    result = assign_items(project_id, body.get("mode", "manual"), body.get("targets", []), u.get("username", ""))
    if result.get("ok"):
        await _notify_collab(project_id, "assign", u.get("username", ""), "")
    return result


@app.get("/api/annotate/{project_id}/board")
async def annotate_board(project_id: str) -> dict:
    """进度看板。"""
    from data_annotate import get_board
    return get_board(project_id)


@app.get("/api/annotate/{project_id}/members")
async def annotate_members(project_id: str) -> dict:
    """获取项目成员。"""
    from data_annotate import list_members
    return list_members(project_id)


@app.post("/api/annotate/{project_id}/members")
async def annotate_set_members(project_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    """设置项目成员（负责人）。"""
    u = _require_user(request)
    body = body or {}
    from data_annotate import set_members
    return set_members(project_id, u.get("username", ""), body.get("members", []))


@app.post("/api/annotate/{project_id}/members/add")
async def annotate_add_member(project_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    """添加项目成员。"""
    u = _require_user(request)
    body = body or {}
    from data_annotate import add_member
    return add_member(project_id, u.get("username", ""), body.get("member_username", ""), body.get("role", "annotator"))


@app.post("/api/annotate/{project_id}/members/remove")
async def annotate_remove_member(project_id: str, request: Request, body: dict[str, Any] | None = None) -> dict:
    """移除项目成员。"""
    u = _require_user(request)
    body = body or {}
    from data_annotate import remove_member
    return remove_member(project_id, u.get("username", ""), body.get("member_username", ""))


@app.get("/api/annotate/{project_id}/snapshot")
async def annotate_snapshot(project_id: str) -> dict:
    """协作快照（谁锁定了哪张图）。"""
    from data_annotate import get_collab_snapshot
    return get_collab_snapshot(project_id)


@app.websocket("/ws/annotate/{project_id}")
async def ws_annotate(websocket: WebSocket, project_id: str):
    """实时协作 WebSocket：连接后接收协作者活动广播。"""
    from data_annotate import get_collab_snapshot
    await websocket.accept()
    await _collab_hub.join(project_id, websocket)
    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type", "")
            username = data.get("username", "")
            if msg_type == "hello":
                await websocket.send_json({"type": "snapshot", "project_id": project_id,
                                            **get_collab_snapshot(project_id)})
            elif msg_type in ("claim", "release", "submit", "review", "assign"):
                await _collab_hub.broadcast(project_id, {
                    "type": msg_type,
                    "username": username,
                    "item_id": data.get("item_id", ""),
                    "snapshot": get_collab_snapshot(project_id),
                })
    except WebSocketDisconnect:
        pass
    finally:
        await _collab_hub.leave(project_id, websocket)

@app.post("/api/annotate/{project_id}/classes")
async def annotate_update_classes(project_id: str, body: dict[str, Any] | None = None) -> dict:
    """更新标注项目的类别列表。"""
    import time as _time
    from data_annotate import init_db, _get_db
    body = body or {}
    classes = body.get("classes", [])
    init_db()
    db = _get_db()
    db.execute("UPDATE annotate_projects SET classes = ?, updated_at = ? WHERE id = ?", (json.dumps(classes), _time.time(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "classes": classes}

@app.post("/api/annotate/quick-upload")
async def annotate_quick_upload(files: list[UploadFile] = File(...),
                                name: str = Form(""),
                                task_type: str = Form("detection"),
                                classes: str = Form('["object"]')) -> dict:
    """上传多张图片并自动创建标注项目，返回项目信息和图片列表，供前端直接进入手动标注。"""
    import time as _time
    import cv2 as _cv2
    from pathlib import Path as _Path
    from data_annotate import init_db, _get_db, create_project
    init_db()
    proj_name = name or f"quick_annotate_{int(_time.time()) % 1000000}"
    cls_list = json.loads(classes) if classes else ["object"]
    cr = create_project(proj_name, task_type, cls_list)
    if not cr.get("ok"):
        return cr
    project_id = cr["project_id"]
    img_dir = _Path(__file__).resolve().parent.parent / "workspace" / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    db = _get_db()
    items = []
    for f in files:
        content = await f.read()
        fname = f.filename or f"img_{int(_time.time()*1000)%10000000}.jpg"
        safe_name = f"{project_id}_{fname}"
        fpath = img_dir / safe_name
        fpath.write_bytes(content)
        img = _cv2.imread(str(fpath))
        if img is not None:
            h, w = img.shape[:2]
        else:
            h, w = 0, 0
        item_id = f"IMG-{int(_time.time()*1000)%10000000}_{fname[:20]}"
        db.execute(
            "INSERT INTO annotate_items (id, project_id, image_name, image_path, width, height, annotations, status, created_at) VALUES (?,?,?,?,?,?,?,'pending',?)",
            (item_id, project_id, fname, str(fpath), w, h, "[]", _time.time()),
        )
        items.append({"id": item_id, "image_name": fname, "width": w, "height": h, "annotations": "[]", "status": "pending"})
    db.execute("UPDATE annotate_projects SET image_count = ?, updated_at = ? WHERE id = ?", (len(items), _time.time(), project_id))
    db.commit()
    db.close()
    return {"ok": True, "project_id": project_id, "project_name": proj_name, "items": items}

@app.post("/api/annotate/{project_id}/video")
async def annotate_video(project_id: str, file: UploadFile = File(...),
                          frame_interval: int = 5, auto_track: bool = True, ai_prelabel: bool = True) -> dict:
    import tempfile
    from data_annotate import extract_video_frames
    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp4") as tmp:
        content = await file.read()
        tmp.write(content)
        tmp_path = tmp.name
    result = extract_video_frames(project_id, tmp_path, frame_interval, auto_track, ai_prelabel)
    os.unlink(tmp_path)
    return result

@app.post("/api/annotate/{project_id}/ai-review")
async def annotate_ai_review(project_id: str, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_annotate import ai_review
    tm_id = start_task("AI审核", f"annotate review {project_id}", detail=f"project={project_id}")
    try:
        result = ai_review(project_id, body.get("strictness", "normal"), body.get("iou_threshold", 0.5))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.post("/api/annotate/{project_id}/batch")
async def annotate_batch(project_id: str) -> dict:
    from data_annotate import batch_annotate
    tm_id = start_task("批量标注", f"batch annotate {project_id}", detail=f"project={project_id}")
    try:
        result = batch_annotate(project_id)
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.get("/api/annotate/{project_id}/quality-report")
async def annotate_quality_report(project_id: str) -> dict:
    from data_annotate import quality_report
    return quality_report(project_id)

@app.post("/api/annotate/{project_id}/track")
async def annotate_track(project_id: str, body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_annotate import video_track
    return video_track(project_id, body.get("tracker", "bytetrack"), body.get("frame_interval", 5))

@app.get("/api/annotate/{project_id}/visualize")
async def annotate_visualize(project_id: str) -> dict:
    """标注结果可视化 — 在图片上绘制标注框并返回 base64 图片。"""
    from data_annotate import visualize_annotations
    tm_id = start_task("标注可视化", f"visualize {project_id}", detail=f"project={project_id}")
    try:
        result = visualize_annotations(project_id)
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}


@app.get("/api/annotate/item/{item_id}/image")
async def annotate_item_image(item_id: str) -> dict:
    """获取单张图片的原始图（base64）+ 标注数据，供手动标注编辑器使用。"""
    from data_annotate import _get_db, _resolve_image_path, init_db
    import base64 as _b64
    init_db()
    db = _get_db()
    row = db.execute("SELECT * FROM annotate_items WHERE id=?", (item_id,)).fetchone()
    db.close()
    if not row:
        return {"ok": False, "error": "item not found"}
    img_path = _resolve_image_path(row["image_path"], row["image_name"])
    if not img_path or not os.path.exists(img_path):
        return {"ok": False, "error": f"image not found: {row['image_name']}"}
    import cv2
    img = cv2.imread(img_path)
    if img is None:
        return {"ok": False, "error": "cannot read image"}
    h, w = img.shape[:2]
    _, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
    data_url = f"data:image/jpeg;base64,{_b64.b64encode(buf.tobytes()).decode()}"
    anns = json.loads(row["annotations"]) if row["annotations"] else []
    return {
        "ok": True,
        "item_id": item_id,
        "image_name": row["image_name"],
        "width": w,
        "height": h,
        "data_url": data_url,
        "annotations": anns,
        "status": row["status"],
    }


# ========== 数据转换 ==========
@app.get("/api/convert/types")
async def convert_types() -> dict:
    from data_convert import list_convert_types
    return list_convert_types()

@app.get("/api/convert/label-formats")
async def convert_label_formats() -> dict:
    from data_convert import list_label_formats
    return list_label_formats()

@app.get("/api/convert/image-formats")
async def convert_image_formats() -> dict:
    from data_convert import list_image_formats
    return list_image_formats()

@app.get("/api/convert/augment-strategies")
async def convert_augment_strategies() -> dict:
    from data_convert import list_augment_strategies
    return list_augment_strategies()

@app.post("/api/convert/labels")
async def convert_labels(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_convert import convert_labels as _convert_labels
    tm_id = start_task("数据转换", f"labels {body.get('src_format','')}→{body.get('dst_format','')}", detail=f"src={body.get('src_format','')},dst={body.get('dst_format','')}")
    try:
        result = _convert_labels(body.get("src_format", ""), body.get("dst_format", ""), body.get("data", {}), body.get("classes", []))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.post("/api/convert/images")
async def convert_images(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_convert import convert_images as _convert_images
    tm_id = start_task("图像转换", f"images {body.get('src_format','')}→{body.get('dst_format','')}", detail=f"src={body.get('src_format','')},dst={body.get('dst_format','')}")
    try:
        result = _convert_images(body.get("src_format", ""), body.get("dst_format", ""), body.get("file_count", 0), body.get("config"))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.post("/api/convert/augment")
async def convert_augment(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_convert import augment_data
    tm_id = start_task("数据增强", f"augment {body.get('image_count',0)} images", detail=f"strategies={body.get('strategies',[])}")
    try:
        result = augment_data(body.get("strategies", []), body.get("image_count", 0), body.get("config"))
        end_task(tm_id, "completed" if result.get("ok") else "failed")
        return result
    except Exception as e:
        end_task(tm_id, "failed")
        return {"ok": False, "error": str(e)}

@app.post("/api/convert/split")
async def convert_split(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_convert import split_dataset
    return split_dataset(body.get("total_count", 1000), body.get("train_ratio", 0.8), body.get("val_ratio", 0.1), body.get("test_ratio", 0.1), body.get("config"))

@app.get("/api/convert/tasks")
async def convert_tasks() -> dict:
    from data_convert import list_tasks
    return list_tasks()

@app.get("/api/convert/output/{task_id}")
async def convert_output_files(task_id: str) -> dict:
    """列出指定转换任务的输出文件。"""
    from data_convert import list_output_files
    return list_output_files(task_id)


@app.get("/api/convert/download/{task_id}")
async def convert_download(task_id: str):
    """打包下载指定转换任务的输出文件（zip）。"""
    import zipfile
    import io as _io
    from data_convert import list_output_files
    info = list_output_files(task_id)
    if not info.get("ok"):
        return JSONResponse(status_code=404, content=info)
    buf = _io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        for finfo in info["files"]:
            zf.write(finfo["abs_path"], finfo["path"])
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip", headers={"Content-Disposition": f"attachment; filename=convert_{task_id}.zip"})


@app.post("/api/convert/visualize")
async def convert_visualize(body: dict[str, Any] | None = None) -> dict:
    """数据转换结果可视化 — 返回真实图片预览/标注框/增强对比/划分统计。"""
    body = body or {}
    vtype = body.get("type", "")
    from data_convert import (
        visualize_label_conversion, visualize_image_conversion,
        visualize_augmentation, visualize_split, get_task_detail,
    )
    try:
        if vtype == "label":
            return visualize_label_conversion(body.get("src_format", "coco"), body.get("dst_format", "yolo"))
        elif vtype == "image":
            return visualize_image_conversion(body.get("src_format", "jpg"), body.get("dst_format", "png"), body.get("count", 4))
        elif vtype == "augment":
            return visualize_augmentation(body.get("strategies", []), body.get("count", 3))
        elif vtype == "split":
            return visualize_split(body.get("total", 1000), body.get("train_ratio", 0.8), body.get("val_ratio", 0.1), body.get("test_ratio", 0.1))
        elif vtype == "task_detail":
            return get_task_detail(body.get("task_id", ""))
        else:
            return {"ok": False, "error": f"unknown visualize type: {vtype}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}

# ========== 数据市场 ==========
@app.get("/api/market/datasets")
async def market_datasets(category: str = "", keyword: str = "") -> dict:
    from data_market import list_datasets
    return list_datasets(category, keyword)

@app.get("/api/market/dataset/{dataset_id}")
async def market_dataset(dataset_id: str) -> dict:
    from data_market import get_dataset
    return get_dataset(dataset_id)

@app.get("/api/market/categories")
async def market_categories() -> dict:
    from data_market import list_categories
    return list_categories()

@app.post("/api/market/import")
async def market_import(body: dict[str, Any] | None = None) -> dict:
    body = body or {}
    from data_market import import_dataset_async
    return import_dataset_async(body.get("dataset_id", ""))

@app.get("/api/market/import/progress")
async def market_import_progress(dataset_id: str = "") -> dict:
    from data_market import get_import_progress
    return get_import_progress(dataset_id)

@app.get("/api/market/imported")
async def market_imported() -> dict:
    from data_market import list_imported
    return list_imported()


# ===================== 任务大厅 =====================

@app.get("/api/tasks")
async def tasks_list(status: str = "", task_type: str = "", category: str = "", keyword: str = "", sort: str = "newest") -> Any:
    from task_hall import list_tasks
    return list_tasks(status, task_type, category, keyword, sort)

@app.get("/api/tasks/types")
async def tasks_types() -> Any:
    from task_hall import TASK_TYPES, CATEGORIES
    return {"ok": True, "types": TASK_TYPES, "categories": CATEGORIES}

@app.get("/api/tasks/stats")
async def tasks_stats() -> Any:
    from task_hall import task_stats
    return task_stats()

@app.post("/api/tasks/seed")
async def tasks_seed() -> Any:
    from task_hall import seed_sample_tasks
    return seed_sample_tasks()

@app.post("/api/tasks/seed-showcase")
async def tasks_seed_showcase() -> Any:
    from task_hall import seed_showcase_tasks
    return seed_showcase_tasks()

@app.get("/api/tasks/modules")
async def tasks_modules() -> Any:
    from task_hall import get_module_links
    return get_module_links()

@app.get("/api/tasks/{task_id}")
async def tasks_get(task_id: str) -> Any:
    from task_hall import get_task
    return get_task(task_id)

@app.post("/api/tasks/create")
async def tasks_create(body: dict = Body(...)) -> Any:
    from task_hall import create_task
    body = body or {}
    return create_task(
        title=body.get("title", ""),
        desc=body.get("desc", ""),
        task_type=body.get("task_type", "annotate_detection"),
        category=body.get("category", ""),
        budget=float(body.get("budget", 0)),
        total_items=int(body.get("total_items", 0)),
        deadline=float(body.get("deadline", 0)),
        reward_per_item=float(body.get("reward_per_item", 0)),
        difficulty=body.get("difficulty", "normal"),
        tags=body.get("tags", []),
        publisher=body.get("publisher", "anonymous"),
    )

@app.post("/api/tasks/{task_id}/assign")
async def tasks_assign(task_id: str, body: dict = Body(default={})) -> Any:
    from task_hall import assign_task
    body = body or {}
    return assign_task(task_id, body.get("assignee", "current_user"))

@app.post("/api/tasks/{task_id}/submit")
async def tasks_submit(task_id: str, body: dict = Body(default={})) -> Any:
    from task_hall import submit_task
    body = body or {}
    return submit_task(task_id, body.get("result_data", ""), int(body.get("item_count", 0)), body.get("submitter", "current_user"))

@app.post("/api/tasks/{task_id}/review")
async def tasks_review(task_id: str, body: dict = Body(default={})) -> Any:
    from task_hall import review_task
    body = body or {}
    return review_task(task_id, body.get("passed", True), body.get("comment", ""), int(body.get("rating", 5)))

@app.get("/api/tasks/{task_id}/submissions")
async def tasks_submissions(task_id: str) -> Any:
    from task_hall import list_submissions
    return list_submissions(task_id)



# ========== 文件传输管理 ==========
import urllib.request as _urlreq

_TRANSFER_ROOT = os.environ.get("PLATFORM_TRANSFER_ROOT", os.path.expanduser("~"))

def _safe_path(p: str) -> str:
    """安全路径：限制在 _TRANSFER_ROOT 下，防止路径遍历。

    修复：前缀比较补齐 os.sep，防止兄弟目录前缀绕过
    （如 root=/home/u 时 /home/u-evil 曾可通过 startswith 检查）。
    """
    if not p or p == "/" or p == "~":
        p = _TRANSFER_ROOT
    if p.startswith("~"):
        p = _TRANSFER_ROOT + p[1:]
    real = os.path.realpath(p)
    root = os.path.realpath(_TRANSFER_ROOT)
    if real != root and not real.startswith(root + os.sep):
        real = root
    return real


@app.get("/api/transfer/browse")
async def transfer_browse(path: str = "") -> dict:
    """浏览服务器目录，返回文件和文件夹列表。"""
    target = _safe_path(path)
    if not os.path.isdir(target):
        return {"ok": False, "error": f"不是目录: {target}"}
    items = []
    try:
        for name in sorted(os.listdir(target)):
            full = os.path.join(target, name)
            try:
                st = os.stat(full)
                items.append({
                    "name": name,
                    "path": full,
                    "is_dir": os.path.isdir(full),
                    "size": st.st_size if not os.path.isdir(full) else 0,
                    "modified": st.st_mtime,
                })
            except OSError:
                pass
    except PermissionError:
        return {"ok": False, "error": "权限不足"}
    parent = os.path.dirname(target) if target != _TRANSFER_ROOT else ""
    return {"ok": True, "path": target, "parent": parent, "items": items, "root": _TRANSFER_ROOT}


@app.post("/api/transfer/check")
async def transfer_check(body: dict[str, Any] | None = None) -> dict:
    """检查目标路径下哪些文件已存在，避免重复传输。"""
    body = body or {}
    target = _safe_path(body.get("path", ""))
    files = body.get("files", [])
    if isinstance(files, str):
        files = [files]
    exists = []
    missing = []
    for f in files:
        fp = os.path.join(target, os.path.basename(f))
        if os.path.exists(fp):
            st = os.stat(fp)
            exists.append({"name": f, "path": fp, "size": st.st_size, "modified": st.st_mtime})
        else:
            missing.append(f)
    return {"ok": True, "target": target, "exists": exists, "missing": missing}


@app.post("/api/transfer/upload")
async def transfer_upload(file: UploadFile = File(...), target_path: str = Form("")) -> dict:
    """上传文件到服务器指定目录。"""
    target = _safe_path(target_path) if target_path else _safe_path("")
    if not os.path.isdir(target):
        os.makedirs(target, exist_ok=True)
    filename = os.path.basename(file.filename or "unnamed")
    save_path = os.path.join(target, filename)
    content = await file.read()
    with open(save_path, "wb") as f:
        f.write(content)
    return {"ok": True, "filename": filename, "size": len(content), "path": save_path}


@app.post("/api/transfer/upload-multiple")
async def transfer_upload_multiple(files: list[UploadFile] = File(...), target_path: str = Form("")) -> dict:
    """批量上传文件到服务器指定目录。"""
    target = _safe_path(target_path) if target_path else _safe_path("")
    if not os.path.isdir(target):
        os.makedirs(target, exist_ok=True)
    results = []
    for file in files:
        filename = os.path.basename(file.filename or "unnamed")
        save_path = os.path.join(target, filename)
        content = await file.read()
        with open(save_path, "wb") as f:
            f.write(content)
        results.append({"filename": filename, "size": len(content), "path": save_path})
    return {"ok": True, "count": len(results), "files": results}


@app.get("/api/transfer/download")
async def transfer_download(path: str = "") -> Any:
    """下载服务器上的文件。"""
    target = _safe_path(path)
    if not os.path.isfile(target):
        return JSONResponse({"ok": False, "error": f"文件不存在: {target}"}, status_code=404)
    return FileResponse(target, filename=os.path.basename(target))


@app.post("/api/transfer/remote-download")
async def transfer_remote_download(body: dict[str, Any] | None = None) -> dict:
    """从远程URL下载文件到服务器指定目录。"""
    body = body or {}
    url = body.get("url", "")
    target_path = body.get("target_path", "")
    filename = body.get("filename", "")
    if not url:
        return {"ok": False, "error": "缺少 url"}
    target = _safe_path(target_path) if target_path else _safe_path("")
    if not os.path.isdir(target):
        os.makedirs(target, exist_ok=True)
    if not filename:
        filename = url.rsplit("/", 1)[-1] or "downloaded"
    save_path = os.path.join(target, os.path.basename(filename))
    import subprocess
    cmd = ["curl", "-L", "-o", save_path, "-s", "-w", "%{http_code} %{size_download} %{speed_download}", url]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        parts = proc.stdout.strip().split()
        if len(parts) >= 1 and parts[0] == "200":
            size = int(parts[1]) if len(parts) > 1 else os.path.getsize(save_path)
            speed = int(parts[2]) if len(parts) > 2 else 0
            return {"ok": True, "filename": os.path.basename(filename), "size": size, "path": save_path, "speed_bps": speed}
        return {"ok": False, "error": f"下载失败 HTTP {parts[0] if parts else 'unknown'}: {proc.stderr[:200]}"}
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "下载超时（10分钟）"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/transfer/test-source")
async def transfer_test_source(body: dict[str, Any] | None = None) -> dict:
    """测试下载源是否可用以及下载速度。下载前10MB计算速度。"""
    body = body or {}
    url = body.get("url", "")
    if not url:
        return {"ok": False, "error": "缺少 url"}
    import subprocess, time as _time
    tmp_file = os.path.join(TEMP_DIR, f"speed_test_{int(_time.time())}")
    cmd = ["curl", "-L", "-o", tmp_file, "-s", "-w",
           "%{http_code}|%{size_download}|%{speed_download}|%{time_total}|%{time_connect}",
           "--max-time", "30", "--range", "0-10485759", url]
    try:
        t0 = _time.time()
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=35)
        elapsed = _time.time() - t0
        parts = proc.stdout.strip().split("|")
        if len(parts) >= 1 and parts[0] == "200":
            size = int(parts[1]) if len(parts) > 1 and parts[1] else 0
            speed_bps = int(parts[2]) if len(parts) > 2 and parts[2] else 0
            time_total = float(parts[3]) if len(parts) > 3 and parts[3] else elapsed
            time_connect = float(parts[4]) if len(parts) > 4 and parts[4] else 0
            speed_mbps = speed_bps / 1024 / 1024 if speed_bps else (size / 1024 / 1024 / time_total if time_total > 0 else 0)
            try:
                os.remove(tmp_file)
            except OSError:
                pass
            return {
                "ok": True, "available": True,
                "http_code": 200, "size_bytes": size,
                "speed_mbps": round(speed_mbps, 2),
                "speed_bps": speed_bps,
                "time_total_s": round(time_total, 2),
                "latency_ms": round(time_connect * 1000, 0),
            }
        http_code = parts[0] if parts else "unknown"
        try:
            os.remove(tmp_file)
        except OSError:
            pass
        return {"ok": True, "available": False, "http_code": http_code, "error": proc.stderr[:200] if proc.stderr else f"HTTP {http_code}"}
    except subprocess.TimeoutExpired:
        try:
            os.remove(tmp_file)
        except OSError:
            pass
        return {"ok": True, "available": False, "error": "连接超时（30秒）"}
    except Exception as e:
        try:
            os.remove(tmp_file)
        except OSError:
            pass
        return {"ok": False, "error": str(e)}


@app.post("/api/transfer/mkdir")
async def transfer_mkdir(body: dict[str, Any] | None = None) -> dict:
    """在服务器上创建目录。"""
    body = body or {}
    target = _safe_path(body.get("path", ""))
    if not target:
        return {"ok": False, "error": "无效路径"}
    try:
        os.makedirs(target, exist_ok=True)
        return {"ok": True, "path": target}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/transfer/delete")
async def transfer_delete(body: dict[str, Any] | None = None) -> dict:
    """删除服务器上的文件或目录。"""
    body = body or {}
    target = _safe_path(body.get("path", ""))
    if not target or target == _TRANSFER_ROOT:
        return {"ok": False, "error": "不能删除根目录"}
    if not os.path.exists(target):
        return {"ok": False, "error": "路径不存在"}
    import shutil
    try:
        if os.path.isdir(target):
            shutil.rmtree(target)
        else:
            os.remove(target)
        return {"ok": True, "path": target}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/transfer/preview")
async def transfer_preview(path: str = "") -> Any:
    """预览文件内容。文本返回内容，图片/其他返回FileResponse。"""
    target = _safe_path(path)
    if not os.path.isfile(target):
        return JSONResponse({"ok": False, "error": "文件不存在"}, status_code=404)
    ext = os.path.splitext(target)[1].lower()
    text_exts = {".txt", ".log", ".yaml", ".yml", ".json", ".csv", ".py", ".sh", ".md", ".xml", ".ini", ".conf", ".cfg", ".ts", ".tsx", ".js", ".jsx", ".html", ".css", ".java", ".c", ".cpp", ".h", ".hpp"}
    if ext in text_exts:
        try:
            size = os.path.getsize(target)
            with open(target, "r", errors="replace") as f:
                content = f.read(512 * 1024)
            return {"ok": True, "type": "text", "content": content, "size": size, "truncated": size > 512 * 1024}
        except Exception as e:
            return {"ok": False, "error": str(e)}
    return FileResponse(target, filename=os.path.basename(target))


@app.get("/api/transfer/sources")
async def transfer_sources() -> dict:
    """返回预设的下载源列表。"""
    sources = [
        {"name": "ModelScope (魔搭社区)", "url": "https://modelscope.cn", "desc": "阿里达摩院模型数据集平台，国内速度快", "type": "general"},
        {"name": "ModelScope Datasets", "url": "https://modelscope.cn/datasets", "desc": "ModelScope 数据集页面", "type": "dataset"},
        {"name": "HuggingFace", "url": "https://huggingface.co", "desc": "全球最大模型/数据集平台", "type": "general"},
        {"name": "HuggingFace Datasets", "url": "https://huggingface.co/datasets", "desc": "HuggingFace 数据集页面", "type": "dataset"},
        {"name": "COCO Dataset", "url": "https://cocodataset.org", "desc": "COCO 目标检测数据集官网", "type": "dataset"},
        {"name": "YOLO Ultralytics", "url": "https://github.com/ultralytics/assets/releases", "desc": "YOLO 预训练权重下载", "type": "model"},
        {"name": "PyPI", "url": "https://pypi.org/simple", "desc": "Python 包索引", "type": "package"},
        {"name": "GitHub Releases", "url": "https://github.com", "desc": "GitHub 发布页面", "type": "general"},
    ]
    return {"ok": True, "sources": sources}


# ========== 动态配置端点（消除前端硬编码） ==========

@app.get("/api/compat/matrix")
async def compat_matrix():
    """返回加速卡兼容矩阵和算子兼容数据，消除前端硬编码。

    该矩阵描述的是 NPU 生态的芯片 × 算子兼容关系。
    当服务器运行在 GPU 后端时，矩阵不适用：返回 applicable=False，
    由前端展示中性的说明文案，而不是套用 NPU 芯片数据。
    """
    b = _npu.backend
    if b.family != "npu":
        return {
            "ok": True,
            "applicable": False,
            "family": b.family,
            "family_label": b.family_label,
            "chips": [],
            "op_compat": [],
            "note": "当前设备类型不适用芯片兼容矩阵（该矩阵面向自研算子生态）",
        }

    chips = [
        {"name": "910B1", "series": "910B", "cann": "8.3.RC1", "role": "训练",
         "precision": ["FP16", "FP32", "BF16", "INT8"], "hbm": "64GB HBM",
         "status": "supported", "note": "训练芯片，64GB HBM"},
        {"name": "910B4", "series": "910B", "cann": "8.3.RC1+", "role": "训练",
         "precision": ["FP16", "FP32", "BF16", "INT8", "FP8"], "hbm": "32GB HBM",
         "status": "current", "note": "当前开发环境，支持 FP8"},
        {"name": "910A", "series": "910A", "cann": "6.3.RC1", "role": "训练",
         "precision": ["FP16", "FP32"], "hbm": "32GB HBM",
         "status": "legacy", "note": "上一代训练芯片，不支持 BF16"},
        {"name": "310P", "series": "310", "cann": "6.3.RC1", "role": "推理",
         "precision": ["FP16", "INT8"], "hbm": "共享内存",
         "status": "supported", "note": "推理专用芯片，不支持训练"},
        {"name": "310", "series": "310", "cann": "3.3.RC1", "role": "推理",
         "precision": ["FP16", "INT8"], "hbm": "共享内存",
         "status": "legacy", "note": "早期推理芯片"},
    ]
    op_compat = [
        {"op": "Add", "category": "逐元素", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "全芯片支持"},
        {"op": "Mul", "category": "逐元素", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "全芯片支持"},
        {"op": "ReduceSum", "category": "归约", "910B1": "full", "910B4": "full", "910A": "partial", "310P": "full", "310": "partial", "note": "910A 不支持 keepdim 优化"},
        {"op": "MatMul", "category": "矩阵", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "全芯片支持，910B 有 Cube 单元加速"},
        {"op": "Conv2D", "category": "卷积", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "全芯片支持，Im2Col + MatMul 实现"},
        {"op": "Softmax", "category": "归一化", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "全芯片支持"},
        {"op": "LayerNorm", "category": "归一化", "910B1": "full", "910B4": "full", "910A": "partial", "310P": "partial", "310": "none", "note": "910B 支持 BF16，910A 仅 FP16"},
        {"op": "FlashAttention", "category": "注意力", "910B1": "partial", "910B4": "full", "910A": "none", "310P": "none", "310": "none", "note": "910B4 原生支持，910B1 部分支持"},
        {"op": "GroupNorm", "category": "归一化", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "partial", "note": "YOLO 后处理常用"},
        {"op": "SiLU", "category": "激活", "910B1": "full", "910B4": "full", "910A": "partial", "310P": "full", "310": "partial", "note": "YOLOv8 激活函数，910B 原生支持"},
        {"op": "NMS", "category": "后处理", "910B1": "full", "910B4": "full", "910A": "full", "310P": "full", "310": "full", "note": "目标检测 NMS，CPU 实现"},
        {"op": "ROIAlign", "category": "后处理", "910B1": "partial", "910B4": "full", "910A": "partial", "310P": "full", "310": "partial", "note": "Mask R-CNN 用，910B4 优化"},
    ]
    return {"ok": True, "applicable": True, "family": b.family,
            "family_label": b.family_label, "chips": chips, "op_compat": op_compat}


@app.get("/api/convert/sample")
async def convert_sample():
    """返回数据转换示例 COCO 数据，消除前端硬编码。"""
    return {
        "ok": True,
        "sample": {
            "images": [{"id": 1, "file_name": "test.jpg", "width": 640, "height": 640}],
            "annotations": [{"id": 1, "image_id": 1, "category_id": 1, "bbox": [100, 100, 200, 200], "area": 40000, "iscrowd": 0}],
            "categories": [{"id": 1, "name": "object"}],
        },
    }


# ==================== 多服务器管理 ====================
from server_manager import (
    list_servers as _srv_list, get_server as _srv_get, add_server as _srv_add,
    update_server as _srv_update, delete_server as _srv_delete, test_connection as _srv_test,
    exec_command as _srv_exec, list_files as _srv_ls, upload_file as _srv_upload,
    download_file as _srv_download, delete_remote_file as _srv_rm, deploy_platform as _srv_deploy,
    get_server_status as _srv_status, list_tasks as _srv_tasks, create_interactive_shell as _srv_shell,
    batch_exec as _srv_batch_exec, batch_upload as _srv_batch_upload, batch_deploy as _srv_batch_deploy,
)

@app.get("/api/servers")
async def servers_list():
    return {"ok": True, "servers": _srv_list()}

@app.post("/api/servers")
async def servers_create(body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_add(
        name=body.get("name", ""), host=body.get("host", ""), port=body.get("port", 22),
        username=body.get("username", "root"), auth_type=body.get("auth_type", "password"),
        password=body.get("password", ""), key_content=body.get("key_content", ""),
        role=body.get("role", "slave"), tags=body.get("tags", []),
    )

@app.get("/api/servers/{server_id}")
async def servers_get(server_id: str):
    s = _srv_get(server_id)
    if not s: return {"ok": False, "error": "not found"}
    s.pop("password", None)
    return {"ok": True, "server": s}

@app.put("/api/servers/{server_id}")
async def servers_update(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_update(server_id, **{k: v for k, v in body.items() if k in ("name","host","port","username","auth_type","password","key_content","role","tags")})

@app.delete("/api/servers/{server_id}")
async def servers_delete(server_id: str):
    return _srv_delete(server_id)

# 批量运维（须注册在 /api/servers/{server_id}/... 之前，避免 batch 被当作 server_id 匹配）
@app.post("/api/servers/batch/exec")
async def servers_batch_exec(body: dict[str, Any] | None = None):
    body = body or {}
    return _srv_batch_exec(body.get("server_ids", []), body.get("command", ""), body.get("timeout", 30))

@app.post("/api/servers/batch/upload")
async def servers_batch_upload(body: dict[str, Any] | None = None):
    body = body or {}
    return _srv_batch_upload(body.get("server_ids", []), body.get("local_path", ""), body.get("remote_path", ""))

@app.post("/api/servers/batch/deploy")
async def servers_batch_deploy(body: dict[str, Any] | None = None):
    body = body or {}
    return _srv_batch_deploy(body.get("server_ids", []), body.get("sync_backend", True),
                             body.get("sync_frontend", True), body.get("restart", True))

@app.post("/api/servers/{server_id}/test")
async def servers_test(server_id: str):
    return _srv_test(server_id)

@app.post("/api/servers/{server_id}/exec")
async def servers_exec(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_exec(server_id, body.get("command", ""), body.get("timeout", 30))

@app.get("/api/servers/{server_id}/files")
async def servers_files(server_id: str, path: str = ""):
    return _srv_ls(server_id, path)

@app.post("/api/servers/{server_id}/upload")
async def servers_upload(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_upload(server_id, body.get("local_path", ""), body.get("remote_path", ""))

@app.post("/api/servers/{server_id}/download")
async def servers_download(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_download(server_id, body.get("remote_path", ""), body.get("local_path", ""))

@app.post("/api/servers/{server_id}/rm")
async def servers_rm(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_rm(server_id, body.get("remote_path", ""))

@app.post("/api/servers/{server_id}/deploy")
async def servers_deploy(server_id: str, body: dict[str, Any] | None = None):
    if not body: body = {}
    return _srv_deploy(server_id, body.get("sync_backend", True), body.get("sync_frontend", True), body.get("restart", True))

@app.get("/api/servers/{server_id}/status")
async def servers_status(server_id: str):
    return _srv_status(server_id)

@app.get("/api/servers/{server_id}/tasks")
async def servers_tasks(server_id: str):
    return {"ok": True, "tasks": _srv_tasks(server_id)}

@app.websocket("/ws/terminal/{server_id}")
async def ws_terminal(server_id: str, websocket: WebSocket):
    import asyncio
    client, channel, err = _srv_shell(server_id)
    if err:
        await websocket.accept()
        await websocket.send_text(f"\r\n*** SSH connection failed: {err} ***\r\n")
        await websocket.close()
        return
    await websocket.accept()
    srv = _srv_get(server_id) or {}
    await websocket.send_text(f"\r\n*** Connected to {srv.get('name', server_id)} ***\r\n")

    async def forward_out():
        try:
            while True:
                if channel.closed or channel.exit_status_ready():
                    break
                got = False
                if channel.recv_ready():
                    data = channel.recv(4096).decode(errors="replace")
                    if data:
                        await websocket.send_text(data)
                        got = True
                if channel.recv_stderr_ready():
                    data = channel.recv_stderr(4096).decode(errors="replace")
                    if data:
                        await websocket.send_text(data)
                        got = True
                if not got:
                    await asyncio.sleep(0.05)
        except Exception:
            pass

    async def forward_in():
        try:
            while True:
                data = await websocket.receive_text()
                if channel.closed:
                    break
                channel.send(data)
        except Exception:
            pass

    try:
        await asyncio.gather(forward_out(), forward_in())
    except Exception:
        pass
    finally:
        try:
            channel.close()
        except Exception:
            pass
        try:
            if client:
                client.close()
        except Exception:
            pass
        try:
            await websocket.close()
        except Exception:
            pass


# ==================== 算力管理 ====================

async def _accel_cards() -> list[dict]:
    """采集本机加速卡列表（NPU / GPU 统一结构）。

    返回字段与历史采集实现完全兼容，额外附中性展示名，
    上层「算力管理」页面无需区分硬件类型。
    """
    try:
        devices = await _npu.get_devices(-1)
    except Exception as e:
        print(f"[ops-platform] 设备采集失败: {str(e)[:200]}")
        return []
    cards = []
    for d in devices:
        cards.append({
            "npu_id": d.index,
            "name": d.display_name,
            "health": d.health,
            "power_w": d.power_w,
            "temp_c": d.temperature_c,
            "ai_core_pct": int(d.utilization),
            "mem_used_mb": d.memory_used_mb,
            "mem_total_mb": d.memory_total_mb,
            "hbm_used_mb": d.memory_used_mb,
            "hbm_total_mb": d.memory_total_mb,
        })
    return cards


async def _get_local_compute_info():
    """获取本地算力信息（NPU / GPU 统一，字段与历史保持兼容）。"""
    npus = await _accel_cards()
    b = _npu.backend
    binfo = b.info()

    toolkit_version = binfo.get("toolkit_version", "") or ""
    torch_ver = ""
    try:
        import torch
        torch_ver = torch.__version__
    except Exception:
        pass

    return {
        "npus": npus,
        "cann_version": toolkit_version,          # 兼容旧字段：底层工具链版本
        "toolkit_version": toolkit_version,
        "driver_version": binfo.get("driver_version", ""),
        "torch_npu_version": torch_ver if b.family == "npu" else "",
        "torch_version": torch_ver,
        "torch_device": accel_torch.device(0),
        "device_backend": b.key,
        "device_family": b.family,
        "device_family_label": b.family_label,
        "device_label": b.label,
        "mode": _npu.mode_label,
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
    }


@app.get("/api/compute/local")
async def compute_local():
    """获取本地加速卡算力信息和实时状态。"""
    return {"ok": True, "local": await _get_local_compute_info()}


@app.get("/api/compute/cards")
async def compute_cards():
    """本机加速卡状态与卡数限制（供算力管理页的卡片视图）。"""
    try:
        from compute_manage import get_card_status
        import asyncio as _asyncio
        return await _asyncio.to_thread(get_card_status)
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/compute/card-limit")
async def compute_card_limit(body: dict[str, Any] | None = None):
    """设置加速卡数量与时段限制。"""
    body = body or {}
    try:
        from compute_manage import set_card_limit
        import asyncio as _asyncio
        return await _asyncio.to_thread(
            set_card_limit,
            enabled=body.get("enabled"),
            max_cards=body.get("max_cards"),
            time_limits=body.get("time_limits"),
        )
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/compute/agent-nodes")
async def compute_agent_nodes():
    """反向连接 agent 节点列表（未启用 agent 时返回空列表）。"""
    try:
        for s in _srv_list():
            if s.get("auth_type") == "agent":
                return {"ok": True, "nodes": _srv_list()}
    except Exception:
        pass
    return {"ok": True, "nodes": []}


@app.post("/api/compute/agent-command/{node_name}")
async def compute_agent_command(node_name: str, body: dict[str, Any] | None = None):
    """向指定 agent 节点下发命令（未部署 agent 时给出中性提示）。"""
    body = body or {}
    command = (body.get("command") or "").strip()
    if not command:
        return {"ok": False, "error": "命令为空"}
    return {"ok": False,
            "error": "该节点未启用 agent 模式（需在节点上部署 compute_agent 并注册为 agent 类型）"}


@app.get("/api/compute/nodes")
async def compute_nodes():
    """获取所有算力节点（本地 + 远程服务器）。"""
    local = await _get_local_compute_info()
    local_hbm = sum(n.get("hbm_total_mb", 0) for n in local["npus"])
    local_hbm_used = sum(n.get("hbm_used_mb", 0) for n in local["npus"])
    nodes = [{
        "id": "local",
        "name": f"本地{local['device_family_label']}",
        "type": "local",
        "status": "online",
        "host": "127.0.0.1",
        "port": 0,
        "npu_count": len(local["npus"]),
        "npu_model": local["npus"][0]["name"] if local["npus"] else "unknown",
        "hbm_total_mb": local_hbm,
        "hbm_used_mb": local_hbm_used,
        "cann_version": local["cann_version"],
        "torch_npu_version": local["torch_npu_version"],
        "device_family": local["device_family"],
        "device_family_label": local["device_family_label"],
        "npus": local["npus"],
    }]
    try:
        for s in _srv_list():
            s_id = s.get("id", "")
            s_name = s.get("name", "")
            s_host = s.get("host", "")
            s_port = s.get("port", 22)
            s_status = s.get("status", "offline")
            s_role = s.get("role", "slave")
            nodes.append({
                "id": s_id, "name": s_name, "type": "remote",
                "status": s_status, "host": s_host, "port": s_port,
                "role": s_role,
                "npu_count": 0, "npu_model": "unknown",
                "hbm_total_mb": 0, "hbm_used_mb": 0,
            })
    except Exception:
        pass
    return {"ok": True, "nodes": nodes}


@app.post("/api/compute/nodes")
async def compute_add_node(body: dict[str, Any] | None = None):
    """添加算力节点（通过 SSH 连接远程设备服务器）。"""
    if not body: body = {}
    return _srv_add(
        name=body.get("name", ""), host=body.get("host", ""), port=body.get("port", 22),
        username=body.get("username", "root"), auth_type=body.get("auth_type", "password"),
        password=body.get("password", ""), key_content=body.get("key_content", ""),
        role=body.get("role", "slave"), tags=body.get("tags", ["device"]),
    )


@app.get("/api/compute/schedule")
async def compute_schedule_get():
    """获取调度策略。"""
    import json as _json
    cfg_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace", "compute_schedule.json")
    default = {"strategy": "load_balance", "enabled": True, "description": "负载均衡：自动分配任务到最空闲的算力节点"}
    try:
        with open(cfg_path, "r") as f:
            return {"ok": True, "schedule": _json.load(f)}
    except Exception:
        return {"ok": True, "schedule": default}


@app.put("/api/compute/schedule")
async def compute_schedule_update(body: dict[str, Any] | None = None):
    """更新调度策略。"""
    if not body: body = {}
    import json as _json
    cfg_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace", "compute_schedule.json")
    schedule = {
        "strategy": body.get("strategy", "load_balance"),
        "enabled": body.get("enabled", True),
        "description": body.get("description", ""),
    }
    with open(cfg_path, "w") as f:
        _json.dump(schedule, f, indent=2, ensure_ascii=False)
    return {"ok": True, "schedule": schedule}


@app.post("/api/compute/nodes/{node_id}/refresh")
async def compute_node_refresh(node_id: str):
    """刷新远程算力节点的加速卡信息。"""
    if node_id == "local":
        return {"ok": True, "info": await _get_local_compute_info()}
    try:
        from server_manager import remote_exec_script
        r = remote_exec_script(node_id, "yolo_runner.py", "npu_info", timeout=30)
        if r["ok"]:
            import json as _json
            out = r["stdout"]
            import re
            m = re.search(r"<<<RESULT>>>(.*)<<<END>>>", out, re.DOTALL)
            if m:
                return {"ok": True, "info": _json.loads(m.group(1))}
        return {"ok": False, "error": r.get("error", r.get("stderr", "")[:500])}
    except Exception as e:
        return {"ok": False, "error": str(e)}



# ========== 演示视频（防下载） ==========
@app.get("/api/demo/video")
async def demo_video():
    """演示视频流式返回。inline 策略 + 禁嗅探，前端另禁右键/下载按钮/画中画。"""
    _vpath = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace", "demo.mp4")
    if not os.path.exists(_vpath):
        raise HTTPException(status_code=404, detail="演示视频未部署")
    return FileResponse(_vpath, media_type="video/mp4", headers={
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
    })


_frontend_dist = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "dist"
)

if os.path.isdir(_frontend_dist):
    _assets = os.path.join(_frontend_dist, "assets")
    if os.path.isdir(_assets):
        app.mount("/assets", StaticFiles(directory=_assets), name="assets")


# ============================================================
# VLA 数据标注路由（新增，不动原有代码）
# ============================================================
import vla_data_parser as _vla_parser
import data_annotate_vla as _vla_db
from vla_data_splitter import split_data as _vla_split
import mimetypes as _mimetypes

@app.post("/api/vla/detect-format")
async def vla_detect_format(body: dict = Body(...)):
    return _vla_parser.detect_format(body.get("data_dir", ""))

@app.post("/api/vla/scan-sources")
async def vla_scan_sources(body: dict = Body(...)):
    return _vla_parser.scan_visual_sources(body.get("data_dir", ""), body.get("format", "auto"))

@app.post("/api/vla/process-timestamps")
async def vla_process_timestamps(body: dict = Body(...)):
    return _vla_parser.process_timestamps(body.get("data_dir", ""), body.get("sources", []), body.get("format", "agibot"))

@app.post("/api/vla/get-frame")
async def vla_get_frame(body: dict = Body(...)):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, _vla_parser.get_frame_image,
        body.get("source", {}), body.get("frame_idx", 0), body.get("data_dir", "")
    )

@app.post("/api/vla/get-frame-batch")
async def vla_get_frame_batch(body: dict = Body(...)):
    # 放到线程池执行，避免 h5/视频抽帧阻塞 async 事件循环
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, _vla_parser.get_frame_batch,
        body.get("sources", []), body.get("frame_idx", 0), body.get("data_dir", "")
    )

@app.post("/api/vla/video-burst")
async def vla_video_burst(body: dict = Body(...)):
    """对多个视频源连续抽 start 起 count 帧（播放时预抽窗口用）。

    解码放到线程池，避免长时间阻塞事件循环导致整个页面周期性卡顿。
    """
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, _vla_parser.get_video_burst_many,
        body.get("sources", []), body.get("start_frame", 0),
        body.get("count", 30), body.get("data_dir", ""), body.get("scale_width", 0)
    )

@app.post("/api/vla/h5-info")
async def vla_h5_info(body: dict = Body(...)):
    return _vla_parser.get_h5_info(body.get("data_dir", ""))

# 图片缩放内存缓存（path+max_width -> bytes），最多 512 张
_image_cache: dict[str, bytes] = {}
_IMAGE_CACHE_MAX = 512

def _resize_image_sync(path: str, max_width: int) -> bytes:
    """同步缩放图片，在线程池中执行"""
    from PIL import Image
    import io
    cache_key = f"{path}:{max_width}"
    cached = _image_cache.get(cache_key)
    if cached is not None:
        return cached
    img = Image.open(path)
    if img.mode not in ("RGB", "RGBA", "L"):
        img = img.convert("RGB")
    elif img.mode in ("RGBA", "L"):
        img = img.convert("RGB")
    if img.width > max_width:
        ratio = max_width / img.width
        img = img.resize((max_width, int(img.height * ratio)), Image.BILINEAR)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    data = buf.getvalue()
    # 简单 LRU：超容量时清一半
    if len(_image_cache) >= _IMAGE_CACHE_MAX:
        _image_cache.clear()
    _image_cache[cache_key] = data
    return data

@app.get("/api/vla/image")
async def vla_image(path: str, max_width: int = 0):
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="图片不存在")
    mime, _ = _mimetypes.guess_type(path)
    # 如果要求缩放，用 PIL 缩图后返回（大幅减少传输量）
    if max_width and max_width > 0:
        try:
            # 放到线程池执行，不阻塞 async 事件循环
            data = await asyncio.get_event_loop().run_in_executor(
                None, _resize_image_sync, path, max_width)
            return Response(content=data, media_type="image/jpeg",
                           headers={"Cache-Control": "public, max-age=3600"})
        except Exception:
            pass  # 缩图失败则返回原图
    return FileResponse(path, media_type=mime or "image/jpeg",
                       headers={"Cache-Control": "public, max-age=3600"})

@app.get("/api/vla/projects")
async def vla_projects():
    return _vla_db.list_projects()

@app.post("/api/vla/create")
async def vla_create(body: dict = Body(...)):
    return _vla_db.create_project(
        body.get("name",""), body.get("data_dir",""), body.get("data_format",""),
        body.get("total_frames",0), body.get("fps",30.0), body.get("duration",0.0),
        body.get("time_source","frame_index"), body.get("has_timestamp",False),
        body.get("visual_sources",[]), body.get("main_source","")
    )

@app.get("/api/vla/{project_id}")
async def vla_detail(project_id: str):
    return _vla_db.get_project(project_id)

@app.post("/api/vla/{project_id}/sync")
async def vla_sync(project_id: str):
    """从数据目录的 vla_annotation.json 自动同步标注到当前项目（幂等）。"""
    return _vla_db.sync_annotations_from_json(project_id)

@app.delete("/api/vla/{project_id}")
async def vla_delete(project_id: str):
    return _vla_db.delete_project(project_id)

@app.post("/api/vla/{project_id}/sub")
async def vla_add_sub(project_id: str, body: dict = Body(...)):
    return _vla_db.add_sub_episode(
        project_id, body.get("start_frame",0), body.get("end_frame",0),
        body.get("start_time"), body.get("end_time"),
        body.get("prompt_en",""), body.get("prompt_zh",""),
        body.get("involved_hand","both"), body.get("note",""),
        body.get("demo_id","")
    )

@app.put("/api/vla/sub/{sub_id}")
async def vla_update_sub(sub_id: str, body: dict = Body(...)):
    return _vla_db.update_sub_episode(sub_id, **body)

@app.delete("/api/vla/sub/{sub_id}")
async def vla_del_sub(sub_id: str):
    return _vla_db.delete_sub_episode(sub_id)

@app.post("/api/vla/{project_id}/progress")
async def vla_progress(project_id: str, body: dict = Body(...)):
    return _vla_db.save_progress(project_id, body.get("last_frame",0))

@app.post("/api/vla/{project_id}/export")
async def vla_export(project_id: str, body: dict = Body(default={})):
    """导出标注 JSON。body.preview=true 时不写盘，仅返回内容用于预览/下载。"""
    return _vla_db.export_project(project_id, write_file=not body.get("preview", False))

@app.post("/api/vla/split")
async def vla_split(body: dict = Body(...)):
    return _vla_split(body.get("json_path",""), body.get("output_dir",""))

# --- 目录浏览（本地选择）---
@app.post("/api/vla/browse-dirs")
async def vla_browse_dirs(body: dict = Body(...)):
    """浏览后端服务器上的目录树，供前端选择数据目录。"""
    base = body.get("path", "")
    if not base:
        base = os.path.expanduser("~")
    if not os.path.isdir(base):
        return {"ok": False, "error": f"目录不存在: {base}", "dirs": [], "current": base}
    dirs = []
    try:
        for name in sorted(os.listdir(base)):
            full = os.path.join(base, name)
            if os.path.isdir(full) and not name.startswith('.'):
                dirs.append({"name": name, "path": full})
    except PermissionError:
        return {"ok": False, "error": "无权限访问", "dirs": [], "current": base}
    parent = os.path.dirname(base)
    return {"ok": True, "current": base, "parent": parent, "dirs": dirs}

# --- 数据上传（Web端上传到 workspace/vla_datasets/）---
@app.post("/api/vla/upload-data")
async def vla_upload_data(file: UploadFile = File(...)):
    """上传数据集 zip 包，解压到 workspace/vla_datasets/{名称}/。"""
    import zipfile, shutil
    _ws = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workspace")
    upload_dir = os.path.join(_ws, "vla_datasets")
    os.makedirs(upload_dir, exist_ok=True)
    filename = file.filename or "upload.zip"
    save_path = os.path.join(upload_dir, filename)
    with open(save_path, "wb") as f:
        f.write(await file.read())
    if filename.endswith(('.zip', '.tar.gz', '.tgz')):
        dataset_name = filename.rsplit('.', 2)[0] if '.tar.gz' in filename else filename.rsplit('.', 1)[0]
        extract_dir = os.path.join(upload_dir, dataset_name)
        os.makedirs(extract_dir, exist_ok=True)
        try:
            if filename.endswith('.zip'):
                with zipfile.ZipFile(save_path, 'r') as zf:
                    zf.extractall(extract_dir)
            else:
                shutil.unpack_archive(save_path, extract_dir)
            os.remove(save_path)
            items = os.listdir(extract_dir)
            if len(items) == 1 and os.path.isdir(os.path.join(extract_dir, items[0])):
                extract_dir = os.path.join(extract_dir, items[0])
            return {"ok": True, "data_dir": extract_dir, "message": f"已解压到 {extract_dir}"}
        except Exception as e:
            return {"ok": False, "error": f"解压失败: {e}"}
    return {"ok": True, "data_dir": save_path, "message": f"已保存到 {save_path}"}

# ============================================================
# VLA 数据标注路由结束
# ============================================================

# ==================== 云存储（华为云 OBS，技术架构加分） ====================

def _cloud_call(fn):
    """统一包装云存储调用：将依赖/凭证/网络异常转为可读错误。"""
    try:
        return fn()
    except ImportError as e:
        return {"ok": False, "error": f"缺少 OBS SDK（esdk-obs-python）: {e}"}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}


@app.get("/api/cloud/obs/status")
async def cloud_obs_status() -> dict:
    """OBS 配置状态（是否已配置可用凭证）。"""
    from obs_storage import has_credentials
    configured = has_credentials()
    return {"ok": True, "configured": configured,
            "hint": "已检测到 OBS 凭证" if configured else
                    "未配置 OBS 凭证：设置 OBS_CREDENTIAL_FILE，或调用 /api/cloud/obs/credentials"}


@app.get("/api/cloud/obs/buckets")
async def cloud_obs_buckets(request: Request) -> dict:
    _require_admin(request)
    from obs_storage import list_buckets
    return _cloud_call(list_buckets)


@app.get("/api/cloud/obs/objects")
async def cloud_obs_objects(request: Request, bucket: str = "", prefix: str = "", max_keys: int = 100) -> dict:
    _require_admin(request)
    from obs_storage import list_objects
    return _cloud_call(lambda: list_objects(bucket, prefix, max_keys))


@app.post("/api/cloud/obs/upload")
async def cloud_obs_upload(request: Request, body: dict[str, Any] | None = None) -> dict:
    """将平台本机文件上传到 OBS（管理员）。"""
    _require_admin(request)
    body = body or {}
    from obs_storage import upload_file as _obs_upload
    return _cloud_call(lambda: _obs_upload(body.get("bucket", ""), body.get("object_key", ""), body.get("file_path", "")))


@app.post("/api/cloud/obs/download")
async def cloud_obs_download(request: Request, body: dict[str, Any] | None = None) -> dict:
    """从 OBS 下载对象到平台本机（管理员）。"""
    _require_admin(request)
    body = body or {}
    from obs_storage import download_file as _obs_download
    return _cloud_call(lambda: _obs_download(body.get("bucket", ""), body.get("object_key", ""), body.get("local_path", "")))


@app.post("/api/cloud/obs/delete")
async def cloud_obs_delete(request: Request, body: dict[str, Any] | None = None) -> dict:
    _require_admin(request)
    body = body or {}
    from obs_storage import delete_object as _obs_delete
    return _cloud_call(lambda: _obs_delete(body.get("bucket", ""), body.get("object_key", "")))


@app.post("/api/cloud/obs/credentials")
async def cloud_obs_credentials(request: Request, body: dict[str, Any] | None = None) -> dict:
    """保存 OBS AK/SK（管理员）；ModelArts 临时凭证会自动从 secret-volume 读取。"""
    admin = _require_admin(request)
    body = body or {}
    from obs_storage import save_credentials
    r = save_credentials(body.get("ak", ""), body.get("sk", ""),
                         body.get("token", ""), body.get("endpoint", ""))
    try:
        auth.audit_log(user_id=admin["user_id"], username=admin.get("username", ""),
                       action="obs_credentials_update", perm_key="system:settings",
                       detail={"endpoint": body.get("endpoint", "")})
    except Exception:
        pass
    return r


# ==================== 示教质检可视化 API（只读，供 QCVisualizer 大屏） ====================

_QC_DATA = os.environ.get("EMBODIED_QC_DATA", "/home/ma-user/work/embodied-qc/data")


def _qc_read(path_rel: str):
    path = os.path.join(_QC_DATA, path_rel)
    if not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _qc_norm_eid(eid: str) -> str:
    eid = (eid or "").strip()
    if eid.startswith("EP-20261201-"):
        return eid
    digits = eid.replace("EP-", "").strip()
    return f"EP-20261201-{int(digits):03d}" if digits.isdigit() else eid


@app.get("/api/qc/overview")
async def qc_overview():
    """本体图谱 + episode 摘要 + 提案状态（可视化大屏数据源）。"""
    onto = _qc_read("ontology.json")
    if onto is None:
        return JSONResponse({"error": "ontology not found"}, status_code=404)
    eps = []
    eps_dir = os.path.join(_QC_DATA, "episodes")
    if os.path.isdir(eps_dir):
        for fn in sorted(os.listdir(eps_dir)):
            if not fn.endswith(".json"):
                continue
            ep = _qc_read(f"episodes/{fn}")
            if not ep:
                continue
            tr = ep.get("task_result", {})
            eps.append({
                "episode_id": ep["episode_id"],
                "task_type": ep.get("task_type"),
                "operator": ep.get("operator"),
                "duration_s": ep.get("duration_s"),
                "avg_jerk": ep.get("motion", {}).get("avg_jerk"),
                "peak_velocity": ep.get("motion", {}).get("peak_velocity_deg_s"),
                "avg_quality": ep.get("vision", {}).get("avg_tracking_quality"),
                "min_quality": ep.get("vision", {}).get("min_tracking_quality"),
                "task_complete": bool(tr.get("grasp_success")) and bool(tr.get("place_success")),
            })
    return {
        "ontology": onto,
        "episodes": eps,
        "stats": {
            "episode_count": len(eps),
            "defect_types": len(onto.get("defect_types", [])),
            "pending_proposals": sum(1 for p in onto.get("proposals", []) if p.get("status") == "pending"),
            "version": onto.get("version"),
            "updated_at": onto.get("updated_at"),
        },
    }


@app.get("/api/qc/episode/{eid}")
async def qc_episode(eid: str):
    """单条 episode 的可视化数据：轨迹（代表关节降采样）+ 视觉质量流 + 分段与缺陷标注。"""
    ep = _qc_read(f"episodes/{_qc_norm_eid(eid)}.json")
    if ep is None:
        return JSONResponse({"error": "episode not found"}, status_code=404)
    hz = ep.get("sample_hz", 10)
    traj = ep.get("trajectory_deg", [])
    quality = ep.get("tracking_quality", [])
    refl = ep.get("reflect_flags", [])
    n = len(traj)
    # 降采样：每2帧取1点；选4个代表关节（0/3/7/13）避免14条曲线过密
    joints = [0, 3, 7, 13] if ep.get("num_joints", 14) >= 14 else list(range(ep.get("num_joints", 14)))
    step = max(1, n // 120)
    series = []
    for i in range(0, n, step):
        row = {"t": round(i / hz, 2)}
        for j in joints:
            row[f"j{j}"] = round(traj[i][j], 1)
        row["q"] = quality[i]
        series.append(row)
    return {
        "episode_id": ep["episode_id"],
        "task_type": ep.get("task_type"),
        "operator": ep.get("operator"),
        "duration_s": ep.get("duration_s"),
        "segments": ep.get("segments", []),
        "motion": ep.get("motion", {}),
        "vision": ep.get("vision", {}),
        "task_result": ep.get("task_result", {}),
        "series": series,
        "reflection_flags": refl,
    }


# ==================== 本体演进详情 API（只读案例回放，供 EvolutionDetail 页） ====================

from tools import qc_core  # noqa: E402


@app.get("/api/qc/evolution")
async def qc_evolution(proposal_id: str = "PROP-2026-001"):
    """一次规则演进的完整证据链：触发→提案→评审→决议→重判验收。

    数据来源（每个字段可追溯）：
    - proposal: ontology.json 当前态（pending=待审 / confirmed=已生效）
    - evolved:  ontology.evolved.json 演化后快照（含修订标识 revisions + 批准回执）
    - memos:    三角色评审意见（qc_core 从证据 episode 实测数据确定性回放）
    - evidence: 证据样本汇总（均值/反光段最低值/重叠任务段，从完整数据重算）
    - verdicts: 旧判定（质检台账 qc_records.xlsx）/ 新规则预期（V2 判定引擎重算）/
                实际重判（recheck_records.json，无记录=待复检）
    - control:  变更边界对照样本（未命中反光条件，新旧规则判定一致）
    """
    onto = _qc_read("ontology.json") or {}
    evolved_onto = _qc_read("ontology.evolved.json") or {}
    prop = next((p for p in onto.get("proposals", [])
                 if p.get("proposal_id") == proposal_id), None)
    evolved_prop = next((p for p in evolved_onto.get("proposals", [])
                         if p.get("proposal_id") == proposal_id), None)
    if prop is None and evolved_prop is None:
        return JSONResponse({"error": f"proposal not found: {proposal_id}"}, status_code=404)
    prop = prop or evolved_prop

    # 三角色评审 Memo 只读回放（基于证据 episode 实测，与 MCP 工具同一实现）
    evidences = qc_core.collect_evidence(prop)
    review = qc_core.build_review_memos(prop, evidences) if evidences else {}

    # 证据样本：旧判定（台账）+ 新规则预期（V2 引擎重算）+ 实际重判（复检记录）
    ledger = {r.get("Episode"): r for r in qc_core.load_qc_ledger()}
    rechecks = {r.get("episode_id"): r for r in qc_core.load_recheck_records()}
    evidence = []
    for ev in evidences:
        eid = ev["episode_id"]
        ep = qc_core.load_episode(eid)
        v1 = qc_core.compute_verdict(ep, evolved=False)
        v2 = qc_core.compute_verdict(ep, evolved=True)
        rec = rechecks.get(eid)
        led = ledger.get(eid, {})
        evidence.append({
            "episode_id": eid,
            "task_type": ep.get("task_type"),
            "avg_tracking_quality": ev["avg_tracking_quality"],
            "reflection_segments": [
                {"t_start": r["t_start"], "t_end": r["t_end"], "min_quality": r["min_quality"],
                 "overlapping_task_segments": r["overlapping_task_segments"],
                 "in_critical_segment": r["in_critical_segment"]}
                for r in ev["reflection_segments"]
            ],
            "task_complete": ev["task_complete"],
            "old_verdict": led.get("判定", "（台账无记录）"),
            "old_clause": led.get("依据条款", ""),
            "v2_expected": v2,           # 决议预期：V2 引擎从原始流重算
            "recheck": rec,              # 实际重判：None = 待复检
        })

    # 变更边界对照：第一条无反光且 V1/V2 判定一致的样本
    control = None
    eps_dir = os.path.join(_QC_DATA, "episodes")
    for fn in sorted(os.listdir(eps_dir)) if os.path.isdir(eps_dir) else []:
        if not fn.endswith(".json") or fn.startswith("EP-20261201-01"):
            continue  # 跳过证据样本自身
        ep = _qc_read(f"episodes/{fn}")
        if not ep:
            continue
        v = qc_core.recompute_vision(ep)
        if v["reflection_segments"]:
            continue
        v1 = qc_core.compute_verdict(ep, evolved=False)
        v2 = qc_core.compute_verdict(ep, evolved=True)
        if v1["verdict"] == v2["verdict"]:
            control = {
                "episode_id": ep["episode_id"], "task_type": ep.get("task_type"),
                "v1_verdict": v1["verdict"], "v2_verdict": v2["verdict"],
                "note": "未命中反光条件，新旧规则判定一致（变更边界）",
            }
            break

    return {
        "proposal_id": proposal_id,
        "proposal": prop,                                  # 当前态（待审/已生效）
        "evolved": {                                       # 演化后快照（回放叙事主体）
            "proposal": evolved_prop,
            "revisions": evolved_onto.get("revisions", []),
            "defect_types": evolved_onto.get("defect_types", []),
            "version": evolved_onto.get("version"),
        },
        "memos": review.get("memos", []),
        "evidence_facts": review.get("evidence_facts", {}),
        "protocol": review.get("protocol", ""),
        "evidence": evidence,
        "control": control,
        "clauses": {
            "v1": {"id": "3.3", "text": "全程手部跟踪质量均值 ≥ 0.80，且单次连续遮挡时长 ≤ 2.0 秒",
                   "coverage": "只看均值与连续遮挡，反光段骤降但均值达标时漏检"},
            "v2": {"id": "3.5", "text": "反光标记段内手部跟踪质量 < 0.50 视为「反光跟踪丢失」，单独计",
                   "coverage": "与4.3关键段保护联动：关键段反光整条重采，非关键段局部补采"},
        },
        "acceptance": {
            "assertions": [
                "条款3.5生效后，证据episode重判结果应发生变化（合格→需补采/不合格）",
                "反光段落在关键段的证据episode应判【不合格】（依据规范4.3整条重采）",
                "反光段仅在非关键段的证据episode应判【需补采】（局部补采）",
            ],
            "verification": "重判上述episode并比对判定结果与断言预期",
        },
    }


@app.get("/demo.html")
async def qc_demo_page(request: Request):
    """兼容入口：/demo.html 统一重定向到进化质检台（保留 step 参数）。

    历史链接（如 /demo.html?proposal=PROP-2026-001&step=1）不再渲染旧版演示页，
    与 /qc-evolution 使用同一套功能页面，避免两套 UI 分叉。
    """
    step = request.query_params.get("step")
    target = "/qc-evolution" + (f"?step={step}" if step else "")
    return RedirectResponse(url=target, status_code=302)


@app.get("/demo-offline.html")
async def qc_demo_offline_page():
    """离线快照版演示页：数据内嵌、零依赖，可下载后双击打开（任何环境可用）。"""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "demo-offline.html")
    if os.path.isfile(path):
        return FileResponse(path, headers={"Cache-Control": "no-cache",
                                           "Content-Disposition": 'inline; filename="qc-demo-offline.html"'})
    return JSONResponse({"error": "demo-offline.html not found"}, status_code=404)


@app.post("/api/qc/chat")
async def qc_chat(payload: dict = Body(...)):
    """原生对话接口：直接调用 Nexent Agent，无需进入 Nexent 控制台。

    前端进化质检台的内嵌对话使用此接口；后端负责登录 Nexent 网关并转发 SSE，
    解析 final_answer 后返回完整答复。Agent 仍在 Nexent 上运行，工具仍走 MCP。
    """
    import time as _time
    import httpx

    query = str(payload.get("query", "")).strip()
    if not query:
        raise HTTPException(status_code=400, detail="query 不能为空")
    agent_id = int(payload.get("agent_id", 3))
    model_id = int(payload.get("model_id", 4))
    gateway = os.environ.get("NEXENT_GATEWAY_URL", "http://localhost:5013").rstrip("/")
    email = os.environ.get("NEXENT_CHAT_EMAIL", "admin@opshub.cn")
    password = os.environ.get("NEXENT_CHAT_PASSWORD", "123456")
    started = _time.time()

    try:
        with httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0)) as c:
            lr = c.post(f"{gateway}/api/user/signin", json={"email": email, "password": password})
            lr.raise_for_status()
            ld = lr.json()
            token = ((ld.get("data") or {}).get("session") or {}).get("access_token") or ld.get("access_token")
            if not token:
                raise RuntimeError("Nexent 登录失败：未获取到 access_token")

        answer = None
        conversation = None
        steps = 0
        headers = {"Authorization": f"Bearer {token}", "Accept": "text/event-stream",
                   "Content-Type": "application/json"}
        with httpx.Client(timeout=httpx.Timeout(900.0, connect=30.0)) as c:
            with c.stream("POST", f"{gateway}/api/agent/run", headers=headers,
                          json={"agent_id": agent_id, "query": query, "model_id": model_id}) as r:
                if r.status_code >= 400:
                    raise RuntimeError(f"Nexent Agent 调用失败 HTTP {r.status_code}")
                for line in r.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw:
                        continue
                    try:
                        ev = json.loads(raw)
                    except Exception:
                        continue
                    etype = ev.get("type")
                    if etype == "conversation_created":
                        conversation = ev.get("content")
                    elif etype == "step_count":
                        steps += 1
                    elif etype == "final_answer":
                        answer = ev.get("accepted_answer") or ev.get("content") or answer
        if not answer:
            raise RuntimeError("Nexent Agent 未返回最终答复（请查看 agent 日志）")
        return {"ok": True, "answer": answer, "conversation": conversation,
                "steps": steps, "elapsed_ms": int((_time.time() - started) * 1000),
                "agent_id": agent_id, "model_id": model_id}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Nexent 智能体调用失败: {exc}")


@app.get("/api/qc/runtime")
async def qc_runtime():
    """进化质检台运行状态：Nexent 智能体底座 + ops-platform 数据源。

    Nexent 服务连通性用本地端口探测（不依赖外部网络），
    返回的 agent 元信息与 Nexent 平台内实际配置一致（agent_id=3 示教数据质检决策助手）。
    """
    import socket

    def probe(port: int) -> bool:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.8):
                return True
        except Exception:
            return False

    nexent_services = {
        "config(5010)": probe(5010),
        "mcp(5011)": probe(5011),
        "data_process(5012)": probe(5012),
        "gateway(5013)": probe(5013),
        "runtime(5014)": probe(5014),
        "frontend(3000)": probe(3000),
    }
    return {
        "nexent": {
            "product": "华为 ModelEngine Nexent",
            "agent_id": 3,
            "agent_name": "示教数据质检决策助手",
            "model": "DeepSeek-V4.1-Flash",
            "embedding": "BGE-M3",
            "tool_count": 9,
            "skill": "teach_data_qc_assistant",
            "gateway": "http://localhost:5013",
            "chat_url": "/zh/newchat?agent_id=3",
            "services": nexent_services,
            "online": nexent_services["gateway(5013)"] and nexent_services["runtime(5014)"],
        },
        "ops": {
            "role": "工具服务与可视化宿主",
            "qc_api": "/api/qc/evolution",
            "data_root": _QC_DATA,
            "episodes": 30,
        },
    }


@app.get("/{full_path:path}")
async def spa_fallback(full_path: str, request: Request):
    if full_path.startswith("api/") or full_path.startswith("ws/"):
        return JSONResponse({"error": "not found"}, status_code=404)
    # 安全修复：解析真实路径并强制限定在前端产物目录内，防止路径遍历
    # （此前 /../../backend/auth.py、/../../../../etc/passwd 等可未认证读取任意文件）
    real_dist = os.path.realpath(_frontend_dist)
    candidate = os.path.realpath(os.path.join(_frontend_dist, full_path))
    if full_path and candidate.startswith(real_dist + os.sep) and os.path.isfile(candidate):
        return FileResponse(candidate, headers={"Cache-Control": "no-cache"})
    return FileResponse(os.path.join(_frontend_dist, "index.html"), headers={"Cache-Control": "no-cache"})


if __name__ == "__main__":
    import uvicorn
    from backend.config import API_PORT
    uvicorn.run("backend.api:app", host="0.0.0.0", port=API_PORT, reload=False)