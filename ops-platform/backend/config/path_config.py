"""全局路径配置 —— 统一管理所有路径，杜绝硬编码。"""
import os
import tempfile

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

WORKSPACE_ROOT = os.environ.get(
    "PLATFORM_WORKSPACE",
    os.environ.get(
        "ASCEND_OPS_WORKSPACE",
        os.path.join(os.path.dirname(_PROJECT_ROOT), "workspace"),
    ),
)

TEMP_DIR = tempfile.gettempdir()

# 远程部署根目录（SSH 部署到其他服务器时使用，可按需覆盖）
DEPLOY_ROOT = os.environ.get("PLATFORM_DEPLOY_ROOT", "/home/user/ops-platform")

DATASETS_DIR = os.path.join(WORKSPACE_ROOT, "datasets")
MODELS_DIR = WORKSPACE_ROOT
JOBS_DIR = os.path.join(WORKSPACE_ROOT, "jobs")
TRANSFER_ROOT = os.environ.get(
    "PLATFORM_TRANSFER_ROOT",
    os.environ.get("ASCEND_TRANSFER_ROOT", os.path.expanduser("~")),
)

LOG_DIR = os.path.join(_PROJECT_ROOT, "logs")
DEBUG_LOG_PATH = os.path.join(TEMP_DIR, "platform_debug.log")

_SEED_SAMPLES = os.environ.get("PLATFORM_SEED_SAMPLES", os.environ.get("ASCEND_SEED_SAMPLES", "false"))
_SEED_DEMO = os.environ.get("PLATFORM_SEED_DEMO", os.environ.get("ASCEND_SEED_DEMO", "false"))
SEED_SAMPLES = _SEED_SAMPLES.lower() == "true"
SEED_DEMO = _SEED_DEMO.lower() == "true"