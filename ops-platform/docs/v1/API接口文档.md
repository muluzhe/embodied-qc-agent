# MetaX Ops Agent API 参考文档

> 本文档描述 `metax-gpu-ops-agent` 项目公共 REST API 的全部端点、请求/响应格式及使用示例。

---

## 目录

- [1. API 概述](#1-api-概述)
- [2. 端点总览](#2-端点总览)
- [3. 端点详细说明](#3-端点详细说明)
  - [3.1 健康检查与系统状态](#31-健康检查与系统状态)
  - [3.2 节点与 GPU 监控](#32-节点与-gpu-监控)
  - [3.3 模型与数据集管理](#33-模型与数据集管理)
  - [3.4 训练与作业管理](#34-训练与作业管理)
  - [3.5 推理服务](#35-推理服务)
  - [3.6 Agent 摘要与 Evidence](#36-agent-摘要与-evidence)
  - [3.7 服务日志](#37-服务日志)
  - [3.8 认证](#38-认证)
  - [3.9 AI 配置](#39-ai-配置)
  - [3.10 AI 自主编排](#310-ai-自主编排)
- [4. 重点端点说明](#4-重点端点说明)
  - [4.1 训练提交流程（validate → submit）](#41-训练提交流程validate--submit)
  - [4.2 AI 配置端点（GET/POST /ai/config）](#42-ai-配置端点getpost-aiconfig)
  - [4.3 服务日志 SSE 流（/logs/{service}/stream）](#43-服务日志-sse-流logsservicestream)
  - [4.4 数据集/模型上传](#44-数据集模型上传)
- [5. 错误码说明](#5-错误码说明)
- [6. WebSocket / SSE 说明](#6-websocket--sse-说明)

---

## 1. API 概述

| 项目 | 说明 |
|---|---|
| **Base URL** | `http://<host>:<API_PORT>`，默认端口 `8007` |
| **框架** | FastAPI (uvicorn ASGI) |
| **API 文档 (Swagger)** | `http://localhost:8007/docs` |
| **数据格式** | JSON（`application/json`），文件上传为 `multipart/form-data` |
| **字符编码** | UTF-8 |
| **版本** | `0.1.0` |

### 认证方式

系统支持两层认证机制：

#### 方式一：Bearer Token（全局 API Token）

通过环境变量 `OPS_API_TOKEN` 配置。设置后，除 `/health`、`/auth/login`、`/auth/verify` 外的所有端点均需在请求头中携带 Token：

```http
Authorization: Bearer <OPS_API_TOKEN>
```

未设置 `OPS_API_TOKEN` 时，所有端点无需认证即可访问。

#### 方式二：用户名/密码登录（HMAC Token）

通过 `/auth/login` 接口使用用户名密码换取 HMAC Token，Token 有效期 24 小时。环境变量配置：

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `OPS_AUTH_USERNAME` | `admin` | 登录用户名 |
| `OPS_AUTH_PASSWORD` | `123` | 登录密码 |
| `OPS_AUTH_SECRET` | `metax-ops-agent-default-secret` | HMAC 签名密钥 |

### CORS

通过环境变量 `OPS_API_CORS_ORIGINS` 配置允许的跨域来源，逗号分隔。设置后启用 CORS 中间件：

```bash
OPS_API_CORS_ORIGINS=http://localhost:3001,https://example.com
```

启用后 `allow_credentials=True`，`allow_methods=["*"]`，`allow_headers=["*"]`。

---

## 2. 端点总览

### 健康检查与系统状态

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/health` | 健康检查 | 无需 |
| GET | `/mcp/status` | MCP 工具连接状态与功能列表 | Bearer Token |

### 节点与 GPU 监控

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/nodes` | 列出所有计算节点 | Bearer Token |
| GET | `/nodes/{node_id}/gpus` | 获取节点 GPU 列表（含富化信息） | Bearer Token |
| GET | `/nodes/{node_id}/system` | 获取节点系统指标（CPU/RAM/Disk/Net） | Bearer Token |
| GET | `/nodes/{node_id}/gpu-processes` | 获取 GPU 进程列表 | Bearer Token |
| GET | `/nodes/{node_id}/gpu-timeseries` | 获取 GPU 时序数据 | Bearer Token |
| GET | `/nodes/{node_id}/gpu-timeseries/stream` | GPU 指标 SSE 实时流 | Bearer Token |

### 模型与数据集管理

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/models` | 列出所有可用模型 | Bearer Token |
| GET | `/models/{model_id}` | 获取单个模型详情 | Bearer Token |
| GET | `/datasets` | 列出所有数据集 | Bearer Token |
| POST | `/upload/model` | 上传模型权重文件（.pt） | Bearer Token |
| POST | `/upload/dataset` | 上传数据集（.yaml/.zip） | Bearer Token |

### 训练与作业管理

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| POST | `/training/validate` | 校验训练参数（dry-run） | Bearer Token |
| POST | `/training/submit` | 提交训练作业 | Bearer Token |
| GET | `/jobs` | 列出训练作业 | Bearer Token |
| GET | `/jobs/{job_id}` | 获取作业详情 | Bearer Token |
| GET | `/jobs/{job_id}/logs` | 获取作业日志 | Bearer Token |
| GET | `/jobs/{job_id}/logs/stream` | 作业日志 SSE 实时流 | Bearer Token |
| POST | `/jobs/{job_id}/cancel` | 取消训练作业 | Bearer Token |
| GET | `/jobs/{job_id}/evidence` | 获取作业 Evidence 摘要 | Bearer Token |
| GET | `/jobs/{job_id}/metrics` | 获取训练指标数据（results.csv） | Bearer Token |

### 推理服务

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| POST | `/inference/images` | 提交图片推理 | Bearer Token |
| POST | `/inference/videos` | 提交视频推理 | Bearer Token |
| GET | `/inference/{inference_id}` | 查询推理状态 | Bearer Token |
| GET | `/inference/{inference_id}/result` | 获取推理结果 | Bearer Token |
| GET | `/inference/{inference_id}/annotation` | 获取标注图片 | Bearer Token |

### Agent 摘要与 Evidence

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| POST | `/agent/job-summary` | 生成推理 Agent 摘要 | Bearer Token |
| GET | `/evidence/{run_id}` | 获取 Evidence 汇总 | Bearer Token |

### 服务日志

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/logs/{service}` | 获取服务日志尾部 N 行 | Bearer Token |
| GET | `/logs/{service}/stream` | 服务日志 SSE 实时流 | Bearer Token |

### 认证

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| POST | `/auth/login` | 用户名密码登录 | 无需 |
| GET | `/auth/verify` | 验证 Token 有效性 | 无需 |

### AI 配置

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/ai/config` | 获取当前 AI/LLM 配置 | Bearer Token |
| POST | `/ai/config` | 更新 AI/LLM 配置（运行时生效） | Bearer Token |

### AI 自主编排

| 方法 | 路径 | 功能 | 认证 |
|---|---|---|---|
| GET | `/orchestration/presets` | 获取预设编排目标 | Bearer Token |
| POST | `/orchestration/run` | 启动 AI 自主编排任务 | Bearer Token |
| GET | `/orchestration/{task_id}` | 查询编排任务状态 | Bearer Token |
| GET | `/orchestration/` | 列出所有编排任务 | Bearer Token |

---

## 3. 端点详细说明

### 3.1 健康检查与系统状态

#### GET `/health`

健康检查端点，无需认证。

**响应示例：**

```json
{
  "status": "ok",
  "service": "metax-gpu-ops-agent",
  "version": "0.1.0",
  "data_source": "ssh-metax",
  "is_mock": false,
  "checked_at": "2026-08-06T10:00:00Z"
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `status` | string | `"ok"` 或 `"degraded"` |
| `service` | string | 服务名称 |
| `version` | string | API 版本号 |
| `data_source` | string | 数据源标签（如 `ssh-metax`、`mock`） |
| `is_mock` | boolean | 是否为 mock 模式 |
| `checked_at` | datetime | 检查时间（ISO 8601 UTC） |

---

#### GET `/mcp/status`

获取 MCP Server 连接状态及可用工具列表。

**响应示例：**

```json
{
  "connected": true,
  "mode": "direct",
  "server_url": "http://127.0.0.1:8765/mcp",
  "tools": [
    {"name": "get_gpu_status", "category": "GPU 监控", "description": "获取 GPU 状态"},
    {"name": "diagnose_gpu", "category": "GPU 监控", "description": "异常诊断"},
    {"name": "list_containers", "category": "容器管理", "description": "列出容器"},
    {"name": "submit_job", "category": "作业管理", "description": "提交作业"},
    {"name": "submit_yolo_training", "category": "YOLO 训练", "description": "提交 YOLO 训练"},
    {"name": "run_yolo_inference", "category": "推理", "description": "图片推理"}
  ]
}
```

---

### 3.2 节点与 GPU 监控

#### GET `/nodes`

列出所有计算节点。

**响应示例：**

```json
{
  "nodes": [
    {
      "node_id": "local-c500",
      "name": "MetaX C500 节点",
      "status": "healthy",
      "mode": "ssh-metax",
      "is_mock": false,
      "gpu_count": 4,
      "source": "mx-smi",
      "checked_at": "2026-08-06T10:00:00Z"
    }
  ],
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/nodes/{node_id}/gpus`

获取指定节点的 GPU 列表，包含通过 `mx-smi` 富化的 fan speed、PCIe、clocks、power state 等扩展字段。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `node_id` | string | 节点 ID |

**响应示例：**

```json
{
  "node_id": "local-c500",
  "gpus": [
    {
      "device_index": 0,
      "name": "MetaX C500",
      "utilization_percent": 45.2,
      "memory_used_gb": 8.5,
      "memory_total_gb": 32.0,
      "temperature_c": 65,
      "power_w": 120.5,
      "source": "mx-smi",
      "sampled_at": "2026-08-06T10:00:00Z",
      "fan_speed_rpm": 2400,
      "fan_speed_pwm": 60,
      "pcie_speed": "8.0 GT/s",
      "pcie_width": "x16",
      "pcie_rx_mbs": 512.3,
      "pcie_tx_mbs": 128.7,
      "power_state": "xcore: Active; mem: Active",
      "clocks": {"XCORE_CLK": 1125, "MEM_CLK": 1600}
    }
  ],
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/nodes/{node_id}/system`

获取节点系统指标（CPU、内存、Swap、磁盘、网络）。

**响应示例：**

```json
{
  "node_id": "local-c500",
  "cpu_percent": 35.6,
  "cpu_count": 8,
  "cpu_model": "Intel Xeon Platinum 8378A",
  "cpu_load_avg": [0.52, 0.48, 0.45],
  "ram_total_gb": 64.0,
  "ram_used_gb": 28.5,
  "ram_percent": 44.5,
  "swap_total_gb": 4.0,
  "swap_used_gb": 0.2,
  "swap_percent": 5.0,
  "disk_total_gb": 50.0,
  "disk_used_gb": 22.3,
  "disk_percent": 44.6,
  "data_disk_total_gb": 100.0,
  "data_disk_used_gb": 45.2,
  "data_disk_percent": 45.2,
  "net_rx_mb": 1024.5,
  "net_tx_mb": 512.3,
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/nodes/{node_id}/gpu-processes`

获取 GPU 上运行的进程列表（通过 `mx-smi --show-process` 解析）。

**响应示例：**

```json
{
  "node_id": "local-c500",
  "processes": [
    {
      "pid": 12345,
      "gpu_instance": "0",
      "name": "python",
      "memory_mib": 8192
    }
  ],
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/nodes/{node_id}/gpu-timeseries`

获取 GPU 时序监控数据。

**查询参数：**

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `window_minutes` | int | `5` | 时间窗口（分钟），允许 `5` 或 `15` |

**响应示例：**

```json
{
  "node_id": "local-c500",
  "interval_seconds": 2,
  "window_minutes": 5,
  "points": [
    {
      "sampled_at": "2026-08-06T10:00:00Z",
      "gpus": [
        {
          "device_index": 0,
          "name": "MetaX C500",
          "utilization_percent": 45.2,
          "memory_used_gb": 8.5,
          "memory_total_gb": 32.0,
          "temperature_c": 65,
          "power_w": 120.5,
          "source": "mx-smi",
          "sampled_at": "2026-08-06T10:00:00Z"
        }
      ],
      "source": "mx-smi"
    }
  ],
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/nodes/{node_id}/gpu-timeseries/stream`

GPU 指标 SSE 实时流，每 2 秒采样并推送一次。详见 [6. WebSocket / SSE 说明](#6-websocket--sse-说明)。

---

### 3.3 模型与数据集管理

#### GET `/models`

列出所有可用模型，包括预训练模型和训练产出的 `best.pt`。

**响应示例：**

```json
{
  "models": [
    {
      "model_id": "yolo11n",
      "name": "yolo11n",
      "task": "detect",
      "format": "pytorch",
      "path": "yolo11n.pt",
      "filename": "yolo11n.pt",
      "size_bytes": 5613764,
      "sha256": "a1b2c3...",
      "metrics": {},
      "created_at": "2026-08-06T03:45:00Z",
      "demo_ready": true,
      "readiness": "demo_ready",
      "source_type": "pretrained"
    }
  ],
  "total": 1,
  "source_root": "/data/ultralytics",
  "collected_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/models/{model_id}`

获取单个模型详情。`model_id` 可为模型 ID 或模型名称。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `model_id` | string | 模型 ID 或名称 |

**响应：** `ModelRecord` 结构体，字段同 `/models` 返回的单个模型项。

---

#### GET `/datasets`

列出所有可用数据集，扫描常见路径下的 `data.yaml` / `dataset.yaml`。

**响应示例：**

```json
[
  {"id": "coco8", "name": "coco8", "path": "/data/ultralytics/datasets/coco8"},
  {"id": "hand_pose", "name": "hand_pose", "path": "/data/datasets/hand_pose"}
]
```

---

#### POST `/upload/model`

上传模型权重文件。仅允许 `.pt` 文件，自动防止路径穿越。

**请求：** `multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `file` | file | 是 | 模型权重文件（`.pt`） |

**响应示例：**

```json
{
  "name": "yolo11n-custom",
  "path": "/data/ultralytics/yolo11n-custom.pt",
  "size": 5613764
}
```

**错误响应：**

| HTTP 状态码 | 说明 |
|---|---|
| 400 | 文件非 `.pt` 格式或文件名无效 |
| 403 | 目标目录不可写 |
| 500 | 保存文件失败 |

---

#### POST `/upload/dataset`

上传数据集，支持 `.yaml`/`.yml` 配置文件或 `.zip` 压缩包（含图片+标签+yaml）。

**请求：** `multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `file` | file | 是 | 数据集文件（`.yaml`/`.yml`/`.zip`） |

**响应示例（ZIP 上传）：**

```json
{
  "id": "my-dataset",
  "path": "/data/datasets/my-dataset/data.yaml",
  "size": 10485760,
  "files": 150,
  "type": "zip"
}
```

**响应示例（YAML 上传）：**

```json
{
  "id": "my-dataset",
  "path": "/data/datasets/my-dataset/data.yaml",
  "size": 256,
  "type": "yaml"
}
```

---

### 3.4 训练与作业管理

#### POST `/training/validate`

校验训练参数（dry-run），不实际启动训练。校验通过时签发 `confirmation_token`。

**请求体：** `TrainingForm`

```json
{
  "project_id": "yolo-demo",
  "dataset_id": "coco8",
  "base_model": "yolo11n",
  "task": "detect",
  "epochs": 100,
  "batch": 16,
  "imgsz": 640,
  "workers": 4,
  "device_mode": "single",
  "gpu_ids": [0],
  "output_name": "exp1",
  "amp": false,
  "extra_params": {}
}
```

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `project_id` | string | 是 | — | 项目 ID |
| `dataset_id` | string | 是 | — | 数据集 ID |
| `base_model` | string | 是 | — | 基础模型名称 |
| `task` | string | 否 | `detect`/`pose`/`segment`/`classify`/`obb` | 任务类型，默认 `detect` |
| `epochs` | int | 是 | 1–300 | 训练轮数 |
| `batch` | int | 是 | 1–64 | 批次大小 |
| `imgsz` | int | 是 | 320–960 | 图像尺寸 |
| `workers` | int | 是 | 0–16 | DataLoader 工作进程数 |
| `device_mode` | string | 否 | `auto`/`single`/`multi` | GPU 模式，默认 `single` |
| `gpu_ids` | int[] | 否 | — | GPU ID 列表，默认 `[0]` |
| `output_name` | string | 是 | — | 输出名称 |
| `amp` | boolean | 否 | — | 是否启用混合精度，默认 `false` |
| `extra_params` | object | 否 | — | 额外训练参数 |

**响应示例：**

```json
{
  "ok": true,
  "recipe_id": "yolo-demo-recipe",
  "node_id": "local-c500",
  "gpu_ids": [0],
  "dataset_id": "coco8",
  "base_model": "yolo11n",
  "output_alias": "exp1",
  "param_summary": "epochs=100 batch=16 imgsz=640 workers=4 amp=false mode=single",
  "resource_conflict": null,
  "write_impact": "none",
  "confirmation_token": "ct_abc123...",
  "errors": []
}
```

校验失败时 `ok` 为 `false`，`errors` 列出具体错误信息，`confirmation_token` 为 `null`。

---

#### POST `/training/submit`

提交训练作业。需先通过 `/training/validate` 获取 `confirmation_token`。

**请求体：** `TrainingSubmitRequest`

```json
{
  "form": {
    "project_id": "yolo-demo",
    "dataset_id": "coco8",
    "base_model": "yolo11n",
    "task": "detect",
    "epochs": 100,
    "batch": 16,
    "imgsz": 640,
    "workers": 4,
    "device_mode": "single",
    "gpu_ids": [0],
    "output_name": "exp1",
    "amp": false,
    "extra_params": {}
  },
  "confirmation_token": "ct_abc123...",
  "idempotency_key": "idem-20260806-001"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `form` | TrainingForm | 是 | 训练表单（同 validate 请求体） |
| `confirmation_token` | string | 是 | 由 validate 签发的确认令牌 |
| `idempotency_key` | string | 是 | 幂等键，防止重复提交 |

**响应示例：** `TrainingJob` 结构体，详见下方 `/jobs/{job_id}`。

---

#### GET `/jobs`

列出训练作业，支持按状态和关键词过滤。

**查询参数：**

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `status` | string | `null` | 按状态过滤（如 `running`、`succeeded`），`all` 或不传表示全部 |
| `query` | string | `null` | 模糊搜索关键词（匹配 job_id、project_id 等） |

**响应示例：**

```json
[
  {
    "job_id": "job-20260806-001",
    "status": "running",
    "project_id": "yolo-demo",
    "dataset_id": "coco8",
    "base_model": "yolo11n",
    "task": "detect",
    "output_name": "exp1",
    "node_id": "local-c500",
    "gpu_ids": [0],
    "progress_pct": 35.0,
    "epoch_current": 35,
    "epoch_total": 100,
    "loss": 0.4523,
    "created_at": "2026-08-06T10:00:00Z",
    "started_at": "2026-08-06T10:00:05Z",
    "ended_at": null,
    "duration_sec": 1200,
    "exit_code": null,
    "failure_reason": null,
    "is_mock": false,
    "data_source": "yolo_job_repository",
    "training_params": {"lr0": "0.01", "optimizer": "AdamW"}
  }
]
```

---

#### GET `/jobs/{job_id}`

获取单个作业详情。若 `training_params` 为空，会尝试从 `spec.json` 补充。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `job_id` | string | 作业 ID |

**响应：** `TrainingJob` 结构体（同上）。

**作业状态枚举：**

| 状态 | 说明 |
|---|---|
| `validating` | 校验中 |
| `rejected` | 校验拒绝 |
| `awaiting_confirmation` | 等待确认 |
| `queued` | 已入队 |
| `staging` | 准备中 |
| `running` | 运行中 |
| `succeeded` | 成功 |
| `failed` | 失败 |
| `canceling` | 取消中 |
| `canceled` | 已取消 |
| `unknown` | 未知 |

---

#### GET `/jobs/{job_id}/logs`

获取作业日志。若 MCP 返回空，则直接读取 `runner.log` 文件尾部 200 行。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `job_id` | string | 作业 ID |

**查询参数：**

| 参数 | 类型 | 默认值 | 约束 | 说明 |
|---|---|---|---|---|
| `after_event_id` | int | `0` | 0–1,000,000 | 从该 event ID 之后开始读取（断线续传） |

**响应示例：**

```json
{
  "job_id": "job-20260806-001",
  "event_id": 150,
  "lines": [
    "Epoch 35/100: loss=0.4523, lr=0.0098",
    "Epoch 36/100: loss=0.4498, lr=0.0097"
  ],
  "eof": true
}
```

---

#### GET `/jobs/{job_id}/logs/stream`

作业日志 SSE 实时流，每秒轮询新日志事件并推送。详见 [6. WebSocket / SSE 说明](#6-websocket--sse-说明)。

---

#### POST `/jobs/{job_id}/cancel`

取消训练作业。向进程组发送取消信号，状态转为 `canceling` → `canceled`。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `job_id` | string | 作业 ID |

**响应：** 更新后的 `TrainingJob` 结构体。

---

#### GET `/jobs/{job_id}/evidence`

获取作业 Evidence 摘要（用于可复现性验证）。

**响应示例：**

```json
{
  "job_id": "job-20260806-001",
  "commit": "a1b2c3d",
  "env_fingerprint": "c500-maca-1.0",
  "model_sha256": "abc123...",
  "result_sha256": "def456...",
  "is_mock": false
}
```

---

#### GET `/jobs/{job_id}/metrics`

读取训练结果 `results.csv`，返回指标数据。

**响应示例：**

```json
{
  "columns": ["epoch", "train/box_loss", "train/cls_loss", "metrics/mAP50"],
  "rows": [
    {"epoch": "1", "train/box_loss": "0.8523", "train/cls_loss": "0.4521", "metrics/mAP50": "0.234"},
    {"epoch": "2", "train/box_loss": "0.7891", "train/cls_loss": "0.4123", "metrics/mAP50": "0.287"}
  ],
  "path": "/data/ultralytics/runs/yolo-demo/exp1/results.csv"
}
```

若 `results.csv` 不存在，返回 `{"columns": [], "rows": [], "error": "results.csv not found"}`。

---

### 3.5 推理服务

#### POST `/inference/images`

提交图片推理任务。异步执行，返回 `202 Accepted`。

**请求：** `multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `model_id` | string (Form) | 是 | 模型 ID |
| `image` | file (File) | 是 | 图片文件，最大 **10 MB** |

**响应示例（202）：**

```json
{
  "inference_id": "inf-abc123",
  "model_id": "yolo11n",
  "task": "detect",
  "media_type": "image",
  "status": "queued",
  "progress_percent": 100,
  "filename": "test.jpg",
  "input_sha256": "a1b2c3...",
  "created_at": "2026-08-06T10:00:00Z",
  "finished_at": null,
  "error_code": null
}
```

---

#### POST `/inference/videos`

提交视频推理任务。异步执行，返回 `202 Accepted`。

**请求：** `multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `model_id` | string (Query/Form) | 是 | 模型 ID |
| `video` | file (File) | 是 | 视频文件，最大 **100 MB** |

**响应：** 同 `InferenceRequest` 结构体，`media_type` 为 `"video"`。

---

#### GET `/inference/{inference_id}`

查询推理任务状态。自动在图片推理和视频推理存储中查找。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `inference_id` | string | 推理任务 ID |

**响应：** `InferenceRequest` 结构体。

---

#### GET `/inference/{inference_id}/result`

获取推理结果，包含检测框、延迟、标注信息等。

**响应示例：**

```json
{
  "inference_id": "inf-abc123",
  "model_id": "yolo11n",
  "task": "detect",
  "input_sha256": "a1b2c3...",
  "result_sha256": "d4e5f6...",
  "latency_ms": 45.3,
  "detections": [
    {"class": "person", "confidence": 0.95, "bbox": [100, 200, 50, 80]}
  ],
  "annotation_available": true,
  "annotation_media_type": "image/jpeg",
  "annotation_alias": "inf-abc123-annot.jpg",
  "frames_processed": null,
  "created_at": "2026-08-06T10:00:00Z",
  "finished_at": "2026-08-06T10:00:01Z"
}
```

---

#### GET `/inference/{inference_id}/annotation`

获取标注后的图片（带检测框可视化），返回 `image/jpeg` 文件流。

**响应：** `FileResponse`（`media_type: image/jpeg`）

---

### 3.6 Agent 摘要与 Evidence

#### POST `/agent/job-summary`

为指定推理任务生成 Agent 摘要，聚合事实和来源引用。

**请求体：**

```json
{
  "inference_id": "inf-abc123"
}
```

**响应示例：**

```json
{
  "inference_id": "inf-abc123",
  "facts": [
    {
      "key": "detection_count",
      "value": "15",
      "source": "inference_result",
      "observed_at": "2026-08-06T10:00:01Z"
    }
  ],
  "source_refs": ["inference://inf-abc123", "model://yolo11n"],
  "generated_at": "2026-08-06T10:00:02Z"
}
```

---

#### GET `/evidence/{run_id}`

获取指定 run 的 Evidence 汇总，包含模型、推理、GPU 快照等完整证据链。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `run_id` | string | 运行 ID |

**响应示例：**

```json
{
  "run_id": "run-001",
  "model": { "model_id": "yolo11n", "name": "yolo11n", "task": "detect", "..." : "..." },
  "inference": { "inference_id": "inf-abc123", "status": "succeeded", "..." : "..." },
  "result": { "latency_ms": 45.3, "detections": [], "..." : "..." },
  "gpu_source": "mx-smi",
  "gpu_snapshot": [],
  "collected_at": "2026-08-06T10:00:02Z"
}
```

---

### 3.7 服务日志

#### GET `/logs/{service}`

获取服务日志的尾部 N 行。

**路径参数：**

| 参数 | 类型 | 可选值 | 说明 |
|---|---|---|---|
| `service` | string | `mcp`/`api`/`web`/`deploy` | 服务名称 |

**查询参数：**

| 参数 | 类型 | 默认值 | 约束 | 说明 |
|---|---|---|---|---|
| `tail` | int | `200` | 1–5000 | 返回尾部行数 |

**响应示例：**

```json
{
  "service": "api",
  "lines": ["INFO:     127.0.0.1 - \"GET /health\" 200 OK", "INFO:     Application startup complete."],
  "total": 1500
}
```

---

#### GET `/logs/{service}/stream`

服务日志 SSE 实时流，每 0.5 秒检查日志文件增量并推送新行。详见 [6. WebSocket / SSE 说明](#6-websocket--sse-说明)。

---

### 3.8 认证

#### POST `/auth/login`

用户名密码登录，返回 HMAC Token。

**请求体：**

```json
{
  "username": "admin",
  "password": "123"
}
```

**响应示例：**

```json
{
  "token": "a1b2c3...:1786010964:admin",
  "username": "admin"
}
```

Token 格式为 `HMAC-SHA256(secret, username:timestamp):timestamp:username`，有效期 24 小时。

**错误响应：**

| HTTP 状态码 | 说明 |
|---|---|
| 400 | 无效的请求体 |
| 401 | 用户名或密码错误 |

---

#### GET `/auth/verify`

验证 Token 有效性。

**请求头：**

```http
Authorization: Bearer <token>
```

**响应示例：**

```json
{
  "valid": true,
  "username": "admin"
}
```

---

### 3.9 AI 配置

#### GET `/ai/config`

获取当前 AI/LLM 配置。API Key 做脱敏处理（仅显示前 8 位和后 4 位）。

**响应示例：**

```json
{
  "api_key": "XRHEQEYW...WCXA",
  "api_key_configured": true,
  "model": "InternVL3-78B",
  "api_base": "https://ai.gitee.com/v1",
  "provider": "gitee"
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `api_key` | string | 脱敏后的 API Key（或 `"已配置"` / 空串） |
| `api_key_configured` | boolean | 是否已配置 API Key |
| `model` | string | LLM 模型名称 |
| `api_base` | string | LLM API 基础 URL |
| `provider` | string | LLM 提供方（`gitee`/`internlm`/`openai`/`deepseek`） |

---

#### POST `/ai/config`

更新 AI/LLM 配置，运行时即时生效（写入 `os.environ`）。

**请求体：**

```json
{
  "api_key": "NEW_API_KEY_VALUE",
  "model": "InternVL3-78B",
  "api_base": "https://ai.gitee.com/v1",
  "provider": "gitee"
}
```

所有字段均为可选，仅传入的字段会被更新。

**响应示例：**

```json
{
  "ok": true,
  "updated": ["api_key", "model"]
}
```

---

### 3.10 AI 自主编排

#### GET `/orchestration/presets`

获取预设编排目标列表。

**响应示例：**

```json
{
  "presets": {
    "gpu_inspect": "查询当前所有 GPU 的状态，包括利用率、显存、温度。如果有异常，诊断原因并给出建议。",
    "training_full": "在 coco8 数据集上训练 yolo11n 模型，epochs=1, batch=1, imgsz=640。完整流程：先查询 GPU 状态，然后校验训练参数，提交训练，监控训练进度直到完成，最后验证模型已登记。",
    "inference_test": "查询可用的 YOLO 模型列表，选择一个模型执行推理测试，验证推理结果正确。",
    "gpu_diagnose": "查询 GPU 状态并执行诊断，报告任何异常（高温、OOM、闲置）。"
  }
}
```

---

#### POST `/orchestration/run`

启动 AI 自主编排任务。任务在后台异步执行，AI 自主规划并调用 MCP 工具完成目标。

**请求体：**

```json
{
  "goal": "查询当前所有 GPU 的状态，包括利用率、显存、温度。",
  "max_iterations": 20
}
```

| 字段 | 类型 | 必填 | 约束 | 默认值 | 说明 |
|---|---|---|---|---|---|
| `goal` | string | 是 | — | — | 自然语言目标描述 |
| `max_iterations` | int | 否 | 1–50 | `20` | 最大迭代轮数 |

**响应示例：**

```json
{
  "task_id": "a1b2c3d4e5f6...",
  "goal": "查询当前所有 GPU 的状态...",
  "status": "running",
  "started_at": "2026-08-06T10:00:00Z"
}
```

---

#### GET `/orchestration/{task_id}`

查询编排任务状态。

**路径参数：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `task_id` | string | 任务 ID |

**响应示例：**

```json
{
  "task_id": "a1b2c3d4e5f6...",
  "goal": "查询当前所有 GPU 的状态...",
  "status": "completed",
  "success": true,
  "summary": "已查询 4 块 GPU，全部正常。",
  "total_iterations": 3,
  "duration_sec": 12.5,
  "steps": [
    {
      "iteration": 1,
      "thought": "需要先调用 get_gpu_status 获取 GPU 状态...",
      "tool_name": "get_gpu_status",
      "tool_args": {},
      "result": "GPU 0: util=45%, mem=8.5/32GB...",
      "error": null,
      "timestamp": "2026-08-06T10:00:01Z"
    }
  ],
  "started_at": "2026-08-06T10:00:00Z",
  "ended_at": "2026-08-06T10:00:12Z",
  "error": null
}
```

---

#### GET `/orchestration/`

列出所有编排任务（内存存储，进程级）。

**响应：** `OrchestrationStatusResponse[]` 数组。

---

## 4. 重点端点说明

### 4.1 训练提交流程（validate → submit）

训练采用**两步提交模式**，确保参数校验通过后才执行有副作用的训练启动：

```
┌─────────────────┐     ┌──────────────────────┐     ┌──────────────────┐
│  POST /training  │     │  POST /training       │     │  GET /jobs/{id}   │
│  /validate       │ ──► │  /submit              │ ──► │  /logs/stream     │
│  (dry-run)       │     │  (启动训练)            │     │  (监控进度)        │
└─────────────────┘     └──────────────────────┘     └──────────────────┘
        │                         │
        │  返回                   │  返回
        ▼                         ▼
  confirmation_token        job_id (TrainingJob)
```

**步骤 1 — 校验参数：**

```bash
curl -X POST http://localhost:8007/training/validate \
  -H "Content-Type: application/json" \
  -d '{
    "project_id": "yolo-demo",
    "dataset_id": "coco8",
    "base_model": "yolo11n",
    "task": "detect",
    "epochs": 50,
    "batch": 8,
    "imgsz": 640,
    "workers": 4,
    "device_mode": "single",
    "gpu_ids": [0],
    "output_name": "exp1"
  }'
```

校验通过后响应中包含 `confirmation_token`。若校验失败，`ok` 为 `false`，`errors` 列出原因（如 `job_repository_unavailable`、`training_execution_not_configured`）。

**步骤 2 — 提交训练：**

```bash
curl -X POST http://localhost:8007/training/submit \
  -H "Content-Type: application/json" \
  -d '{
    "form": { /* 同上 */ },
    "confirmation_token": "ct_abc123...",
    "idempotency_key": "idem-20260806-001"
  }'
```

`idempotency_key` 保证幂等性，相同 key 的重复请求不会创建新作业。

**步骤 3 — 监控进度：**

通过 `GET /jobs/{job_id}` 轮询状态，或通过 `GET /jobs/{job_id}/logs/stream` SSE 实时获取日志。

---

### 4.2 AI 配置端点（GET/POST /ai/config）

AI 配置端点允许在运行时动态更新 LLM 配置，无需重启服务。

**读取当前配置：**

```bash
curl http://localhost:8007/ai/config
```

**更新配置：**

```bash
curl -X POST http://localhost:8007/ai/config \
  -H "Content-Type: application/json" \
  -d '{
    "api_key": "NEW_TOKEN",
    "model": "InternVL3-78B"
  }'
```

更新操作直接写入 `os.environ`，同时设置 `LLM_*` 和 `GITEE_AI_*` 环境变量，对后续所有 LLM 调用即时生效。相关环境变量：

| 环境变量 | 说明 |
|---|---|
| `LLM_API_KEY` / `GITEE_AI_API_KEY` | LLM API 密钥 |
| `LLM_MODEL` / `GITEE_AI_MODEL` | 模型名称 |
| `LLM_API_BASE` | API 基础 URL，默认 `https://ai.gitee.com/v1` |
| `LLM_PROVIDER` | 提供方，默认 `gitee` |

---

### 4.3 服务日志 SSE 流（/logs/{service}/stream）

通过 Server-Sent Events 实时推送服务日志增量，适用于前端日志面板实时展示。

**支持的 service 值：**

| service | 日志文件 | 说明 |
|---|---|---|
| `mcp` | `mcp.log` | MCP Server 日志 |
| `api` | `api.log` | API 后端日志 |
| `web` | `web.log` | Web 前端构建日志 |
| `deploy` | `deploy.log` | 部署日志 |

**连接示例（JavaScript EventSource）：**

```javascript
const es = new EventSource("http://localhost:8007/logs/api/stream");

es.onmessage = (event) => {
  const data = JSON.parse(event.data);
  if (data.eof) {
    console.log("日志流结束");
    es.close();
  } else {
    console.log(data.line);  // 新日志行
  }
};
```

**SSE 事件格式：**

```
data: {"line": "INFO:     127.0.0.1 - \"GET /health\" 200 OK"}\n\n
data: {"line": "INFO:     Application startup complete."}\n\n
```

**机制说明：**

- 每 0.5 秒检查日志文件增量（基于文件 offset）
- 检测到文件截断/轮转时自动重置 offset
- 连续 600 次（约 5 分钟）无新数据时发送 `{"eof": true}` 并关闭连接
- 响应头包含 `Cache-Control: no-cache`、`Connection: keep-alive`、`X-Accel-Buffering: no`

---

### 4.4 数据集/模型上传

#### 模型上传

仅接受 `.pt` 文件，保存到 `METAX_YOLO_MODELS_ROOT`（默认 `/data/ultralytics`）。

```bash
curl -X POST http://localhost:8007/upload/model \
  -F "file=@/path/to/yolo11n-custom.pt"
```

安全措施：
- 文件名通过 `os.path.basename()` 处理，防止路径穿越
- 仅允许 `.pt` 后缀
- 空文件名或 `.pt` 文件名被拒绝

#### 数据集上传

支持两种格式：

**上传 ZIP 压缩包**（含图片+标签+yaml）：

```bash
curl -X POST http://localhost:8007/upload/dataset \
  -F "file=@/path/to/my-dataset.zip"
```

ZIP 文件解压到 `/data/datasets/<name>/`，自动查找 `data.yaml`。

**上传 YAML 配置文件**：

```bash
curl -X POST http://localhost:8007/upload/dataset \
  -F "file=@/path/to/data.yaml"
```

YAML 文件保存到 `/data/datasets/<name>/data.yaml`。

---

## 5. 错误码说明

### HTTP 状态码

| 状态码 | 说明 | 触发场景 |
|---|---|---|
| `200` | 成功 | 正常请求 |
| `202` | 已接受 | 异步推理任务提交 |
| `400` | 请求无效 | 参数缺失/格式错误、不支持的文件类型 |
| `401` | 未认证 | Token 无效或缺失（`invalid_token`）、用户名密码错误 |
| `403` | 禁止访问 | 目标目录不可写 |
| `404` | 资源不存在 | 节点/模型/作业/推理未找到 |
| `409` | 冲突 | 推理任务冲突、作业状态冲突 |
| `415` | 不支持的媒体类型 | 图片/视频格式无效或超限 |
| `422` | 参数校验失败 | 训练参数超出约束范围 |
| `500` | 服务器内部错误 | 文件保存失败、未知异常 |
| `503` | 服务不可用 | GPU 数据不可用、作业仓库未配置、系统指标不可用 |

### 业务错误码

| 错误码 | HTTP 状态码 | 说明 |
|---|---|---|
| `node_not_found` | 404 | 节点不存在 |
| `model not found` | 404 | 模型不存在 |
| `inference not found` | 404 | 推理任务不存在 |
| `annotation not found` | 404 | 标注图片不存在 |
| `job_not_found` | 404 | 作业不存在 |
| `task_not_found` | 404 | 编排任务不存在 |
| `job_repository_unavailable` | 503 | 作业仓库未配置 |
| `training_execution_not_configured` | 409 | 训练执行器未装配 |
| `job_conflict` | 409 | 作业冲突 |
| `invalid_job_transition` | 409 | 非法作业状态转换 |
| `submit_failed` | 503 | 提交训练失败 |
| `job_log_unavailable` | 503 | 作业日志不可用 |
| `invalid_arguments` | 422 | 参数校验失败 |
| `invalid_token` | 401 | API Token 无效 |
| `GPU data unavailable` | 503 | GPU 数据不可用 |
| `system metrics unavailable` | 503 | 系统指标不可用 |

### 错误响应格式

```json
{
  "code": "node_not_found",
  "message": "node not found: unknown-node"
}
```

部分端点返回 FastAPI 默认格式：

```json
{
  "detail": "model not found"
}
```

---

## 6. WebSocket / SSE 说明

本项目使用 **Server-Sent Events (SSE)** 实现实时数据推送，未使用 WebSocket。所有 SSE 端点返回 `text/event-stream` 媒体类型。

### SSE 端点列表

| 端点 | 推送间隔 | 数据内容 | 超时断开 |
|---|---|---|---|
| `GET /logs/{service}/stream` | 0.5 秒 | 服务日志增量行 | 600 次空闲（约 5 分钟） |
| `GET /jobs/{job_id}/logs/stream` | 1.0 秒 | 作业日志事件（含 event_id） | 300 次空闲（约 5 分钟） |
| `GET /nodes/{node_id}/gpu-timeseries/stream` | 2.0 秒 | GPU 时序指标快照 | 30 次空闲（约 1 分钟） |

### SSE 响应头

所有 SSE 端点统一设置以下响应头：

```http
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
X-Accel-Buffering: no
```

`X-Accel-Buffering: no` 禁用 Nginx 缓冲，确保实时推送。

### SSE 事件格式

**普通事件（日志流、GPU 指标流）：**

```
data: {"line": "日志内容"}\n\n
```

**带 ID 事件（作业日志流，支持断线续传）：**

```
id: 150
data: {"event_id": 150, "line": "Epoch 35/100: loss=0.4523", "eof": false}

```

客户端断线重连时，通过 `Last-Event-ID` 头或 `after_event_id` 查询参数指定从哪个 event_id 续传。

**EOF 事件：**

```
data: {"eof": true}

```

收到 EOF 事件表示流正常结束，客户端应关闭连接。

### JavaScript 客户端示例

```javascript
// 作业日志实时流（带断线续传）
const es = new EventSource(
  "http://localhost:8007/jobs/job-001/logs/stream?after_event_id=0"
);

es.addEventListener("message", (event) => {
  const data = JSON.parse(event.data);
  if (data.error) {
    console.error("错误:", data.error);
    es.close();
    return;
  }
  if (data.eof) {
    console.log("训练已完成");
    es.close();
    return;
  }
  console.log(`[${data.event_id}] ${data.line}`);
});

es.onerror = () => {
  // 浏览器会自动重连，通过 Last-Event-ID 头续传
  console.log("连接断开，正在重连...");
};
```

### curl 客户端示例

```bash
# 服务日志实时流
curl -N http://localhost:8007/logs/api/stream

# 作业日志实时流
curl -N "http://localhost:8007/jobs/job-001/logs/stream?after_event_id=0"

# GPU 指标实时流
curl -N "http://localhost:8007/nodes/local-c500/gpu-timeseries/stream?window_minutes=5"
```

`-N` 参数禁用 curl 缓冲，确保实时输出。
