<div align="center">
  <img src="cardinal-0.1.23/cardinal/src-tauri/icons/icon.png" alt="磁海拾贝图标" width="112" height="112">
  <h1>磁海拾贝</h1>
  <p>Mac 上的本地文件搜索。有 Everything 的速度，也能按类型筛。</p>
  <p>
    <a href="https://www.jianqingteng.com/qingtengfang/app/cihai?c=gh">下载</a> ·
    <a href="#为什么不用聚焦搜索">为什么不用聚焦搜索</a> ·
    <a href="#从源码构建">从源码构建</a> ·
    <a href="README.md">English</a>
  </p>
  <img src="doc/screenshots/main.png" alt="磁海拾贝主界面" width="720">
</div>

---

按文件名搜索，再按类型、时间、目录一步步收窄，不用背任何查询语法。

Windows 上的 Everything 快，是因为它维护索引。Mac 自带的聚焦搜索不是文件浏览器，它把邮件、Safari 书签、日历、应用数据全混进来，搜「报告」能出来十几条不相关的东西。磁海拾贝只列文件，按相关度排序，点一下「PDF」，其余全消失。

## 功能

- **本地索引**：在你的 Mac 上建文件名索引，不上传、不要账号、断网可用。
- **类型筛选**：文档、图片、视频、音频、压缩包、代码、邮件。点一下收窄一次，不用敲 `kind:` 或 `type:`。
- **时间与位置**：按创建时间、修改时间筛选，或把结果限定在某个文件夹。
- **全局快捷键**：默认 `⌘ 空格` 从任意地方唤起，也可以在设置里录制自己的组合。
- **跟当前桌面**：窗口在你正在用的桌面打开，全屏应用上也一样，不会把你切回它上次所在的桌面。
- **忽略规则**：默认跳过缓存、缩略图、包管理器目录、聊天软件媒体文件，规则列表看得见、改得动。
- **平时不联网**：搜索过程中不发送任何数据。唯一会发请求的地方是设置里的「检查更新」，内容只有版本号、系统版本和一个随机安装标识；不含文件名、路径、搜索词。没有统计 SDK，没有崩溃上报。

## 下载

**[macOS 版本（Apple Silicon，macOS 12 及以上）]** — [www.jianqingteng.com/qingtengfang/app/cihai](https://www.jianqingteng.com/qingtengfang/app/cihai?c=gh)

当前版本 `0.1.0-beta.9`，7.5 MB。

> 这个包**没有用 Apple 开发者证书签名**，首次打开时 macOS 可能拦下来。去「系统设置 → 隐私与安全性」，在磁海拾贝那一行点「仍要打开」。只需要点一次。

Intel 版本暂未发布，源码两个架构都能编译。

## 为什么不用聚焦搜索

聚焦搜索是全系统索引，什么都收，所以它做不好「把我上周下的那个 PDF 找出来」：

| | 聚焦搜索 | 磁海拾贝 |
|---|---|---|
| 范围 | 文件、邮件、书签、日历、应用数据 | 只有文件 |
| 筛选 | 查询里写 `kind:pdf` | 点一下类型标签 |
| 排序 | 相关度不可控 | 名称、时间、大小、路径 |
| 断网 | 可用 | 可用 |
| 账号 | 不需要 | 不需要 |

要在邮件和通讯录里搜东西，用聚焦搜索。要找一个文件，磁海拾贝更窄、更准。

## 从源码构建

需要 Rust 工具链、Node.js 20+、Xcode 命令行工具。

```bash
cd cardinal-0.1.23/cardinal
npm install
npm run tauri build
```

只构建前端：

```bash
npm run build          # 类型检查 + 打包到 dist/
npm test               # vitest，310 个测试
```

一个构建上的坑：单独跑 `cargo build --release` 不会带上 `custom-protocol` 特性，产物会去找开发服务器，装上去就是白屏。用 `npm run tauri build`，或者显式加 `--features tauri/custom-protocol`。

## 和 Cardinal 的关系

磁海拾贝基于 [Cardinal 0.1.23](https://github.com/cardisoft/cardinal)（MIT 协议）改造，不是重写。索引引擎、搜索后端、界面外壳都是上游的，我在上面做的是：

- 类型筛选界面（顶部标签条 + 左栏勾选树），复用已有的元数据
- 忽略规则重做，分四层（目录、文件名、后缀、聊天容器），一份测试索引从 248,810 条降到 20,750 条，再降到 13,787 条
- 修掉设置保存后索引不重建的问题（上游同一份配置下发两次，后一次把前一次的重建取消了）
- 可录制的全局快捷键，组合被占用时自动退回备用键
- 窗口跟随当前桌面，不再切回它上次所在的 Space
- 权限提示点过「先看看界面」之后不再反复弹

上游许可原文保留在 [cardinal-0.1.23/LICENSE](cardinal-0.1.23/LICENSE)。

## 许可

MIT，见 [LICENSE](LICENSE)。
