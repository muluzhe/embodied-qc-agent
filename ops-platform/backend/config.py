"""全局配置。"""
from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BACKEND_ROOT = Path(__file__).resolve().parent

MCP_PORT = int(os.getenv("MCP_PORT", "8765"))
API_PORT = int(os.getenv("API_PORT", "8001"))

SQLITE_PATH = os.getenv("ASCEND_DB_PATH", str(PROJECT_ROOT / "data" / "metrics.db"))

CANN_ROOT = os.getenv("ASCEND_CANN_ROOT", "/usr/local/Ascend/ascend-toolkit/latest")

OBS_BUCKET = os.getenv("OBS_BUCKET", "")
OBS_AK = os.getenv("OBS_AK", "")
OBS_SK = os.getenv("OBS_SK", "")
OBS_ENDPOINT = os.getenv("OBS_ENDPOINT", "")

MCP_API_KEY = os.getenv("MCP_API_KEY", "")