// 只读探针：打开应用自己的索引，跑几条查询并打印命中数。
// 用途：回答「某个类型到底能不能搜到」，不靠猜。
// 运行：cargo run --release --example probe -- "查询1" "查询2" ...
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use search_cache::{SearchCache, SearchOptions};
use search_cancel::CancellationToken;

static CANCEL: AtomicBool = AtomicBool::new(false);

fn main() {
    let home = std::env::var("HOME").expect("HOME");
    let db_path = PathBuf::from(format!(
        "{home}/Library/Application Support/com.liuliang.filesearch/cardinal.db"
    ));
    // 与 useIgnorePaths 的默认值一致（~ 展开）
    let ignore: Vec<PathBuf> = [
        "/Volumes",
        "~/Library/CloudStorage",
        "~/Library/Biome",
        "~/Library/Caches",
        "~/Library/Logs",
        "~/Library/Metadata",
        "/Library/Caches",
        "/System/Library/Caches",
        "/private/var",
        "/private/tmp",
        "/System/Volumes/Data",
    ]
    .iter()
    .map(|p| PathBuf::from(p.replace('~', &home)))
    .collect();

    let open = |root: &std::path::Path, ignore: &Vec<PathBuf>| {
        SearchCache::try_read_persistent_cache(root, &db_path, ignore, &CANCEL)
    };

    // 索引里记着上次用的根路径与忽略清单；不一致就从报错里取出来重试，
    // 这样改默认值后不必同步改这个开发工具。
    let mut root = std::path::PathBuf::from("/");
    let mut ignore_current = ignore.clone();
    let mut cache = loop {
        match open(&root, &ignore_current) {
            Ok(cache) => break cache,
            Err(err) => {
                let text = format!("{err:#}");
                let mut changed = false;
                if let Some(pos) = text.find("Inconsistent root path") {
                    let part = &text[pos..];
                    if let Some(actual) = part.split("actual: ").nth(1) {
                        let value = actual.trim().trim_end_matches(',').trim_matches('"');
                        if !value.is_empty() {
                            root = PathBuf::from(value);
                            changed = true;
                        }
                    }
                }
                if let Some(pos) = text.find("Inconsistent ignore paths") {
                    let part = &text[pos..];
                    if let Some(actual) = part.split("actual: ").nth(1).map(|t| t.trim()) {
                        let end_idx = actual.find(']').unwrap_or(actual.len());
                        let parsed: Vec<PathBuf> = actual[1..end_idx]
                            .split(',')
                            .map(|item| item.trim().trim_matches('"').to_string())
                            .filter(|item| !item.is_empty())
                            .map(|item| PathBuf::from(item.replace('~', &home)))
                            .collect();
                        if !parsed.is_empty() {
                            ignore_current = parsed;
                            changed = true;
                        }
                    }
                }
                if !changed {
                    println!("打开索引失败: {text}");
                    return;
                }
            }
        }
    };

    if std::env::var("PROBE_DUMP_IGNORE").is_ok() {
        println!("root={:?}", root);
        println!("ignore={:?}", cache.ignore_paths());
    }

    let queries: Vec<String> = std::env::args().skip(1).collect();
    let queries = if queries.is_empty() {
        vec![
            "file: ext:dmg".to_string(),
            "ext:dmg".to_string(),
            "file: ext:dmg;pkg;mpkg".to_string(),
            "dmg".to_string(),
            "file: ext:docx".to_string(),
            "!dmg".to_string(),
        ]
    } else {
        queries
    };

    for query in queries {
        match cache.search_with_options(&query, SearchOptions::default(), CancellationToken::noop()) {
            Ok(outcome) => {
                let results = outcome.nodes.unwrap_or_default();
                let mut samples: Vec<String> = Vec::new();
                for index in results.iter().take(3) {
                    if let Some(path) = cache.node_path(*index) {
                        samples.push(path.display().to_string());
                    }
                }
                println!("{query}\t{}\t{}", results.len(), samples.join(" | "));
            }
            Err(err) => println!("{query}\tERROR\t{err:#}"),
        }
    }
}
