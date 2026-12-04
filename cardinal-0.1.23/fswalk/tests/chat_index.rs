//! 用例：微信聊天目录默认索引时，哪些文件该出现、哪些不该出现。
//!
//! 场景是真实的 macOS 目录结构（`~/Library` 被整体排除，微信容器靠白名单放行），
//! 所以这里直接造一棵假目录树再整棵遍历，而不是只测后缀判断函数。

use fswalk::{WalkData, walk_it};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use tempdir::TempDir;

const WECHAT: &str = "Library/Containers/com.tencent.xinWeChat/Data/Documents/xwechat_files/wxid_test";

/// 该被索引的文件（用户日常要找的东西）
const SHOULD_APPEAR: &[&str] = &[
    "周报.docx",
    "报价单.xlsx",
    "旅行.mp4",
    // 微信：收到的文件、视频、图片
    "采购合同.pdf",
    "报价单-客户版.xlsx",
    "会议录像.mp4",
    "微信图片_20260101.jpg",
    // 微信 3.x 的旧目录结构（Message/MessageTemp 下同样放用户文件）
    "旧版方案.docx",
];

/// 不该出现在结果里的（机器产物、缓存、数据库、加密块）
const SHOULD_NOT_APPEAR: &[&str] = &[
    "msg_0.db",
    "contact.db",
    "9f8e7d6c.dat",
    "0",
    "voice.silk",
    "cache_thumb.jpg",
    "index.js",
    "sticker.gif",
    "temp_file.tmp",
    "cache.png",
];

fn build_fixture(root: &Path) -> PathBuf {
    let wechat = root.join(WECHAT);
    let files = [
        // 普通用户目录
        ("Documents/周报.docx", "doc"),
        ("Desktop/报价单.xlsx", "xlsx"),
        ("Movies/旅行.mp4", "mp4"),
        // 微信 4.x：收到的文件 / 视频 / 图片
        (&format!("{WECHAT}/msg/file/2026-01/采购合同.pdf"), "pdf"),
        (&format!("{WECHAT}/msg/file/2026-01/报价单-客户版.xlsx"), "xlsx"),
        (&format!("{WECHAT}/msg/video/2026-01/会议录像.mp4"), "mp4"),
        (&format!("{WECHAT}/msg/file/2026-01/微信图片_20260101.jpg"), "jpg"),
        // 微信 3.x：Message/MessageTemp 下的文件
        (
            &format!("{WECHAT}/Message/MessageTemp/9a/File/2019-05/旧版方案.docx"),
            "docx",
        ),
        // 不该索引的
        (&format!("{WECHAT}/db_storage/message/msg_0.db"), "db"),
        (&format!("{WECHAT}/db_storage/contact/contact.db"), "db"),
        (&format!("{WECHAT}/msg/attach/ab/cd/9f8e7d6c.dat"), "dat"),
        (&format!("{WECHAT}/msg/attach/ab/cd/0"), "blob"),
        (&format!("{WECHAT}/msg/voice/2026-01/voice.silk"), "silk"),
        (&format!("{WECHAT}/cache/2026-01/cache_thumb.jpg"), "jpg"),
        (&format!("{WECHAT}/sticker/store/sticker.gif"), "gif"),
        (&format!("{WECHAT}/msg/file/2026-01/temp_file.tmp"), "tmp"),
        ("Library/Caches/com.example/cache.png", "png"),
        ("node_modules/pkg/index.js", "js"),
    ];

    for (relative, body) in files {
        let path = root.join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, body.as_bytes()).unwrap();
    }
    wechat
}

/// 把遍历结果摊平成「文件名 -> 是否出现」
fn collect_names(node: &fswalk::Node, out: &mut BTreeSet<String>) {
    for child in &node.children {
        if child.children.is_empty() {
            out.insert(child.name.to_string());
        } else {
            collect_names(child, out);
        }
    }
}

fn indexed_names(root: &Path, wechat: &Path, extra_ignore: &[PathBuf]) -> BTreeSet<String> {
    // 白名单走环境变量覆盖：默认清单在本机不同环境不稳定，用例里要能重复跑。
    // allow_roots 是 OnceLock，一个进程只解析一次，所以两个用例共用同一棵假目录树。
    let _ = wechat;
    let mut ignore = vec![root.join("Library"), root.join("node_modules")];
    ignore.extend(extra_ignore.iter().cloned());
    let walk_data = WalkData::new(root, &ignore, false, || false);
    let tree = walk_it(&walk_data).expect("根节点");
    let mut names = BTreeSet::new();
    collect_names(&tree, &mut names);
    names
}

/// 两个用例共用一棵树：白名单目录只解析一次，树必须一致。
fn shared_fixture() -> &'static (TempDir, PathBuf) {
    static FIXTURE: std::sync::OnceLock<(TempDir, PathBuf)> = std::sync::OnceLock::new();
    FIXTURE.get_or_init(|| {
        let tmp = TempDir::new("chat_index").unwrap();
        let wechat = build_fixture(tmp.path());
        // SAFETY: 用例进程内只设一次，且在本进程首次调用 allow_roots 之前。
        unsafe {
            std::env::set_var("CARDINAL_ALLOW_PATHS", &wechat);
        }
        (tmp, wechat)
    })
}

#[test]
fn wechat_files_indexed_but_machine_data_filtered() {
    let (tmp, wechat) = shared_fixture();
    let names = indexed_names(tmp.path(), wechat, &[]);

    for expected in SHOULD_APPEAR {
        assert!(
            names.contains(*expected),
            "该出现但没出现：{expected}\n实际：{names:?}"
        );
    }
    for unexpected in SHOULD_NOT_APPEAR {
        assert!(
            !names.contains(*unexpected),
            "不该出现却出现了：{unexpected}\n实际：{names:?}"
        );
    }
}

#[test]
fn chat_off_marker_hides_wechat_entirely() {
    let (tmp, wechat) = shared_fixture();
    let names = indexed_names(tmp.path(), wechat, &[PathBuf::from("#chat:off")]);

    // 关掉聊天放行后，微信里的文件一个都不该出现
    for hidden in ["采购合同.pdf", "会议录像.mp4", "微信图片_20260101.jpg"] {
        assert!(!names.contains(hidden), "关掉后仍出现：{hidden}");
    }
    // 普通目录照常
    assert!(names.contains("周报.docx"));
}
