<div align="center">
  <img src="cardinal-0.1.23/cardinal/src-tauri/icons/icon.png" alt="Cihai icon" width="112" height="112">
  <h1>磁海拾贝 · Cihai</h1>
  <p>A local file search for macOS. Everything's speed, with type filters that make sense.</p>
  <p>
    <a href="https://www.jianqingteng.com/qingtengfang/en/app/cihai?c=gh">Download</a> ·
    <a href="#why-not-spotlight">Why not Spotlight</a> ·
    <a href="#build-from-source">Build from source</a> ·
    <a href="README.zh-CN.md">简体中文</a>
  </p>
  <img src="doc/screenshots/main.png" alt="Cihai main window" width="720">
</div>

---

Search your Mac by file name, then narrow it down by type, time, or folder — without typing a query syntax you have to memorize.

Everything for Windows is fast because it keeps an index. Spotlight is not a file browser: it mixes in Mail, Safari bookmarks, Calendar events, and app data, so a search for `report` returns twelve unrelated things. Cihai shows you files, sorted by relevance, and lets you click `PDF` to drop everything else.

## Features

- **Local index** — searches a file-name index built on your Mac; works offline.
- **Type filters** — documents, images, video, audio, archives, code, email. Click once, the list narrows. No `kind:` or `type:` syntax.
- **Time and location** — filter results by creation or modification date, or restrict to one folder.
- **Global hotkey** — summon it from anywhere with `⌘ Space` by default, or record your own combination in Preferences.
- **Stays on your current desktop** — the window opens where you are, including over full-screen apps, instead of dragging you back to another Space.
- **Ignore rules** — skips caches, thumbnails, package-manager stores, and chat-app media by default, with a visible list you can edit.
- **Anonymous usage statistics** — sends the app version, platform/architecture, OS version, UI language, time zone offset, a random install ID, and open/exit events with session duration to understand how versions and features are used and improve the product. Update checks fetch the official version manifest.

## Download

**[macOS build (Apple Silicon, macOS 12+)]** — [www.jianqingteng.com/qingtengfang/app/cihai](https://www.jianqingteng.com/qingtengfang/en/app/cihai?c=gh)

Version `1.0.8`, 7.6 MB.

> This build is **not signed with an Apple Developer certificate**. On first launch, macOS may refuse to open it. Open System Settings → Privacy & Security, then click **Open Anyway** next to the Cihai warning. You only need to do this once.

Intel builds are not published yet. The source compiles on both architectures.

## Why not Spotlight

Spotlight is a system-wide index of *everything*, which is exactly why it is bad at "show me the PDF I downloaded last week":

| | Spotlight | Cihai |
|---|---|---|
| Scope | Files, mail, bookmarks, calendar, app data | Files only |
| Filtering | `kind:pdf` in the query | A click on a type chip |
| Sorting | Relevance you cannot control | Name, time, size, path |
| Offline | Yes | Yes |
| Account | Not required | Not required |

If you need to search inside Mail or Contacts, use Spotlight. If you need to find a file, Cihai is the narrower tool.

## Build from source

Requirements: Rust toolchain, Node.js 20+, Xcode command line tools.

```bash
cd cardinal-0.1.23/cardinal
npm install
npm run tauri build
```

The frontend alone:

```bash
npm run build          # type-check + bundle to dist/
npm test               # vitest, 310 tests
```

Known build note: `cargo build --release` on its own does not enable the `custom-protocol` feature, so the binary looks for a dev server and shows a blank window. Use `npm run tauri build`, or pass `--features tauri/custom-protocol` explicitly.

## How this project relates to Cardinal

Cihai is a derivative of [Cardinal 0.1.23](https://github.com/cardisoft/cardinal) (MIT). It is not a rewrite — the upstream index engine, search backend, and UI shell are all there. The work done on top of it:

- Type-filter UI (chips bar plus a checkbox tree in the sidebar) backed by the existing metadata
- Ignore-rule overhaul: four layers (directory, file name, extension, chat containers), which cut one test index from 248,810 entries to 20,750, then to 13,787
- Saves the preferences to disk correctly (an upstream double-dispatch bug cancelled the reindex)
- Recordable global hotkey with fallback when the combination is taken
- Window that follows the active Space instead of switching to the app's last Space
- Permission prompt that stops nagging after you dismiss it

The upstream license is preserved at [cardinal-0.1.23/LICENSE](cardinal-0.1.23/LICENSE).

## License

The Cihai modifications are licensed under the **PolyForm Noncommercial License 1.0.0** (full text in [LICENSE](LICENSE)): free for personal, research and other noncommercial use; **commercial use requires a separate license from the author**. Commercial licensing: <verify@jianqingteng.com>.

The upstream Cardinal 0.1.23 code remains under MIT; its license text is preserved at [cardinal-0.1.23/LICENSE](cardinal-0.1.23/LICENSE). Releases published earlier were distributed under the MIT License; the rights already granted for those releases are not affected.
