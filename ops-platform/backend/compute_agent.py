"""Compute Agent - Reverse connection mode.

The agent runs on remote device servers and polls the central platform
for commands. This works when the central platform cannot reach the
remote server directly (network isolation), but the remote server
can reach the central platform's public API.

Usage (reverse mode - recommended):
    python3 compute_agent.py --reverse --server http://<central-host>:<port> --token <your-token> --name <node-name>

Usage (direct mode - if network allows):
    python3 compute_agent.py --port 9000 --token <your-token>
"""
import os
import sys
import json
import time
import argparse
import subprocess
import hmac
import urllib.request
import urllib.error
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse


def _accel():
    """设备抽象层客户端（NPU / GPU 自动适配）。"""
    _backend_dir = os.path.dirname(os.path.abspath(__file__))
    if _backend_dir not in sys.path:
        sys.path.insert(0, _backend_dir)
    from accel import get_client
    return get_client()


def get_npu_status():
    """加速卡状态：结构化返回，同时保留 raw 字段兼容旧调用方。"""
    try:
        c = _accel()
        devices = [d.__dict__ | {"display_name": d.display_name}
                   for d in c.devices_sync(-1)]
        return {"ok": True, "devices": devices, "backend": c.backend.info(),
                "raw": json.dumps(devices, ensure_ascii=False)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def get_npu_processes():
    """加速卡进程列表。"""
    try:
        c = _accel()
        procs = [p.__dict__ for p in c.processes_sync(-1)]
        return {"ok": True, "processes": procs,
                "raw": json.dumps(procs, ensure_ascii=False)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def get_system_info():
    info = {"hostname": subprocess.getoutput("hostname")}
    try:
        c = _accel()
        info["devices"] = [d.__dict__ | {"display_name": d.display_name}
                           for d in c.devices_sync(-1)]
        info["device_backend"] = c.backend.info()
        info["npu_raw"] = json.dumps(info["devices"], ensure_ascii=False)
    except Exception:
        pass
    info["python"] = subprocess.getoutput("python3 --version")
    info["disk"] = subprocess.getoutput("df -h / 2>/dev/null | tail -1")
    info["memory"] = subprocess.getoutput("free -h 2>/dev/null | grep Mem")
    return info


def start_train(body):
    cmd = body.get("command", "")
    if not cmd:
        return {"ok": False, "error": "no command"}
    try:
        log_file = f"/tmp/agent_train_{int(time.time())}.log"
        with open(log_file, "w") as f:
            proc = subprocess.Popen(cmd, shell=True, stdout=f, stderr=subprocess.STDOUT)
        return {"ok": True, "pid": proc.pid, "log_file": log_file}
    except Exception as e:
        return {"ok": False, "error": str(e)}


class AgentHandler(BaseHTTPRequestHandler):
    token = ""

    def _verify(self):
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return False
        return hmac.compare_digest(auth[7:], self.token)

    def _json(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._verify():
            self._json(401, {"error": "unauthorized"})
            return
        path = urlparse(self.path).path
        if path == "/status":
            self._json(200, get_npu_status())
        elif path == "/info":
            self._json(200, get_system_info())
        elif path == "/health":
            self._json(200, {"ok": True, "time": time.time()})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if not self._verify():
            self._json(401, {"error": "unauthorized"})
            return
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length)) if length > 0 else {}
        if path == "/exec":
            cmd = body.get("command", "")
            timeout = body.get("timeout", 30)
            try:
                r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
                self._json(200, {"ok": True, "stdout": r.stdout, "stderr": r.stderr, "returncode": r.returncode})
            except subprocess.TimeoutExpired:
                self._json(200, {"ok": False, "error": "timeout"})
            except Exception as e:
                self._json(200, {"ok": False, "error": str(e)})
        elif path == "/train":
            self._json(200, start_train(body))
        elif path == "/npu/processes":
            self._json(200, get_npu_processes())
        else:
            self._json(404, {"error": "not found"})

    def log_message(self, format, *args):
        pass


def reverse_loop(central_server, token, node_name, interval=10):
    """Reverse: poll central server for commands, report status."""
    print(f"[reverse] Connecting to {central_server} as node '{node_name}'")
    errors = 0
    while True:
        try:
            status = get_npu_status()
            info = get_system_info()
            data = json.dumps({
                "node_name": node_name,
                "status": status,
                "info": info,
                "timestamp": time.time(),
            }).encode()
            req = urllib.request.Request(
                f"{central_server}/api/compute/agent-heartbeat",
                data=data,
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                method="POST"
            )
            resp = urllib.request.urlopen(req, timeout=15)
            result = json.loads(resp.read())
            if errors > 0:
                print(f"[reverse] Reconnected after {errors} errors")
                errors = 0
            if result.get("commands"):
                for cmd in result["commands"]:
                    print(f"[reverse] Exec: {cmd.get('command', '')[:80]}")
                    try:
                        r = subprocess.run(cmd["command"], shell=True, capture_output=True, text=True, timeout=cmd.get("timeout", 60))
                        rdata = json.dumps({"cmd_id": cmd.get("id"), "ok": True, "stdout": r.stdout, "stderr": r.stderr, "returncode": r.returncode}).encode()
                        req2 = urllib.request.Request(f"{central_server}/api/compute/agent-result", data=rdata, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"}, method="POST")
                        urllib.request.urlopen(req2, timeout=10)
                    except Exception as e:
                        print(f"[reverse] Cmd failed: {e}")
        except Exception as e:
            errors += 1
            if errors <= 3 or errors % 10 == 0:
                print(f"[reverse] Error ({errors}): {e}")
        time.sleep(interval)


def main():
    parser = argparse.ArgumentParser(description="Compute Agent")
    parser.add_argument("--port", type=int, default=9000)
    # 修复：移除硬编码默认 token（原值 change-me-to-a-secret，配合 /exec 任意命令
    # 执行构成 RCE）。未显式提供时自动生成随机 token 并打印，需在中央平台同步配置。
    parser.add_argument("--token", default="")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--reverse", action="store_true")
    parser.add_argument("--server", default="")
    parser.add_argument("--name", default="")
    parser.add_argument("--interval", type=int, default=10)
    args = parser.parse_args()

    if not args.token:
        import secrets
        args.token = secrets.token_urlsafe(24)
        print("=" * 64)
        print("[agent] 未提供 --token，已自动生成随机 token（请妥善保存，并在中央平台同步配置）：")
        print(f"[agent]   token: {args.token}")
        print("=" * 64)

    if args.reverse:
        if not args.server or not args.name:
            print("Reverse mode requires --server and --name")
            sys.exit(1)
        print(f"Compute Agent [REVERSE] -> {args.server} as '{args.name}'")
        reverse_loop(args.server, args.token, args.name, args.interval)
    else:
        AgentHandler.token = args.token
        server = HTTPServer((args.host, args.port), AgentHandler)
        print(f"Compute Agent [DIRECT] on {args.host}:{args.port}")
        server.serve_forever()


if __name__ == "__main__":
    main()
