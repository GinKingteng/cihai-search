mod background;
mod commands;
mod lifecycle;
#[cfg(target_os = "macos")]
mod quicklook;
#[cfg(not(target_os = "macos"))]
#[path = "quicklook_windows.rs"]
mod quicklook;
mod search_activity;
mod sort;
mod window_controls;
mod updater;
mod usage;

use anyhow::{Context, Result};
use background::{
    BackgroundLoopChannels, IconPayload, build_search_cache, emit_status_bar_update,
    run_background_event_loop,
};
use cardinal_sdk::EventWatcher;
use commands::{
    NodeInfoRequest, SearchJob, SearchState, WatchConfigUpdate, activate_main_window,
    close_quicklook, copy_files_to_clipboard, get_app_status, get_nodes_info, get_sorted_view,
    hide_main_window, list_subdirectories, normalize_watch_config, open_full_disk_access_settings,
    open_in_finder, open_path, search, volume_name,
    set_tray_activation_policy, set_watch_config, start_logic, toggle_main_window,
    toggle_quicklook, trigger_rescan, update_icon_viewport, update_quicklook,
};
use crossbeam_channel::{Receiver, RecvTimeoutError, Sender, bounded, unbounded};
use lifecycle::{
    APP_QUIT, AppLifecycleState, EXIT_REQUESTED, emit_app_state, load_app_state, update_app_state,
};
use once_cell::sync::OnceCell;
use search_cache::{SearchCache, SearchOutcome, SlabIndex};
use search_cancel::CancellationToken;
use std::{
    path::{Path, PathBuf},
    sync::{Once, atomic::Ordering},
    time::Duration,
};
use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tracing::{info, level_filters::LevelFilter, warn};
use tracing_subscriber::EnvFilter;
use window_controls::{activate_window, hide_window};

static DB_PATH: OnceCell<PathBuf> = OnceCell::new();
pub(crate) static LOGIC_START: OnceCell<Sender<LogicStartConfig>> = OnceCell::new();
#[cfg(target_os = "macos")]
pub(crate) const DEFAULT_SYSTEM_IGNORE_PATH: &str = "/System/Volumes/Data";
#[cfg(not(target_os = "macos"))]
pub(crate) const DEFAULT_SYSTEM_IGNORE_PATH: &str = "$RECYCLE.BIN";
const FSE_LATENCY_SECS: f64 = 0.1;

#[derive(Debug, Clone)]
pub(crate) struct LogicStartConfig {
    pub watch_root: String,
    pub ignore_paths: Vec<String>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<()> {
    let builder = tracing_subscriber::fmt();
    if let Ok(filter) = EnvFilter::try_from_default_env() {
        builder.with_env_filter(filter).init();
    } else {
        builder.with_max_level(LevelFilter::INFO).init();
    }

    let (finish_tx, finish_rx) = bounded::<Sender<Option<SearchCache>>>(1);
    let (search_tx, search_rx) = unbounded::<SearchJob>();
    let (result_tx, result_rx) = unbounded::<Result<SearchOutcome>>();
    let (node_info_tx, node_info_rx) = unbounded::<NodeInfoRequest>();
    let (icon_viewport_tx, icon_viewport_rx) = unbounded::<(u64, Vec<SlabIndex>)>();
    let (rescan_tx, rescan_rx) = unbounded::<CancellationToken>();
    let (watch_config_tx, watch_config_rx) = unbounded::<WatchConfigUpdate>();
    let (icon_update_tx, icon_update_rx) = unbounded::<IconPayload>();
    let (update_window_state_tx, update_window_state_rx) = bounded::<()>(1);
    let (logic_start_tx, logic_start_rx) = bounded(1);
    LOGIC_START
        .set(logic_start_tx)
        .expect("LOGIC_START channel already initialized");

    let mut builder = tauri::Builder::default();
    #[cfg(not(feature = "dev"))]
    {
        builder = builder.plugin(tauri_plugin_prevent_default::init());
    }
    let update_window_state_tx_for_window = update_window_state_tx.clone();
    builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build());
    #[cfg(target_os = "macos")]
    {
        builder = builder.plugin(tauri_plugin_macos_permissions::init());
    }
    builder = builder
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags({
                    let mut flags = tauri_plugin_window_state::StateFlags::all();
                    // Windows 版使用 decorations:false + 自绘标题栏。旧版本保存的窗口状态里
                    // 有 "decorated": true，窗口状态插件默认会在启动时恢复它，覆盖无边框配置，
                    // 升级后顶部会重新出现原生标题栏。Windows 不再保存/恢复 decorations；
                    // 位置、大小、最大化等其余状态照旧。macOS 保持原行为，不受这里影响。
                    #[cfg(target_os = "windows")]
                    {
                        flags.remove(tauri_plugin_window_state::StateFlags::DECORATIONS);
                    }
                    flags
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }

            match event {
                WindowEvent::Focused(focused) => {
                    // 活跃区间跟随窗口前台状态：失焦只结束 active 区间，不算退出。
                    usage::report_window_focus(*focused);
                    let _ = update_window_state_tx_for_window.try_send(());
                }
                WindowEvent::CloseRequested { api, .. } => {
                    if EXIT_REQUESTED.load(Ordering::Relaxed) {
                        return;
                    }

                    api.prevent_close();

                    let Some(window) = window.get_webview_window("main") else {
                        warn!("Close requested but main window is unavailable");
                        return;
                    };

                    if hide_window(&window) {
                        // 关闭窗口 = 隐藏到后台常驻：只发 active_end(window_closed)，绝不发 exit。
                        usage::report_window_hidden("window_closed");
                        let _ = update_window_state_tx_for_window.try_send(());
                        info!("Main window hidden; Cardinal keeps running in the background");
                    }
                }
                _ => {}
            }
        });

    let app = builder
        .manage(SearchState::new(
            search_tx,
            result_rx,
            node_info_tx,
            icon_viewport_tx.clone(),
            rescan_tx.clone(),
            watch_config_tx.clone(),
            update_window_state_tx.clone(),
        ))
        .invoke_handler(tauri::generate_handler![
            search,
            get_nodes_info,
            get_sorted_view,
            update_icon_viewport,
            get_app_status,
            trigger_rescan,
            set_watch_config,
            open_in_finder,
            open_path,
            toggle_quicklook,
            close_quicklook,
            update_quicklook,
            start_logic,
            hide_main_window,
            activate_main_window,
            toggle_main_window,
            set_tray_activation_policy,
            open_full_disk_access_settings,
            copy_files_to_clipboard,
            list_subdirectories,
            volume_name,
            updater::check_update,
            updater::current_version,
            usage::usage_get_enabled,
            usage::usage_set_enabled,
            usage::usage_report_action,
            usage::usage_report_visibility,
            usage::usage_configure,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    // Windows 不需要 Tauri 默认的应用菜单栏（编辑/视图/窗口/帮助），
    // 窗口顶部只保留系统标题栏（软件名称、最小化、最大化、关闭）。
    #[cfg(target_os = "windows")]
    if let Err(err) = app.handle().remove_menu() {
        warn!("Failed to remove Windows default menu: {err}");
    }

    // Windows 11：给无边框窗口加系统圆角（Windows 10 会忽略该属性）。
    // 系统阴影已在 tauri.windows.conf.json 关闭（否则无边框窗口顶部会有一条 1px 黑线）。
    #[cfg(target_os = "windows")]
    if let Some(window) = app.get_webview_window("main")
        && let Ok(hwnd) = window.hwnd()
    {
        use windows_sys::Win32::Graphics::Dwm::{
            DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
        };
        let preference: i32 = DWMWCP_ROUND;
        let result = unsafe {
            DwmSetWindowAttribute(
                hwnd.0,
                DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                (&preference as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            )
        };
        if result < 0 {
            warn!("Failed to enable DWM rounded corners: HRESULT {result}");
        }
    }

    // 匿名使用统计 v2：恢复离线队列、入队本次启动的 launch + active_start，并启动上报线程。
    usage::initialize(&app.handle().to_owned());

    // 窗口跟着当前桌面走：从别的 Space 按快捷键唤起时，不要把人甩回原来的桌面
    if let Some(window) = app.get_webview_window("main") {
        window_controls::make_follow_active_space(&window);
    }

    let db_path = DB_PATH
        .get_or_try_init(|| app.path().app_config_dir().map(|p| p.join("cardinal.db")))
        .expect("Failed to initialize database path");

    let app_handle = &app.handle().to_owned();
    let channels = BackgroundLoopChannels {
        finish_rx,
        search_rx,
        result_tx,
        node_info_rx,
        icon_viewport_rx,
        rescan_rx,
        watch_config_rx,
        icon_update_tx,
        update_window_state_rx,
    };
    emit_app_state(app_handle);
    let icon_update_rx = &icon_update_rx;
    std::thread::scope(move |s| {
        s.spawn(|| {
            while let Ok(icon) = icon_update_rx.recv() {
                let mut icons = vec![icon];
                std::thread::sleep(Duration::from_millis(100));
                icons.extend(icon_update_rx.try_iter());
                info!("emitting {} icons", icons.len());
                app_handle.emit("icon_update", icons).unwrap();
            }
            info!("icon update thread exited");
        });

        let logic_start_rx = logic_start_rx;
        s.spawn(move || {
            let Some(config) = wait_for_logic_start(logic_start_rx) else {
                info!("Background thread quitting without Full Disk Access");
                return;
            };

            run_logic_thread(app_handle, db_path, channels, config);
        });

        app.run(move |app_handle, event| match event {
            RunEvent::Exit => {
                APP_QUIT.store(true, Ordering::Relaxed);
                // 幂等：若 ExitRequested 已经 flush 过，这里不会再发 exit。
                usage::shutdown(Duration::from_millis(1200));
                flush_cache_to_file_once(&finish_tx, db_path);
            }
            RunEvent::ExitRequested { api, code, .. } => {
                // 只有进程退出才发 exit（含 uptime_s / duration_s）；隐藏/关窗走不到这里。
                // 退出前同步尽力 flush，预算内完成即返回，不阻塞退出过久。
                usage::shutdown(Duration::from_millis(1200));
                let already_requested = EXIT_REQUESTED.swap(true, Ordering::Relaxed);
                APP_QUIT.store(true, Ordering::Relaxed);
                if !already_requested {
                    info!(
                        "Exit requested (code: {:?}); flushing cache before shutdown",
                        code
                    );
                }

                flush_cache_to_file_once(&finish_tx, db_path);

                if code.is_none() {
                    api.prevent_exit();
                    app_handle.exit(0);
                }
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => {
                // On macOS, clicking the Dock icon should bring the main window back even if the
                // app still "has windows" but they are hidden.
                if let Some(window) = app_handle.get_webview_window("main") {
                    activate_window(&window);
                } else {
                    warn!("Reopen requested but main window is unavailable");
                }
            }
            _ => {}
        });
    });

    Ok(())
}

fn run_logic_thread(
    app_handle: &tauri::AppHandle,
    db_path: &Path,
    channels: BackgroundLoopChannels,
    config: LogicStartConfig,
) {
    let fallback_root = if cfg!(target_os = "windows") {
        std::env::var("SystemDrive")
            .map(|drive| format!("{drive}\\"))
            .unwrap_or_else(|_| "C:\\".to_string())
    } else {
        "/".to_string()
    };
    let Some((watch_root, ignore_paths)) =
        normalize_watch_config(&config.watch_root, config.ignore_paths, Some(&fallback_root))
    else {
        warn!("Invalid watch root in start config; skipping background startup");
        return;
    };
    let path = PathBuf::from(&watch_root);
    let ignore_paths: Vec<_> = ignore_paths.into_iter().map(PathBuf::from).collect();

    let mut cache =
        match SearchCache::try_read_persistent_cache(&path, db_path, &ignore_paths, &APP_QUIT) {
            Ok(cached) => {
                info!("Loaded existing cache");
                emit_status_bar_update(app_handle, cached.get_total_files(), 0, 0);
                cached
            }
            Err(e) => {
                info!("Walking filesystem: {:?}", e);
                if let Some(cache) = build_search_cache(
                    app_handle,
                    &watch_root,
                    &ignore_paths,
                    CancellationToken::new_scan(),
                ) {
                    emit_status_bar_update(app_handle, cache.get_total_files(), 0, 0);
                    cache
                } else if APP_QUIT.load(Ordering::Relaxed) {
                    info!("Walk filesystem cancelled, app quitting");
                    channels
                        .finish_rx
                        .recv()
                        .expect("Failed to receive finish signal")
                        .send(None)
                        .expect("Failed to send None cache");
                    return;
                } else {
                    info!("Initial scan cancelled by newer request, use noop cache");
                    SearchCache::noop(path.clone(), ignore_paths.clone(), &APP_QUIT)
                }
            }
        };

    let event_watcher = if cache.is_noop() {
        info!("Using noop event watcher due to cancelled initial scan");
        EventWatcher::noop()
    } else {
        update_app_state(app_handle, AppLifecycleState::Updating);
        EventWatcher::spawn(
            watch_root.to_string(),
            cache.last_event_id(),
            FSE_LATENCY_SECS,
            cache.ignore_paths(),
        )
        .1
    };

    info!("Started background processing thread");
    // TODO(ldm0): remove this watch_root, use cache's path instead
    run_background_event_loop(
        app_handle,
        cache,
        event_watcher,
        channels,
        watch_root.to_string(),
        FSE_LATENCY_SECS,
        db_path.to_path_buf(),
    );

    info!("Background thread exited");
}

fn flush_cache_to_file_once(finish_tx: &Sender<Sender<Option<SearchCache>>>, db_path: &PathBuf) {
    static FLUSH_ONCE: Once = Once::new();
    if load_app_state() != AppLifecycleState::Ready {
        info!("App not fully initialized, skipping cache flush");
        return;
    }
    FLUSH_ONCE.call_once(move || {
        let (cache_tx, cache_rx) = bounded::<Option<SearchCache>>(1);
        finish_tx
            .send(cache_tx)
            .context("cache_tx is closed")
            .unwrap();
        if let Some(cache) = cache_rx.recv().context("cache_tx is closed").unwrap() {
            cache
                .flush_to_file(db_path)
                .context("Failed to write cache to file")
                .unwrap();

            info!("Cache flushed successfully to {:?}", db_path);
        } else {
            info!("Cancelled before data constructed, no cache to flush");
        }
    });
}

fn wait_for_logic_start(rx: Receiver<LogicStartConfig>) -> Option<LogicStartConfig> {
    info!("Waiting for Full Disk Access signal from the frontend");
    loop {
        if APP_QUIT.load(Ordering::Relaxed) {
            return None;
        }

        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(config) => {
                info!(
                    "Received Full Disk Access grant, starting background processing (watch_root={}, ignore_paths={})",
                    config.watch_root,
                    config.ignore_paths.len()
                );
                return Some(config);
            }
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => {
                warn!("Full Disk Access channel disconnected before grant");
                return None;
            }
        }
    }
}
