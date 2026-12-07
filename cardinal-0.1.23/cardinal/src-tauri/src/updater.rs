//! 更新检查。
//!
//! 只做「查一下有没有新版本」，把结果交回前端展示。
//! 真正的安装走两条路：
//! - 用户点「下载」→ 打开官网下载页（HTTP 直链，最稳）
//! - 后续可接 download_and_install 做静默升级

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
pub struct UpdateInfo {
    /// 远端最新版本
    pub version: String,
    /// 当前运行的版本
    pub current: String,
    /// 更新说明（Markdown）
    pub notes: Option<String>,
    /// 发布日期
    pub date: Option<String>,
}

/// 查一次更新。没有新版本返回 None，出错返回 Err（前端据此提示「检查失败」）。
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(update)) => Ok(Some(UpdateInfo {
            version: update.version.clone(),
            current: update.current_version.clone(),
            notes: update.body.clone(),
            date: update.date.map(|d| d.to_string()),
        })),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// 当前版本号，给设置页显示用（不联网）。
#[tauri::command]
pub fn current_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}
