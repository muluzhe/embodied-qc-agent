# 更新日志

版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)，日志格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

**关于日期**：本文件不标注发布日期，具体修订时间以仓库提交历史为准。各版本条目为能力与变更的概括性说明，
逐条改动详见仓库提交历史及对应 Issue / PR。

## [Unreleased]

### Added

- 开源治理文件：`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`SECURITY.md`、`GOVERNANCE.md`、
  `ROADMAP.md`、`QUICKSTART.md`、`docs/开源合规说明.md`，以及 `.github/` 下的 PR 模板与 Issue 表单。
- 第三方依赖清单与许可证边界声明，含 AGPL-3.0 组件的使用边界、待核查事项与合规反馈渠道。

### Changed

- `NOTICE` 与 `docs/开源合规说明.md` 的依赖描述口径统一为同一份清单。

### Security

- 补充安全策略文档，明确漏洞报告渠道、响应时限与平台既有安全边界（默认只读、双环境变量授权、fail-closed）。

## [2.1.2]

当前工程版本，对外作品版本表述为 v2.0 / V2。

### Changed

- 在 v2.1.x 系列基础上完成稳定性收敛与文档整理：`docs/v1/` 保留技术报告、系统架构文档、
  API 接口文档、项目说明、开发记录与 `evidence/` 真实环境验证日志。
- 算力监控、模型工程、MCP 网关与权限审计各模块的缺陷修复与一致性调整，逐条改动详见仓库提交历史。

### Security

- 按默认只读策略复核 MCP 工具清单，未知工具保持直接拒绝（fail-closed）。
- 审计日志字段核对：操作者、时间、参数与结果。

## [2.1.1]

### Changed

- 在 v2.1.0 基础上迭代，依赖清单与部署脚本说明同步更新；具体变更范围详见仓库提交历史。

## [2.1.0]

### Added

- 模型压缩与部署链路（结构化剪枝、知识蒸馏、量化）成型。
- 具身数据格式转换覆盖 RLDS / Robomimic / LeBot / AGIBot。
- AI 辅助标注与质检流程（标注 PK 台）可用。

### Changed

- 在 v2.0.0 设备抽象层基础上扩展多算力适配范围；具体变更范围详见仓库提交历史。

## [2.0.0]

### Added

- **设备抽象层 `accel/`**：registry 探测、选择与热切换；`client` 统一入口；
  `native` / `gpu` / `gpu_alt` / `mock` 四类后端；`torch_compat` 运行时适配与 store 持久化。
- 一套代码同时支持 NPU 与 GPU 两类国产加速卡。
- **MCP 网关**：基于 FastMCP，streamable-http，默认端口 8765，27 个标准 MCP 工具。
- 三级用户分级、审批中心与审计日志。
- 算力监控与告警、算子工作台、数据集管理、YOLO 训练管理、模型压缩与部署等功能模块。

### Changed

- 由源项目 metax-gpu-ops-agent（Apache-2.0）扩展为通用智算运维平台，定位为面向国产算力的通用基础设施。

### Security

- MCP 工具默认只读；写操作需两个环境变量同时授权；未知工具直接拒绝。
- HTTP 接口引入 `PLATFORM_API_KEY` 鉴权。

## 版本沿革

`v2.0.0`（设备抽象层与多算力适配）→ `v2.1.0` → `v2.1.1` → `v2.1.2`（当前工程版本）。
工程基线：1091 项自动化测试全部通过，端到端自检脚本 `scripts/selftest.py` 可复现。
