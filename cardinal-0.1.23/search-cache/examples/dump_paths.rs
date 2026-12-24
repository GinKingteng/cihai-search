//! 一次性工具：把索引缓存里的全部路径导出来，用于统计「本机到底有哪些文件被索引」。
//!
//! 用法：
//!   cargo run -p search-cache --example dump_paths -- <cache.db> [输出前缀]
//!
//! 只读，不改任何索引。

use search_cache::{SlabIndex, SlabNode, read_cache_from_file};
use std::collections::HashMap;
use std::io::Write;

fn main() {
    let mut args = std::env::args().skip(1);
    let db = args.next().expect("需要缓存文件路径");
    let out_prefix = args.next().unwrap_or_else(|| "/tmp/index_dump".to_string());

    let storage = read_cache_from_file(std::path::Path::new(&db)).expect("读取索引失败");
    eprintln!(
        "根：{}｜忽略 {} 条｜条目 {}",
        storage.path.display(),
        storage.ignore_paths.len(),
        storage.slab.len()
    );

    // 先把每个节点的名字与父指针摊平，再回溯拼路径
    let mut names: HashMap<SlabIndex, (&'static str, Option<SlabIndex>)> = HashMap::new();
    for (index, node) in storage.slab.iter() {
        names.insert(index, (node.name(), node.parent()));
    }

    let mut path_cache: HashMap<SlabIndex, String> = HashMap::new();
    let mut resolve = |mut index: SlabIndex, names: &HashMap<SlabIndex, (&'static str, Option<SlabIndex>)>| -> String {
        let mut stack: Vec<&'static str> = Vec::new();
        let mut cursor = Some(index);
        while let Some(current) = cursor {
            let Some((name, parent)) = names.get(&current) else {
                break;
            };
            stack.push(name);
            cursor = *parent;
        }
        stack.reverse();
        stack.join("/")
    };

    let mut out = std::fs::File::create(format!("{out_prefix}_paths.txt")).unwrap();
    let mut count = 0usize;
    for (index, node) in storage.slab.iter() {
        // 只导文件（目录没有意义）
        if node.file_type_hint() != fswalk::NodeFileType::File {
            continue;
        }
        let path = if let Some(cached) = path_cache.get(&index) {
            cached.clone()
        } else {
            let p = resolve(index, &names);
            path_cache.insert(index, p.clone());
            p
        };
        writeln!(out, "{path}").unwrap();
        count += 1;
    }
    eprintln!("导出 {count} 条文件路径 → {out_prefix}_paths.txt");
}

#[allow(dead_code)]
fn _unused(_: &SlabNode) {}
