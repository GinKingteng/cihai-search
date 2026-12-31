#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把已安装的「磁海拾贝」打成可直接发给朋友的 DMG。

用法：先 python3 构建.py 装好，再 python3 打包DMG.py
产物：产物/磁海拾贝-<版本>-arm64.dmg
"""
import os
import shutil
import subprocess

BASE = os.path.dirname(os.path.abspath(__file__))
APP_NAME = "磁海拾贝"
import re
_APPINFO = os.path.join(BASE, "cardinal-0.1.23", "cardinal", "src", "constants", "appInfo.ts")
_m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", open(_APPINFO, encoding="utf-8").read())
VERSION = _m.group(1) if _m else "1.0.8"
ARCH = "arm64"
APP_PATH = os.path.join("/Applications", APP_NAME + ".app")
OUT_DIR = os.path.join(BASE, "产物")
STAGE = os.path.join(BASE, ".dmg-stage")
DMG = os.path.join(OUT_DIR, f"{APP_NAME}-{VERSION}-{ARCH}.dmg")

NOTICE = f"""{APP_NAME} · 安装说明
版本 {VERSION} · {ARCH}

一、系统要求
- Apple Silicon 机型（M1/M2/M3/M4）；Intel 机型暂时不能用。
- macOS 13 及以上。

二、安装（三步）
1. 把「{APP_NAME}」拖到左边的「应用程序」文件夹。
2. 第一次打开会被系统拦住，因为用的是自签名证书、没有 Apple 公证。二选一：
   · 在「应用程序」里右键点它 → 打开 → 再点一次「打开」；
   · 或在「终端」执行：
     xattr -dr com.apple.quarantine /Applications/{APP_NAME}.app
3. 首次启动会要「完全磁盘访问」权限：
   系统设置 → 隐私与安全性 → 完全磁盘访问 → 打开「{APP_NAME}」。
   不给这个权限，只能搜到部分目录，会出现"明明有却搜不到"。

三、它能做什么
- 全盘秒搜文件名、扩展名、路径（本地索引，不联网、不上传）。
- 按类型筛：15 个大类、40 多个子类型，每个后缀都能单独勾。
- 排除：命中某些词的文件不显示；可设"任一命中"或"全部命中"。
- 我的筛选：常用条件存成固定项，拖动排序。
- 更多条件：位置、大小、修改时间。

四、许可
本应用「磁海拾贝」自身以 PolyForm Noncommercial License 1.0.0 分发：个人与非商业用途免费，商业使用需另行获得作者授权。
基于开源项目 Cardinal 0.1.23（MIT）改造，改造作者：剑青藤，上游 MIT 许可原文保留。
许可全文在 App 内 Contents/Resources/LICENSE.txt、LICENSE-Cardinal.txt 与 LICENSE-NOTICE.txt。

五、反馈
用着不对的地方，把「设置 → 关于」里的版本号一起发过来。
"""


def run(cmd):
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit(f"命令失败: {' '.join(cmd)}\n{result.stderr}")
    return result


def main():
    if not os.path.isdir(APP_PATH):
        raise SystemExit(f"没找到已安装的 App：{APP_PATH}（先跑 python3 构建.py）")

    if os.path.isdir(STAGE):
        shutil.rmtree(STAGE)
    os.makedirs(STAGE)
    os.makedirs(OUT_DIR, exist_ok=True)

    print("1/3 组装内容")
    run(["ditto", APP_PATH, os.path.join(STAGE, APP_NAME + ".app")])
    os.symlink("/Applications", os.path.join(STAGE, "应用程序"))
    with open(os.path.join(STAGE, "安装说明.txt"), "w", encoding="utf-8") as f:
        f.write(NOTICE)

    print("2/3 生成 DMG")
    if os.path.exists(DMG):
        os.remove(DMG)
    run([
        "hdiutil", "create", "-volname", APP_NAME,
        "-srcfolder", STAGE, "-ov", "-format", "UDZO", "-quiet", DMG,
    ])

    print("3/3 校验")
    size_mb = os.path.getsize(DMG) / 1024 / 1024
    run(["hdiutil", "verify", "-quiet", DMG])
    shutil.rmtree(STAGE)
    print(f"完成 · {DMG}（{size_mb:.1f} MB）")


if __name__ == "__main__":
    main()
