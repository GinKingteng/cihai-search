use crate::commands::SearchState;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindow};
use tracing::{error, info, warn};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowToggle {
    Hidden,
    Shown,
    Failed,
}

pub fn activate_window<R: Runtime>(window: &WebviewWindow<R>) {
    // 每次唤起前都确认一次：窗口要跟着当前桌面出现，别把人甩回原来的 Space。
    // AppKit 只允许主线程调用，从 IPC 进来时这里是 tokio worker，必须投递过去。
    let follow_window = window.clone();
    if let Err(err) = window.app_handle().run_on_main_thread(move || {
        make_follow_active_space(&follow_window);
    }) {
        error!(?err, "Failed to dispatch collection behavior update");
    }

    if let Ok(true) = window.is_minimized()
        && let Err(err) = window.unminimize()
    {
        error!(?err, "Failed to unminimize window");
    }

    if let Ok(false) = window.is_visible()
        && let Err(err) = window.show()
    {
        error!(?err, "Failed to show window");
    }

    if let Err(err) = window.set_focus() {
        error!(?err, "Failed to focus window");
    }
}

pub fn hide_window<R: Runtime>(window: &WebviewWindow<R>) -> bool {
    if let Err(err) = window.hide() {
        error!(?err, "Failed to hide window");
        return false;
    }
    true
}

pub fn trigger_quick_launch<R: Runtime>(window: &WebviewWindow<R>) {
    activate_window(window);

    if let Err(err) = window.emit("quick_launch", ()) {
        error!(?err, "Failed to emit quick launch event");
    }
}

pub fn toggle_window<R: Runtime>(window: &WebviewWindow<R>) -> WindowToggle {
    let is_visible = window.is_visible().unwrap_or(true);
    let is_minimized = window.is_minimized().unwrap_or(false);
    let is_focused = window.is_focused().unwrap_or(false);

    if is_visible && !is_minimized && is_focused {
        if hide_window(window) {
            WindowToggle::Hidden
        } else {
            WindowToggle::Failed
        }
    } else {
        trigger_quick_launch(window);
        WindowToggle::Shown
    }
}

pub fn is_main_window_foreground(app_handle: &AppHandle) -> bool {
    let Some(window) = app_handle.get_webview_window("main") else {
        return false;
    };

    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    let minimized = window.is_minimized().unwrap_or(false);

    visible && focused && !minimized
}

pub fn activate_main_window_impl(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        activate_window(&window);
        info!("Main window activated via command");
        if let Some(state) = app.try_state::<SearchState>() {
            let _ = state.update_window_state_tx.try_send(());
        }
    } else {
        warn!("Activate requested but main window is unavailable");
    }
}

pub fn hide_main_window_impl(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        hide_window(&window);
        info!("Main window hidden via command");
        if let Some(state) = app.try_state::<SearchState>() {
            let _ = state.update_window_state_tx.try_send(());
        }
    }
}

pub fn toggle_main_window_impl(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if matches!(toggle_window(&window), WindowToggle::Hidden) {
            info!("Main window hidden via command");
        } else {
            info!("Main window shown via command");
        }
        if let Some(state) = app.try_state::<SearchState>() {
            let _ = state.update_window_state_tx.try_send(());
        }
    } else {
        warn!("Toggle requested but main window is unavailable");
    }
}

/// 让主窗口像 Spotlight 一样：在任意桌面、任意应用上面都能直接出现。
///
/// 只设 MoveToActiveSpace 不够——窗口跟着当前桌面走，但切到别的应用时它还是会被压在下面，
/// 而且系统仍可能先做一次桌面切换。这里改成 CanJoinAllSpaces：窗口在所有桌面同时存在，
/// 再抬到浮动层，唤起时直接压在别的窗口上，不需要抢焦点、也不切桌面。
#[cfg(target_os = "macos")]
pub fn make_follow_active_space<R: Runtime>(window: &WebviewWindow<R>) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    let Ok(ptr) = window.ns_window() else {
        warn!("ns_window unavailable; skip collection behavior setup");
        return;
    };

    unsafe {
        let ns_window = &*(ptr as *const NSWindow);
        let behavior = ns_window.collectionBehavior()
            | NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary;
        ns_window.setCollectionBehavior(behavior);
        // NSFloatingWindowLevel = 3：压住普通应用窗口
        ns_window.setLevel(3);
    }
    info!("Main window floats on every Space");
}

#[cfg(not(target_os = "macos"))]
pub fn make_follow_active_space<R: Runtime>(_window: &WebviewWindow<R>) {}

/// 打开「完全磁盘访问」设置页。
///
/// 两件事必须一起做：
/// 1. 先把主窗口降回普通层级。窗口现在是 floating（浮在所有应用之上），
///    不降级的话系统设置会被它盖住，看起来就是「点了按钮、设置没出来」。
/// 2. 用 spawn 而不是 output —— 插件的实现是 `Command::output()`，会一直等 `open` 退出，
///    系统设置启动慢的时候界面就卡在那里了。
pub fn open_full_disk_access_settings<R: Runtime>(window: &WebviewWindow<R>) {
    // 必须在主线程调用；调用方负责投递（见 commands.rs 里的同名命令）。
    #[cfg(target_os = "macos")]
    unsafe {
        use objc2_app_kit::NSWindow;
        if let Ok(ptr) = window.ns_window() {
            let ns_window = &*(ptr as *const NSWindow);
            ns_window.setLevel(0); // NSNormalWindowLevel
        }
    }

    if let Err(error) = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles")
        .spawn()
    {
        warn!("Failed to open System Settings: {error}");
    }
}
