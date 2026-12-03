"""训练子进程启动脚本 —— 从命令行参数调用 do_train_bg。"""
import sys
import os

_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _BACKEND_DIR)

from tools.yolo_runner import do_train_bg

if __name__ == "__main__":
    args = sys.argv[1:]
    do_train_bg(
        args[0],   # job_id
        args[1],   # model
        args[2],   # data
        int(args[3]),  # epochs
        int(args[4]),  # imgsz
        int(args[5]),  # batch
        args[6],   # save_dir
        args[7],   # log_path
        args[8],   # model_name
        int(args[9]),  # workers
    )