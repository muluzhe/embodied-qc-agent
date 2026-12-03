"""具身智能数据转换模块 — 独立模块，不依赖主干程序。

支持 Robomimic HDF5 / RLDS / LeRobot v2.1 / LeRobot v3 互相转换。
架构：配置驱动 → 统一中间时序模型 → 逐 episode 流式转换。
"""
