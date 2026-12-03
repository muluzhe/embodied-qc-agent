# 贡献指南

通用智算运维平台（Ops Platform）面向国产算力，提供设备抽象、算力监控、模型工程与 MCP 网关能力。
本文件说明参与方式，以及每种方式的具体要求。

- 主仓库：<https://www.gitlink.org.cn/muluzhe/ops-platform>
- 镜像仓库：<https://atomgit.com/muluzhe/ops-platform>
- 许可证：Apache License 2.0，见 `LICENSE` 与 `NOTICE`

参与本项目即表示同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。安全漏洞请勿公开提交 Issue，
处理方式见 [SECURITY.md](SECURITY.md)。

## 1. 环境准备

| 依赖 | 要求 |
| --- | --- |
| Python | 3.12 |
| Node.js | 18+（仅构建 `frontend/` 需要） |
| torch 与加速卡驱动 | 由设备镜像预装。`requirements-accel.txt` 刻意不含厂商专有包，**不会覆盖**镜像内已安装的 torch |
| 操作系统 | Linux；`start.sh` 按 Linux 编写 |

```bash
git clone https://www.gitlink.org.cn/muluzhe/ops-platform.git
cd ops-platform
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
pip install -r requirements-accel.txt        # 可选：设备抽象层相关依赖
(cd frontend && npm install && npm run build)
python scripts/selftest.py                   # 先确认基线通过，再动手改
```

没有国产加速卡的机器上，可用 `accel/` 内置的 mock 后端完成界面与流程验证，
后端选择方式见 `accel/` 目录下的说明与配置。

## 2. 提交前自检

1. `python scripts/selftest.py` 通过。当前基线为 1091 项自动化测试全部通过。
2. 新增或修改的测试与代码在同一个 PR 中，不留"稍后补测试"的 TODO。
3. 不把 `backend/requirements.txt` 的依赖替换成厂商专有包；确有必要时先开 Issue 讨论。
4. 涉及 `accel/`、MCP 网关、权限与审计的改动，必须在 PR 描述中写清影响面。
5. 不提交真实数据、密钥与内网信息；`PLATFORM_API_KEY` 等配置只放本地 `.env`。

## 3. Issue 规范

- 先搜索是否已有同类 Issue，避免重复。
- Bug 报告使用 `.github/ISSUE_TEMPLATE/bug_report.yml`，必须写清：版本号、加速卡类型、
  `accel/` 后端（`native` / `gpu` / `gpu_alt` / `mock`）、复现步骤、实际结果与预期结果。
- 功能建议使用 `.github/ISSUE_TEMPLATE/feature_request.yml`，说明使用场景而不是只给结论。
- 许可证与第三方依赖问题请打 `compliance` 标签，处理流程见 [docs/开源合规说明.md](docs/开源合规说明.md)。
- 贴日志时删除主机名、IP、内网路径、API Key 等敏感信息。

## 4. 分支与提交信息

- `main` 为可发布分支，不直接推送；所有改动通过 PR 合入。
- 分支命名：`feat/<简述>`、`fix/<Issue 编号>-<简述>`、`docs/<简述>`。
- Commit 信息遵循 Conventional Commits：

```text
feat(accel): 新增 gpu_alt 后端设备探测
fix(mcp): 未知工具调用统一返回拒绝而非空结果
docs(compliance): 补充第三方依赖许可证边界说明
```

- 一个 PR 只做一件事。格式化、重命名等大范围改动单独提交，便于逐行评审。

## 5. PR 流程

1. 从最新 `main` 切分支，完成改动并跑通第 2 节的检查。
2. 按 `.github/PULL_REQUEST_TEMPLATE.md` 填写：改了什么、为什么、影响哪些模块、如何验证。
3. 至少一名核心维护者评审通过后合入；涉及 `accel/` 设备抽象层、MCP 工具签名、
   权限模型的改动需要两名维护者同意。
4. 按评审意见追加 Commit 修复即可，不要求压缩历史。
5. 检查项由评审人逐项核对，不依赖专用 CI 环境：只要 `scripts/selftest.py`
   在提交者本地可复现通过，就认为验证有效。

## 6. 代码规范

- 后端：Python 3.12，遵循 PEP 8，保持既有分层（`accel/` 设备层、业务层、API 层）。
  阻塞操作不得直接写在协程中，需通过线程池或进程隔离。
- 前端：React 18 函数组件 + Hooks，TypeScript 保持 strict，目录结构与现有代码一致。
- 不把绝对路径、内网 IP、个人机器名写进代码与注释。
- 对外接口的破坏性变更先在 Issue 中说明，并在 `CHANGELOG.md` 的 `Changed` 段落记录。

## 7. 新增设备后端（`accel/`）

新增一种加速卡支持时，PR 必须包含：

1. 在 registry 中注册探测逻辑，未命中时能干净回退到安全默认；
2. 实现 `client` 统一入口约定的接口，不绕过抽象层直接调用厂商库；
3. 提供 mock 或降级路径，使无卡环境仍可通过自检；
4. 更新 `accel/` 说明文档与设备支持矩阵；
5. 不提交厂商专有二进制、需要签署 NDA 的头文件或其他无明确许可证的代码。

## 8. 文档规范

- 中文正文；专有名词、代码、命令、配置项保留英文原文。
- 命令示例必须能在本仓库真实结构下执行（`start.sh`、`scripts/selftest.py`、`backend/`、`frontend/`、`docs/`）。
- 新增依赖时同步更新 [docs/开源合规说明.md](docs/开源合规说明.md) 的依赖清单。
- 面向用户的变更同步更新 [CHANGELOG.md](CHANGELOG.md) 的 `Unreleased` 段落。

## 9. 响应时效

维护者由团队成员兼职投入，以下为对外承诺：

| 事项 | 首次响应 | 说明 |
| --- | --- | --- |
| Issue | 5 个工作日内 | 可复现的问题给出初步判断与归类 |
| PR 评审 | 7 个工作日内 | 给出可执行的修改意见或合入结论 |
| 安全报告 | 3 个工作日内 | 确认收到并给出处理窗口，见 [SECURITY.md](SECURITY.md) |
| 合规问题 | 5 个工作日内 | 见 [docs/开源合规说明.md](docs/开源合规说明.md) |

版本发布期（见 [ROADMAP.md](ROADMAP.md)）响应可能顺延，我们会在对应 Issue 中说明原因与新的预计时间，
不会静默关闭问题。

## 10. 贡献物归属

你提交的代码与文档默认按 Apache License 2.0 授权给本项目及下游使用者。提交前请确认你有权授权该部分内容
（不含前雇主专有代码、不含许可证不兼容的第三方代码）。若贡献中包含第三方代码，请在 PR 中注明来源与许可证。
