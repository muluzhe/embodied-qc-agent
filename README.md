# 示教数据质检决策助手（Embodied QC Agent）

基于**华为 ModelEngine Nexent** 的**可进化决策智能体**：面向人形机器人遥操作示教数据采集工厂的质检决策助手。
第十一届华为ICT大赛创新赛·赛题3作品。

> **展示站（GitHub Pages）**：https://muluzhe.github.io/embodied-qc-agent/ · 站点源码见 `site/`

## 场景与核心能力

人形机器人遥操作示教（Teleoperation）是具身智能数据采集的核心环节。本作品在 Nexent 平台上构建质检决策智能体：

- **多模态质检判定**：从原始 14 关节轨迹流与逐帧视觉跟踪流**重算**指标（非读摘要），依据《示教数据采集与质检规范》输出可追溯判定（合格/需补采/不合格），每个结论 = 条款号 + 实测值 + 阈值；
- **检索-推理双驱动**：知识库检索规范原文（引用标记）+ MCP 工具指标重算推理；
- **可进化缺陷本体**：发现新缺陷模式 → **三角色评审会议**（数据质量工程师/算法工程师/采集组长基于数据事实独立出具 Memo）→ 分歧地图 → 质检主管人工决策 → 决议含**机器可校验验收断言** → 决议验收闭环；
- **分级处置**：非关键段反光→局部补采（EP-011：合格→需补采）；关键段反光→整条重采（EP-013：合格→不合格）。

## 架构

```
Nexent 平台（v2.9.0，昇腾NPU原生部署）
  ├─ 智能体：示教数据质检决策助手（DeepSeek-V4.1-Flash + BGE-M3，华为云ModelArts API）
  ├─ 知识库：embodied-qc-kb（规范V1.0/质检台账/值班交接记录）
  └─ Skill：teach-data-qc-decision（可复用质检决策模板）
        │ MCP 协议
ops-platform（MCP 工具宿主，35 工具，含 9 个质检工具）
  ├─ episode_list / episode_detail / trajectory_analysis / vision_analysis
  ├─ qc_history / ontology_status / list_proposals
  └─ collect_review_memos（评审会议）/ confirm_proposal（人工决策，双重授权）
        │
数据：embodied-qc/data/（30条episode、缺陷本体、质检台账、复检记录、规范V1/V2）
```

## 目录结构

```
embodied-qc/            示教数据集与缺陷本体（固定种子可复现）
  ├─ scripts/gen_dataset.py   数据合成管道（15条episode+5类缺陷注入）
  ├─ skills/teach-data-qc-decision/SKILL.md   质检决策Skill（Nexent格式）
  ├─ data/                     episodes/本体/台账
  └─ docs/                     采集规范V1.0/V2.0
ops-platform/           MCP 工具宿主（FastAPI + FastMCP :8765）
  └─ backend/mcp_server.py    35个MCP工具（含9个质检工具与决策会议协议）
nexent-infra/           Nexent 全栈原生部署脚本（无Docker/无root环境）
  ├─ scripts/start_all.sh     一键启动 + 12项服务健康检查
  └─ env/nexent.env.example   环境变量模板（已脱敏）
nexent-local-patch.diff 对 Nexent v2.9.0 的少量适配补丁（代理trust_env/探测超时）
ICT/                    比赛交付物（开发设计文档/部署与演示手册/演示分镜脚本）
```

## 快速开始

```bash
# 1. 部署 Nexent v2.9.0（官方仓库）并应用补丁
cd nexent && git apply ../nexent-local-patch.diff
# 2. 配置环境
cp nexent-infra/env/nexent.env.example nexent-infra/env/nexent.env  # 填入真实密钥
# 3. 一键启动全栈（PG/ES/Redis/MinIO + Nexent 5服务 + 前端 + ops-platform）
bash nexent-infra/scripts/start_all.sh
# 4. 生成演示数据集（固定种子，完全可复现）
cd embodied-qc && python scripts/gen_dataset.py
```

详细部署与演示流程见 [ICT/README-部署与演示.md](ICT/README-部署与演示.md)。

## 演示流程（可进化闭环）

1. 质检 EP-011 → 判定【合格】（反光段仅作观察项 + 提案预演）
2. 发起评审会议 → 三角色独立 Memo → 分歧地图
3. 质检主管决策 → DT-05 并入本体（决议含验收断言）
4. 决议验收：EP-011【需补采】/ EP-013【不合格】——判定与处置随本体进化分级改变

完整话术见 ICT/README-部署与演示.md 第四节。

## 与赛题技术要求对照

| 要求 | 实现 |
|---|---|
| ① 多模态异构数据识别 | 轨迹流+视觉流+任务标注三模态分别重算、互相印证 |
| ② 低资源本体半自动构建与持续更新 | 8实体/6关系轻量本体 + 评审会议 + 人工决策 + 决议验收闭环 |
| ③ MCP协议+Skills编排 | 35工具MCP服务 + Nexent SKILL.md 模板 |
| ④ 检索-推理双驱动 | 知识库条款检索（引用规范原文）+ 工具重算推理 |
| ⑤ 跨文档多跳推理+可追溯决策链 | 规范↔台账↔交接记录多跳引用；条款级决策链 |
| ⑥ 可复用Skill模板 | 质检决策模板（迁移指南见 SKILL.md） |
| ⑦ Nexent平台运行 | 智能体全流程在 Nexent 创建/编排/执行 |

## 模型接入（7个全部连通，华为云 ModelArts API）

| 模型 | 类型 | 用途 |
|---|---|---|
| DeepSeek-V4.1-Flash | LLM | 智能体主模型（CodeAct 协议兼容性最佳） |
| 盘古2.1-Pro / 盘古2.0-Pro / 盘古2.0-Flash | LLM | 备选（注：盘古系列用特殊token发工具调用，与CodeAct文本协议不兼容，已实测记录） |
| GLM-5.2 / GLM-5.3 | LLM | 备选 |
| BGE-M3 | Embedding | 知识库向量化检索 |

## 平台适配

- `nexent-infra/scripts/detect_env.sh`：自动探测平台 profile（ascend-npu / cuda-gpu / cpu-generic × docker-compose / native-root / native-nonroot）并给出部署路径建议
- `nexent-infra/scripts/start_all.sh`：原生部署一键启动（12项服务健康检查）
- `nexent-infra/docker/docker-compose.yml`：Docker 环境一键部署（Nexent 官方镜像 + ops-platform 源码构建）

## License

MIT
