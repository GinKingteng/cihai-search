//! Windows 预览：沿用 macOS 的命令载荷；当前用系统默认程序打开文件作为预览入口。

use serde::Deserialize;
use tauri::AppHandle;
use tracing::warn;

#[derive(Debug, Clone, Copy, Deserialize, Default)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickLookItemInput {
    pub path: String,
    pub rect: Option<ScreenRect>,
    pub transition_image: Option<String>,
}

fn open_with_system(path: &str) {
    if let Err(err) = std::process::Command::new("cmd")
        .args(["/C", "start", "", path])
        .spawn()
    {
        warn!(path, %err, "failed to open preview file");
    }
}

pub fn toggle_preview_panel(_app_handle: AppHandle, items: Vec<QuickLookItemInput>) {
    if let Some(first) = items.first() {
        open_with_system(&first.path);
    }
}

pub fn update_preview_panel(_app_handle: AppHandle, _items: Vec<QuickLookItemInput>) {}

pub fn close_preview_panel(_app_handle: AppHandle) {}
