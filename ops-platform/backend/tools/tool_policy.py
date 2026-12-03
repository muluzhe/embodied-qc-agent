"""MCP 工具执行安全策略。

参考沐曦版 tool_policy.py：默认只读放行，写操作需双重环境变量授权。
未知工具 fail-closed。
"""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

READ_ONLY_TOOL_NAMES = frozenset({
    "npu_status", "npu_processes", "npu_history", "npu_top", "npu_health",
    "cann_version", "chip_info", "compat_check", "compat_matrix",
    "obs_get", "yolo_benchmark",
    "dataset_validate", "dataset_stats", "model_info", "model_compare",
    "train_status", "system_info", "env_check", "log_tail",
    # 示教数据质检（只读）
    "episode_list", "episode_detail", "trajectory_analysis", "vision_analysis",
    "qc_history", "ontology_status", "list_proposals", "collect_review_memos",
})

MUTATING_TOOL_NAMES = frozenset({
    "op_compile", "op_profile", "op_suggest", "op_run",
    "obs_put", "yolo_infer", "yolo_train",
    "annotate_auto", "model_quantize",
    # 示教数据质检（本体演化写操作：人工确认缺陷类型提案）
    "confirm_proposal",
})

MUTATING_OPT_IN_ENV = "PLATFORM_ALLOW_MUTATING"
MUTATING_CONFIRM_ENV = "PLATFORM_MUTATING_CONFIRMATION"
# 兼容旧变量名
MUTATING_OPT_IN_ENV_LEGACY = "ASCEND_ALLOW_MUTATING"
MUTATING_CONFIRM_ENV_LEGACY = "ASCEND_MUTATING_CONFIRMATION"
MUTATING_CONFIRMATION = "I_UNDERSTAND_MUTATING_TOOLS_RUN_SUBPROCESS"

_TRUTHY = frozenset({"1", "on", "true", "yes"})


def _env_value(values: Mapping[str, str], new: str, old: str = "") -> str:
    """读取环境变量：新名称优先，回退旧名称。"""
    v = values.get(new, "")
    if v == "" and old:
        v = values.get(old, "")
    return v.strip()


def _env_truthy(values: Mapping[str, str], new: str, old: str = "") -> bool:
    return _env_value(values, new, old).lower() in _TRUTHY


@dataclass(frozen=True)
class ToolPolicy:
    allow_mutating: bool = False

    @classmethod
    def from_environment(cls, environ: Mapping[str, str] | None = None) -> ToolPolicy:
        values = os.environ if environ is None else environ
        opted_in = _env_truthy(values, MUTATING_OPT_IN_ENV, MUTATING_OPT_IN_ENV_LEGACY)
        confirmed = _env_value(values, MUTATING_CONFIRM_ENV, MUTATING_CONFIRM_ENV_LEGACY) == MUTATING_CONFIRMATION
        return cls(allow_mutating=opted_in and confirmed)

    @property
    def mode_label(self) -> str:
        return "mutating-opt-in" if self.allow_mutating else "read-only"

    def allows(self, tool_name: str) -> bool:
        if tool_name in READ_ONLY_TOOL_NAMES:
            return True
        if tool_name in MUTATING_TOOL_NAMES:
            return self.allow_mutating
        return False

    def denial_result(self, tool_name: str) -> str:
        if tool_name in MUTATING_TOOL_NAMES:
            return (
                f"安全策略已拒绝写操作工具 {tool_name}："
                "当前为默认只读模式，未获得双重明确授权。"
                f"设置 {MUTATING_OPT_IN_ENV}=1 和 "
                f"{MUTATING_CONFIRM_ENV}={MUTATING_CONFIRMATION} 开启。"
            )
        return f"安全策略已拒绝未知或未授权工具: {tool_name}"