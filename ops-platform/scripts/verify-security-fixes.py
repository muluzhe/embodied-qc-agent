"""安全修复验证脚本：验证 auth / 中间件 / 凭据加密 / 路径遍历修复。"""
import sys
import os
import ast
import types
import asyncio
import json
import time
import base64
import hashlib
import hmac as hmac_mod
import tempfile
import shutil
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND.parent)

# ── Stub 重依赖模块（torch/ultralytics/accel 等），仅验证安全逻辑 ──
def _stub(name, **attrs):
    mod = types.ModuleType(name)
    for k, v in attrs.items():
        setattr(mod, k, v)
    sys.modules[name] = mod
    return mod

def _stub_module(name):
    mod = types.ModuleType(name)
    mod.__getattr__ = lambda n: _Dummy()
    sys.modules[name] = mod
    return mod

class _Dummy:
    def __call__(self, *a, **k):
        return _Dummy()
    def __getattr__(self, n):
        return _Dummy()
    def __or__(self, other):
        return {}
    def __iter__(self):
        return iter([])
    def __bool__(self):
        return False

from fastapi import APIRouter

accel = _stub("accel")
accel.get_client = lambda: _Dummy()
accel.registry = _Dummy()
accel.torch_compat = _Dummy()
_stub("accel.client", public_device=_Dummy(), public_process=_Dummy())
_stub("devkit"); _stub("devkit.parser", DevKitClient=_Dummy)
_stub("mcp_gateway", call_mcp_tool=_Dummy(), MCPGateway=_Dummy)
_stub("task_monitor", start_task=_Dummy(), end_task=_Dummy(),
      get_active_tasks=lambda: [], get_recent_tasks=lambda: [], get_task_snapshots=lambda: [])
_stub("collector", start_collector=_Dummy(), stop_collector=_Dummy())
_stub("resources_api", router=APIRouter())
_stub("annotate_pk", router=APIRouter())
emb = _stub("embodied_convert"); _stub("embodied_convert.api_routes", router=APIRouter())

PASS, FAIL = [], []
def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(f"  [{'PASS' if cond else 'FAIL'}] {name}" + (f"  {detail}" if detail and not cond else ""))

print("== 1. auth.py 密码哈希与 JWT ==")
# 隔离：使用临时 auth 库，避免 DELETE/INSERT 测试账号污染真实 data/auth.db 的演示账号
_auth_tmp = tempfile.mkdtemp(prefix="ops-auth-")
os.environ["PLATFORM_AUTH_DB"] = str(Path(_auth_tmp) / "auth.db")
import auth
auth.init_auth_db()

h = auth._hash_password("s3cret-PwD")
check("新哈希为 4 段随机盐格式", h.count("$") == 3)
check("新哈希可验证", auth._verify_password("s3cret-PwD", h))
check("错误口令拒绝", not auth._verify_password("wrong", h))
h2 = auth._hash_password("s3cret-PwD")
check("每次盐不同", h != h2)

legacy = "pbkdf2$100000$" + base64.b64encode(
    hashlib.pbkdf2_hmac("sha256", b"123456789", b"ops-platform-salt-v1", 100000)).decode()
check("旧格式（全局盐）兼容验证", auth._verify_password("123456789", legacy))
check("旧格式错误口令拒绝", not auth._verify_password("x", legacy))

tok = auth.generate_token({"id": 1, "username": "u1", "role": "admin", "level": 1})
payload = auth.verify_token(tok)
check("JWT 签发/验证", payload and payload["username"] == "u1")
check("JWT 篡改拒绝", auth.verify_token(tok[:-4] + "AAAA") is None)
expired_tok = auth._b64(json.dumps({"user_id": 1, "username": "u", "role": "user", "level": 3,
                                    "exp": int(time.time()) - 10}).encode())
hh = auth._b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
sig = auth._b64(hmac_mod.new(auth._JWT_SECRET.encode(), f"{hh}.{expired_tok}".encode(), hashlib.sha256).digest())
check("JWT 过期拒绝", auth.verify_token(f"{hh}.{expired_tok}.{sig}") is None)
check("JWT 密钥非硬编码", auth._JWT_SECRET != "ops-platform-secret-2026")
check("密钥文件权限 0600", oct(os.stat(Path(auth._DB_PATH).parent / ".jwt_secret").st_mode)[-3:] == "600")

print("== 2. auth.py 登录锁定 ==")
auth._login_fails.clear()
for i in range(5):
    r = auth.authenticate("lockuser", "bad")
    check(f"第{i+1}次失败返回 None", r is None)
r = auth.authenticate("lockuser", "bad")
check("第6次触发锁定(locked)", isinstance(r, dict) and r.get("locked") is True)

print("== 3. server_manager.py 凭据加密 ==")
import server_manager as sm
s = sm._seal_secret("MySSHPassword!")
check("密文带 enc1$ 前缀", s.startswith("enc1$"))
check("密文不含明文", "MySSHPassword!" not in s)
check("解密还原", sm._unseal_secret(s) == "MySSHPassword!")
check("存量明文兼容", sm._unseal_secret("plainlegacy") == "plainlegacy")
check("空串处理", sm._seal_secret("") == "" and sm._unseal_secret("") == "")
s2 = sm._seal_secret("MySSHPassword!")
check("nonce 随机（密文不同）", s != s2)
check("主密钥文件权限 0600", oct(os.stat(sm._MASTER_KEY_PATH).st_mode)[-3:] == "600")

print("== 4. jobs.py 路径遍历修复 ==")
import jobs
tmp = tempfile.mkdtemp()
try:
    victim = Path(tmp) / "jobabc_secret"
    victim.mkdir()
    (victim / "flag.txt").write_text("pwned")
    job_dir = Path(tmp) / "jobabc"
    job_dir.mkdir()
    jobs._init_db()
    jid = "J-TEST-" + str(int(time.time()))
    db = jobs._get_db()
    db.execute("INSERT INTO yolo_jobs (job_id, save_dir) VALUES (?,?)", (jid, str(job_dir)))
    db.commit(); db.close()
    r1 = jobs.get_artifact(jid, "../jobabc_secret/flag.txt")
    check("兄弟目录前缀绕过已拦截", not r1.get("ok"), str(r1))
    (job_dir / "ok.txt").write_text("hello")
    r2 = jobs.get_artifact(jid, "ok.txt")
    check("正常产物可读取", r2.get("ok") and r2.get("content") == "hello")
    r3 = jobs.get_artifact(jid, "../../../etc/passwd")
    check("经典 ../ 遍历已拦截", not r3.get("ok"))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("== 5. api.py 全局认证中间件（真实 ASGI 调用）==")
import api
from httpx import AsyncClient, ASGITransport

async def run_tests():
    transport = ASGITransport(app=api.app)
    async with AsyncClient(transport=transport, base_url="http://t") as c:
        r = await c.get("/api/health")
        check("白名单 /api/health 免认证", r.status_code != 401, f"got {r.status_code}")
        r = await c.get("/api/npu/status")
        check("无 token 访问业务接口 → 401", r.status_code == 401, f"got {r.status_code}")
        r = await c.get("/api/servers/SRV1/exec")
        check("无 token 访问敏感接口 → 401", r.status_code == 401, f"got {r.status_code}")
        r = await c.post("/api/servers/SRV1/exec", json={"command": "id"})
        check("无 token POST /exec → 401", r.status_code == 401, f"got {r.status_code}")

        r = await c.post("/api/auth/login", json={"username": "admin", "password": "bad"})
        check("错误口令登录 → 401", r.status_code == 401, f"got {r.status_code}")

        # 用已知口令建管理员测试登录
        os.environ["PLATFORM_INITIAL_ADMIN_PASSWORD"] = ""
        db = auth._get_db()
        db.execute("DELETE FROM users")
        db.execute("INSERT INTO users (username, password_hash, role, level, status) VALUES (?,?,?,?,?)",
                   ("admin", auth._hash_password("Adm-Pass-9"), "admin", 1, "active"))
        db.execute("INSERT INTO users (username, password_hash, role, level, status) VALUES (?,?,?,?,?)",
                   ("u1", auth._hash_password("Usr-Pass-9"), "user", 1, "active"))
        db.commit(); db.close()

        r = await c.post("/api/auth/login", json={"username": "admin", "password": "Adm-Pass-9"})
        check("正确口令登录 → 200 + token", r.status_code == 200 and r.json().get("token"), f"got {r.status_code}")
        admin_tok = r.json().get("token", "")
        r = await c.post("/api/auth/login", json={"username": "u1", "password": "Usr-Pass-9"})
        user_tok = r.json().get("token", "")
        check("普通用户登录 → 200", r.status_code == 200 and user_tok)

        r = await c.get("/api/npu/status", headers={"Authorization": f"Bearer {admin_tok}"})
        check("admin token 访问业务接口放行(非401/403)", r.status_code not in (401, 403), f"got {r.status_code}")
        r = await c.get("/api/npu/status", headers={"Authorization": f"Bearer {user_tok}"})
        check("user token 访问业务接口放行", r.status_code not in (401, 403), f"got {r.status_code}")
        r = await c.post("/api/servers/SRV1/exec", json={"command": "id"},
                         headers={"Authorization": f"Bearer {user_tok}"})
        check("user 访问 /servers/exec → 403", r.status_code == 403, f"got {r.status_code}")
        r = await c.get("/api/transfer/browse", headers={"Authorization": f"Bearer {user_tok}"})
        check("user 访问 /transfer → 403", r.status_code == 403, f"got {r.status_code}")
        r = await c.get("/api/audit/logs", headers={"Authorization": f"Bearer {user_tok}"})
        check("user 访问 /audit → 403", r.status_code == 403, f"got {r.status_code}")
        r = await c.post("/api/servers/SRV1/exec", json={"command": "id"},
                         headers={"Authorization": f"Bearer {admin_tok}"})
        check("admin 访问 /servers/exec 放行(非401/403)", r.status_code not in (401, 403), f"got {r.status_code}")
        r = await c.get("/api/auth/users", headers={"Authorization": f"Bearer {admin_tok}"})
        check("admin 访问用户列表 → 200", r.status_code == 200, f"got {r.status_code}")

        # API Key 集成模式
        api._API_KEY = "integ-key-xyz"
        r = await c.get("/api/npu/status", headers={"Authorization": "Bearer integ-key-xyz"})
        check("API Key 集成模式放行", r.status_code not in (401, 403), f"got {r.status_code}")
        r = await c.get("/api/npu/status", headers={"Authorization": "Bearer wrong-key"})
        check("错误 API Key → 401", r.status_code == 401, f"got {r.status_code}")
        api._API_KEY = ""

        # 伪造 token（旧硬编码密钥签名）
        old_secret = "ops-platform-secret-2026"
        def _b64(d): return base64.urlsafe_b64encode(d).rstrip(b"=").decode()
        hh = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
        pp = _b64(json.dumps({"user_id": 1, "username": "admin", "role": "admin", "level": 1,
                              "exp": int(time.time()) + 9999}).encode())
        sig = _b64(hmac_mod.new(old_secret.encode(), f"{hh}.{pp}".encode(), hashlib.sha256).digest())
        r = await c.get("/api/npu/status", headers={"Authorization": f"Bearer {hh}.{pp}.{sig}"})
        check("旧硬编码密钥伪造 token 被拒绝", r.status_code == 401, f"got {r.status_code}")

        # _safe_path 前缀绕过
        root = os.path.realpath(api._TRANSFER_ROOT)
        sibling = root + "-evil/x"
        p = api._safe_path(f"~evil/x") if False else api._safe_path(sibling)
        check("_safe_path 兄弟目录绕过已拦截", p == root, f"got {p}")

        # SPA fallback 路径遍历（未认证任意文件读取）
        for probe, name in [
            ("/%2e%2e/%2e%2e/backend/auth.py", "SPA fallback 编码遍历已拦截"),
            ("/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/etc/passwd", "SPA fallback 深度遍历已拦截"),
        ]:
            r = await c.get(probe)
            body = r.text.lower()
            leaked = ("权限与安全引擎" in r.text) or ("root:x:0:0" in r.text) or (r.text.startswith('"""')) \
                or ("[core]" in r.text)
            check(name, r.status_code == 200 and "<!doctype html>" in body and not leaked,
                  f"got {r.status_code}, leaked={leaked}")
        r = await c.get("/")
        check("SPA 首页仍正常返回", r.status_code == 200 and "<!doctype html>" in r.text.lower())

asyncio.run(run_tests())

# 清理临时 auth 库
shutil.rmtree(_auth_tmp, ignore_errors=True)

print()
print(f"===== 结果: {len(PASS)} 通过, {len(FAIL)} 失败 =====")
if FAIL:
    print("失败项:", FAIL)
    sys.exit(1)