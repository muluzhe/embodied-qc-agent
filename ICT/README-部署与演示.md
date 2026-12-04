# 示教数据质检决策助手 — 部署与演示手册

基于华为 ModelEngine Nexent 的可进化决策智能体（第十一届华为ICT大赛创新赛·赛题3）。
场景：人形机器人遥操作示教数据采集质检（具身智能 × 制造业）。

## 一、架构总览

```
用户浏览器
  ├─ Nexent 前端 :3000（智能体对话/知识库/技能管理）
  └─ ops-platform 前端 :8001（质检决策中心 / 进化质检台）
        │
Nexent 后端五服务
  ├─ config :5010（管理API/SQL迁移）   ├─ runtime :5014（AgentOS执行）
  ├─ mcp :5011（MCP服务）             ├─ data_process :5012（文档解析索引）
  └─ gateway :5013（API网关 /api/*）
        │
基础设施：PostgreSQL :5434 │ Elasticsearch :9210 │ Redis :6379 │ MinIO :9010
        │
ops-platform（MCP工具宿主）
  ├─ FastAPI :8001（工具服务与可视化宿主）
  └─ FastMCP :8765（35个工具，含9个质检工具）
        │
数据：/home/ma-user/work/embodied-qc/data/（30条episode、缺陷本体、质检台账、复检记录）
模型：华为云 ModelArts API（DeepSeek-V4.1-Flash 主模型 + BGE-M3 嵌入）
```

## 二、启动、完全重启与一键部署

### 2.1 三种操作脚本（推荐顺序）

```bash
# ① 日常启动（已部署环境）
bash /home/ma-user/work/nexent-infra/scripts/start_all.sh

# ② 修改代码后完全重启（重点：先彻底停、清残留、按需重建、再启动、端到端自检）
bash /home/ma-user/work/nexent-infra/scripts/restart_all.sh --rebuild

# ③ 全新环境一键部署（自动探测平台 + 装依赖 + 建 venv + 生成环境配置 + 初始化数据 + 构建 + 启动）
bash /home/ma-user/work/nexent-infra/scripts/deploy_all.sh --mode auto
```

`restart_all.sh` 常用参数：

| 参数 | 用途 |
|---|---|
| `--rebuild` | 重启前重建 ops-platform 前端（**改了前端代码必须带**） |
| `--rebuild-all` | 同时重建 Nexent 前端与 ops 前端 |
| `--app-only` | 只重启应用（Nexent 5 服务/前端/ops），保留 PG/ES/Redis/MinIO |
| `--check` | 只做健康检查，不停止/启动 |
| `--no-wait` | 只发出启动命令，不等待就绪 |

`deploy_all.sh` 支持三种部署方式：

| 模式 | 命令 | 适用环境 |
|---|---|---|
| 原生 native | `deploy_all.sh --mode native` | 无 Docker / 昇腾 NPU / 服务器直装（当前环境） |
| Docker | `deploy_all.sh --mode docker` | 有 Docker + compose 的环境 |
| 外部 Nexent | `deploy_all.sh --mode external --nexent-url http://IP:5013` | Nexent 已独立部署，只部署 ops-platform |

首次部署时若 `nexent-infra/env/nexent.env` 不存在，会自动从 `nexent.env.example` 生成并随机化密钥；
**模型 API Key 仍需在 Nexent 管理页面配置**。

### 2.2 页面访问方式（平台只保留一个质检入口）

| 入口 | 说明 |
|---|---|
| 平台菜单「功能 → 质检决策中心」 | 平台侧唯一的质检入口，点击后直接进入独立操作页 |
| `http://localhost:8001/qc-demo` | 302 跳转到 `/qc-evolution`，不显示平台框架 |
| `http://localhost:8001/qc-evolution` | **独立全屏功能页**（左侧六步目录 + Nexent 原生对话），不套平台侧边栏/顶栏 |

说明：`qc-evolution` 是独立页面，但登录凭据仍使用 ops-platform 账号（admin/123456）；
Nexent 控制台**不是必须进入**——页面内的对话由后端直接调用 Nexent Agent 接口完成。

### 2.3 智能体自动运行还是人工操作？

| 环节 | 自动 / 人工 | 说明 |
|---|---|---|
| 质检判定（普通 episode） | 自动 | 提交 episode 编号后，智能体自动重算轨迹/视觉/任务指标、检索条款、输出判定，不需要人工逐步操作 |
| 评审意见生成 | 自动 | 三种业务视角由程序基于实测数据生成，不是三位真人开会 |
| 规则变更批准 | **人工必需** | 质检主管审阅分歧地图并批准，系统才写入修订标识 |
| 发起复检 | **人工触发** | 主管批准后由质检员/主管发起重判任务，系统自动逐例比对实际结果与决议预期 |
| 最终验收 | **人工确认** | 系统给出验收断言比对结果，主管确认验收 |
| 规则演进 | 条件触发 | 只有出现候选缺陷模式才进入提案流程；**不是每条数据都要开一次评审会** |

### 2.4 为什么"修改后打不开"？先分清两类问题

1. **服务端没起来**：进程残留 / 端口占用 / 前端没重建。
   → 用 `bash restart_all.sh --rebuild` 一条命令解决，它会校验每个端口真正释放并重新自检。
2. **浏览器访问的是本机 `127.0.0.1`**：`http://127.0.0.1:3000` 指你正在使用的电脑，不是服务器。
   如果通过端口转发 / SSH 隧道访问，**服务重启后转发隧道会失效**（浏览器显示"连接被重置"）。
   → 在端口转发面板重新连接 3000 / 8001，或重开 `ssh -L 3000:localhost:3000 -L 8001:localhost:8001 -p 2222 ma-user@<服务器>`。

快速诊断命令：

```bash
bash /home/ma-user/work/nexent-infra/scripts/restart_all.sh --check   # 12 项服务 + 页面 + 登录 + Nexent 在线
bash /home/ma-user/work/nexent-infra/scripts/stop_all.sh --force      # 彻底停止并校验端口释放
ss -ltnp | grep -E ':(3000|8001|5013)'                                # 查看端口被谁占用
```

输出 12 项服务健康检查（PG/ES/Redis/MinIO/Nexent×6/ops×2），全部 `[OK]` 即就绪。
单组件启停：同目录下 `start_infra.sh` / `start_backend.sh` / `start_frontend.sh` / `start_ops.sh` / `stop_backend.sh`。

**登录**（密码统一为 `123456`）：
- Nexent 前端 http://localhost:3000 → `admin@opshub.cn / 123456`
- ops-platform 运维平台 http://localhost:8001 → `admin / 123456`
  - 菜单「功能 → 质检决策中心」`/qc-demo`：介绍窗口 + 功能页面入口
  - 功能页面「进化质检台」`/qc-evolution`：左侧六步目录，直连证据链与 Nexent Agent #3

## 三、智能体与资源（已配置完毕）

| 资源 | 名称/ID | 说明 |
|---|---|---|
| 智能体 | 示教数据质检决策助手（agent_id=3） | 主模型 DeepSeek-V4.1-Flash，嵌入 BGE-M3 |
| 知识库 | embodied-qc-kb | 规范V1.0 + 质检台账 + 值班交接记录（30 chunks） |
| MCP服务 | ops-platform-qc（mcp_id=1） | 35工具，含8个质检工具 |
| Skill | teach-data-qc-decision（skill_id=1） | 质检决策模板（流程/判定规则/输出格式） |

## 四、演示流程（可进化闭环，双案例分级处置）

**当前本体状态**：4种已确认缺陷类型（DT-01~04）+ 1条待确认提案（PROP-2026-001 反光跟踪丢失）。

在 Nexent 前端打开智能体「示教数据质检决策助手」对话：

1. **质检判定（V1条款集）**
   > 请对 EP-011 进行质检判定，并用知识库检索条款3.3的规范原文确认阈值
   预期：调用 episode_detail → 轨迹/视觉并行重算 → 知识库检索规范原文 → 输出判定报告【合格】，
   决策链引用条款号+实测值+阈值，反光段仅作观察项并给出「若提案生效」预演。

2. **评审会议（结构化决策协议）**
   > 针对提案 PROP-2026-001，发起评审会议并给我分歧地图
   预期：调用 collect_review_memos → 数据质量工程师/算法工程师/采集组长三角色基于证据
   episode 数据事实**独立**出具评审意见（支持/有条件支持/有条件支持）→ 智能体汇总
   分歧地图（共识项/真分歧/风险盲区/跨角色条件）呈报质检主管。

3. **人工决策（决议含验收断言）**
   > 我是质检主管王工。综合分歧地图：共识是条款3.5确有必要；条件是同步整改3号工位灯光
   > 并给一周过渡期。我确认将提案 PROP-2026-001 并入缺陷本体
   预期：智能体复述决议要点 → confirm_proposal → DT-05 并入本体（4→5种），
   决议附带 decision_acceptance 验收断言（机器可校验的生效预期）。

4. **决议验收（可进化验证）**
   > 按决议验收断言，重判证据episode EP-011 和 EP-013，比对判定结果与断言预期
   预期：EP-011 判【需补采】（非关键段反光→局部补采）、EP-013 判【不合格】
   （关键段反光→依据4.3整条重采），输出验收结论：判定结果与断言预期一致。
   **同一数据、同一智能体，判定与处置随本体进化而改变，且决议可被机器校验。**

5. **进化质检台（功能页面，评委可自助查看）**
   ops-platform 菜单「功能 → 进化质检台」或「质检决策中心 → 进入进化质检台」（/qc-evolution）。
   左侧目录六步切换，每一步顶部标注「INPUT 输入 / PROCESS 处理 / OUTPUT 产出」：
   ①智能体质检（三类证据 + 条款比对 + Nexent 执行面板）
   ②发现异常（质量曲线 + 关节轨迹共用时间轴，琥珀反光区/关键段/双阈值，可切换 EP-011/013）
   ③提案评审（三视角意见 + 核心分歧地图）
   ④人工决策（主管回执 + 批准/建议分列 + 三事件时间线）
   ⑤规则生效（新旧规则并排 + DT-05 条目 + 修订关联链）
   ⑥重判验收（原判/预期/实际/决策，EP-012 如实"待复检"，点击行回跳②步定位证据）
   数据集已扩充至30条episode（新批次按V2口径质检）。原 /demo.html 链接自动 302 跳转到 /qc-evolution（同一功能页面）；Nexent 实时对话作为左侧第 7 个目录项内嵌。

完整演示话术与录屏分镜见 `演示视频分镜脚本.md`。

**演示后重置**（恢复初始 pending 状态，持久备份，重启不丢）：
```bash
cp /home/ma-user/work/embodied-qc/data/ontology.initial.json /home/ma-user/work/embodied-qc/data/ontology.json
# 或完全重建（固定种子，完全可复现）：
cd /home/ma-user/work/embodied-qc && /home/ma-user/work/nexent/backend/.venv/bin/python scripts/gen_dataset.py
```

## 八、换环境部署清单（稳定性审计结论）

本项目已通过**全量冷启动循环测试**（stop_all.sh 全停 → start_all.sh 一键拉起 → 12 项服务全绿 → 智能体对话正常）。换到新环境时按此清单核对：

| # | 环境假设 | 位置 | 换环境动作 |
|---|---|---|---|
| 1 | 前端 API 地址硬编码 `localhost:5013` | 前端构建产物 | 若通过域名/IP 访问：设 `NEXT_PUBLIC_API_URL` 后重新 `npm run build`；同机端口转发访问则无需改 |
| 2 | MCP 注册 URL `localhost:8765` | Nexent MCP 服务配置 | Nexent 与 ops-platform 必须同机部署；分机部署时改为 ops-platform 所在主机地址 |
| 3 | 知识库内部索引名 `2-e01b...` | DB `ag_tool_instance_t`（tool_id=19 的 params） | **重建知识库后索引名会变**：用 `GET /api/indices` 取新索引名，更新该 params 的 `index_names` |
| 4 | 出网代理 `proxy-notebook.modelarts.com:8083` | `nexent-infra/env/nexent.env` | ModelArts 环境保留；直连环境删除 HTTP_PROXY/HTTPS_PROXY 两行 |
| 5 | 密钥（DB/ES/MinIO/JWT/ModelArts API Key） | `nexent.env`（模板已脱敏） | 从 `nexent.env.example` 复制并填真实值 |
| 6 | NLTK 分句资源 | `nexent-infra/services/nltk_data/` | 全新部署时执行 `nltk.download('punkt_tab', download_dir=<该路径>)`，否则 docx/md 解析失败 |
| 7 | ES 安全认证关闭 | ES `config/elasticsearch.yml` | 本项目 SDK 走 API Key 通道未配，保持 `xpack.security.enabled: false`；生产环境需为 SDK 配 `ELASTICSEARCH_API_KEY` |
| 8 | Nexent 源码补丁 | `nexent-local-patch.diff` | 代理环境必须应用（trust_env 4 处）；直连环境可不应用 |
| 9 | 智能体/知识库/Skill 配置 | Nexent DB | 配置随 DB 持久；全新环境需按第四节重新创建（或直接恢复 PG 数据目录） |

**冷启动验证方法**（任何环境部署后执行一次）：
```bash
bash nexent-infra/scripts/stop_all.sh && sleep 5 && bash nexent-infra/scripts/start_all.sh
# 预期：12 项服务全部 [OK]（健康检查自带 120s 就绪等待，慢启动不会误报）
```

## 五、验证要点（评委可核查）

- **多模态异构数据识别**：trajectory_analysis（14关节轨迹流）与 vision_analysis（逐帧视觉跟踪流）分别重算，重算值=存储值
- **检索-推理双驱动**：报告引用知识库规范原文（[[a1]]）与值班交接记录（[[a2]]）
- **可追溯决策链**：每个结论 = 条款号 + 实测值 + 阈值
- **本体持续更新**：confirm_proposal 写操作需人工授权，确认即生效
- **平台运行**：智能体在 Nexent 平台创建/编排/执行，MCP 工具经标准协议接入

## 六、常见问题

| 现象 | 处理 |
|---|---|
| 对话报 "Agent execution failed" | 检查 runtime :5014 日志 `/home/ma-user/work/nexent-data/logs/runtime.log` |
| 工具调用 Forbidden | 确认 tool_instance 绑定在 version_no=0 和 1 都存在（见 DB `ag_tool_instance_t`） |
| 知识库检索被过滤 | tool_id=19 的 params 需 `{"index_names": ["2-e01b0dc90bf340ab80048171b82977fe"]}`（内部索引名） |
| docx 解析失败 | NLTK 资源：`nltk.download('punkt_tab', download_dir=.../nltk_data)` |
| 模型 401 | ModelArts API Key 过期，在 Nexent 模型管理更新（DB `model_record_t`） |

## 七、交付物清单

- 开发设计文档：`ICT/开发设计文档-示教数据质检决策助手.docx`
- 代码附件：`ICT/代码附件-示教数据质检决策助手.tar.gz`（数据管道/MCP工具/Skill/部署脚本，env 已脱敏）
