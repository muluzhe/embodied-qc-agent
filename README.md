# 示教数据质检决策助手（Embodied QC Agent）

基于**华为 ModelEngine Nexent** 的**可进化决策智能体**：面向人形机器人遥操作示教数据采集工厂的质检决策助手。

> **展示站（GitHub Pages）**：https://muluzhe.github.io/embodied-qc-agent/ · 站点源码见 `site/`
> **独立功能页**：`/qc-evolution`（左侧六步目录 + Nexent 原生对话）· 平台入口：`/qc-demo`

## 项目组成与关系

本项目不是从零新建平台，而是在团队既有的 **ops-platform** 基础上，接入华为 **ModelEngine Nexent** 作为智能体运行底座，形成可进化的质检决策智能体，并提供操作页面与展示页面两层入口。

| 组成部分 | 定位 | 在本项目中的职责 |
|---|---|---|
| **ops-platform（已有平台基础）** | 团队既有平台（React 前端 + FastAPI 后端 + FastMCP） | 提供登录、导航与页面壳；承载入口页 `/qc-demo` 和独立操作页 `/qc-evolution`；后端代理 Nexent 对话接口；托管 9 个质检 MCP 工具 |
| **Nexent 平台** | 华为 ModelEngine Nexent v2.9.0，智能体运行底座 | 智能体创建与编排、模型管理（DeepSeek-V4.1-Flash + BGE-M3）、知识库 RAG、MCP 工具注册、Skill 管理、AgentOS 运行时与原生对话 |
| **进化智能体** | 业务核心：示教数据质检决策助手（agent_id=3） | 调用 9 个质检 MCP 工具，检索规范条款，执行“判定→评审→决策→生效→复检”闭环；缺陷本体 4→5 种、规则 V1→V2 全程留痕 |
| **操作页面** | `/qc-evolution` 独立全屏页（进化质检台） | 面向质检员/主管：左侧六步目录 + 第 7 项 Nexent 原生对话；真实调用智能体，不套平台框架 |
| **展示页面** | GitHub Pages 静态展示站（`site/` 源码，`docs/` 构建产物） | 面向外部访客：项目介绍、架构、流程与截图展示；只读、免部署、不执行真实质检 |

```text
展示页面（GitHub Pages 静态站）
        │ 了解项目 / 查看演示
        ▼
ops-platform（已有平台基础：前端 + FastAPI + FastMCP）
  ├─ /qc-demo        平台内入口页（简介 + 「进入进化质检台」按钮）
  ├─ /qc-evolution   独立操作页（六步目录 + Nexent 原生对话）
  └─ 9 个质检 MCP 工具 ──注册──┐
                                ▼
Nexent 平台（华为 ModelEngine Nexent v2.9.0）
  ├─ AgentOS 运行时 / 模型管理 / 知识库 / RAG / Skill
  └─ 进化智能体「示教数据质检决策助手」（agent_id=3）
        │
        ▼
业务闭环：质检判定 → 评审 → 人工决策 → 规则生效 → 重判验收
```

> 一句话：**ops-platform 提供平台基础与工具服务，Nexent 提供智能体运行底座，进化智能体是业务核心，操作页面是质检工作台，展示页面是对外项目橱窗。**

## 场景与核心能力

人形机器人遥操作示教（Teleoperation）是具身智能数据采集的核心环节。本项目在 Nexent 平台上构建质检决策智能体：

- **多模态质检判定**：从原始 14 关节轨迹流与逐帧视觉跟踪流**重算**指标（非读摘要），依据《示教数据采集与质检规范》输出可追溯判定（合格/需补采/不合格），每个结论 = 条款号 + 实测值 + 阈值；
- **检索-推理双驱动**：知识库检索规范原文（引用标记）+ MCP 工具指标重算推理；
- **可进化缺陷本体**：发现新缺陷模式 → 三角色评审会议（数据质量工程师/算法工程师/采集组长基于数据事实独立出具 Memo）→ 分歧地图 → 质检主管人工决策 → 决议含机器可校验验收断言 → 决议验收闭环；
- **分级处置**：非关键段反光→局部补采（EP-011：合格→需补采）；关键段反光→整条重采（EP-013：合格→不合格）；
- **原生智能体对话**：独立功能页通过 `POST /api/qc/chat` 直接调用 Nexent Agent，无需进入 Nexent 控制台。

## 架构

```
Nexent 平台（v2.9.0，昇腾 NPU 原生部署）
  ├─ 智能体：示教数据质检决策助手（DeepSeek-V4.1-Flash + BGE-M3，华为云 ModelArts API）
  ├─ 知识库：embodied-qc-kb（规范 V1.0 / 质检台账 / 值班交接记录）
  └─ Skill：teach-data-qc-decision（可复用质检决策模板）
        │ MCP 协议
ops-platform（MCP 工具宿主，35 个工具，含 9 个质检工具）
  ├─ episode_list / episode_detail / trajectory_analysis / vision_analysis
  ├─ qc_history / ontology_status / list_proposals
  └─ collect_review_memos（评审会议）/ confirm_proposal（人工决策，双重授权）
        │
数据：embodied-qc/data/（30 条 episode、缺陷本体、质检台账、复检记录、规范 V1/V2）
```

## 目录结构

```text
embodied-qc/            示教数据集与缺陷本体（固定种子可复现）
  ├─ scripts/gen_dataset.py   数据合成管道（30 条 episode + 5 类缺陷注入）
  ├─ skills/teach-data-qc-decision/SKILL.md   质检决策 Skill（Nexent 格式）
  ├─ data/                     episodes / 本体 / 台账 / 复检记录
  └─ docs/                     采集规范 V1.0 / V2.0
ops-platform/           MCP 工具宿主（FastAPI + FastMCP :8765）
  ├─ backend/mcp_server.py    35 个 MCP 工具（含 9 个质检工具与决策会议协议）
  ├─ backend/tools/qc_core.py 双版本判定引擎 / 评审意见 / 复检记录
  └─ frontend/                 React 平台（入口页 + 独立功能页）
nexent-infra/           Nexent 全栈原生部署脚本（无 Docker / 无 root 环境）
  ├─ scripts/start_all.sh     一键启动 + 12 项服务健康检查
  ├─ scripts/restart_all.sh   完全重启（清残留 + 重建 + 自检）
  ├─ scripts/deploy_all.sh    多方式一键部署
  └─ env/nexent.env.example   环境变量模板（已脱敏）
site/                   项目展示站源码（Vite + React + Tailwind）
nexent-local-patch.diff 对 Nexent v2.9.0 的少量适配补丁
```

## 快速开始

```bash
# 1. 部署 Nexent v2.9.0（官方仓库）并应用补丁
cd nexent && git apply ../nexent-local-patch.diff

# 2. 配置环境
cp nexent-infra/env/nexent.env.example nexent-infra/env/nexent.env  # 填入真实密钥

# 3. 一键启动全栈（PG/ES/Redis/MinIO + Nexent 5 服务 + 前端 + ops-platform）
bash nexent-infra/scripts/start_all.sh

# 4. 生成演示数据集（固定种子，完全可复现）
cd embodied-qc && python scripts/gen_dataset.py
```

修改代码后完全重启：

```bash
bash nexent-infra/scripts/restart_all.sh --rebuild
```

全新环境一键部署（支持原生 / Docker / 外部 Nexent 三种方式）：

```bash
bash nexent-infra/scripts/deploy_all.sh --mode auto
```

访问地址：

- 平台入口页：`http://localhost:8001/qc-demo`
- 独立功能页：`http://localhost:8001/qc-evolution`
- 账号：`admin / 123456`

## 智能体使用方式（自动 / 人工）

| 环节 | 方式 | 说明 |
|---|---|---|
| 日常质检判定 | 自动 | 提交 episode 编号后，智能体自动重算指标、检索条款、输出判定和处置建议 |
| 评审意见生成 | 自动 | 数据质量 / 算法 / 采集生产三种视角由程序基于实测数据生成 |
| 规则变更批准 | **人工必需** | 质检主管批准后系统才写入修订标识 |
| 发起复检 | **人工触发** | 主管/质检员发起，系统自动逐例比对实际结果与决议预期 |
| 最终验收 | **人工确认** | 系统给出断言比对结果，主管确认验收 |
| 规则演进 | 条件触发 | 仅在出现候选缺陷模式时进入提案流程，不是每条数据都要开会 |

## 核心能力对照

| 能力 | 实现 |
|---|---|
| 多模态异构数据识别 | 轨迹流 + 视觉流 + 任务标注三模态分别重算、互相印证 |
| 低资源本体半自动构建与持续更新 | 8 实体/6 关系轻量本体 + 评审会议 + 人工决策 + 决议验收闭环 |
| MCP 协议 + Skills 编排 | 35 工具 MCP 服务 + Nexent SKILL.md 模板 |
| 检索-推理双驱动 | 知识库条款检索（引用规范原文）+ 工具重算推理 |
| 跨文档多跳推理 + 可追溯决策链 | 规范 ↔ 台账 ↔ 交接记录多跳引用；条款级决策链 |
| 可复用 Skill 模板 | 质检决策模板（迁移指南见 SKILL.md） |
| Nexent 平台运行 | 智能体全流程在 Nexent 创建 / 编排 / 执行 |

## 模型接入（7 个全部连通，华为云 ModelArts API）

| 模型 | 类型 | 用途 |
|---|---|---|
| DeepSeek-V4.1-Flash | LLM | 智能体主模型（CodeAct 协议兼容性最佳） |
| 盘古 2.1-Pro / 盘古 2.0-Pro / 盘古 2.0-Flash | LLM | 备选（盘古系列用特殊 token 发工具调用，与 CodeAct 文本协议不兼容，已实测记录） |
| GLM-5.2 / GLM-5.3 | LLM | 备选 |
| BGE-M3 | Embedding | 知识库向量化检索 |

## 平台适配与运维

- `nexent-infra/scripts/detect_env.sh`：自动探测平台 profile（ascend-npu / cuda-gpu / cpu-generic × docker-compose / native-root / native-nonroot）
- `nexent-infra/scripts/start_all.sh`：原生部署一键启动（12 项服务健康检查）
- `nexent-infra/scripts/restart_all.sh`：完全重启（停净、清残留、按需重建、启动、端到端自检）
- `nexent-infra/scripts/deploy_all.sh`：多方式一键部署（native / docker / external）
- `nexent-infra/docker/docker-compose.yml`：Docker 环境部署（Nexent 官方镜像 + ops-platform 源码构建）

## License

MIT
