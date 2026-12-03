# 快速开始

一台 Linux 服务器从零到浏览器打开平台的最小步骤。完整说明见 `README.md` 与 `docs/v1/`。

## 前置条件

- Linux x86_64，可访问 PyPI 与 npm 源
- Python 3.12；Node.js 18+（构建 `frontend/` 用）
- 与加速卡匹配的设备镜像，**镜像内已预装 torch**
- 无国产加速卡时可用 `accel/` 的 mock 后端跑通界面与流程

## 最小命令序列

```bash
git clone https://www.gitlink.org.cn/muluzhe/ops-platform.git
cd ops-platform

python3.12 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt

(cd frontend && npm install && npm run build)

bash start.sh    # 末尾会打印监听地址与访问 URL
```

浏览器打开 `start.sh` 输出的地址即可进入平台。

## 自检

```bash
python scripts/selftest.py
```

通过即表示端到端链路可用（当前基线：1091 项自动化测试全部通过）。

## 常见问题

- **torch 被覆盖安装**：不要手动 `pip install torch`；`requirements-accel.txt` 刻意不含厂商专有包，依赖镜像预装版本。
- **端口与对外访问**：调整端口后先确认反向代理与鉴权，不要把 MCP 网关的 8765 端口直接暴露到公网。
- **写操作被拒绝**：这是默认行为。写能力需同时设置两个授权环境变量，见 `SECURITY.md`。
