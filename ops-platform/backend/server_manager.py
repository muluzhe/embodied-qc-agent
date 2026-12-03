"""多服务器管理 —— SSH连接、远程命令、文件传输、平台部署同步。"""
import os
import json
import time
import uuid
import sqlite3
import subprocess
import threading
import shutil
import base64
import hashlib
import hmac
import secrets
from pathlib import Path

from config.path_config import DEPLOY_ROOT

import paramiko
import urllib.request
import urllib.error

_DB_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / "servers.db")
_WORKSPACE = str(Path(__file__).resolve().parent.parent)
_KEY_DIR = str(Path(__file__).resolve().parent.parent / "workspace" / "ssh_keys")
_MASTER_KEY_PATH = str(Path(__file__).resolve().parent.parent / "workspace" / ".sm_secret")

os.makedirs(_KEY_DIR, exist_ok=True)


# ── 凭据加密存储（安全修复）──────────────────────────────────
# 修复：原先 SSH 密码 / agent token 以明文存入 SQLite，数据库文件一旦泄露，
# 所有受管服务器凭据直接暴露。现使用本地主密钥（workspace/.sm_secret，0600）
# 对凭据做 CTR 模式流加密（密钥流 = HMAC-SHA256(master, nonce||counter)）。
# 存量明文数据读取时按明文兼容，更新后自动升级为密文。

def _load_master_key() -> bytes:
    env = os.environ.get("PLATFORM_SECRET_KEY", "")
    if env:
        return hashlib.sha256(env.encode()).digest()
    try:
        if os.path.exists(_MASTER_KEY_PATH):
            with open(_MASTER_KEY_PATH, "rb") as f:
                val = f.read().strip()
            if val:
                return val
        val = secrets.token_bytes(32)
        with open(_MASTER_KEY_PATH, "wb") as f:
            f.write(val)
        try:
            os.chmod(_MASTER_KEY_PATH, 0o600)
        except OSError:
            pass
        return val
    except Exception:
        return hashlib.sha256(secrets.token_bytes(32)).digest()


_MASTER_KEY = _load_master_key()
_ENC_PREFIX = "enc1$"


def _seal_secret(plain: str) -> str:
    """加密凭据：enc1$<nonce_b64>$<ct_b64>。空串原样返回。"""
    if not plain:
        return plain
    if plain.startswith(_ENC_PREFIX):
        return plain
    nonce = secrets.token_bytes(16)
    data = plain.encode("utf-8")
    keystream = b""
    counter = 0
    while len(keystream) < len(data):
        keystream += hmac.new(_MASTER_KEY, nonce + counter.to_bytes(8, "big"), hashlib.sha256).digest()
        counter += 1
    ct = bytes(a ^ b for a, b in zip(data, keystream))
    return f"{_ENC_PREFIX}{base64.b64encode(nonce).decode()}${base64.b64encode(ct).decode()}"


def _unseal_secret(stored: str) -> str:
    """解密凭据；非 enc1$ 前缀的存量明文原样返回（兼容）。"""
    if not stored or not stored.startswith(_ENC_PREFIX):
        return stored
    try:
        nonce_b64, ct_b64 = stored[len(_ENC_PREFIX):].split("$", 1)
        nonce = base64.b64decode(nonce_b64)
        ct = base64.b64decode(ct_b64)
        keystream = b""
        counter = 0
        while len(keystream) < len(ct):
            keystream += hmac.new(_MASTER_KEY, nonce + counter.to_bytes(8, "big"), hashlib.sha256).digest()
            counter += 1
        return bytes(a ^ b for a, b in zip(ct, keystream)).decode("utf-8")
    except Exception:
        return ""



def _get_db():
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    db = _get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS servers (
            id TEXT PRIMARY KEY,
            name TEXT,
            host TEXT,
            port INTEGER DEFAULT 22,
            username TEXT,
            auth_type TEXT DEFAULT 'password',
            password TEXT DEFAULT '',
            key_path TEXT DEFAULT '',
            role TEXT DEFAULT 'slave',
            status TEXT DEFAULT 'offline',
            tags TEXT DEFAULT '[]',
            meta TEXT DEFAULT '{}',
            created_at REAL,
            updated_at REAL
        )
    """)
    db.execute("""
        CREATE TABLE IF NOT EXISTS server_tasks (
            id TEXT PRIMARY KEY,
            server_id TEXT,
            command TEXT,
            status TEXT DEFAULT 'pending',
            output TEXT DEFAULT '',
            exit_code INTEGER,
            created_at REAL,
            finished_at REAL
        )
    """)
    db.commit()
    db.close()


init_db()


def _now():
    return time.time()


def _gen_id(prefix):
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def _save_key_file(server_id, key_content: str) -> str:
    path = os.path.join(_KEY_DIR, f"{server_id}.pem")
    with open(path, "w") as f:
        f.write(key_content)
    os.chmod(path, 0o600)
    return path



def _create_ssh_client(server_row) -> paramiko.SSHClient:
    client = paramiko.SSHClient()
    # 修复：AutoAddPolicy 不校验主机密钥，存在 SSH 中间人风险。
    # 默认保持 AutoAdd（兼容首次连接），设置 PLATFORM_SSH_STRICT_HOST_KEY=1
    # 启用严格校验（known_hosts），生产环境建议开启。
    if os.environ.get("PLATFORM_SSH_STRICT_HOST_KEY", "") == "1":
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
        client.load_system_host_keys()
        known_hosts = os.path.expanduser("~/.ssh/known_hosts")
        if os.path.exists(known_hosts):
            client.load_host_keys(known_hosts)
    else:
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    kwargs = {
        "hostname": server_row["host"],
        "port": server_row["port"],
        "username": server_row["username"],
        "timeout": 10,
    }
    if server_row["auth_type"] == "key":
        if not server_row["key_path"] or not os.path.exists(server_row["key_path"]):
            raise Exception("密钥文件不存在")
        kwargs["key_filename"] = server_row["key_path"]
    else:
        kwargs["password"] = _unseal_secret(server_row["password"])
    client.connect(**kwargs)
    return client



def _is_agent_server(server_row):
    """Check if server uses Agent (HTTP) connection."""
    return server_row.get("auth_type") == "agent"


def _agent_request(server, endpoint, method="GET", data=None, timeout=15):
    """Make HTTP request to Agent server.
    password field stores the agent token.
    port field stores the agent HTTP port.
    """
    import json as _json
    base_url = f"http://{server['host']}:{server['port']}"
    url = base_url + endpoint
    headers = {"Content-Type": "application/json"}
    token = _unseal_secret(server.get("password", ""))
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = None
    if data is not None:
        body = _json.dumps(data).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return _json.loads(resp.read().decode("utf-8"))


def _update_status(server_id, status):
    db = _get_db()
    db.execute("UPDATE servers SET status=?, updated_at=? WHERE id=?", (status, _now(), server_id))
    db.commit()
    db.close()


# ── 批量运维 ───────────────────────────────────────────────
def _batch_summary(results: list) -> dict:
    return {
        "ok": all(x.get("ok") for x in results) if results else False,
        "total": len(results),
        "succeeded": sum(1 for x in results if x.get("ok")),
        "results": results,
    }


def _batch_targets(server_ids):
    """把 server_id 列表解析为 (server, None) 或 (None, 错误结果)。"""
    for sid in server_ids or []:
        srv = get_server(sid)
        if not srv:
            yield None, {"server_id": sid, "name": sid, "ok": False, "error": "server not found"}
        else:
            yield srv, None


def batch_exec(server_ids, command, timeout=30):
    """在多台服务器批量执行同一命令。"""
    results = []
    for srv, err in _batch_targets(server_ids):
        if err:
            results.append(err)
            continue
        r = exec_command(srv["id"], command, timeout)
        results.append({
            "server_id": srv["id"], "name": srv.get("name", srv["id"]),
            "host": srv.get("host", ""), "ok": bool(r.get("ok")),
            "exit_code": r.get("exit_code"),
            "output": (r.get("output") or "")[:2000],
            "error": r.get("error"),
        })
    return _batch_summary(results)


def batch_upload(server_ids, local_path, remote_path):
    """把平台本机同一文件分发到多台服务器。"""
    results = []
    for srv, err in _batch_targets(server_ids):
        if err:
            results.append(err)
            continue
        r = upload_file(srv["id"], local_path, remote_path)
        results.append({
            "server_id": srv["id"], "name": srv.get("name", srv["id"]),
            "host": srv.get("host", ""), "ok": bool(r.get("ok")),
            "remote_path": remote_path, "error": r.get("error"),
        })
    return _batch_summary(results)


def batch_deploy(server_ids, sync_backend=True, sync_frontend=True, restart=True):
    """批量部署同步平台到多台服务器。"""
    results = []
    for srv, err in _batch_targets(server_ids):
        if err:
            results.append(err)
            continue
        r = deploy_platform(srv["id"], sync_backend=sync_backend,
                            sync_frontend=sync_frontend, restart=restart)
        results.append({
            "server_id": srv["id"], "name": srv.get("name", srv["id"]),
            "host": srv.get("host", ""), "ok": bool(r.get("ok")),
            "error": r.get("error"), "results": (r.get("results") or [])[-5:],
        })
    return _batch_summary(results)


def list_servers():
    db = _get_db()
    rows = db.execute("SELECT * FROM servers ORDER BY created_at DESC").fetchall()
    db.close()
    result = []
    for r in rows:
        d = dict(r)
        d.pop("password", None)
        result.append(d)
    return result


def get_server(server_id):
    db = _get_db()
    row = db.execute("SELECT * FROM servers WHERE id=?", (server_id,)).fetchone()
    db.close()
    return dict(row) if row else None


def add_server(name, host, port, username, auth_type, password="", key_content="", role="slave", tags=None):
    server_id = _gen_id("SRV")
    key_path = ""
    if auth_type == "key" and key_content:
        key_path = _save_key_file(server_id, key_content)
    db = _get_db()
    db.execute(
        "INSERT INTO servers (id,name,host,port,username,auth_type,password,key_path,role,status,tags,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (server_id, name, host, port, username, auth_type, _seal_secret(password), key_path, role, "offline", json.dumps(tags or []), _now(), _now()),
    )
    db.commit()
    db.close()
    return {"ok": True, "id": server_id}


def update_server(server_id, name=None, host=None, port=None, username=None, auth_type=None, password=None, key_content=None, role=None, tags=None):
    db = _get_db()
    row = db.execute("SELECT * FROM servers WHERE id=?", (server_id,)).fetchone()
    if not row:
        db.close()
        return {"ok": False, "error": "server not found"}
    updates = []
    params = []
    for k, v in [("name", name), ("host", host), ("port", port), ("username", username), ("auth_type", auth_type), ("role", role)]:
        if v is not None:
            updates.append(f"{k}=?")
            params.append(v)
    if password is not None:
        updates.append("password=?")
        params.append(_seal_secret(password))
    if key_content is not None and auth_type == "key":
        key_path = _save_key_file(server_id, key_content)
        updates.append("key_path=?")
        params.append(key_path)
    if tags is not None:
        updates.append("tags=?")
        params.append(json.dumps(tags))
    updates.append("updated_at=?")
    params.append(_now())
    params.append(server_id)
    db.execute(f"UPDATE servers SET {','.join(updates)} WHERE id=?", params)
    db.commit()
    db.close()
    return {"ok": True}


def delete_server(server_id):
    db = _get_db()
    row = db.execute("SELECT * FROM servers WHERE id=?", (server_id,)).fetchone()
    if row and row["key_path"] and os.path.exists(row["key_path"]):
        os.remove(row["key_path"])
    db.execute("DELETE FROM servers WHERE id=?", (server_id,))
    db.execute("DELETE FROM server_tasks WHERE server_id=?", (server_id,))
    db.commit()
    db.close()
    return {"ok": True}


def test_connection(server_id):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    if _is_agent_server(server):
        try:
            result = _agent_request(server, "/health", timeout=10)
            _update_status(server_id, "online")
            return {"ok": True, "output": "Agent连接成功: " + str(result)}
        except Exception as e:
            _update_status(server_id, "offline")
            return {"ok": False, "error": f"Agent连接失败: {e}"}
    try:
        client = _create_ssh_client(server)
        stdin, stdout, stderr = client.exec_command("echo OK && uname -a && python3 --version 2>&1")
        output = stdout.read().decode() + stderr.read().decode()
        client.close()
        _update_status(server_id, "online")
        return {"ok": True, "output": output.strip()}
    except Exception as e:
        _update_status(server_id, "offline")
        return {"ok": False, "error": str(e)}


def exec_command(server_id, command, timeout=30):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    if _is_agent_server(server):
        try:
            result = _agent_request(server, "/exec", method="POST", data={"command": command, "timeout": timeout}, timeout=timeout + 5)
            return {"ok": result.get("ok", False), "task_id": _gen_id("TASK"), "output": result.get("output", ""), "exit_code": result.get("exit_code", -1)}
        except Exception as e:
            return {"ok": False, "error": f"Agent执行失败: {e}"}
    task_id = _gen_id("TASK")
    db = _get_db()
    db.execute(
        "INSERT INTO server_tasks (id,server_id,command,status,created_at) VALUES (?,?,?,?,?)",
        (task_id, server_id, command, "running", _now()),
    )
    db.commit()
    db.close()
    try:
        client = _create_ssh_client(server)
        stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
        exit_code = stdout.channel.recv_exit_status()
        output = stdout.read().decode(errors="replace") + stderr.read().decode(errors="replace")
        client.close()
        db = _get_db()
        db.execute("UPDATE server_tasks SET status=?,output=?,exit_code=?,finished_at=? WHERE id=?",
                   ("completed" if exit_code == 0 else "failed", output[:50000], exit_code, _now(), task_id))
        db.commit()
        db.close()
        return {"ok": exit_code == 0, "task_id": task_id, "output": output, "exit_code": exit_code}
    except Exception as e:
        db = _get_db()
        db.execute("UPDATE server_tasks SET status=?,output=?,finished_at=? WHERE id=?",
                   ("failed", str(e), _now(), task_id))
        db.commit()
        db.close()
        return {"ok": False, "task_id": task_id, "error": str(e)}


def _list_files_via_exec(client: paramiko.SSHClient, path: str) -> list:
    """ModelArts 等网关常禁用 SFTP，用远端 python3 列目录作为回退。"""
    remote_py = (
        "import os,json,stat\n"
        f"path={json.dumps(path)}\n"
        "if not os.path.isdir(path):\n"
        "  raise SystemExit('NOT_A_DIR:'+path)\n"
        "entries=[]\n"
        "for name in os.listdir(path):\n"
        "  p=os.path.join(path,name)\n"
        "  try:\n"
        "    st=os.lstat(p)\n"
        "    entries.append({"
        "'name':name,'size':int(st.st_size),"
        "'is_dir':bool(stat.S_ISDIR(st.st_mode)),"
        "'modified':float(st.st_mtime),"
        "'permissions':oct(st.st_mode & 0o777)"
        "})\n"
        "  except Exception:\n"
        "    pass\n"
        "entries.sort(key=lambda x:(not x['is_dir'], x['name']))\n"
        "print(json.dumps(entries,ensure_ascii=False))\n"
    )
    b64 = base64.b64encode(remote_py.encode("utf-8")).decode("ascii")
    cmd = f"python3 -c \"import base64;exec(base64.b64decode('{b64}').decode())\""
    stdin, stdout, stderr = client.exec_command(cmd, timeout=30)
    out = stdout.read().decode(errors="replace").strip()
    err = stderr.read().decode(errors="replace").strip()
    code = stdout.channel.recv_exit_status()
    if code != 0:
        raise Exception(err or out or f"list files exit {code}")
    line = out.splitlines()[-1] if out else "[]"
    return json.loads(line)


def list_files(server_id, path=""):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    if _is_agent_server(server):
        try:
            result = _agent_request(server, "/files", method="POST", data={"path": path}, timeout=15)
            return result
        except Exception as e:
            return {"ok": False, "error": f"Agent文件列表失败: {e}"}
    client = None
    try:
        client = _create_ssh_client(server)
        entries = None
        sftp_err = None
        try:
            sftp = client.open_sftp()
            try:
                entries = []
                for entry in sftp.listdir_attr(path):
                    entries.append({
                        "name": entry.filename,
                        "size": entry.st_size,
                        "is_dir": bool(entry.st_mode & 0o040000),
                        "modified": entry.st_mtime,
                        "permissions": oct(entry.st_mode & 0o777),
                    })
            finally:
                sftp.close()
        except Exception as e:
            sftp_err = str(e)
            entries = _list_files_via_exec(client, path)
        entries.sort(key=lambda x: (not x["is_dir"], x["name"]))
        return {
            "ok": True,
            "path": path,
            "files": entries,
            "via": "sftp" if sftp_err is None else "ssh-exec",
        }
    except Exception as e:
        return {"ok": False, "error": str(e), "path": path, "files": []}
    finally:
        if client:
            try:
                client.close()
            except Exception:
                pass


def upload_file(server_id, local_path, remote_path):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    try:
        client = _create_ssh_client(server)
        try:
            sftp = client.open_sftp()
            sftp.put(local_path, remote_path)
            sftp.close()
        except Exception:
            # SFTP 不可用时用 base64 管道写入
            with open(local_path, "rb") as f:
                raw = f.read()
            b64 = base64.b64encode(raw).decode("ascii")
            # 分块可能过大；小文件可用。大文件仍建议走 scp 本机命令。
            remote_py = (
                "import base64,sys\n"
                f"p={json.dumps(remote_path)}\n"
                f"open(p,'wb').write(base64.b64decode(sys.stdin.read()))\n"
            )
            pb64 = base64.b64encode(remote_py.encode()).decode("ascii")
            cmd = f"python3 -c \"import base64;exec(base64.b64decode('{pb64}').decode())\""
            stdin, stdout, stderr = client.exec_command(cmd, timeout=120)
            stdin.write(b64)
            stdin.channel.shutdown_write()
            err = stderr.read().decode(errors="replace")
            code = stdout.channel.recv_exit_status()
            if code != 0:
                raise Exception(err or f"upload exit {code}")
        client.close()
        return {"ok": True, "remote_path": remote_path}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def download_file(server_id, remote_path, local_path):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    try:
        client = _create_ssh_client(server)
        try:
            sftp = client.open_sftp()
            sftp.get(remote_path, local_path)
            sftp.close()
        except Exception:
            remote_py = (
                "import base64,sys\n"
                f"p={json.dumps(remote_path)}\n"
                "sys.stdout.write(base64.b64encode(open(p,'rb').read()).decode())\n"
            )
            pb64 = base64.b64encode(remote_py.encode()).decode("ascii")
            cmd = f"python3 -c \"import base64;exec(base64.b64decode('{pb64}').decode())\""
            stdin, stdout, stderr = client.exec_command(cmd, timeout=120)
            out = stdout.read().decode(errors="replace").strip()
            err = stderr.read().decode(errors="replace")
            code = stdout.channel.recv_exit_status()
            if code != 0:
                raise Exception(err or f"download exit {code}")
            os.makedirs(os.path.dirname(local_path) or ".", exist_ok=True)
            with open(local_path, "wb") as f:
                f.write(base64.b64decode(out))
        client.close()
        return {"ok": True, "local_path": local_path}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def delete_remote_file(server_id, remote_path):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    try:
        client = _create_ssh_client(server)
        try:
            sftp = client.open_sftp()
            try:
                sftp.remove(remote_path)
            except Exception:
                for f in sftp.listdir(remote_path):
                    sftp.remove(f"{remote_path}/{f}")
                sftp.rmdir(remote_path)
            sftp.close()
        except Exception:
            stdin, stdout, stderr = client.exec_command(f"rm -rf -- {json.dumps(remote_path)}", timeout=30)
            err = stderr.read().decode(errors="replace")
            code = stdout.channel.recv_exit_status()
            if code != 0:
                raise Exception(err or f"rm exit {code}")
        client.close()
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def deploy_platform(server_id, sync_backend=True, sync_frontend=True, restart=True):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    results = []
    try:
        client = _create_ssh_client(server)

        def run_remote(cmd):
            stdin, stdout, stderr = client.exec_command(cmd, timeout=120)
            out = stdout.read().decode(errors="replace") + stderr.read().decode(errors="replace")
            code = stdout.channel.recv_exit_status()
            return code, out

        code, out = run_remote(f"mkdir -p {DEPLOY_ROOT}/backend {DEPLOY_ROOT}/frontend/src")
        results.append(f"mkdir: code={code}")

        sftp = client.open_sftp()

        if sync_backend:
            backend_dir = os.path.join(_WORKSPACE, "backend")
            for fname in os.listdir(backend_dir):
                local_f = os.path.join(backend_dir, fname)
                if os.path.isfile(local_f) and fname.endswith(".py"):
                    try:
                        sftp.put(local_f, f"{DEPLOY_ROOT}/backend/{fname}")
                    except Exception as e:
                        results.append(f"upload {fname}: {e}")
            for subdir in ["config", "tools", "db"]:
                local_dir = os.path.join(backend_dir, subdir)
                if os.path.isdir(local_dir):
                    try:
                        run_remote(f"mkdir -p {DEPLOY_ROOT}/backend/{subdir}")
                        for f in os.listdir(local_dir):
                            lf = os.path.join(local_dir, f)
                            if os.path.isfile(lf):
                                try:
                                    sftp.put(lf, f"{DEPLOY_ROOT}/backend/{subdir}/{f}")
                                except Exception:
                                    pass
                    except Exception:
                        pass
            results.append("backend synced")

        if sync_frontend:
            for subdir in ["src/pages", "src/api", "src/components"]:
                local_dir = os.path.join(_WORKSPACE, "frontend", subdir.replace("/", os.sep))
                if os.path.isdir(local_dir):
                    run_remote(f"mkdir -p {DEPLOY_ROOT}/frontend/{subdir}")
                    for f in os.listdir(local_dir):
                        lf = os.path.join(local_dir, f)
                        if os.path.isfile(lf):
                            try:
                                sftp.put(lf, f"{DEPLOY_ROOT}/frontend/{subdir}/{f}")
                            except Exception:
                                pass
            results.append("frontend src synced")

        sftp.close()

        if restart:
            code, out = run_remote(
                f"cd {DEPLOY_ROOT}/backend && "
                "fuser -k 8001/tcp 2>/dev/null; sleep 1; "
                f"nohup python3 -m uvicorn api:app --host 0.0.0.0 --port 8001 > {DEPLOY_ROOT}/api.log 2>&1 &"
            )
            results.append(f"restart: code={code}")
            if sync_frontend:
                code, out = run_remote(
                    f"export PATH={_node_bin_prefix()}$PATH && "
                    f"cd {DEPLOY_ROOT}/frontend && npm run build 2>&1 | tail -5"
                )
                results.append(f"build: code={code}, out={out[-200:]}")

        client.close()
        _update_status(server_id, "online")
        return {"ok": True, "results": results}
    except Exception as e:
        return {"ok": False, "error": str(e), "results": results}


def get_server_status(server_id):
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    try:
        client = _create_ssh_client(server)
        # 加速卡状态：不写死厂商工具，按远端实际存在的管理工具探测（NPU / GPU 均适用）
        _dev_cmd = (
            "for _t in npu-smi mx-smi nvidia-smi; do "
            "if command -v $_t >/dev/null 2>&1; then "
            "if [ \"$_t\" = \"mx-smi\" ] || [ \"$_t\" = \"nvidia-smi\" ]; then "
            "$_t 2>/dev/null | head -20; else $_t info 2>/dev/null | head -20; fi; break; fi; "
            "done || echo 'no accelerator tool'"
        )
        stdin, stdout, stderr = client.exec_command(
            "echo '===OS===' && uname -a && "
            "echo '===CPU===' && nproc && "
            "echo '===MEM===' && free -h | head -2 && "
            "echo '===DISK===' && df -h / && "
            "echo '===ACCEL===' && " + _dev_cmd + " && "
            "echo '===API===' && curl -s http://localhost:8001/api/health 2>/dev/null || echo 'api offline'"
        )
        output = stdout.read().decode(errors="replace")
        client.close()
        _update_status(server_id, "online")
        return {"ok": True, "info": output}
    except Exception as e:
        _update_status(server_id, "offline")
        return {"ok": False, "error": str(e)}


def list_tasks(server_id=None, limit=20):
    db = _get_db()
    if server_id:
        rows = db.execute("SELECT * FROM server_tasks WHERE server_id=? ORDER BY created_at DESC LIMIT ?", (server_id, limit)).fetchall()
    else:
        rows = db.execute("SELECT * FROM server_tasks ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    db.close()
    return [dict(r) for r in rows]


def create_interactive_shell(server_id):
    """创建交互式 SSH shell，供 WebSocket 使用。

    必须同时返回 SSHClient 与 channel：只拿 channel 时 client 会被 GC，连接会秒断。
    返回 (client, channel, error)。
    """
    server = get_server(server_id)
    if not server:
        return None, None, "server not found"
    try:
        client = _create_ssh_client(server)
        channel = client.invoke_shell(term="xterm-256color", width=120, height=40)
        channel.settimeout(0.0)
        return client, channel, None
    except Exception as e:
        return None, None, str(e)


def remote_exec_script(server_id, script_name, *args, timeout=180):
    """在远程服务器上执行 Python 脚本（yolo_runner.py / op_runner.py），返回 stdout。"""
    server = get_server(server_id)
    if not server:
        return {"ok": False, "error": "server not found"}
    try:
        client = _create_ssh_client(server)
        remote_script = f"{DEPLOY_ROOT}/backend/tools/{script_name}"
        cmd_parts = [sys.executable if False else "python3", remote_script]
        cmd_parts.extend(str(a) for a in args)
        cmd = " ".join(cmd_parts)
        stdin, stdout, stderr = client.exec_command(cmd, timeout=timeout)
        exit_code = stdout.channel.recv_exit_status()
        out = stdout.read().decode(errors="replace")
        err = stderr.read().decode(errors="replace")
        client.close()
        return {"ok": exit_code == 0, "stdout": out, "stderr": err, "exit_code": exit_code}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def list_servers_simple():
    """返回简化服务器列表（id+name+status），供下拉框使用。"""
    db = _get_db()
    rows = db.execute("SELECT id, name, status, role FROM servers ORDER BY created_at DESC").fetchall()
    db.close()
    return [{"id": r["id"], "name": r["name"], "status": r["status"], "role": r["role"]} for r in rows]


def _node_bin_prefix() -> str:
    """返回需要前置到 PATH 的目录前缀（含结尾冒号）；未配置时返回空串。

    通过环境变量 DEPLOY_NODE_BIN 指定远端 node/npm 所在目录，
    避免把特定平台的环境路径写死在代码里。
    """
    extra = os.environ.get("DEPLOY_NODE_BIN", "").strip()
    return extra + ":" if extra else ""
