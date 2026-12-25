#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""磁海拾贝 Windows 版构建脚本（交叉编译）。

关键点：发布版必须启用 `custom-protocol`（生产资源内嵌模式），
否则 Tauri 会按开发模式加载 http://localhost:1420，用户双击后看到
“localhost 拒绝连接”。直接 `cargo build --release` 不会自动开启该特性，
所以统一由本脚本构建 Windows 包。

用法：python3 构建Windows.py
可选环境变量：
  NPM             npm 可执行文件（默认 PATH 里的 npm）
  MINGW_BIN       llvm-mingw 的 bin 目录（默认在 /tmp/llvm-mw 或 ~/llvm-mw 下查找）
"""
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = BASE / "cardinal-0.1.23"
UI = REPO / "cardinal"
TAURI_DIR = UI / "src-tauri"
PKG_DIR = BASE / ".pkg-win"
OUT_DIR = BASE / "产物"
CONF = TAURI_DIR / "tauri.conf.json"
TARGET = "x86_64-pc-windows-gnu"


def find_mingw():
    if os.environ.get("MINGW_BIN"):
        return os.environ["MINGW_BIN"]
    for pat in ("/tmp/llvm-mw/llvm-mingw-*/bin", str(Path.home() / "llvm-mw/llvm-mingw-*/bin")):
        hits = sorted(glob.glob(pat))
        if hits:
            return hits[-1]
    return None


def run(cmd, cwd=None, env=None, timeout=1800):
    e = dict(os.environ)
    if env:
        e.update(env)
    r = subprocess.run(cmd, cwd=cwd, env=e, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        print((r.stdout or "")[-2500:])
        print((r.stderr or "")[-2500:])
        raise SystemExit(f"命令失败（{r.returncode}）：{' '.join(map(str, cmd))}")
    return r


def main():
    version = json.loads(CONF.read_text(encoding="utf-8"))["version"]
    npm = os.environ.get("NPM") or shutil.which("npm")
    if not npm:
        raise SystemExit("找不到 npm：请把 Node/npm 加入 PATH，或用 NPM 指定路径")
    mingw = find_mingw()
    if not mingw:
        raise SystemExit("找不到 llvm-mingw：请设置 MINGW_BIN 指向其 bin 目录")
    gcc = os.path.join(mingw, "x86_64-w64-mingw32-gcc")
    ar = os.path.join(mingw, "x86_64-w64-mingw32-ar")
    rc = os.path.join(mingw, "llvm-rc")

    print(f"1/4 构建前端资源（dist）")
    run([npm, "run", "build"], cwd=UI)

    print(f"2/4 编译 Rust 生产版（--features custom-protocol）")
    env = {
        "PATH": f"{mingw}:{Path.home()/'.cargo'/'bin'}:" + os.environ.get("PATH", ""),
        "CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER": gcc,
        "CC_x86_64_pc_windows_gnu": gcc,
        "AR_x86_64_pc_windows_gnu": ar,
        "RC_x86_64_pc_windows_gnu": rc,
        "RC": rc,
    }
    started = __import__("time").time()
    run(["cargo", "build", "--release", "--target", TARGET, "--features", "custom-protocol"], cwd=TAURI_DIR, env=env)

    # 防回归：确认本次构建启用了 custom-protocol（否则就是开发模式版）
    fps = list((TAURI_DIR / "target" / TARGET / "release" / ".fingerprint").glob("cardinal-*/bin-cardinal.json"))
    latest = max(fps, key=lambda x: x.stat().st_mtime) if fps else None
    feats = json.loads(latest.read_text(encoding="utf-8")).get("features", []) if latest else []
    if "custom-protocol" not in feats:
        raise SystemExit("构建校验失败：cardinal 未启用 custom-protocol，本包会报 localhost 拒绝连接，已停止打包")

    print("3/4 组装 Windows 包")
    release_dir = TAURI_DIR / "target" / TARGET / "release"
    exe_src = release_dir / "cardinal.exe"
    if not exe_src.is_file():
        raise SystemExit(f"未找到编译产物：{exe_src}")
    PKG_DIR.mkdir(exist_ok=True)
    PKG_DIR.joinpath("磁海拾贝.exe").write_bytes(exe_src.read_bytes())
    loader = PKG_DIR / "WebView2Loader.dll"
    if not loader.is_file():
        loader_src = release_dir / "WebView2Loader.dll"
        if loader_src.is_file():
            shutil.copy2(loader_src, loader)
    for name, src in (
        ("LICENSE-Cardinal.txt", REPO / "LICENSE"),
        ("LICENSE-NOTICE.txt", BASE / "许可与第三方声明.txt"),
    ):
        if (PKG_DIR / name).exists() or src.is_file():
            if not (PKG_DIR / name).exists():
                shutil.copy2(src, PKG_DIR / name)
    if not (PKG_DIR / "安装说明.txt").is_file():
        raise SystemExit("缺少 .pkg-win/安装说明.txt")

    print("4/4 打包 zip")
    OUT_DIR.mkdir(exist_ok=True)
    zip_path = OUT_DIR / f"cihai-{version}-win-x64.zip"
    files = ["LICENSE-Cardinal.txt", "LICENSE-NOTICE.txt", "WebView2Loader.dll", "安装说明.txt", "磁海拾贝.exe"]
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in files:
            z.write(PKG_DIR / name, name)
    data = zip_path.read_bytes()
    print("产物:", zip_path)
    print("大小:", len(data), "字节")
    print("sha256:", hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
