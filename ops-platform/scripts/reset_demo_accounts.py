#!/usr/bin/env python3
"""将演示账号（admin / u1）口令重置为展示模式口令（默认 123456）。

用途：展示/复现场景下确保访客可用 `admin / 123456` 登录，幂等安全。
口令取自 `PLATFORM_INITIAL_ADMIN_PASSWORD`，未设置时默认 `123456`。

用法：
  python scripts/reset_demo_accounts.py
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import auth  # noqa: E402


def _upsert(db, username: str, role: str, level: int, pwd_hash: str) -> str:
    row = db.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()
    if row:
        db.execute("UPDATE users SET password_hash=?, status='active' WHERE username=?",
                   (pwd_hash, username))
        return "updated"
    db.execute(
        "INSERT INTO users (username, password_hash, role, level, status) VALUES (?,?,?,?,?)",
        (username, pwd_hash, role, level, "active"))
    return "created"


def main() -> int:
    pwd = os.environ.get("PLATFORM_INITIAL_ADMIN_PASSWORD") or "123456"
    auth.init_auth_db()
    db = auth._get_db()
    try:
        h = auth._hash_password(pwd)
        a = _upsert(db, "admin", "admin", 1, h)
        u = _upsert(db, "u1", "user", 1, h)
        db.commit()
    finally:
        db.close()
    print(f"[reset] 演示账号口令已重置为 {pwd}（admin={a}, u1={u}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())