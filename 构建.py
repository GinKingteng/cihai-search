#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""文件搜索（Cardinal 改造版）构建脚本。

流程：改配置 → tauri build（只出 .app）→ 改成中文名 → 固定证书签名 → 装到 /Applications。
用法：python3 构建.py
"""
import json
import os
import shutil
import subprocess
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(BASE, "cardinal-0.1.23")
UI = os.path.join(REPO, "cardinal")
TAURI_DIR = os.path.join(UI, "src-tauri")
CONF = os.path.join(TAURI_DIR, "tauri.conf.json")
BUNDLE_DIR = os.path.join(TAURI_DIR, "target", "release", "bundle", "macos")

APP_NAME = "磁海拾贝"
BUNDLE_ID = "com.liuliang.filesearch"
EXE_NAME = "cardinal"          # Cargo 产物名，不改，避免牵动 Rust 侧

# 复用流量看板的固定自签名证书：身份稳定，完全磁盘访问授权一次即可
SIGN_DIR = os.path.expanduser("~/Library/Application Support/流量看板/构建资源/签名")
SIGN_P12 = os.path.join(SIGN_DIR, "signing.p12")
SIGN_KC = os.path.join(SIGN_DIR, "临时-filesearch.keychain-db")
SIGN_PASS = os.environ.get("SIGN_PASS", "")  # 从环境变量读取，不要写进仓库
SIGN_NAME = "TrafficBoard Local Signing"


def run(cmd, cwd=None, env=None, timeout=1800):
    e = dict(os.environ)
    e["PATH"] = os.path.expanduser("~/.cargo/bin") + ":" + e.get("PATH", "")
    if env:
        e.update(env)
    return subprocess.run(cmd, cwd=cwd, env=e, capture_output=True, text=True, timeout=timeout)


def patch_conf():
    with open(CONF, encoding="utf-8") as f:
        conf = json.load(f)
    conf["productName"] = "MacFileSearch"
    conf["identifier"] = BUNDLE_ID
    conf["app"]["windows"][0]["title"] = APP_NAME
    conf["bundle"]["targets"] = ["app"]
    conf["bundle"]["macOS"]["signingIdentity"] = "-"
    with open(CONF, "w", encoding="utf-8") as f:
        json.dump(conf, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("1/5 配置已改为", APP_NAME, BUNDLE_ID)


def build():
    print("2/5 编译（前端 + Rust release，第一次要几分钟）")
    # 先清掉旧产物，避免 productName 改了以后脚本抓到上一次的 .app
    if os.path.isdir(BUNDLE_DIR):
        for name in os.listdir(BUNDLE_DIR):
            if name.endswith(".app"):
                shutil.rmtree(os.path.join(BUNDLE_DIR, name), ignore_errors=True)
    r = run(["npm", "run", "tauri", "build"], cwd=UI)
    tail = (r.stdout or "")[-1200:] + (r.stderr or "")[-800:]
    if r.returncode != 0:
        print(tail)
        raise SystemExit("编译失败")
    apps = [os.path.join(BUNDLE_DIR, d) for d in os.listdir(BUNDLE_DIR)
            if d.endswith(".app")] if os.path.isdir(BUNDLE_DIR) else []
    if not apps:
        raise SystemExit("没找到产物：" + BUNDLE_DIR)
    target = max(apps, key=os.path.getmtime)
    print("     产物:", target)
    return target


def rename_and_sign(target):
    print("3/5 改中文名与显示名")
    app = os.path.join(os.path.dirname(target), APP_NAME + ".app")
    if os.path.exists(app):
        shutil.rmtree(app)
    shutil.copytree(target, app, symlinks=True)
    plist = os.path.join(app, "Contents", "Info.plist")
    for key, val in (("CFBundleDisplayName", APP_NAME), ("CFBundleName", APP_NAME)):
        run(["/usr/libexec/PlistBuddy", "-c", "Set :%s %s" % (key, val), plist])
        if run(["/usr/libexec/PlistBuddy", "-c", "Print :%s" % key, plist]).returncode != 0:
            run(["/usr/libexec/PlistBuddy", "-c", "Add :%s string %s" % (key, val), plist])

    # 许可文本随包分发：上游 MIT 原文、本应用 PolyForm 许可与第三方声明
    res_dir = os.path.join(app, "Contents", "Resources")
    os.makedirs(res_dir, exist_ok=True)
    for src, dst in ((os.path.join(REPO, "LICENSE"), "LICENSE-Cardinal.txt"),
                     (os.path.join(BASE, "LICENSE"), "LICENSE.txt"),
                     (os.path.join(BASE, "许可与第三方声明.txt"), "LICENSE-NOTICE.txt")):
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(res_dir, dst))

    print("4/5 固定证书签名")
    for p in (SIGN_P12, os.path.join(SIGN_DIR, "signing.crt"),
              os.path.join(SIGN_DIR, "signing.key")):
        if not os.path.isfile(p):
            raise SystemExit("缺少签名材料：" + p)
    if os.path.exists(SIGN_KC):
        os.remove(SIGN_KC)
    r = run(["/usr/bin/security", "create-keychain", "-p", SIGN_PASS, SIGN_KC])
    if r.returncode != 0:
        raise SystemExit("创建临时钥匙串失败")
    try:
        for c in (["/usr/bin/security", "import", SIGN_P12, "-k", SIGN_KC, "-P", SIGN_PASS, "-A"],
                  ["/usr/bin/security", "set-key-partition-list", "-S",
                   "apple-tool:,apple:,codesign:", "-s", "-k", SIGN_PASS, SIGN_KC]):
            r = run(c)
            if r.returncode != 0:
                raise SystemExit("导入证书失败：" + (r.stderr or "")[:200])
        exe = os.path.join(app, "Contents", "MacOS", EXE_NAME)
        for target in (exe, app):
            args = ["/usr/bin/codesign", "--force", "--sign", SIGN_NAME, "--keychain", SIGN_KC]
            if target == app:
                args += ["--identifier", BUNDLE_ID]
            args.append(target)
            r = run(args)
            if r.returncode != 0:
                raise SystemExit("签名失败：" + (r.stderr or "")[:240])
        r = run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app])
        if r.returncode != 0:
            raise SystemExit("签名校验失败：" + (r.stderr or "")[:240])
    finally:
        if os.path.exists(SIGN_KC):
            os.remove(SIGN_KC)
    return app


def install(app):
    print("5/5 安装到 /Applications")
    dest = os.path.join("/Applications", APP_NAME + ".app")
    if os.path.exists(dest):
        shutil.rmtree(dest)
    shutil.copytree(app, dest, symlinks=True)
    run(["/usr/bin/xattr", "-dr", "com.apple.quarantine", dest])
    d = run(["/usr/bin/codesign", "-dv", "--verbose=4", dest])
    auth = (d.stderr or "") + (d.stdout or "")
    if SIGN_NAME not in auth or "Signature=adhoc" in auth:
        raise SystemExit("安装后的签名不对：" + auth[-200:])
    print("完成 ·", dest)
    print("首次打开请在「隐私与安全性 → 完全磁盘访问」里勾上它。")


if __name__ == "__main__":
    patch_conf()
    target = build()
    app = rename_and_sign(target)
    install(app)
