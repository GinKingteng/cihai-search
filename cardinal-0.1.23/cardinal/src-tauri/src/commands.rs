use crate::{
    DEFAULT_SYSTEM_IGNORE_PATH, LOGIC_START, LogicStartConfig,
    lifecycle::load_app_state,
    quicklook::{
        QuickLookItemInput, close_preview_panel, toggle_preview_panel, update_preview_panel,
    },
    search_activity,
    sort::{SortEntry, SortStatePayload, sort_entries},
    window_controls::{activate_main_window_impl, hide_main_window_impl, toggle_main_window_impl},
};
use anyhow::{Result, anyhow};
use base64::{Engine as _, engine::general_purpose};
use camino::{Utf8Path as Path, Utf8PathBuf as PathBuf};
use crossbeam_channel::{Receiver, Sender, bounded};
#[cfg(target_os = "macos")]
use objc2::{
    rc::{Retained, autoreleasepool},
    runtime::ProtocolObject,
};
#[cfg(target_os = "macos")]
use objc2_app_kit::{NSPasteboard, NSPasteboardItem, NSPasteboardTypeString, NSPasteboardWriting};
#[cfg(target_os = "macos")]
use objc2_foundation::{NSArray, NSString, NSURL};
use parking_lot::Mutex;
use search_cache::{SearchOptions, SearchOutcome, SearchResultNode, SlabIndex, SlabNodeMetadata};
use search_cancel::CancellationToken;
use serde::{Deserialize, Serialize};
use std::{cell::LazyCell, process::Command};
#[cfg(target_os = "macos")]
use tauri::ActivationPolicy;
use tauri::{AppHandle, Manager, State};
use tracing::{error, info, warn};

#[derive(Debug, Clone)]
pub struct WatchConfigUpdate {
    pub watch_root: String,
    pub ignore_paths: Vec<String>,
    pub scan_cancellation_token: CancellationToken,
}

#[derive(Debug, Clone, Copy, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptionsPayload {
    #[serde(default)]
    pub case_insensitive: bool,
}

impl From<SearchOptionsPayload> for SearchOptions {
    fn from(SearchOptionsPayload { case_insensitive }: SearchOptionsPayload) -> Self {
        SearchOptions { case_insensitive }
    }
}

#[derive(Debug, Clone)]
pub struct SearchJob {
    pub query: String,
    pub options: SearchOptionsPayload,
    pub cancellation_token: CancellationToken,
}

#[derive(Debug, Clone)]
pub struct NodeInfoRequest {
    pub slab_indices: Vec<SlabIndex>,
    pub response_tx: Sender<Vec<SearchResultNode>>,
}

#[derive(Default)]
struct SortedViewCache {
    slab_indices: Vec<SlabIndex>,
    nodes: Vec<SearchResultNode>,
}

pub struct SearchState {
    search_tx: Sender<SearchJob>,
    result_rx: Receiver<Result<SearchOutcome>>,

    node_info_tx: Sender<NodeInfoRequest>,

    icon_viewport_tx: Sender<(u64, Vec<SlabIndex>)>,
    rescan_tx: Sender<CancellationToken>,
    watch_config_tx: Sender<WatchConfigUpdate>,
    sorted_view_cache: Mutex<Option<SortedViewCache>>,
    pub(crate) update_window_state_tx: Sender<()>,
}

impl SearchState {
    pub fn new(
        search_tx: Sender<SearchJob>,
        result_rx: Receiver<Result<SearchOutcome>>,
        node_info_tx: Sender<NodeInfoRequest>,
        icon_viewport_tx: Sender<(u64, Vec<SlabIndex>)>,
        rescan_tx: Sender<CancellationToken>,
        watch_config_tx: Sender<WatchConfigUpdate>,
        update_window_state_tx: Sender<()>,
    ) -> Self {
        Self {
            search_tx,
            result_rx,
            node_info_tx,
            icon_viewport_tx,
            rescan_tx,
            watch_config_tx,
            sorted_view_cache: Mutex::new(None),
            update_window_state_tx,
        }
    }

    fn request_nodes(&self, slab_indices: Vec<SlabIndex>) -> Vec<SearchResultNode> {
        if slab_indices.is_empty() {
            return Vec::new();
        }

        let (response_tx, response_rx) = bounded::<Vec<SearchResultNode>>(1);
        if let Err(e) = self.node_info_tx.send(NodeInfoRequest {
            slab_indices,
            response_tx,
        }) {
            error!("Failed to send node info request: {e:?}");
            return Vec::new();
        }

        response_rx.recv().unwrap_or_else(|e| {
            error!("Failed to receive node info results: {e:?}");
            Vec::new()
        })
    }

    fn fetch_sorted_nodes(&self, slab_indices: &[SlabIndex]) -> Vec<SearchResultNode> {
        if slab_indices.is_empty() {
            return Vec::new();
        }

        let mut cache_guard = self.sorted_view_cache.lock();
        if let Some(cached) = cache_guard
            .as_ref()
            .filter(|cache| cache.slab_indices == slab_indices)
            .map(|cache| cache.nodes.clone())
        {
            return cached;
        }

        let nodes = self.request_nodes(slab_indices.to_vec());
        *cache_guard = Some(SortedViewCache {
            slab_indices: slab_indices.to_vec(),
            nodes: nodes.clone(),
        });
        nodes
    }
}

/// Normalizes user-provided path input into an absolute path string.
///
/// Expands a leading `~` component using the current `HOME` directory and rejects
/// non-absolute paths (including relative paths and unsupported `~user` forms).
/// Returns `Some` absolute path string when valid, otherwise `None`.
fn home_dir_string() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("USERPROFILE")
            .map(|h| h.to_string_lossy().into_owned())
            .or_else(|| {
                let drive = std::env::var_os("HOMEDRIVE")?;
                let path = std::env::var_os("HOMEPATH")?;
                Some(format!(
                    "{}{}",
                    drive.to_string_lossy(),
                    path.to_string_lossy()
                ))
            })
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME").map(|h| h.to_string_lossy().into_owned())
    }
}

fn normalize_path_input(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let normalized_input = if cfg!(target_os = "windows") {
        trimmed.replace('/', "\\")
    } else {
        trimmed.to_string()
    };
    let path = Path::new(&normalized_input);
    let mut expanded = PathBuf::new();
    let home = LazyCell::new(|| home_dir_string().and_then(|h| h.into()));

    for (index, component) in path.into_iter().enumerate() {
        if index == 0 && component == "~" {
            expanded.push(home.as_deref()?);
        } else {
            expanded.push(component);
        }
    }

    let resolved = expanded.into_string();
    if Path::new(&resolved).is_absolute() {
        #[cfg(target_os = "windows")]
        return Some(resolved.replace('\\', "/"));
        #[cfg(not(target_os = "windows"))]
        return Some(resolved);
    }
    None
}

pub(crate) fn normalize_watch_config(
    watch_root: &str,
    ignore_paths: Vec<String>,
    fallback_watch_root: Option<&str>,
) -> Option<(String, Vec<String>)> {
    let watch_root = normalize_path_input(watch_root)
        .or_else(|| fallback_watch_root.and_then(normalize_path_input))?;
    let mut ignore_paths = ignore_paths
        .into_iter()
        .filter_map(|path| {
            let trimmed = path.trim();
            // `#blk:`（屏蔽后缀）与 `#chat:off`（关掉聊天放行）是给索引层的指令，不是路径。
            // 以前这里会被当成非法路径丢掉，导致设置里改的屏蔽清单实际不生效。
            if trimmed.starts_with('#') {
                return (!trimmed.is_empty()).then(|| trimmed.to_string());
            }
            let normalized = normalize_path_input(trimmed);
            if normalized.is_none() {
                warn!("Ignoring invalid ignore path: {path:?}");
            }
            normalized
        })
        .collect::<Vec<_>>();
    if !ignore_paths
        .iter()
        .any(|path| path == DEFAULT_SYSTEM_IGNORE_PATH)
    {
        ignore_paths.push(DEFAULT_SYSTEM_IGNORE_PATH.to_string());
    }
    Some((watch_root, ignore_paths))
}

#[derive(Serialize)]
pub struct NodeInfo {
    pub path: String,
    pub metadata: Option<NodeInfoMetadata>,
    pub icon: Option<String>,
}

#[derive(Serialize, Default)]
pub struct SearchResponse {
    pub results: Vec<SlabIndex>,
    pub highlights: Vec<String>,
}

#[derive(Serialize)]
pub struct NodeInfoMetadata {
    pub r#type: u8,
    pub size: i64,
    pub ctime: u32,
    pub mtime: u32,
}

impl NodeInfoMetadata {
    pub fn from_metadata(metadata: SlabNodeMetadata<'_>) -> Self {
        Self {
            r#type: metadata.r#type() as u8,
            size: metadata.size(),
            ctime: metadata.ctime().map(|x| x.get()).unwrap_or_default(),
            mtime: metadata.mtime().map(|x| x.get()).unwrap_or_default(),
        }
    }
}

#[tauri::command]
pub async fn close_quicklook(app_handle: AppHandle) {
    let app_handle_cloned = app_handle.clone();
    if let Err(e) = app_handle.run_on_main_thread(move || {
        close_preview_panel(app_handle_cloned);
    }) {
        error!("Failed to dispatch quicklook action: {e:?}");
    }
}

#[tauri::command]
pub async fn update_quicklook(app_handle: AppHandle, items: Vec<QuickLookItemInput>) {
    let app_handle_cloned = app_handle.clone();
    if let Err(e) = app_handle.run_on_main_thread(move || {
        update_preview_panel(app_handle_cloned, items);
    }) {
        error!("Failed to dispatch quicklook action: {e:?}");
    }
}

#[tauri::command]
pub async fn toggle_quicklook(app_handle: AppHandle, items: Vec<QuickLookItemInput>) {
    let app_handle_cloned = app_handle.clone();
    if let Err(e) = app_handle.run_on_main_thread(move || {
        toggle_preview_panel(app_handle_cloned, items);
    }) {
        error!("Failed to dispatch quicklook action: {e:?}");
    }
}

#[tauri::command]
pub async fn search(
    query: String,
    options: Option<SearchOptionsPayload>,
    version: u64,
    state: State<'_, SearchState>,
) -> Result<SearchResponse, String> {
    search_activity::note_search_activity();

    let options = options.unwrap_or_default();
    let cancellation_token = CancellationToken::new(version);
    if let Err(e) = state.search_tx.send(SearchJob {
        query,
        options,
        cancellation_token,
    }) {
        error!("Failed to send search request: {e:?}");
        return Ok(SearchResponse::default());
    }

    match state.result_rx.recv() {
        Ok(res) => res,
        Err(e) => {
            error!("Failed to receive search result: {e:?}");
            return Ok(SearchResponse::default());
        }
    }
    .map(|SearchOutcome { nodes, highlights }| {
        let results = match nodes {
            Some(list) => list,
            None => {
                info!("Search {version} was cancelled");
                Vec::new()
            }
        };
        SearchResponse {
            results,
            highlights,
        }
    })
    .map_err(|e| format!("Failed to process search result: {e:?}"))
}

#[tauri::command(async)]
pub fn get_nodes_info(
    results: Vec<SlabIndex>,
    include_icons: Option<bool>,
    state: State<'_, SearchState>,
) -> Vec<NodeInfo> {
    if results.is_empty() {
        return Vec::new();
    }

    let include_icons = include_icons.unwrap_or(true);
    let nodes = state.request_nodes(results);

    nodes
        .into_iter()
        .map(|SearchResultNode { path, metadata }| {
            let path = path.to_string_lossy().into_owned();
            let icon = if include_icons {
                fs_icon::icon_of_path_ns(&path).map(|data| {
                    format!(
                        "data:image/png;base64,{}",
                        general_purpose::STANDARD.encode(data)
                    )
                })
            } else {
                None
            };
            NodeInfo {
                path,
                icon,
                metadata: metadata.as_ref().map(NodeInfoMetadata::from_metadata),
            }
        })
        .collect()
}

#[tauri::command(async)]
pub fn get_sorted_view(
    results: Vec<SlabIndex>,
    sort: Option<SortStatePayload>,
    state: State<'_, SearchState>,
) -> Vec<SlabIndex> {
    if results.is_empty() || sort.is_none() {
        return results;
    }

    let sort_state = sort.expect("checked above");
    let nodes = state.fetch_sorted_nodes(&results);
    let mut entries: Vec<SortEntry> = results
        .into_iter()
        .zip(nodes)
        .map(|(slab_index, node)| SortEntry::new(slab_index, node))
        .collect();

    sort_entries(&mut entries, &sort_state);

    entries.into_iter().map(|entry| entry.slab_index).collect()
}

#[tauri::command(async)]
pub fn update_icon_viewport(id: u64, viewport: Vec<SlabIndex>, state: State<'_, SearchState>) {
    if let Err(e) = state.icon_viewport_tx.send((id, viewport)) {
        error!("Failed to send icon viewport update: {e:?}");
    }
}

#[tauri::command]
pub async fn get_app_status() -> String {
    load_app_state().as_str().to_string()
}

#[tauri::command(async)]
pub fn trigger_rescan(state: State<'_, SearchState>) {
    if let Err(e) = state.rescan_tx.send(CancellationToken::new_scan()) {
        error!("Failed to request rescan: {e:?}");
    }
}

#[tauri::command(async)]
pub fn set_watch_config(
    watch_root: String,
    ignore_paths: Vec<String>,
    state: State<'_, SearchState>,
) {
    let Some((watch_root, ignore_paths)) = normalize_watch_config(&watch_root, ignore_paths, None)
    else {
        warn!("Ignoring invalid watch_root: {watch_root:?}");
        return;
    };

    if let Err(e) = state.watch_config_tx.send(WatchConfigUpdate {
        watch_root,
        ignore_paths,
        scan_cancellation_token: CancellationToken::new_scan(),
    }) {
        error!("Failed to request watch config change: {e:?}");
    }
}

#[tauri::command]
pub async fn open_in_finder(path: String) {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg("-R").arg(&path).spawn();
    #[cfg(not(target_os = "macos"))]
    let result = Command::new("explorer").arg(format!("/select,{}", path)).spawn();
    if let Err(e) = result {
        error!("Failed to reveal path: {e}");
    }
}

#[tauri::command]
pub async fn open_path(path: String) {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(&path).spawn();
    #[cfg(not(target_os = "macos"))]
    let result = Command::new("cmd").args(["/C", "start", ""]).arg(&path).spawn();
    if let Err(e) = result {
        error!("Failed to open path: {e}");
    }
}

#[tauri::command]
pub async fn start_logic(watch_root: String, ignore_paths: Vec<String>) {
    if let Some(sender) = LOGIC_START.get() {
        let _ = sender.try_send(LogicStartConfig {
            watch_root,
            ignore_paths,
        });
    }
}

#[tauri::command]
pub async fn hide_main_window(app: AppHandle) {
    hide_main_window_impl(&app);
}

#[tauri::command]
pub async fn open_full_disk_access_settings(app: AppHandle) {
    #[cfg(target_os = "macos")]
    {
        // 窗口层级是 AppKit 状态，只能主线程改，否则会触发 NSWMWindowCoordinator 的断言直接崩。
        let handle = app.clone();
        if let Err(error) = app.run_on_main_thread(move || {
            if let Some(window) = handle.get_webview_window("main") {
                crate::window_controls::open_full_disk_access_settings(&window);
            }
        }) {
            error!("Failed to open System Settings: {error:?}");
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        warn!("Open full disk access settings is a macOS-only command");
    }
}

#[tauri::command]
pub async fn activate_main_window(app: AppHandle) {
    activate_main_window_impl(&app);
}

#[tauri::command]
pub async fn toggle_main_window(app: AppHandle) {
    toggle_main_window_impl(&app);
}

#[tauri::command]
pub async fn set_tray_activation_policy(app: AppHandle, enabled: bool) {
    #[cfg(target_os = "macos")]
    {
        let app_handle = app.clone();
        if let Err(e) = app.run_on_main_thread(move || {
            let policy = if enabled {
                ActivationPolicy::Accessory
            } else {
                ActivationPolicy::Regular
            };
            if let Err(e) = app_handle.set_activation_policy(policy) {
                error!("Failed to set activation policy: {e:?}");
            }
            activate_main_window_impl(&app_handle);
        }) {
            error!("Failed to dispatch activation policy update: {e:?}");
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, enabled);
    }
}

#[derive(serde::Serialize)]
pub struct SubdirEntry {
    pub name: String,
    pub path: String,
}

/// 列出某个目录下的一级子目录（文件夹树逐级展开用）。
/// 只读目录名，不进索引；隐藏目录（. 开头）跳过。
/// 启动卷的名字（访达里显示为 Macintosh HD / 自定义名）。
/// /Volumes 下通常有一个指向 / 的同名链接，用它取名；找不到就退回 Macintosh HD。
#[tauri::command]
pub fn volume_name() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(entries) = std::fs::read_dir("/Volumes") {
            for entry in entries.flatten() {
                if let Ok(target) = entry.path().canonicalize()
                    && target == std::path::Path::new("/")
                {
                    return entry.file_name().to_string_lossy().to_string();
                }
            }
        }
        "Macintosh HD".to_string()
    }
    #[cfg(not(target_os = "macos"))]
    {
        std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string())
    }
}

#[tauri::command]
pub async fn list_subdirectories(path: String) -> Result<Vec<SubdirEntry>, String> {
    let target = std::path::PathBuf::from(&path);
    let entries = std::fs::read_dir(&target).map_err(|err| format!("读取目录失败：{err}"))?;
    let mut dirs: Vec<SubdirEntry> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let is_dir = entry
            .file_type()
            .map(|kind| kind.is_dir())
            .unwrap_or(false);
        if !is_dir {
            continue;
        }
        dirs.push(SubdirEntry {
            name,
            path: entry.path().to_string_lossy().replace('\\', "/"),
        });
    }
    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(dirs)
}

#[tauri::command]
pub async fn copy_files_to_clipboard(paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }

    if let Err(err) = copy_files_to_clipboard_impl(paths) {
        error!("Failed to copy files to clipboard: {err:?}");
    }
}

#[cfg(target_os = "macos")]
fn copy_files_to_clipboard_impl(paths: Vec<String>) -> Result<()> {
    autoreleasepool(|_| unsafe {
        let pasteboard = NSPasteboard::generalPasteboard();
        pasteboard.clearContents();

        let urls: Vec<Retained<NSURL>> = paths
            .iter()
            .map(|path| NSURL::fileURLWithPath(&NSString::from_str(path)))
            .collect();

        let path_strings = NSPasteboardItem::new();
        {
            let ns_path = NSString::from_str(&paths.join(" "));
            path_strings.setString_forType(&ns_path, NSPasteboardTypeString);
        }

        let objects: Vec<&ProtocolObject<dyn NSPasteboardWriting>> = urls
            .iter()
            .map(|url| ProtocolObject::from_ref(&**url))
            .chain(Some(ProtocolObject::from_ref(&*path_strings)))
            .collect();
        let array = NSArray::from_slice(&objects);
        if pasteboard.writeObjects(&array) {
            Ok(())
        } else {
            Err(anyhow!("NSPasteboard.writeObjects failed"))
        }
    })
}

#[cfg(not(target_os = "macos"))]
fn copy_files_to_clipboard_impl(paths: Vec<String>) -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::{
            Foundation::{GlobalFree, HANDLE},
            System::{
                DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData},
                Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock},
                Ole::CF_HDROP,
            },
            UI::Shell::DROPFILES,
        };

        let mut wide_paths: Vec<u16> = Vec::new();
        for path in &paths {
            wide_paths.extend(std::path::Path::new(path).as_os_str().encode_wide());
            wide_paths.push(0);
        }
        wide_paths.push(0);

        let header_len = std::mem::size_of::<DROPFILES>();
        let total_bytes = header_len + wide_paths.len() * std::mem::size_of::<u16>();
        unsafe {
            let hglobal = GlobalAlloc(GMEM_MOVEABLE, total_bytes);
            if hglobal.is_null() {
                return Err(anyhow!("GlobalAlloc failed"));
            }
            let data = GlobalLock(hglobal) as *mut u8;
            if data.is_null() {
                GlobalFree(hglobal);
                return Err(anyhow!("GlobalLock failed"));
            }
            let dropfiles = data as *mut DROPFILES;
            (*dropfiles).pFiles = header_len as u32;
            (*dropfiles).pt.x = 0;
            (*dropfiles).pt.y = 0;
            (*dropfiles).fNC = 0;
            (*dropfiles).fWide = 1;
            std::ptr::copy_nonoverlapping(
                wide_paths.as_ptr() as *const u8,
                data.add(header_len),
                wide_paths.len() * std::mem::size_of::<u16>(),
            );
            GlobalUnlock(hglobal);

            if OpenClipboard(std::ptr::null_mut()) == 0 {
                GlobalFree(hglobal);
                return Err(anyhow!("OpenClipboard failed"));
            }
            let result = if EmptyClipboard() == 0 {
                GlobalFree(hglobal);
                Err(anyhow!("EmptyClipboard failed"))
            } else if SetClipboardData(CF_HDROP as u32, hglobal as HANDLE).is_null() {
                GlobalFree(hglobal);
                Err(anyhow!("SetClipboardData failed"))
            } else {
                // The clipboard owns the memory after SetClipboardData succeeds.
                Ok(())
            };
            CloseClipboard();
            result
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = paths;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_rejects_empty_input() {
        assert_eq!(normalize_path_input(""), None);
        assert_eq!(normalize_path_input("   "), None);
    }

    #[test]
    fn normalize_accepts_absolute_paths() {
        assert_eq!(normalize_path_input("/"), Some("/".to_string()));
        assert_eq!(
            normalize_path_input(" /var/log "),
            Some("/var/log".to_string())
        );
    }

    #[test]
    fn normalize_expands_tilde_when_home_available() {
        let Ok(home) = std::env::var("HOME") else {
            return;
        };
        assert_eq!(normalize_path_input("~"), Some(home.clone()));
        assert_eq!(
            normalize_path_input("~/Documents"),
            Some(format!("{home}/Documents"))
        );
    }

    #[test]
    fn normalize_rejects_relative_paths_and_tilde_users() {
        assert_eq!(normalize_path_input("relative/path"), None);
        assert_eq!(normalize_path_input("./relative"), None);
        assert_eq!(normalize_path_input("~someone"), None);
        assert_eq!(normalize_path_input("~someone/Documents"), None);
    }

    #[test]
    fn normalize_watch_config_expands_home_root_and_ignore() {
        let Ok(home) = std::env::var("HOME") else {
            return;
        };

        let (root, ignore) = normalize_watch_config("~", vec!["~/Library".to_string()], None)
            .expect("~ 应该能作为监控根目录");

        assert_eq!(root, home);
        // 后端会额外补一条 /System/Volumes/Data（APFS 数据卷），保留即可
        assert!(ignore.contains(&format!("{home}/Library")), "ignore={ignore:?}");
    }

    #[test]
    fn normalize_watch_config_keeps_absolute_root() {
        let (root, _) = normalize_watch_config("/", vec![], None).expect("/ 有效");
        assert_eq!(root, "/");
    }

    #[test]
    fn normalize_watch_config_keeps_sharp_directives() {
        // #blk: / #chat:off 不是路径，也不能被当成非法输入丢掉
        let (_, ignore) = normalize_watch_config(
            "/",
            vec![
                "~/Library".to_string(),
                "#blk:.tmp, .bak".to_string(),
                "#chat:off".to_string(),
            ],
            None,
        )
        .expect("/ 有效");

        assert!(ignore.iter().any(|item| item == "#blk:.tmp, .bak"), "ignore={ignore:?}");
        assert!(ignore.iter().any(|item| item == "#chat:off"), "ignore={ignore:?}");
    }
}
