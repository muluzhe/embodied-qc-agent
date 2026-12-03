# 真实环境证据索引

本目录保存决赛阶段在 Gitee.AI 沐曦算力环境产生的**脱敏证据**。所有公开文件不得包含访问令牌、密码、完整容器标识、私有地址或可复用凭据。

| 文件 | 内容 | 状态 |
|---|---|---|
| `environment.txt` | C500 64GB、驱动、MACA、MX-SMI、Python 和 Git 环境指纹 | 已采集 |
| `real-install-test-20260718.txt` | 真实实例安装、隔离环境依赖检查、单元测试与 Ruff 结果 | 已通过 |
| `real-readonly-failure-20260718.txt` | `mx-smi 2.2.6` JSON 假设导致的真机失败与日志哈希 | 已定位并修复；保留为回归链路起点 |
| `real-readonly-success-20260718.txt` | 同一真实 C500 上的修复部署、10 项测试、GPU 状态与诊断复测 | 已通过 |
| `real-issue7-readonly-success-20260718.txt` | Issue #7 异常 JSON 回退、15 项测试及真实 C500 只读复测 | 已通过 |
| `gitee-model-probe-*.public.jsonl` | 单轮真实模型 ID、延迟、Token 与哈希证据 | 待在真实 Gitee.AI 资源包采集 |
| `gitee-benchmark-*/manifest.json`、`events.jsonl`、`summary.public.json` | 30 次模型基准计划、逐请求哈希链与可复算汇总 | 代码回归 `202 passed, 2 skipped`；Windows 跳过项须在 Linux/C500 零跳过复跑；真实调用待采集 |
| 受控交付包中的平台回执/截图 | 沐曦资源包或用量页面、调用时间与平台侧请求线索 | 待采集；不进入公开仓库，只在报告中登记 SHA-256 |

## 证据原则

- 失败记录与成功记录同时保留，避免只展示选择性结果。
- 文档中的数值必须能追溯到原始日志、命令和 SHA-256。
- `mock` 数据不得进入真实调用性能结论。
- 公开仓库只保存脱敏副本；原始日志保存在受控交付包中。
- 模型证据必须使用 `.public.jsonl` 后缀并通过严格字段 allowlist、类型/长度校验和凭据 canary；原始提示词、响应、request ID 和异常正文不得落盘。
- 每次探针在任何 SDK/网络操作前原子预留一个新文件；已存在即停止且不发请求。
- 成功证据必须绑定完整 40 位干净 commit，并保存同次 `mx-smi` 输出哈希、C500 名称、65536 MiB 和 MX-SMI 版本；服务端模型 ID、精确 marker 和 `finish_reason=stop` 缺一不可。
- 探针不自动加载 `.env`，只把进程环境中的凭据标记为 `process_environment`；公开记录保存无密钥请求/重试参数及 Python、OpenAI SDK、HTTPX 精确版本。
- 准备提交前运行 `python scripts/validate_public_evidence.py`；该脚本重新执行严格 schema 和规范化检查，防止手工编辑绕过写入器。
- 公开哈希记录不能单独证明沐曦资源包消费；决赛受控交付包还须保存平台侧资源包/用量回执或截图，并用时间、run ID、commit 与 SHA-256 建立映射。
- 重试成功的 `attempts` 是聚合次数，平台侧私有日志还须枚举物理请求；Token 用量缺失的成功样本只能证明连通性，不能进入 Token 性能统计。
- 单次探针只证明连通性和一次调用延迟，不得包装为吞吐量或稳定性基准。
- 30 次官方基准固定串行、无预热、无重试、最多 30 个物理请求；每次请求必须先持久化 write-ahead 事件，崩溃样本只能标记 `indeterminate`，不得重发。
- 只有通过完整事件哈希链、运行前后同一 commit/C500/SDK 指纹校验的 `run_finished` 才能生成公开摘要；p50/p95/p99 使用 nearest-rank，成功率分母固定为 30。
- Token 用量没有覆盖全部有效成功样本时，摘要必须将 Token 总量和 TPS 保留为 `null`；中止运行不得发布 verified summary。
- 出现 `indeterminate` 样本时 active-span 与请求吞吐量也必须为 `null`，避免把人工恢复停机包装成模型性能。
- 当前 manifest/event 绑定 init、运行前、运行后的 `mx-smi` SHA-256，但尚未自动保存对应原文；在补齐同次脱敏原文前，哈希只能作为环境绑定，不能单独作为可独立复算的硬件原像。
- 最终报告、PPT、视频和仓库必须指向同一 tag/commit。

后续将在本目录补充 Gitee.AI 模型调用、30 次性能基准和最终环境校验材料。
