"""权限与安全引擎 —— RBAC + 等级 + 配额 + 审批 + 审计，五位一体。"""
from __future__ import annotations

import os
import json
import time
import hmac
import base64
import hashlib
import secrets
import sqlite3
from pathlib import Path
from functools import wraps

# 支持 PLATFORM_AUTH_DB 覆盖数据库路径（供测试/回归使用独立库，避免污染演示数据）
_DB_PATH = os.environ.get("PLATFORM_AUTH_DB") or str(
    Path(__file__).resolve().parent.parent / "data" / "auth.db")
_JWT_TTL = 15 * 60

# 登录失败锁定：连续失败 N 次后锁定一段时间，防暴力破解
_LOGIN_MAX_FAILS = 5
_LOGIN_LOCK_SECONDS = 900
_login_fails: dict[str, list[float]] = {}


def _load_jwt_secret() -> str:
    """JWT 签名密钥：环境变量优先；否则使用 data/.jwt_secret（首次自动生成）。

    修复：不再使用硬编码默认密钥（可被伪造任意 token）。
    """
    env = os.environ.get("AUTH_JWT_SECRET", "")
    if env:
        return env
    secret_path = Path(_DB_PATH).parent / ".jwt_secret"
    try:
        if secret_path.exists():
            val = secret_path.read_text().strip()
            if val:
                return val
        val = secrets.token_hex(32)
        secret_path.parent.mkdir(parents=True, exist_ok=True)
        secret_path.write_text(val)
        try:
            os.chmod(secret_path, 0o600)
        except OSError:
            pass
        return val
    except Exception:
        # 只读文件系统等异常场景：退化为进程内随机密钥（token 不跨重启有效）
        return secrets.token_hex(32)


_JWT_SECRET = _load_jwt_secret()

_PERMISSIONS = [
    ("monitor:view", "监控大盘", False),
    ("monitor:config", "监控配置", False),
    ("vision:infer", "视觉推理", False),
    ("vision:benchmark", "性能基准", False),
    ("vision:val", "模型验证", False),
    ("vision:sim_verify", "仿真验证", False),
    ("train:submit", "提交训练", True),
    ("train:cancel", "取消训练", True),
    ("train:delete", "删除训练", True),
    ("job:view", "查看作业", False),
    ("job:view_all", "查看全部作业", False),
    ("model:upload", "上传模型", False),
    ("model:download", "下载模型", False),
    ("model:delete", "删除模型", True),
    ("compress:run", "模型压缩", False),
    ("deploy:convert", "模型转换", True),
    ("deploy:service", "部署服务", True),
    ("deploy:stop", "停止服务", True),
    ("op:compile", "算子编译", False),
    ("op:profile", "算子剖析", False),
    ("op:run", "算子运行", False),
    ("op:analyze", "算子分析", False),
    ("op:cann_compile", "CANN编译", False),
    ("cann:pr_create", "创建PR", False),
    ("cann:pr_merge", "合并PR", True),
    ("cann:issue", "创建Issue", False),
    ("data:upload", "上传数据集", False),
    ("data:annotate", "数据标注", False),
    ("data:delete", "删除数据集", True),
    ("data:market", "市场发布", True),
    ("convert:run", "数据转换", False),
    ("hall:submit", "提交任务", False),
    ("system:settings", "系统设置", True),
    ("user:manage", "用户管理", True),
    ("user:reset_pwd", "重置密码", True),
    ("audit:view", "审计日志", True),
    ("approval:handle", "审批处理", True),
]

_PERM_MATRIX = {
    "monitor:view":      {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"a"}},
    "monitor:config":    {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"d",2:"d",3:"d"}},
    "vision:infer":      {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"a"}},
    "vision:benchmark":  {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "vision:val":        {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "vision:sim_verify": {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"d",3:"d"}},
    "train:submit":      {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"a",2:"a",3:"d"}},
    "train:cancel":      {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"a",2:"a",3:"d"}},
    "train:delete":      {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"d",2:"d",3:"d"}},
    "job:view":          {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"a"}},
    "job:view_all":      {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"d",2:"d",3:"d"}},
    "model:upload":      {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "model:download":    {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"a"}},
    "model:delete":      {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"d",2:"d",3:"d"}},
    "compress:run":      {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"a",2:"a",3:"d"}},
    "deploy:convert":    {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"a",2:"p",3:"d"}},
    "deploy:service":    {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"a",2:"p",3:"d"}},
    "deploy:stop":       {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"a",2:"p",3:"d"}},
    "op:compile":        {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"p",3:"d"}},
    "op:profile":        {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"d",3:"d"}},
    "op:run":            {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"d",3:"d"}},
    "op:analyze":        {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"a",2:"d",3:"d"}},
    "op:cann_compile":   {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"d",3:"d"}},
    "cann:pr_create":    {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"p",3:"d"}},
    "cann:pr_merge":     {"admin": {1:"a",2:"d",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
    "cann:issue":        {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"p",3:"d"}},
    "data:upload":       {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "data:annotate":     {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "data:delete":       {"admin": {1:"a",2:"a",3:"p"}, "user": {1:"d",2:"d",3:"d"}},
    "data:market":       {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"p",2:"d",3:"d"}},
    "convert:run":       {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"d"}},
    "hall:submit":       {"admin": {1:"a",2:"a",3:"a"}, "user": {1:"a",2:"a",3:"a"}},
    "system:settings":   {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
    "user:manage":       {"admin": {1:"a",2:"d",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
    "user:reset_pwd":    {"admin": {1:"a",2:"d",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
    "audit:view":        {"admin": {1:"a",2:"d",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
    "approval:handle":   {"admin": {1:"a",2:"a",3:"d"}, "user": {1:"d",2:"d",3:"d"}},
}

_QUOTA_MATRIX = {
    "concurrent_train":  {"admin": {1:0,2:10,3:5},   "user": {1:5,  2:2, 3:0}},
    "concurrent_infer":  {"admin": {1:0,2:20,3:10},  "user": {1:8,  2:3, 3:1}},
    "concurrent_op":     {"admin": {1:0,2:10,3:5},   "user": {1:5,  2:2, 3:0}},
    "max_epochs":        {"admin": {1:0,2:200,3:100}, "user": {1:100,2:50,3:0}},
    "max_batch":         {"admin": {1:0,2:128,3:64},  "user": {1:64, 2:32,3:0}},
    "max_models":        {"admin": {1:0,2:100,3:50},  "user": {1:30, 2:10,3:0}},
    "max_datasets":      {"admin": {1:0,2:50, 3:20},  "user": {1:20, 2:5, 3:0}},
    "storage_gb":        {"admin": {1:0,2:500,3:100}, "user": {1:200,2:50,3:10}},
    "api_rate":          {"admin": {1:0,2:2000,3:1000},"user": {1:600,2:200,3:60}},
    "history_keep":      {"admin": {1:0,2:100,3:50},  "user": {1:50, 2:20,3:10}},
}

_APPROVAL_FLOWS = {
    "train:submit":      {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
    "deploy:convert":    {"approver_role": "admin", "approver_level": 3, "expires_hours": 24},
    "deploy:service":    {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
    "deploy:stop":       {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
    "data:market":       {"approver_role": "admin", "approver_level": 2, "expires_hours": 48},
    "model:delete":      {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
    "train:delete":      {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
    "data:delete":       {"approver_role": "admin", "approver_level": 2, "expires_hours": 24},
}


def _get_db():
    conn = sqlite3.connect(_DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_auth_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','user')),
        level INTEGER NOT NULL DEFAULT 3 CHECK(level IN (1,2,3)),
        status TEXT DEFAULT 'active' CHECK(status IN ('active','disabled','locked')),
        created_at REAL DEFAULT (strftime('%s','now')),
        updated_at REAL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS role_permissions (
        role TEXT NOT NULL, level INTEGER NOT NULL, perm_key TEXT NOT NULL,
        effect TEXT DEFAULT 'allow' CHECK(effect IN ('allow','deny','approval')),
        UNIQUE(role, level, perm_key)
    );
    CREATE TABLE IF NOT EXISTS role_quotas (
        role TEXT NOT NULL, level INTEGER NOT NULL, quota_key TEXT NOT NULL,
        quota_value INTEGER NOT NULL, UNIQUE(role, level, quota_key)
    );
    CREATE TABLE IF NOT EXISTS user_quota_usage (
        user_id INTEGER NOT NULL, quota_key TEXT NOT NULL, used_value INTEGER DEFAULT 0,
        UNIQUE(user_id, quota_key)
    );
    CREATE TABLE IF NOT EXISTS approval_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flow_key TEXT NOT NULL, requester_id INTEGER NOT NULL,
        perm_key TEXT NOT NULL, resource_id TEXT, detail TEXT,
        status TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','expired')),
        approver_id INTEGER, approved_at REAL, expires_at REAL,
        created_at REAL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER, username TEXT, action TEXT NOT NULL, perm_key TEXT,
        target_type TEXT, target_id TEXT, ip_address TEXT,
        result TEXT NOT NULL CHECK(result IN ('success','denied','failed','approved','rejected')),
        detail TEXT, created_at REAL DEFAULT (strftime('%s','now'))
    );
    """)
    _seed_matrix(db)
    _seed_default_users(db)
    db.commit()
    db.close()


def _seed_matrix(db):
    for perm_key, matrix in _PERM_MATRIX.items():
        for role, levels in matrix.items():
            for level, code in levels.items():
                effect = {"a": "allow", "d": "deny", "p": "approval"}[code]
                db.execute(
                    "INSERT OR IGNORE INTO role_permissions (role, level, perm_key, effect) VALUES (?,?,?,?)",
                    (role, level, perm_key, effect),
                )
    for quota_key, matrix in _QUOTA_MATRIX.items():
        for role, levels in matrix.items():
            for level, value in levels.items():
                db.execute(
                    "INSERT OR IGNORE INTO role_quotas (role, level, quota_key, quota_value) VALUES (?,?,?,?)",
                    (role, level, quota_key, value),
                )


def _seed_default_users(db):
    """初始化首个管理员账号。

    修复：不再使用硬编码弱口令（123456789）。
    未设置 PLATFORM_INITIAL_ADMIN_PASSWORD 时自动生成随机口令并一次性打印。
    """
    row = db.execute("SELECT COUNT(*) as c FROM users").fetchone()
    if row["c"] == 0:
        initial_password = os.environ.get("PLATFORM_INITIAL_ADMIN_PASSWORD", "")
        if not initial_password:
            initial_password = secrets.token_urlsafe(12)
            print("=" * 64)
            print("[auth] 已生成随机初始管理员口令（仅本次首次初始化显示，请立即保存并登录后修改）：")
            print(f"[auth]   username: admin")
            print(f"[auth]   password: {initial_password}")
            print("=" * 64)
        db.execute(
            "INSERT INTO users (username, password_hash, role, level, status) VALUES (?,?,?,?,?)",
            ("admin", _hash_password(initial_password), "admin", 1, "active"),
        )


def _legacy_salt() -> bytes:
    """旧版全局静态盐（仅用于兼容校验历史哈希，不再用于新哈希）。"""
    return os.environ.get("PLATFORM_PASSWORD_SALT", "ops-platform-salt-v1").encode()


def _hash_password(password: str) -> str:
    """口令哈希：每次生成独立随机盐，格式 pbkdf2$<iter>$<salt_b64>$<hash_b64>。

    修复：旧实现使用全局静态盐，且所有用户共享，易受彩虹表攻击。
    """
    salt = secrets.token_bytes(16)
    iterations = 100000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    return f"pbkdf2${iterations}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def _verify_password(password: str, stored: str) -> bool:
    """校验口令，兼容旧格式（pbkdf2$<iter>$<hash_b64>，全局盐）。

    修复：旧实现验证时硬编码盐值，与哈希时的环境变量盐不一致，
    导致设置 PLATFORM_PASSWORD_SALT 后所有口令失效。
    """
    try:
        parts = stored.split("$")
        if len(parts) == 4:
            iterations = int(parts[1])
            salt = base64.b64decode(parts[2])
            expected = base64.b64decode(parts[3])
        elif len(parts) == 3:
            iterations = int(parts[1])
            salt = _legacy_salt()
            expected = base64.b64decode(parts[2])
        else:
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _is_legacy_hash(stored: str) -> bool:
    return len(stored.split("$")) == 3


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (4 - len(s) % 4))


def generate_token(user: dict) -> str:
    payload = {
        "user_id": user["id"],
        "username": user["username"],
        "role": user["role"],
        "level": user["level"],
        "exp": int(time.time()) + _JWT_TTL,
    }
    header = {"alg": "HS256", "typ": "JWT"}
    h = _b64(json.dumps(header, separators=(",", ":")).encode())
    p = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = hmac.new(_JWT_SECRET.encode(), f"{h}.{p}".encode(), hashlib.sha256).digest()
    return f"{h}.{p}.{_b64(sig)}"


def verify_token(token: str) -> dict | None:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        h, p, s = parts
        expected_sig = hmac.new(_JWT_SECRET.encode(), f"{h}.{p}".encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64d(s), expected_sig):
            return None
        payload = json.loads(_b64d(p))
        if payload.get("exp", 0) < time.time():
            return None
        return payload
    except Exception:
        return None


def _prune_fails(username: str, now: float) -> list[float]:
    fails = _login_fails.get(username, [])
    fails = [t for t in fails if now - t < _LOGIN_LOCK_SECONDS]
    if fails:
        _login_fails[username] = fails
    else:
        _login_fails.pop(username, None)
    return fails


def _check_login_lock(username: str) -> int:
    """返回剩余锁定秒数，0 表示未锁定。"""
    now = time.time()
    fails = _prune_fails(username, now)
    if len(fails) >= _LOGIN_MAX_FAILS:
        return int(_LOGIN_LOCK_SECONDS - (now - fails[0]))
    return 0


def _record_login_fail(username: str):
    now = time.time()
    fails = _prune_fails(username, now)
    fails.append(now)
    _login_fails[username] = fails


def authenticate(username: str, password: str) -> dict | None:
    init_auth_db()
    lock_left = _check_login_lock(username)
    if lock_left > 0:
        return {"locked": True, "retry_after": lock_left}
    db = _get_db()
    row = db.execute("SELECT * FROM users WHERE username=? AND status='active'", (username,)).fetchone()
    if row and _verify_password(password, row["password_hash"]):
        db.close()
        _login_fails.pop(username, None)
        user = dict(row)
        # 旧格式哈希验证成功后自动升级为随机盐新格式
        if _is_legacy_hash(row["password_hash"]):
            try:
                db2 = _get_db()
                db2.execute("UPDATE users SET password_hash=?, updated_at=? WHERE id=?",
                            (_hash_password(password), time.time(), row["id"]))
                db2.commit()
                db2.close()
            except Exception:
                pass
        return user
    db.close()
    _record_login_fail(username)
    return None


def check_permission(role: str, level: int, perm_key: str) -> str:
    matrix = _PERM_MATRIX.get(perm_key)
    if not matrix:
        return "deny"
    code = matrix.get(role, {}).get(level, "d")
    return {"a": "allow", "d": "deny", "p": "approval"}[code]


def get_quota_limit(role: str, level: int, quota_key: str) -> int:
    return _QUOTA_MATRIX.get(quota_key, {}).get(role, {}).get(level, 0)


def get_quota_usage(user_id: int, quota_key: str) -> int:
    db = _get_db()
    row = db.execute("SELECT used_value FROM user_quota_usage WHERE user_id=? AND quota_key=?",
                     (user_id, quota_key)).fetchone()
    db.close()
    return row["used_value"] if row else 0


def check_quota(user_id: int, role: str, level: int, quota_key: str, amount: int = 1) -> bool:
    limit = get_quota_limit(role, level, quota_key)
    if limit == 0:
        return True
    used = get_quota_usage(user_id, quota_key)
    return used + amount <= limit


def consume_quota(user_id: int, quota_key: str, amount: int = 1):
    db = _get_db()
    db.execute("INSERT OR IGNORE INTO user_quota_usage (user_id, quota_key, used_value) VALUES (?,?,0)",
               (user_id, quota_key))
    db.execute("UPDATE user_quota_usage SET used_value=used_value+? WHERE user_id=? AND quota_key=?",
               (amount, user_id, quota_key))
    db.commit()
    db.close()


def release_quota(user_id: int, quota_key: str, amount: int = 1):
    db = _get_db()
    db.execute("UPDATE user_quota_usage SET used_value=MAX(0,used_value-?) WHERE user_id=? AND quota_key=?",
               (amount, user_id, quota_key))
    db.commit()
    db.close()


def audit_log(user_id: int | None, username: str | None, action: str,
              perm_key: str = "", result: str = "success", **kwargs):
    db = _get_db()
    db.execute(
        "INSERT INTO audit_logs (user_id, username, action, perm_key, target_type, target_id, ip_address, result, detail) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        (user_id, username, action, perm_key,
         kwargs.get("target_type", ""), kwargs.get("target_id", ""),
         kwargs.get("ip", ""), result, json.dumps(kwargs.get("detail", {}), ensure_ascii=False)),
    )
    db.commit()
    db.close()


def create_user(username: str, password: str, role: str, level: int) -> dict:
    init_auth_db()
    db = _get_db()
    existing = db.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()
    if existing:
        db.close()
        return {"ok": False, "error": "用户名已存在"}
    db.execute(
        "INSERT INTO users (username, password_hash, role, level, status) VALUES (?,?,?,?,?)",
        (username, _hash_password(password), role, level, "active"),
    )
    db.commit()
    db.close()
    return {"ok": True, "message": f"用户 {username} 创建成功"}


def update_user(user_id: int, role: str = None, level: int = None, status: str = None) -> dict:
    db = _get_db()
    fields = []
    values = []
    if role:
        fields.append("role=?")
        values.append(role)
    if level:
        fields.append("level=?")
        values.append(level)
    if status:
        fields.append("status=?")
        values.append(status)
    if not fields:
        db.close()
        return {"ok": False, "error": "无更新字段"}
    fields.append("updated_at=?")
    values.append(time.time())
    values.append(user_id)
    db.execute(f"UPDATE users SET {','.join(fields)} WHERE id=?", values)
    db.commit()
    db.close()
    return {"ok": True, "message": "用户更新成功"}


def reset_password(user_id: int, new_password: str) -> dict:
    db = _get_db()
    db.execute("UPDATE users SET password_hash=?, updated_at=? WHERE id=?",
               (_hash_password(new_password), time.time(), user_id))
    db.commit()
    db.close()
    return {"ok": True, "message": "密码重置成功"}


def list_users() -> list[dict]:
    db = _get_db()
    rows = db.execute("SELECT id, username, role, level, status, created_at FROM users ORDER BY id").fetchall()
    db.close()
    return [dict(r) for r in rows]


def get_user(user_id: int) -> dict | None:
    db = _get_db()
    row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    db.close()
    return dict(row) if row else None


def list_permissions() -> list[dict]:
    return [{"perm_key": k, "module": m, "is_sensitive": s} for k, m, s in _PERMISSIONS]


def get_permission_matrix() -> dict:
    result = {}
    for perm_key, matrix in _PERM_MATRIX.items():
        result[perm_key] = {}
        for role, levels in matrix.items():
            result[perm_key][role] = {}
            for level, code in levels.items():
                result[perm_key][role][level] = {"a": "allow", "d": "deny", "p": "approval"}[code]
    return result


def get_quota_matrix() -> dict:
    result = {}
    for quota_key, matrix in _QUOTA_MATRIX.items():
        result[quota_key] = {}
        for role, levels in matrix.items():
            result[quota_key][role] = dict(levels)
    return result


def get_user_quota_info(user_id: int, role: str, level: int) -> dict:
    result = {}
    for qk in _QUOTA_MATRIX:
        limit = get_quota_limit(role, level, qk)
        used = get_quota_usage(user_id, qk)
        result[qk] = {"limit": limit, "used": used}
    return result


def create_approval(flow_key: str, requester_id: int, perm_key: str,
                    resource_id: str = "", detail: dict = None) -> dict:
    flow = _APPROVAL_FLOWS.get(flow_key)
    if not flow:
        return {"ok": False, "error": f"未定义审批流: {flow_key}"}
    db = _get_db()
    expires_at = time.time() + flow["expires_hours"] * 3600
    cur = db.execute(
        "INSERT INTO approval_requests (flow_key, requester_id, perm_key, resource_id, detail, expires_at) "
        "VALUES (?,?,?,?,?,?)",
        (flow_key, requester_id, perm_key, resource_id,
         json.dumps(detail or {}, ensure_ascii=False), expires_at),
    )
    approval_id = cur.lastrowid
    db.commit()
    db.close()
    return {"ok": True, "approval_id": approval_id, "status": "pending",
            "expires_at": expires_at, "message": "审批申请已提交，等待审批"}


def handle_approval(approval_id: int, approver_id: int, decision: str, comment: str = "") -> dict:
    if decision not in ("approved", "rejected"):
        return {"ok": False, "error": "decision 必须为 approved/rejected"}
    db = _get_db()
    row = db.execute("SELECT * FROM approval_requests WHERE id=? AND status='pending'", (approval_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "审批申请不存在或已处理"}
    if row["requester_id"] == approver_id:
        db.close()
        return {"ok": False, "error": "不能审批自己发起的申请"}
    if row["expires_at"] and row["expires_at"] < time.time():
        db.execute("UPDATE approval_requests SET status='expired' WHERE id=?", (approval_id,))
        db.commit()
        db.close()
        return {"ok": False, "error": "审批已过期"}
    db.execute(
        "UPDATE approval_requests SET status=?, approver_id=?, approved_at=? WHERE id=?",
        (decision, approver_id, time.time(), approval_id),
    )
    db.commit()
    db.close()
    return {"ok": True, "status": decision, "message": f"审批{decision}"}


def list_pending_approvals() -> list[dict]:
    db = _get_db()
    rows = db.execute(
        "SELECT a.*, u.username as requester_name FROM approval_requests a "
        "JOIN users u ON a.requester_id=u.id WHERE a.status='pending' ORDER BY a.created_at DESC"
    ).fetchall()
    db.close()
    return [dict(r) for r in rows]


def list_audit_logs(limit: int = 100, user_id: int = None) -> list[dict]:
    db = _get_db()
    if user_id:
        rows = db.execute("SELECT * FROM audit_logs WHERE user_id=? ORDER BY id DESC LIMIT ?",
                          (user_id, limit)).fetchall()
    else:
        rows = db.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    db.close()
    return [dict(r) for r in rows]


def require_perm(perm_key: str):
    """FastAPI 路由装饰器：校验权限 + 配额 + 审计。"""
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            from fastapi import Request, HTTPException
            request = None
            for a in args:
                if isinstance(a, Request):
                    request = a
                    break
            if request is None:
                for v in kwargs.values():
                    if isinstance(v, Request):
                        request = v
                        break
            payload = getattr(request, "state", None)
            user_payload = getattr(payload, "user", None) if payload else None
            if not user_payload:
                raise HTTPException(status_code=401, detail="未认证")
            role = user_payload.get("role", "user")
            level = user_payload.get("level", 3)
            user_id = user_payload.get("user_id", 0)
            username = user_payload.get("username", "")
            effect = check_permission(role, level, perm_key)
            if effect == "deny":
                audit_log(user_id, username, f"access_denied:{perm_key}", perm_key, result="denied")
                raise HTTPException(status_code=403, detail=f"权限不足: {perm_key}")
            if effect == "approval":
                approval = create_approval(perm_key, user_id, perm_key)
                audit_log(user_id, username, f"approval_requested:{perm_key}", perm_key, result="approved",
                          detail={"approval_id": approval.get("approval_id")})
                raise HTTPException(status_code=403, detail=f"该操作需要审批，已提交审批申请 #{approval.get('approval_id')}")
            return await func(*args, **kwargs)
        return wrapper
    return decorator