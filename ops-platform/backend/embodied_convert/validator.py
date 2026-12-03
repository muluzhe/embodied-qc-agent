"""校验器 — 每段 episode 转换前校验数组类型、维度、图像格式。

脏数据报错记录日志，不中断整体转换流程。
"""
from __future__ import annotations

import logging
from typing import Any

import numpy as np

from .models import Episode, Step

logger = logging.getLogger(__name__)


class ValidationError(Exception):
    """校验失败。"""


def _check_ndarray(value: Any, name: str, expected_dim: int | None = None) -> np.ndarray:
    if value is None:
        raise ValidationError(f"字段 '{name}' 为 None")
    if not isinstance(value, np.ndarray):
        if isinstance(value, (list, tuple)):
            value = np.array(value)
        else:
            raise ValidationError(f"字段 '{name}' 不是数组，实际类型: {type(value).__name__}")
    if expected_dim is not None and value.ndim != expected_dim:
        raise ValidationError(f"字段 '{name}' 维度应为 {expected_dim}，实际 {value.ndim}")
    return value


def _check_image(img: np.ndarray, name: str) -> np.ndarray:
    if not isinstance(img, np.ndarray):
        raise ValidationError(f"图像 '{name}' 不是 ndarray")
    if img.ndim != 3:
        raise ValidationError(f"图像 '{name}' 应为 HWC 3D，实际 {img.ndim}D shape={img.shape}")
    if img.dtype != np.uint8:
        raise ValidationError(f"图像 '{name}' 应为 uint8，实际 {img.dtype}")
    h, w, c = img.shape
    if c not in (1, 3, 4):
        raise ValidationError(f"图像 '{name}' 通道数 {c} 异常")
    if h == 0 or w == 0:
        raise ValidationError(f"图像 '{name}' 尺寸为 0: {img.shape}")
    return img


def validate_step(step: Step) -> None:
    """校验单步数据，抛出 ValidationError 或直接修正。"""
    step.action = _check_ndarray(step.action, "action", expected_dim=1)
    step.state = _check_ndarray(step.state, "state", expected_dim=1)

    for key, val in step.observations.items():
        if key.startswith("cam:"):
            _check_image(val, key)
        elif key.startswith("sensor:"):
            _check_ndarray(val, key)


def validate_episode(episode: Episode) -> None:
    """校验整段 episode，抛出 ValidationError。"""
    if episode.length == 0:
        raise ValidationError(f"Episode {episode.episode_id} 无 step")

    for i, step in enumerate(episode.steps):
        try:
            validate_step(step)
        except ValidationError as e:
            raise ValidationError(f"Episode {episode.episode_id} Step {i}: {e}") from e

    # 检查时间戳单调递增
    timestamps = [s.timestamp for s in episode.steps]
    for i in range(1, len(timestamps)):
        if timestamps[i] < timestamps[i - 1]:
            logger.warning(
                "Episode %d Step %d 时间戳非单调递增 (%.6f < %.6f)",
                episode.episode_id, i, timestamps[i], timestamps[i - 1],
            )
            break


def safe_validate_episode(episode: Episode) -> bool:
    """安全校验，返回 True/False 而不抛异常。"""
    try:
        validate_episode(episode)
        return True
    except ValidationError as e:
        logger.error("校验失败: %s", e)
        return False
