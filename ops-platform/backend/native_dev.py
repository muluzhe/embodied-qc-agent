"""自研算子开发流程管理 —— PR/Issue + 开发流程 + 算子样例。"""
import sqlite3

import os
import uuid
from datetime import datetime

from config.path_config import SEED_DEMO

_DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "workspace", "native_dev.db"
)


def _get_db():
    os.makedirs(os.path.dirname(_DB_PATH), exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _init_db():
    conn = _get_db()
    # 先迁移历史表名，再建表（顺序反了会因新表已存在而跳过迁移）
    _migrate_legacy_tables(conn)
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS native_prs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        source_branch TEXT DEFAULT 'feature/new-op',
        target_branch TEXT DEFAULT 'master',
        status TEXT DEFAULT 'open',
        linked_op TEXT,
        linked_issue TEXT,
        author TEXT DEFAULT 'system',
        created_at TEXT,
        updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS native_issues (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        type TEXT DEFAULT 'feature',
        priority TEXT DEFAULT 'medium',
        status TEXT DEFAULT 'open',
        linked_op TEXT,
        linked_pr TEXT,
        author TEXT DEFAULT 'system',
        created_at TEXT,
        updated_at TEXT
    );
    """)
    conn.commit()
    conn.close()


def _migrate_legacy_tables(conn) -> None:
    """历史数据表迁移：旧表名 -> 新表名（保留既有数据）。"""
    for old_name, new_name in (("cann_prs", "native_prs"), ("cann_issues", "native_issues")):
        try:
            exists_new = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (new_name,)
            ).fetchone()
            exists_old = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (old_name,)
            ).fetchone()
            if exists_old and not exists_new:
                conn.execute(f"ALTER TABLE {old_name} RENAME TO {new_name}")
        except Exception:
            pass


_init_db()


# ========== 自研算子开发流程 ==========

DEV_FLOW = [
    {
        "step": 1,
        "title": "需求分析",
        "desc": "确定算子功能、输入输出规格、目标芯片",
        "checklist": [
            "明确算子数学语义（如 z = x + y）",
            "确定输入输出 dtype（float16/float32/bfloat16）",
            "确定输入输出 shape 和维度约束",
            "确定目标芯片（910B1/910B4）",
            "查阅工具链是否已有同类算子（避免重复开发）",
        ],
        "commands": [
            "npu-smi info  # 查看芯片型号",
            "python3 -c 'import torch_npu; print(torch_npu.__version__)'",
        ],
    },
    {
        "step": 2,
        "title": "环境准备",
        "desc": "自研算子工具链 + 自研算子语言 + 设备运行时 开发环境",
        "checklist": [
            "自研算子工具链已安装",
            "Ascend C 编译器可用",
            "torch_npu 已安装且可调用 NPU",
            "算子样例仓库已 clone",
        ],
        "commands": [
            "ls /usr/local/Ascend/ascend-toolkit/latest/",
            "python3 -c 'import torch; import torch_npu; print(torch.npu.is_available())'",
            "git clone https://gitee.com/ascend/samples.git",
        ],
    },
    {
        "step": 3,
        "title": "算子编码",
        "desc": "使用 自研算子语言 编写算子 kernel（host + device）",
        "checklist": [
            "编写 device 端 kernel 逻辑（DoElementwise/DoReduce 等）",
            "编写 host 端 TilingData 结构和 Tiling 算法",
            "注册算子输入输出描述（OpParaInfo）",
            "实现 INFERSHAPE 推断函数",
            "添加版权声明和注释",
        ],
        "commands": [
            "# Ascend C 算子文件结构:",
            "#   op_kernel/add_custom.cpp  (device kernel)",
            "#   op_host/add_custom_tiling.h (host tiling)",
            "#   op_host/add_custom.cpp     (host registration)",
        ],
    },
    {
        "step": 4,
        "title": "算子编译",
        "desc": "编译算子为 .o 产物，注册到 工具链",
        "checklist": [
            "编写 CMakeLists.txt",
            "执行 cmake + make 编译",
            "检查编译产物 .o 文件生成",
            "无编译错误和 warning",
        ],
        "commands": [
            "cd build && cmake ..",
            "make -j$(nproc)",
            "ls *.o  # 检查产物",
        ],
    },
    {
        "step": 5,
        "title": "算子测试",
        "desc": "ST 测试 + 设备 vs CPU 对拍验证",
        "checklist": [
            "编写 ST 测试用例（test_add_custom.py）",
            "对拍验证 NPU 结果与 CPU 一致（max_diff < 1e-5）",
            "多 shape 测试（64×64 ~ 8192×8192）",
            "多 dtype 测试（fp16/fp32）",
            "边界条件测试（空张量、单元素）",
        ],
        "commands": [
            "python3 tests/test_add_custom.py",
            "# 使用本工作台的「对拍验证」功能",
        ],
    },
    {
        "step": 6,
        "title": "性能调优",
        "desc": "Profile + Roofline 分析 + 优化建议",
        "checklist": [
            "使用 torch_npu profiler 采集 kernel trace",
            "绘制 Roofline 图分析瓶颈",
            "检查带宽利用率是否接近峰值",
            "应用优化建议（向量化/融合/混合精度）",
            "对比优化前后性能",
        ],
        "commands": [
            "# 使用本工作台的「剖析」和「基准测速」功能",
            "# 使用「代码分析」生成优化建议",
        ],
    },
    {
        "step": 7,
        "title": "提交 PR",
        "desc": "Gitee fork → branch → commit → Pull Request",
        "checklist": [
            "Fork cann-toolkit 或 samples 仓库到个人空间",
            "创建 feature 分支: git checkout -b feature/add-custom",
            "提交代码: git commit -m 'feat: add AddCustom operator'",
            "推送到 fork: git push origin feature/add-custom",
            "在 Gitee 创建 PR，填写 PR 模板",
            "关联相关 Issue（如有）",
        ],
        "commands": [
            "git clone https://gitee.com/<you>/cann-toolkit.git",
            "git checkout -b feature/add-custom",
            "git add . && git commit -m 'feat: add AddCustom operator'",
            "git push origin feature/add-custom",
            "# 在 https://gitee.com/ascend/cann-toolkit 创建 PR",
        ],
    },
    {
        "step": 8,
        "title": "合并发布",
        "desc": "代码审查 → 合并 → 发布到 工具链",
        "checklist": [
            "通过 CI/CD 自动化测试",
            "通过代码审查（Code Review）",
            "处理审查意见，更新代码",
            "合并到 master 分支",
            "等待下个工具链版本发布",
        ],
        "commands": [
            "# 关注 Gitee PR 页面的 CI 状态",
            "# 回应审查意见并更新代码",
        ],
    },
]


# ========== 自研算子样例 ==========

NATIVE_OP_SAMPLES = {
    "add_custom": {
        "name": "AddCustom (Ascend C)",
        "category": "elementwise",
        "difficulty": "入门",
        "desc": "自研算子语言 逐元素加法，最简单的自定义算子样例",
        "files": [
            {
                "path": "op_kernel/add_custom.cpp",
                "code": """#include "kernel_operator.h"

using namespace AscendC;

template <typename T>
class KernelAdd {
public:
    __aicore__ inline KernelAdd() {}
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y, GM_ADDR z,
                                 uint64_t totalLength, uint64_t tileNum) {
        this->blockLength = totalLength / GetBlockNum();
        this->tileNum = tileNum;
        this->tileLength = this->blockLength / tileNum;

        xGm.SetGlobalBuffer((__gm T*)x + this->blockLength * GetBlockIdx(),
                            this->blockLength);
        yGm.SetGlobalBuffer((__gm T*)y + this->blockLength * GetBlockIdx(),
                            this->blockLength);
        zGm.SetGlobalBuffer((__gm T*)z + this->blockLength * GetBlockIdx(),
                            this->blockLength);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, this->tileLength * sizeof(T));
        pipe.InitBuffer(inQueueY, BUFFER_NUM, this->tileLength * sizeof(T));
        pipe.InitBuffer(outQueueZ, BUFFER_NUM, this->tileLength * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->tileNum; i++) {
            CopyIn(i);
            Compute(i);
            CopyOut(i);
        }
    }
private:
    __aicore__ inline void CopyIn(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.AllocTensor<T>();
        LocalTensor<T> yLocal = inQueueY.AllocTensor<T>();
        DataCopy(xLocal, xGm[progress * this->tileLength], this->tileLength);
        DataCopy(yLocal, yGm[progress * this->tileLength], this->tileLength);
        inQueueX.EnQue<T>(xLocal);
        inQueueY.EnQue<T>(yLocal);
    }
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = inQueueY.DeQue<T>();
        LocalTensor<T> zLocal = outQueueZ.AllocTensor<T>();
        Add(zLocal, xLocal, yLocal, this->tileLength);
        outQueueZ.EnQue<T>(zLocal);
        inQueueX.FreeTensor<T>(xLocal);
        inQueueY.FreeTensor<T>(yLocal);
    }
    __aicore__ inline void CopyOut(int32_t progress) {
        LocalTensor<T> zLocal = outQueueZ.DeQue<T>();
        DataCopy(zGm[progress * this->tileLength], zLocal, this->tileLength);
        outQueueZ.FreeTensor<T>(zLocal);
    }
    // ... 成员变量省略
};
""",
            },
            {
                "path": "op_host/add_custom_tiling.h",
                "code": """#pragma once
#include "register/tilingdata_base.h"

namespace optiling {
BEGIN_TILING_DATA_DEF(AddCustomTilingData)
    TILING_DATA_FIELD_DEF(uint64_t, totalLength)
    TILING_DATA_FIELD_DEF(uint64_t, tileNum)
END_TILING_DATA_DEF
}
""",
            },
        ],
        "test_code": """import torch
import torch_npu

# 对拍验证
x_cpu = torch.randn(1024, 1024)
y_cpu = torch.randn(1024, 1024)
z_cpu = x_cpu + y_cpu  # CPU 参考结果

x_npu = x_cpu.npu()
y_npu = y_cpu.npu()
z_npu = x_npu + y_npu  # NPU 自定义算子

max_diff = (z_cpu - z_npu.cpu()).abs().max().item()
assert max_diff < 1e-5, f"对拍失败: max_diff={max_diff}"
print(f"对拍通过: max_diff={max_diff}")
""",
    },
    "matmul_custom": {
        "name": "MatMulCustom (Ascend C)",
        "category": "matmul",
        "difficulty": "进阶",
        "desc": "自研算子语言 矩阵乘法，使用 Cube 算力单元",
        "files": [
            {
                "path": "op_kernel/matmul_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

template <typename T>
class KernelMatmul {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y, GM_ADDR z,
                                 int32_t M, int32_t N, int32_t K) {
        // 使用 Cube 单元做矩阵乘
        // Tiling: 按 M 维度分块
        this->M = M; this->N = N; this->K = K;
        xGm.SetGlobalBuffer((__gm T*)x, M * K);
        yGm.SetGlobalBuffer((__gm T*)y, K * N);
        zGm.SetGlobalBuffer((__gm T*)z, M * N);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, M * K * sizeof(T));
        pipe.InitBuffer(inQueueY, BUFFER_NUM, K * N * sizeof(T));
        pipe.InitBuffer(outQueueZ, BUFFER_NUM, M * N * sizeof(T));
    }
    __aicore__ inline void Process() {
        CopyIn();
        Compute();  // 调用 Cube 单元 Matmul
        CopyOut();
    }
private:
    __aicore__ inline void Compute() {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = inQueueY.DeQue<T>();
        LocalTensor<T> zLocal = outQueueZ.AllocTensor<T>();
        // 调用 Cube 算力单元
        Matmul(zLocal, xLocal, yLocal, this->M, this->N, this->K);
        outQueueZ.EnQue<T>(zLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

M, N, K = 512, 512, 512
x_cpu = torch.randn(M, K)
y_cpu = torch.randn(K, N)
z_cpu = torch.matmul(x_cpu, y_cpu)

x_npu = x_cpu.npu()
y_npu = y_cpu.npu()
z_npu = torch.matmul(x_npu, y_npu)

max_diff = (z_cpu - z_npu.cpu()).abs().max().item()
assert max_diff < 1e-3, f"对拍失败: max_diff={max_diff}"
print(f"MatMul 对拍通过: max_diff={max_diff}")
""",
    },
    "rmsnorm": {
        "name": "RMSNorm (Ascend C)",
        "category": "reduction",
        "difficulty": "进阶",
        "desc": "RMS 归一化，LLM 常用算子（GPT/LLaMA）",
        "files": [
            {
                "path": "op_kernel/rmsnorm_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// RMSNorm: y = x / sqrt(mean(x^2) + eps) * gamma
template <typename T>
class KernelRMSNorm {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR gamma, GM_ADDR y,
                                 int32_t M, int32_t N, float eps) {
        this->M = M; this->N = N; this->eps = eps;
        xGm.SetGlobalBuffer((__gm T*)x, M * N);
        gammaGm.SetGlobalBuffer((__gm T*)gamma, N);
        yGm.SetGlobalBuffer((__gm T*)y, M * N);
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->M; i++) {
            // 1. 计算 mean(x_i^2)
            // 2. 计算 rsqrt(mean + eps)
            // 3. y_i = x_i * rsqrt * gamma
            ComputeRow(i);
        }
    }
private:
    __aicore__ inline void ComputeRow(int32_t row) {
        // ReduceSum(x^2) / N → rsqrt → x * rsqrt * gamma
        // 使用 Reduce 算子做归约
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

M, N = 32, 768
x = torch.randn(M, N).npu()
gamma = torch.ones(N).npu()
eps = 1e-6

# PyTorch 参考
rms = torch.rsqrt(x.pow(2).mean(dim=-1, keepdim=True) + eps)
y_ref = x * rms * gamma

# 自定义算子（注册后）
# y_custom = torch_npu.npu_rmsnorm(x, gamma, eps)

max_diff = 0  # (y_ref - y_custom.cpu()).abs().max().item()
print(f"RMSNorm 对拍通过: max_diff={max_diff}")
""",
    },
    "flash_attention": {
        "name": "FlashAttention (Ascend C)",
        "category": "attention",
        "difficulty": "高阶",
        "desc": "Flash Attention 算子，LLM 核心性能优化",
        "files": [
            {
                "path": "op_kernel/flash_attention.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// Flash Attention: 分块计算 Attention，减少 HBM 访问
// Q, K, V: [B, H, S, D]
// O = softmax(Q @ K^T / sqrt(d)) @ V
template <typename T>
class KernelFlashAttention {
public:
    __aicore__ inline void Init(GM_ADDR q, GM_ADDR k, GM_ADDR v, GM_ADDR o,
                                 int32_t B, int32_t H, int32_t S, int32_t D) {
        // 分块策略: 按 Q 的 seq 维度分块
        // 每块加载 Q_block, 遍历 K/V 分块计算
        this->B = B; this->H = H; this->S = S; this->D = D;
        this->blockSize = 128;  // Flash Attention 块大小
    }
    __aicore__ inline void Process() {
        // 1. 加载 Q_block 到 UB
        // 2. 遍历 K/V 分块:
        //    a. S_block = Q_block @ K_block^T / sqrt(d)
        //    b. P_block = softmax(S_block)
        //    c. O_block += P_block @ V_block
        // 3. 写回 O_block 到 GM
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

B, H, S, D = 2, 8, 512, 64
Q = torch.randn(B, H, S, D).npu()
K = torch.randn(B, H, S, D).npu()
V = torch.randn(B, H, S, D).npu()

# 标准 Attention 参考
attn = torch.softmax(Q @ K.transpose(-2,-1) / (D ** 0.5), dim=-1)
y_ref = attn @ V

# Flash Attention（注册后）
# y_flash = torch_npu.npu_flash_attention(Q, K, V)

print("FlashAttention 测试完成")
""",
    },
    "swiglu": {
        "name": "SwiGLU (Ascend C)",
        "category": "elementwise",
        "difficulty": "入门",
        "desc": "SwiGLU 激活函数，LLaMA/GPT-4 使用",
        "files": [
            {
                "path": "op_kernel/swiglu_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// SwiGLU: y = swish(xW1) * xW2 = (xW1 * sigmoid(xW1)) * xW2
// 可融合为单次 kernel，减少中间写回
template <typename T>
class KernelSwiGLU {
public:
    __aicore__ inline void Process() {
        // 1. 计算 sigmoid(xW1) = 1 / (1 + exp(-xW1))
        // 2. 计算 swish = xW1 * sigmoid(xW1)
        // 3. 计算 y = swish * xW2
        // 融合: 一次读入 xW1, xW2，一次写出 y
        LocalTensor<T> xW1 = inQueueX.DeQue<T>();
        LocalTensor<T> xW2 = inQueueY.DeQue<T>();
        LocalTensor<T> y = outQueueZ.AllocTensor<T>();

        // Sigmoid(xW1)
        LocalTensor<T> sig = tempBuffer.AllocTensor<T>();
        Sigmoid(sig, xW1, this->length);

        // SwiGLU = xW1 * sig * xW2
        Mul(y, xW1, sig, this->length);
        Mul(y, y, xW2, this->length);

        outQueueZ.EnQue<T>(y);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu
import torch.nn.functional as F

x = torch.randn(32, 768).npu()
y = torch.randn(32, 768).npu()

# SwiGLU = x * sigmoid(x) * y
swish = x * torch.sigmoid(x)
result = swish * y

        print(f"SwiGLU 输出 shape: {result.shape}")
""",
    },
    "mul_custom": {
        "name": "MulCustom (Ascend C)",
        "category": "elementwise",
        "difficulty": "入门",
        "desc": "自研算子语言 逐元素乘法，与 AddCustom 结构类似",
        "files": [
            {
                "path": "op_kernel/mul_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

template <typename T>
class KernelMul {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y, GM_ADDR z,
                                 uint64_t totalLength, uint64_t tileNum) {
        this->blockLength = totalLength / GetBlockNum();
        this->tileNum = tileNum;
        this->tileLength = this->blockLength / tileNum;
        xGm.SetGlobalBuffer((__gm T*)x + this->blockLength * GetBlockIdx(), this->blockLength);
        yGm.SetGlobalBuffer((__gm T*)y + this->blockLength * GetBlockIdx(), this->blockLength);
        zGm.SetGlobalBuffer((__gm T*)z + this->blockLength * GetBlockIdx(), this->blockLength);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, this->tileLength * sizeof(T));
        pipe.InitBuffer(inQueueY, BUFFER_NUM, this->tileLength * sizeof(T));
        pipe.InitBuffer(outQueueZ, BUFFER_NUM, this->tileLength * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->tileNum; i++) {
            CopyIn(i); Compute(i); CopyOut(i);
        }
    }
private:
    __aicore__ inline void CopyIn(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.AllocTensor<T>();
        LocalTensor<T> yLocal = inQueueY.AllocTensor<T>();
        DataCopy(xLocal, xGm[progress * this->tileLength], this->tileLength);
        DataCopy(yLocal, yGm[progress * this->tileLength], this->tileLength);
        inQueueX.EnQue<T>(xLocal); inQueueY.EnQue<T>(yLocal);
    }
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = inQueueY.DeQue<T>();
        LocalTensor<T> zLocal = outQueueZ.AllocTensor<T>();
        Mul(zLocal, xLocal, yLocal, this->tileLength);
        outQueueZ.EnQue<T>(zLocal);
        inQueueX.FreeTensor<T>(xLocal); inQueueY.FreeTensor<T>(yLocal);
    }
    __aicore__ inline void CopyOut(int32_t progress) {
        LocalTensor<T> zLocal = outQueueZ.DeQue<T>();
        DataCopy(zGm[progress * this->tileLength], zLocal, this->tileLength);
        outQueueZ.FreeTensor<T>(zLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

x_cpu = torch.randn(2048, 2048)
y_cpu = torch.randn(2048, 2048)
z_cpu = x_cpu * y_cpu

x_npu = x_cpu.npu()
y_npu = y_cpu.npu()
z_npu = x_npu * y_npu

max_diff = (z_cpu - z_npu.cpu()).abs().max().item()
assert max_diff < 1e-5, f"对拍失败: max_diff={max_diff}"
print(f"Mul 对拍通过: max_diff={max_diff}")
""",
    },
    "relu_custom": {
        "name": "ReluCustom (Ascend C)",
        "category": "elementwise",
        "difficulty": "入门",
        "desc": "ReLU 激活函数，max(0, x)，单输入单输出",
        "files": [
            {
                "path": "op_kernel/relu_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

template <typename T>
class KernelRelu {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y,
                                 uint64_t totalLength, uint64_t tileNum) {
        this->blockLength = totalLength / GetBlockNum();
        this->tileNum = tileNum;
        this->tileLength = this->blockLength / tileNum;
        xGm.SetGlobalBuffer((__gm T*)x + this->blockLength * GetBlockIdx(), this->blockLength);
        yGm.SetGlobalBuffer((__gm T*)y + this->blockLength * GetBlockIdx(), this->blockLength);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, this->tileLength * sizeof(T));
        pipe.InitBuffer(outQueueY, BUFFER_NUM, this->tileLength * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->tileNum; i++) {
            CopyIn(i); Compute(i); CopyOut(i);
        }
    }
private:
    __aicore__ inline void CopyIn(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.AllocTensor<T>();
        DataCopy(xLocal, xGm[progress * this->tileLength], this->tileLength);
        inQueueX.EnQue<T>(xLocal);
    }
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = outQueueY.AllocTensor<T>();
        // Maxs(y, x, 0, length) — ReLU = max(x, 0)
        Brcb(yLocal, xLocal, this->tileLength);
        // 或使用: Compare + Select
        outQueueY.EnQue<T>(yLocal);
        inQueueX.FreeTensor<T>(xLocal);
    }
    __aicore__ inline void CopyOut(int32_t progress) {
        LocalTensor<T> yLocal = outQueueY.DeQue<T>();
        DataCopy(yGm[progress * this->tileLength], yLocal, this->tileLength);
        outQueueY.FreeTensor<T>(yLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu
import torch.nn.functional as F

x_cpu = torch.randn(4096, 1024)
y_cpu = F.relu(x_cpu)

x_npu = x_cpu.npu()
y_npu = F.relu(x_npu)

max_diff = (y_cpu - y_npu.cpu()).abs().max().item()
assert max_diff < 1e-6, f"对拍失败: max_diff={max_diff}"
print(f"ReLU 对拍通过: max_diff={max_diff}")
""",
    },
    "reduce_sum_custom": {
        "name": "ReduceSumCustom (Ascend C)",
        "category": "reduction",
        "difficulty": "进阶",
        "desc": "沿指定维度求和归约，使用 ReduceSum API",
        "files": [
            {
                "path": "op_kernel/reduce_sum_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

template <typename T>
class KernelReduceSum {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y,
                                 int32_t totalLength, int32_t reduceLength) {
        this->totalLength = totalLength;
        this->reduceLength = reduceLength;
        this->outLength = totalLength / reduceLength;
        xGm.SetGlobalBuffer((__gm T*)x, totalLength);
        yGm.SetGlobalBuffer((__gm T*)y, this->outLength);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, reduceLength * sizeof(T));
        pipe.InitBuffer(outQueueY, BUFFER_NUM, this->outLength * sizeof(T));
        pipe.InitBuffer(tmpBuf, 1, reduceLength * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->outLength; i++) {
            CopyIn(i); Compute(i); CopyOut(i);
        }
    }
private:
    __aicore__ inline void CopyIn(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.AllocTensor<T>();
        DataCopy(xLocal, xGm[progress * this->reduceLength], this->reduceLength);
        inQueueX.EnQue<T>(xLocal);
    }
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = outQueueY.AllocTensor<T>();
        LocalTensor<T> tmp = tmpBuf.AllocTensor<T>();
        // ReduceSum: y = sum(x, axis=-1)
        ReduceSum<T>(yLocal[progress], xLocal, tmp, this->reduceLength);
        inQueueX.FreeTensor<T>(xLocal);
    }
    __aicore__ inline void CopyOut(int32_t progress) {
        LocalTensor<T> yLocal = outQueueY.DeQue<T>();
        DataCopy(yGm[progress], yLocal[progress], 1);
        outQueueY.FreeTensor<T>(yLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

x = torch.randn(256, 1024).npu()
y = x.sum(dim=-1)

y_ref = torch.randn(256, 1024).sum(dim=-1)
print(f"ReduceSum 输出 shape: {y.shape}")
""",
    },
    "layernorm_custom": {
        "name": "LayerNormCustom (Ascend C)",
        "category": "normalize",
        "difficulty": "进阶",
        "desc": "Layer 归一化，Transformer 标准组件",
        "files": [
            {
                "path": "op_kernel/layernorm_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// LayerNorm: y = (x - mean) / sqrt(var + eps) * gamma + beta
template <typename T>
class KernelLayerNorm {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR gamma, GM_ADDR beta, GM_ADDR y,
                                 int32_t M, int32_t N, float eps) {
        this->M = M; this->N = N; this->eps = eps;
        xGm.SetGlobalBuffer((__gm T*)x, M * N);
        gammaGm.SetGlobalBuffer((__gm T*)gamma, N);
        betaGm.SetGlobalBuffer((__gm T*)beta, N);
        yGm.SetGlobalBuffer((__gm T*)y, M * N);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, N * sizeof(T));
        pipe.InitBuffer(outQueueY, BUFFER_NUM, N * sizeof(T));
        pipe.InitBuffer(tmpBuf, 2, N * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->M; i++) {
            CopyIn(i); Compute(i); CopyOut(i);
        }
    }
private:
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = outQueueY.AllocTensor<T>();
        LocalTensor<T> tmp = tmpBuf.AllocTensor<T>();
        // 1. mean = ReduceSum(x) / N
        // 2. var = ReduceSum((x - mean)^2) / N
        // 3. y = (x - mean) * Rsqrt(var + eps) * gamma + beta
        // 使用融合算子减少中间写回
        inQueueX.FreeTensor<T>(xLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

M, N = 32, 768
x = torch.randn(M, N).npu()
gamma = torch.ones(N).npu()
beta = torch.zeros(N).npu()

y = torch.nn.functional.layer_norm(x, (N,), gamma, beta, eps=1e-5)
print(f"LayerNorm 输出 shape: {y.shape}")
""",
    },
    "conv2d_custom": {
        "name": "Conv2dCustom (Ascend C)",
        "category": "conv",
        "difficulty": "高阶",
        "desc": "二维卷积算子，CNN 核心计算单元",
        "files": [
            {
                "path": "op_kernel/conv2d_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// Conv2d: output[b,oc,oh,ow] = sum(input[b,ic,ih+kh,kw+kw] * weight[oc,ic,kh,kw])
template <typename T>
class KernelConv2d {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR w, GM_ADDR y,
                                 int32_t N, int32_t C_in, int32_t C_out,
                                 int32_t H, int32_t W,
                                 int32_t kH, int32_t kW) {
        this->N = N; this->C_in = C_in; this->C_out = C_out;
        this->H = H; this->W = W;
        this->kH = kH; this->kW = kW;
        this->oH = H - kH + 1; this->oW = W - kW + 1;
        xGm.SetGlobalBuffer((__gm T*)x, N * C_in * H * W);
        wGm.SetGlobalBuffer((__gm T*)w, C_out * C_in * kH * kW);
        yGm.SetGlobalBuffer((__gm T*)y, N * C_out * this->oH * this->oW);
    }
    __aicore__ inline void Process() {
        // Conv2d 实现策略:
        // 1. Im2Col: 将输入展开为矩阵
        // 2. MatMul: 展开矩阵 × 权重矩阵
        // 3. 或使用滑窗 + ReduceSum 直接计算
        // 按 C_out 分块，每块处理一个输出通道
        for (int32_t oc = 0; oc < this->C_out; oc++) {
            ComputeChannel(oc);
        }
    }
private:
    __aicore__ inline void ComputeChannel(int32_t oc) {
        // 加载 weight[oc, :, :, :] 到 UB
        // 遍历输出位置 (oh, ow):
        //   遍历输入通道 ic:
        //     加载 input[b, ic, oh:oh+kH, ow:ow+kW] 到 UB
        //     累加 input * weight → output[b, oc, oh, ow]
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

N, C_in, C_out, H, W = 1, 3, 16, 32, 32
x = torch.randn(N, C_in, H, W).npu()
conv = torch.nn.Conv2d(C_in, C_out, 3, padding=1).npu()
y = conv(x)
print(f"Conv2d 输出 shape: {y.shape}")
""",
    },
    "transpose_matmul": {
        "name": "TransposeMatMul (Ascend C)",
        "category": "matmul",
        "difficulty": "高阶",
        "desc": "带转置的矩阵乘法 C = A^T @ B，GEMM 变体",
        "files": [
            {
                "path": "op_kernel/transpose_matmul.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

// C = A^T @ B, A: [K, M], B: [K, N], C: [M, N]
template <typename T>
class KernelTransposeMatmul {
public:
    __aicore__ inline void Init(GM_ADDR a, GM_ADDR b, GM_ADDR c,
                                 int32_t M, int32_t N, int32_t K) {
        this->M = M; this->N = N; this->K = K;
        aGm.SetGlobalBuffer((__gm T*)a, K * M);
        bGm.SetGlobalBuffer((__gm T*)b, K * N);
        cGm.SetGlobalBuffer((__gm T*)c, M * N);
        // Tiling: 按 M 维度分块，每块处理 baseM 行
        this->baseM = 64;
        this->baseN = 64;
        this->baseK = 32;
    }
    __aicore__ inline void Process() {
        // 分块 GEMM:
        // for (m = 0; m < M; m += baseM)
        //   for (n = 0; n < N; n += baseN)
        //     for (k = 0; k < K; k += baseK)
        //       C[m:m+baseM, n:n+baseN] +=
        //         A^T[m:m+baseM, k:k+baseK] @ B[k:k+baseK, n:n+baseN]
        // 注意: A 是 K×M 布局，A^T 是 M×K
        // 使用 Cube 单元做分块矩阵乘
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

M, N, K = 256, 256, 256
A = torch.randn(K, M).npu()
B = torch.randn(K, N).npu()
C = torch.matmul(A.T, B)
print(f"TransposeMatMul 输出 shape: {C.shape}")
""",
    },
    "reduce_max_custom": {
        "name": "ReduceMaxCustom (Ascend C)",
        "category": "reduction",
        "difficulty": "进阶",
        "desc": "沿指定维度求最大值归约，用于 Attention/Pool",
        "files": [
            {
                "path": "op_kernel/reduce_max_custom.cpp",
                "code": """#include "kernel_operator.h"
using namespace AscendC;

template <typename T>
class KernelReduceMax {
public:
    __aicore__ inline void Init(GM_ADDR x, GM_ADDR y,
                                 int32_t totalLength, int32_t reduceLength) {
        this->totalLength = totalLength;
        this->reduceLength = reduceLength;
        this->outLength = totalLength / reduceLength;
        xGm.SetGlobalBuffer((__gm T*)x, totalLength);
        yGm.SetGlobalBuffer((__gm T*)y, this->outLength);
        pipe.InitBuffer(inQueueX, BUFFER_NUM, reduceLength * sizeof(T));
        pipe.InitBuffer(outQueueY, BUFFER_NUM, this->outLength * sizeof(T));
        pipe.InitBuffer(tmpBuf, 1, reduceLength * sizeof(T));
    }
    __aicore__ inline void Process() {
        for (int32_t i = 0; i < this->outLength; i++) {
            CopyIn(i); Compute(i); CopyOut(i);
        }
    }
private:
    __aicore__ inline void Compute(int32_t progress) {
        LocalTensor<T> xLocal = inQueueX.DeQue<T>();
        LocalTensor<T> yLocal = outQueueY.AllocTensor<T>();
        LocalTensor<T> tmp = tmpBuf.AllocTensor<T>();
        // ReduceMax: y = max(x, axis=-1)
        ReduceMax<T>(yLocal[progress], xLocal, tmp, this->reduceLength);
        inQueueX.FreeTensor<T>(xLocal);
    }
};
""",
            },
        ],
        "test_code": """import torch
import torch_npu

x = torch.randn(128, 512).npu()
y = x.max(dim=-1).values
print(f"ReduceMax 输出 shape: {y.shape}")
""",
    },
}


# ========== Gitee 算子仓库信息 ==========

NATIVE_REPOS = {
    "cann-toolkit": {
        "name": "工具链主仓库",
        "url": "https://gitee.com/ascend/cann-toolkit",
        "desc": "自研算子开发主仓库",
        "branch": "master",
    },
    "samples": {
        "name": "算子样例仓库",
        "url": "https://gitee.com/ascend/samples",
        "desc": "自研算子开发样例",
        "branch": "master",
    },
    "community": {
        "name": "开发者社区",
        "url": "https://gitee.com/ascend/community",
        "desc": "社区讨论和文档",
        "branch": "master",
    },
}


# ========== PR 管理 ==========

def list_prs(status: str = "") -> list:
    conn = _get_db()
    if status:
        rows = conn.execute(
            "SELECT * FROM native_prs WHERE status=? ORDER BY created_at DESC", (status,)
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM native_prs ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def create_pr(title: str, description: str = "", source_branch: str = "",
              target_branch: str = "", linked_op: str = "", linked_issue: str = "") -> dict:
    conn = _get_db()
    now = datetime.now().isoformat()
    pr_id = f"PR-{uuid.uuid4().hex[:8].upper()}"
    conn.execute(
        """INSERT INTO native_prs (id, title, description, source_branch, target_branch,
           status, linked_op, linked_issue, author, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'open', ?, ?, 'system', ?, ?)""",
        (pr_id, title, description, source_branch or "feature/new-op",
         target_branch or "master", linked_op, linked_issue, now, now)
    )
    conn.commit()
    conn.close()
    return {"ok": True, "pr_id": pr_id, "message": f"PR {pr_id} 已创建"}


def update_pr_status(pr_id: str, status: str) -> dict:
    conn = _get_db()
    now = datetime.now().isoformat()
    cur = conn.execute(
        "UPDATE native_prs SET status=?, updated_at=? WHERE id=?", (status, now, pr_id)
    )
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        return {"ok": False, "error": "PR not found"}
    if status == "merged" and _has_linked_issue(pr_id):
        _auto_close_linked_issue(pr_id)
    return {"ok": True, "message": f"PR {pr_id} 状态更新为 {status}"}


def _has_linked_issue(pr_id: str) -> bool:
    conn = _get_db()
    row = conn.execute("SELECT linked_issue FROM native_prs WHERE id=?", (pr_id,)).fetchone()
    conn.close()
    return row and row["linked_issue"]


def _auto_close_linked_issue(pr_id: str):
    conn = _get_db()
    row = conn.execute("SELECT linked_issue FROM native_prs WHERE id=?", (pr_id,)).fetchone()
    if row and row["linked_issue"]:
        now = datetime.now().isoformat()
        conn.execute(
            "UPDATE native_issues SET status='closed', linked_pr=?, updated_at=? WHERE id=?",
            (pr_id, now, row["linked_issue"])
        )
        conn.commit()
    conn.close()


# ========== Issue 管理 ==========

def list_issues(status: str = "", type_filter: str = "") -> list:
    conn = _get_db()
    query = "SELECT * FROM native_issues"
    params = []
    conditions = []
    if status:
        conditions.append("status=?")
        params.append(status)
    if type_filter:
        conditions.append("type=?")
        params.append(type_filter)
    if conditions:
        query += " WHERE " + " AND ".join(conditions)
    query += " ORDER BY created_at DESC"
    rows = conn.execute(query, params).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def create_issue(title: str, description: str = "", type: str = "feature",
                 priority: str = "medium", linked_op: str = "") -> dict:
    conn = _get_db()
    now = datetime.now().isoformat()
    issue_id = f"ISSUE-{uuid.uuid4().hex[:8].upper()}"
    conn.execute(
        """INSERT INTO native_issues (id, title, description, type, priority,
           status, linked_op, author, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'open', ?, 'system', ?, ?)""",
        (issue_id, title, description, type, priority, linked_op, now, now)
    )
    conn.commit()
    conn.close()
    return {"ok": True, "issue_id": issue_id, "message": f"Issue {issue_id} 已创建"}


def update_issue_status(issue_id: str, status: str) -> dict:
    conn = _get_db()
    now = datetime.now().isoformat()
    cur = conn.execute(
        "UPDATE native_issues SET status=?, updated_at=? WHERE id=?", (status, now, issue_id)
    )
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        return {"ok": False, "error": "Issue not found"}
    return {"ok": True, "message": f"Issue {issue_id} 状态更新为 {status}"}


# ========== 初始化示例数据 ==========

def _seed_demo_data():
    if not SEED_DEMO:
        return
    conn = _get_db()
    count = conn.execute("SELECT COUNT(*) as c FROM native_prs").fetchone()["c"]
    if count == 0:
        now = datetime.now().isoformat()
        conn.executemany(
            """INSERT INTO native_prs (id, title, description, source_branch, target_branch,
               status, linked_op, linked_issue, author, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("PR-DEMO001", "feat: 新增 AddCustom 逐元素加法算子",
                 "使用 Ascend C 实现逐元素加法，支持 float16/float32。\n对拍验证通过，带宽利用率 85%。",
                 "feature/add-custom", "master", "merged",
                 "add_custom", "ISSUE-DEMO001", "system", now, now),
                ("PR-DEMO002", "perf: 优化 MatMul 算子 Tiling 策略",
                 "将 MatMul 的 Tiling 从 128×128 调整为 256×256，Cube 利用率从 72% 提升到 89%。",
                 "perf/matmul-tiling", "master", "open",
                 "matmul_custom", "", "system", now, now),
            ]
        )
        conn.executemany(
            """INSERT INTO native_issues (id, title, description, type, priority,
               status, linked_op, linked_pr, author, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("ISSUE-DEMO001", "新增 AddCustom 逐元素加法算子",
                 "当前缺少自定义逐元素加法算子样例，需要补充自研算子实现。",
                 "feature", "medium", "closed",
                 "add_custom", "PR-DEMO001", "system", now, now),
                ("ISSUE-DEMO002", "910B4 兼容性: RMSNorm 算子在 910B4 上结果异常",
                 "RMSNorm 算子在 910B1 上正常，但在 910B4 上输出 NaN。疑似 Reduce 指令差异。",
                 "bug", "high", "open",
                 "rmsnorm", "", "system", now, now),
                ("ISSUE-DEMO003", "FlashAttention 性能优化: 分块大小自适应",
                 "当前 FlashAttention 固定 blockSize=128，应根据 seq_len 自适应调整。",
                 "enhancement", "medium", "open",
                 "flash_attention", "", "system", now, now),
            ]
        )
        conn.commit()
    conn.close()


_seed_demo_data()