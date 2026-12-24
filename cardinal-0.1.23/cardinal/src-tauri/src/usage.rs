//! 匿名使用统计 v2（青藤坊客户端使用统计）。
//!
//! 采集、持久队列、生命周期与网络上报全部在 Rust 侧完成；renderer 只通过 command
//! 报告白名单动作、页面可见性以及开关选择，不接触 install_id、队列和事件字段。
//! 规范见 `青藤坊-使用统计v2规范.md` 第 3 节：
//! - launch 每个进程启动只入队一次；active_start/active_end 表示活跃区间；
//!   活跃期间每 30s 一条 heartbeat（aid/seq/active_s，单调时钟）；
//!   隐藏 / 最小化 / 关窗只发 active_end，进程退出才发 exit(uptime_s, duration_s)；
//! - 离线队列先持久化再发送，按逐事件回执删除；429 遵循 Retry-After，失败指数退避；
//!   退出前同步尽力 flush，预算用尽即停（剩余队列下次启动重试）。
//! - 开关关闭后立即停止采集、清空内存与磁盘队列、不发任何请求；重新开启重置 install_id。

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;
use tracing::{debug, info, warn};

pub const APP: &str = "cihai";
pub const CHANNEL: &str = "cihai";
pub const SCHEMA: u32 = 2;
pub const DEFAULT_ENDPOINT: &str = "https://www.jianqingteng.com/qingtengfang/api/usage.php";
const ENDPOINT_ENV: &str = "CIHAI_USAGE_ENDPOINT";

/// 心跳周期（规范要求 30–60s）。
const HEARTBEAT_INTERVAL_MS: u64 = 30_000;
const MAX_EVENTS_PER_REQUEST: usize = 100;
const MAX_PAYLOAD_BYTES: usize = 60_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(3);
const EXIT_REQUEST_TIMEOUT: Duration = Duration::from_millis(900);
const SHUTDOWN_BUDGET: Duration = Duration::from_millis(1500);
const ACTIVE_MAX_SECS: u64 = 86_400;
pub const QUEUE_MAX: usize = 5_000;
pub const QUEUE_TTL_SECS: i64 = 14 * 24 * 60 * 60;
const BACKOFF_BASE_MS: u64 = 30_000;
const BACKOFF_MAX_MS: u64 = 30 * 60_000;
const RETRY_AFTER_MAX_SECS: u64 = 3_600;
const UNSUPPORTED_RETRY_MS: u64 = 10 * 60_000;
const MAX_PROPS_BYTES: usize = 512;

/// action 白名单（规范只允许约定动作；路径 / 文件名 / 搜索词等永不进入事件）。
const ALLOWED_ACTIONS: &[&str] = &[
    "search",
    "reveal",
    "folder_open",
    "quicklook",
    "copy_path",
    "rescan",
    "open_settings",
];

/// props 里允许的短枚举值（防止把任意文本误传成隐私内容）。
const ALLOWED_SOURCES: &[&str] = &[
    "hotkey",
    "menu",
    "context_menu",
    "button",
    "tree",
    "tray",
];

const EVENT_TYPES: &[&str] = &[
    "launch",
    "active_start",
    "heartbeat",
    "active_end",
    "exit",
    "action",
];

const END_REASONS: &[&str] = &[
    "idle",
    "hidden",
    "minimized",
    "window_closed",
    "suspend",
    "lock",
    "quit",
    "logout",
    "page_hidden",
    "other",
];

const START_REASONS: &[&str] = &["open", "foreground", "visible"];

// ---------------------------------------------------------------------------
// 事件 / 设置模型
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct UsageEvent {
    pub eid: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub t: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub session: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aid: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_s: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime_s: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_s: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub props: Option<BTreeMap<String, Value>>,
}

fn default_enabled() -> bool {
    true
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Settings {
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub install_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locale: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tz_offset: Option<i32>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: true,
            install_id: String::new(),
            locale: None,
            tz_offset: None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct ClientMeta {
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub os_version: String,
    pub locale: String,
    pub tz_offset: i32,
}

// ---------------------------------------------------------------------------
// 可注入的时钟 / 存储 / 传输（便于单测）
// ---------------------------------------------------------------------------

pub trait UsageClock: Send + Sync {
    fn unix_secs(&self) -> i64;
    fn mono_millis(&self) -> u64;
}

struct SystemClock;

impl UsageClock for SystemClock {
    fn unix_secs(&self) -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0)
    }

    fn mono_millis(&self) -> u64 {
        static ORIGIN: OnceLock<Instant> = OnceLock::new();
        ORIGIN.get_or_init(Instant::now).elapsed().as_millis() as u64
    }
}

pub trait UsageStore: Send + Sync {
    fn load_settings(&self) -> Settings;
    fn save_settings(&self, settings: &Settings);
    fn load_queue(&self) -> Vec<UsageEvent>;
    fn save_queue(&self, queue: &[UsageEvent]);
}

pub struct FileStore {
    dir: PathBuf,
}

impl FileStore {
    pub fn new(dir: PathBuf) -> Self {
        if let Err(err) = fs::create_dir_all(&dir) {
            warn!("usage: 无法创建统计目录 {:?}: {err}", dir);
        }
        Self { dir }
    }

    fn settings_path(&self) -> PathBuf {
        self.dir.join("settings.json")
    }

    fn queue_path(&self) -> PathBuf {
        self.dir.join("queue.json")
    }

    fn atomic_write(path: &Path, bytes: &[u8]) {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            return;
        };
        let tmp = path.with_file_name(format!(".{name}.tmp"));
        if let Err(err) = fs::write(&tmp, bytes) {
            warn!("usage: 写入 {:?} 失败: {err}", tmp);
            return;
        }
        #[cfg(windows)]
        {
            // Windows 上 rename 不能覆盖已有文件
            let _ = fs::remove_file(path);
        }
        if let Err(err) = fs::rename(&tmp, path) {
            warn!("usage: 替换 {:?} 失败: {err}", path);
        }
    }
}

impl UsageStore for FileStore {
    fn load_settings(&self) -> Settings {
        let path = self.settings_path();
        match fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Settings>(&text) {
                Ok(settings) => settings,
                Err(err) => {
                    // 设置损坏时按「关闭」处理（fail closed）：不能因为文件损坏就悄悄重新开启统计。
                    warn!("usage: 设置文件损坏，按关闭统计处理: {err}");
                    Settings {
                        enabled: false,
                        install_id: String::new(),
                        locale: None,
                        tz_offset: None,
                    }
                }
            },
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Settings::default(),
            Err(err) => {
                warn!("usage: 读取设置失败，按关闭统计处理: {err}");
                Settings {
                    enabled: false,
                    install_id: String::new(),
                    locale: None,
                    tz_offset: None,
                }
            }
        }
    }

    fn save_settings(&self, settings: &Settings) {
        match serde_json::to_vec(settings) {
            Ok(bytes) => Self::atomic_write(&self.settings_path(), &bytes),
            Err(err) => warn!("usage: 序列化设置失败: {err}"),
        }
    }

    fn load_queue(&self) -> Vec<UsageEvent> {
        let path = self.queue_path();
        match fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Vec<UsageEvent>>(&text) {
                Ok(queue) => queue,
                Err(err) => {
                    warn!("usage: 队列文件损坏，已忽略: {err}");
                    Vec::new()
                }
            },
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(err) => {
                warn!("usage: 读取队列失败: {err}");
                Vec::new()
            }
        }
    }

    fn save_queue(&self, queue: &[UsageEvent]) {
        match serde_json::to_vec(queue) {
            Ok(bytes) => Self::atomic_write(&self.queue_path(), &bytes),
            Err(err) => warn!("usage: 序列化队列失败: {err}"),
        }
    }
}

pub enum SendOutcome {
    Response {
        status: u16,
        retry_after: Option<u64>,
        body: String,
    },
    NetworkError(String),
}

pub trait UsageTransport: Send + Sync {
    fn post(&self, url: &str, body: &str, timeout: Duration) -> SendOutcome;
}

struct ReqwestTransport;

impl ReqwestTransport {
    fn parse_retry_after(value: &str) -> Option<u64> {
        // 只处理秒数形式；HTTP-date 形式退回退避策略。
        value.trim().parse::<u64>().ok()
    }
}

impl UsageTransport for ReqwestTransport {
    fn post(&self, url: &str, body: &str, timeout: Duration) -> SendOutcome {
        let timeout = timeout.max(Duration::from_millis(100));
        let client = match reqwest::blocking::Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
        {
            Ok(client) => client,
            Err(err) => return SendOutcome::NetworkError(err.to_string()),
        };
        match client
            .post(url)
            .header("Content-Type", "application/json")
            .timeout(timeout)
            .body(body.to_string())
            .send()
        {
            Ok(response) => {
                let status = response.status().as_u16();
                let retry_after = response
                    .headers()
                    .get("retry-after")
                    .and_then(|value| value.to_str().ok())
                    .and_then(Self::parse_retry_after);
                let body = response.text().unwrap_or_default();
                SendOutcome::Response {
                    status,
                    retry_after,
                    body,
                }
            }
            Err(err) => SendOutcome::NetworkError(err.to_string()),
        }
    }
}

// ---------------------------------------------------------------------------
// 随机 id / 校验工具
// ---------------------------------------------------------------------------

/// 跨应用共享匿名设备 ID（随机 32 位 hex；只做同机多应用归并，不采集硬件信息）。
fn shared_device_id() -> String {
    let base = if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join("Library/Application Support/QingTengFang"))
    } else if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(|h| std::path::PathBuf::from(h).join("QingTengFang"))
    } else {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))
            .map(|h| h.join("QingTengFang"))
    };
    let Some(dir) = base else { return String::new() };
    let file = dir.join("device-id");
    if let Ok(raw) = fs::read_to_string(&file) {
        let t = raw.trim().to_lowercase();
        if t.len() == 32 && is_lower_hex(&t) { return t; }
    }
    let _ = fs::create_dir_all(&dir);
    let id = random_hex(16);
    let tmp = dir.join(format!("device-id.{}.tmp", std::process::id()));
    if fs::write(&tmp, &id).is_ok() {
        let _ = fs::rename(&tmp, &file);
    }
    if let Ok(raw) = fs::read_to_string(&file) {
        let t = raw.trim().to_lowercase();
        if t.len() == 32 && is_lower_hex(&t) { return t; }
    }
    id
}

fn random_hex(byte_count: usize) -> String {
    let mut buf = vec![0u8; byte_count];
    if getrandom::getrandom(&mut buf).is_err() {
        // 极少数环境下系统随机源不可用：退回时间 + 指针混合的 xorshift（只用于匿名 id）。
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let mut state = nanos
            ^ (byte_count as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
            ^ (buf.as_ptr() as u64);
        for byte in buf.iter_mut() {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            *byte = state as u8;
        }
    }
    let mut out = String::with_capacity(byte_count * 2);
    for byte in buf {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn is_lower_hex(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn is_short_token(value: &str, max_len: usize) -> bool {
    !value.is_empty()
        && value.len() <= max_len
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'.' || b == b'-')
}

fn backoff_ms(failures: u32) -> u64 {
    let exponent = failures.saturating_sub(1).min(16);
    BACKOFF_BASE_MS
        .saturating_mul(1u64 << exponent)
        .min(BACKOFF_MAX_MS)
}

fn payload_size(event: &UsageEvent) -> usize {
    serde_json::to_vec(event).map(|b| b.len()).unwrap_or(usize::MAX)
}

/// props：只保留该动作约定过的键与短枚举/数字/布尔值，序列化后不超过 512 字节。
fn sanitize_props(
    action: &str,
    props: Option<&BTreeMap<String, Value>>,
) -> Option<BTreeMap<String, Value>> {
    let props = props?;
    let allowed_keys: &[&str] = match action {
        "search" => &["has_query"],
        "reveal" | "folder_open" | "quicklook" | "open_settings" => &["source"],
        "copy_path" => &["count"],
        _ => &[],
    };
    let mut out = BTreeMap::new();
    for (key, value) in props {
        if !allowed_keys.contains(&key.as_str()) {
            continue;
        }
        match (key.as_str(), value) {
            ("has_query", Value::Bool(flag)) => {
                out.insert(key.clone(), Value::Bool(*flag));
            }
            ("count", Value::Number(number)) => {
                if let Some(count) = number.as_i64()
                    && (0..=100_000).contains(&count)
                {
                    out.insert(key.clone(), Value::from(count));
                }
            }
            ("source", Value::String(source)) => {
                if ALLOWED_SOURCES.contains(&source.as_str()) {
                    out.insert(key.clone(), Value::String(source.clone()));
                }
            }
            _ => {}
        }
    }
    if out.is_empty() {
        return None;
    }
    let size = serde_json::to_vec(&out).map(|b| b.len()).unwrap_or(usize::MAX);
    if size > MAX_PROPS_BYTES {
        return None;
    }
    Some(out)
}

// ---------------------------------------------------------------------------
// 游戏引擎（单线程状态机）
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct FlushBatch {
    pub endpoint: String,
    pub body: String,
    pub eids: Vec<String>,
}

#[derive(Clone, Debug)]
struct ActiveSpan {
    aid: String,
    seq: u32,
    started_ms: u64,
    last_beat_ms: u64,
}

#[derive(Deserialize)]
struct UsageResponse {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    results: Option<Vec<EventResult>>,
}

#[derive(Deserialize)]
struct EventResult {
    eid: String,
    status: String,
    #[serde(default)]
    reason: Option<String>,
}

#[derive(Serialize)]
struct UsagePayload<'a> {
    schema: u32,
    app: &'static str,
    install_id: &'a str,
    version: &'a str,
    platform: &'a str,
    arch: &'a str,
    os_version: &'a str,
    locale: &'a str,
    channel: &'static str,
    tz_offset: i32,
    device_id: String,
    events: &'a [UsageEvent],
}

pub struct UsageEngine {
    clock: Arc<dyn UsageClock>,
    store: Arc<dyn UsageStore>,
    meta: ClientMeta,
    endpoint: String,
    settings: Settings,
    session: String,
    process_start_ms: u64,
    active: Option<ActiveSpan>,
    queue: VecDeque<UsageEvent>,
    next_retry_at_ms: u64,
    failures: u32,
    shutting_down: bool,
    in_flight: bool,
    launch_emitted: bool,
}

impl UsageEngine {
    pub fn new(
        clock: Arc<dyn UsageClock>,
        store: Arc<dyn UsageStore>,
        mut meta: ClientMeta,
        endpoint: String,
    ) -> Self {
        let mut settings = store.load_settings();
        if let Some(locale) = settings.locale.clone() {
            meta.locale = locale;
        }
        if let Some(tz_offset) = settings.tz_offset {
            meta.tz_offset = tz_offset;
        }
        if !is_lower_hex(&settings.install_id) || !(16..=64).contains(&settings.install_id.len()) {
            settings.install_id.clear();
        }

        let mut engine = Self {
            clock,
            store,
            meta,
            endpoint,
            settings,
            session: String::new(),
            process_start_ms: 0,
            active: None,
            queue: VecDeque::new(),
            next_retry_at_ms: 0,
            failures: 0,
            shutting_down: false,
            in_flight: false,
            launch_emitted: false,
        };

        let persisted_queue = engine.store.load_queue();
        if engine.settings.enabled {
            if engine.settings.install_id.is_empty() {
                engine.settings.install_id = random_hex(16);
                engine.save_settings();
            }
            // 上次进程离线留下的队列先恢复（只保留 schema 2 事件，先写队列再发）。
            engine.queue = persisted_queue
                .into_iter()
                .filter(|event| EVENT_TYPES.contains(&event.kind.as_str()))
                .collect();
            engine.prune_queue();
            engine.persist_queue();
            engine.begin_session("open");
        } else {
            // 关闭统计：不恢复旧队列，并把磁盘上可能残留的队列清掉。
            if !persisted_queue.is_empty() {
                engine.store.save_queue(&[]);
            }
        }
        engine
    }

    fn now(&self) -> u64 {
        self.clock.mono_millis()
    }

    fn save_settings(&self) {
        self.store.save_settings(&self.settings);
    }

    fn persist_queue(&self) {
        let queue: Vec<UsageEvent> = self.queue.iter().cloned().collect();
        self.store.save_queue(&queue);
    }

    fn prune_queue(&mut self) {
        let now = self.clock.unix_secs();
        let before = self.queue.len();
        self.queue
            // 未来时间戳（时钟回拨 / 旧数据）保留；其余按 TTL 裁剪，避免 u64 减法下溢。
            .retain(|event| event.t > now || now.saturating_sub(event.t) <= QUEUE_TTL_SECS);
        while self.queue.len() > QUEUE_MAX {
            self.queue.pop_front();
        }
        if self.queue.len() != before {
            debug!(
                "usage: 队列裁剪 {} 条（TTL {}s / 上限 {}）",
                before - self.queue.len(),
                QUEUE_TTL_SECS,
                QUEUE_MAX
            );
        }
    }

    fn new_event(&self, kind: &str) -> UsageEvent {
        UsageEvent {
            eid: random_hex(16),
            kind: kind.to_string(),
            t: self.clock.unix_secs(),
            version: Some(self.meta.version.clone()),
            session: self.session.clone(),
            aid: None,
            seq: None,
            active_s: None,
            reason: None,
            uptime_s: None,
            duration_s: None,
            action: None,
            props: None,
        }
    }

    fn enqueue(&mut self, event: UsageEvent) {
        self.queue.push_back(event);
        self.prune_queue();
        // 先写队列再发：入队即落盘。
        self.persist_queue();
    }

    fn begin_session(&mut self, reason: &str) {
        self.session = random_hex(6); // 12 hex
        self.process_start_ms = self.now();
        self.active = None;
        self.next_retry_at_ms = 0;
        self.failures = 0;
        self.shutting_down = false;
        // launch：每个进程启动只入队一次（同进程内开关切换不再重复 launch）。
        if !self.launch_emitted {
            let launch = self.new_event("launch");
            self.enqueue(launch);
            self.launch_emitted = true;
        }
        self.start_active(reason);
    }

    pub fn enabled(&self) -> bool {
        self.settings.enabled
    }

    pub fn install_id(&self) -> &str {
        &self.settings.install_id
    }

    pub fn queue(&self) -> Vec<UsageEvent> {
        self.queue.iter().cloned().collect()
    }

    #[allow(dead_code)]
    pub fn next_retry_at_ms(&self) -> u64 {
        self.next_retry_at_ms
    }

    /// 真正可关闭的开关：关闭立即停止采集、清空内存与磁盘队列；开启生成新 install_id。
    pub fn set_enabled(&mut self, enabled: bool) -> bool {
        if self.settings.enabled == enabled {
            return self.settings.enabled;
        }
        self.settings.enabled = enabled;
        if enabled {
            self.settings.install_id = random_hex(16);
            self.save_settings();
            self.begin_session("open");
        } else {
            self.settings.install_id.clear();
            self.save_settings();
            self.queue.clear();
            self.persist_queue();
            self.active = None;
            self.session.clear();
            self.next_retry_at_ms = 0;
            self.failures = 0;
        }
        self.settings.enabled
    }

    fn start_active(&mut self, reason: &str) {
        if !self.settings.enabled || self.shutting_down || self.active.is_some() {
            return;
        }
        let reason = if START_REASONS.contains(&reason) {
            reason
        } else {
            "other"
        };
        let aid = random_hex(6); // 12 hex
        let mut event = self.new_event("active_start");
        event.aid = Some(aid.clone());
        event.reason = Some(reason.to_string());
        self.enqueue(event);
        let now = self.now();
        self.active = Some(ActiveSpan {
            aid,
            seq: 0,
            started_ms: now,
            last_beat_ms: now,
        });
    }

    fn end_active(&mut self, reason: &str) {
        let reason = if END_REASONS.contains(&reason) {
            reason
        } else {
            "other"
        };
        let Some(span) = self.active.take() else {
            return;
        };
        let now = self.now();
        let active_s = ((now.saturating_sub(span.started_ms)) / 1000).min(ACTIVE_MAX_SECS);
        let mut event = self.new_event("active_end");
        event.aid = Some(span.aid);
        event.seq = Some(span.seq + 1);
        event.active_s = Some(active_s);
        event.reason = Some(reason.to_string());
        self.enqueue(event);
    }

    /// 窗口失焦：结束当前活跃区间（用户切到别的应用后不再计入活跃时长）。
    pub fn on_focus(&mut self, focused: bool) {
        if !self.settings.enabled || self.shutting_down {
            return;
        }
        if focused {
            self.start_active("foreground");
        } else {
            self.end_active("hidden");
        }
    }

    /// renderer 页面可见性（visibilitychange / pagehide / pageshow）。
    pub fn on_page_visibility(&mut self, hidden: bool) {
        if !self.settings.enabled || self.shutting_down {
            return;
        }
        if hidden {
            self.end_active("page_hidden");
        } else {
            self.start_active("visible");
        }
    }

    /// 窗口被隐藏 / 最小化 / 关闭（常驻进程仍在运行，只结束活跃区间，不发 exit）。
    pub fn on_window_hidden(&mut self, reason: &str) {
        if !self.settings.enabled || self.shutting_down {
            return;
        }
        self.end_active(reason);
    }

    /// 由调度线程周期调用：活跃期间每 30s 入队一条 heartbeat。
    pub fn maybe_heartbeat(&mut self) {
        if !self.settings.enabled || self.shutting_down {
            return;
        }
        let now = self.now();
        let Some((aid, seq, active_s)) = self.active.as_mut().and_then(|span| {
            if now.saturating_sub(span.last_beat_ms) < HEARTBEAT_INTERVAL_MS {
                return None;
            }
            span.seq += 1;
            span.last_beat_ms = now;
            let active_s = ((now.saturating_sub(span.started_ms)) / 1000).min(ACTIVE_MAX_SECS);
            Some((span.aid.clone(), span.seq, active_s))
        }) else {
            return;
        };
        let mut event = self.new_event("heartbeat");
        event.aid = Some(aid);
        event.seq = Some(seq);
        event.active_s = Some(active_s);
        self.enqueue(event);
    }

    pub fn record_action(&mut self, action: &str, props: Option<&BTreeMap<String, Value>>) {
        if !self.settings.enabled || self.shutting_down {
            return;
        }
        if !is_short_token(action, 32) || !ALLOWED_ACTIONS.contains(&action) {
            debug!("usage: 忽略未在白名单内的动作 {action:?}");
            return;
        }
        let props = sanitize_props(action, props);
        let mut event = self.new_event("action");
        event.action = Some(action.to_string());
        event.props = props;
        self.enqueue(event);
    }

    pub fn configure(&mut self, locale: Option<String>, tz_offset: Option<i32>) {
        let mut changed = false;
        if let Some(locale) = locale {
            let clean: String = locale
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .take(16)
                .collect();
            if !clean.is_empty() && clean != self.meta.locale {
                self.meta.locale = clean.clone();
                self.settings.locale = Some(clean);
                changed = true;
            }
        }
        if let Some(tz_offset) = tz_offset {
            let tz_offset = tz_offset.clamp(-86_400, 86_400);
            if tz_offset != self.meta.tz_offset {
                self.meta.tz_offset = tz_offset;
                self.settings.tz_offset = Some(tz_offset);
                changed = true;
            }
        }
        if changed {
            self.save_settings();
        }
    }

    /// 进程退出：先结束活跃区间，再入队唯一一条 exit（uptime_s / duration_s），并落盘。
    pub fn on_process_exit(&mut self) {
        if self.shutting_down {
            return;
        }
        self.shutting_down = true;
        if !self.settings.enabled {
            return;
        }
        self.end_active("quit");
        let now = self.now();
        let uptime_s = ((now.saturating_sub(self.process_start_ms)) / 1000).min(ACTIVE_MAX_SECS);
        let mut event = self.new_event("exit");
        event.uptime_s = Some(uptime_s);
        event.duration_s = Some(uptime_s);
        event.reason = Some("quit".to_string());
        self.enqueue(event);
    }

    fn serialize_batch(&self, events: &[UsageEvent]) -> String {
        let payload = UsagePayload {
            schema: SCHEMA,
            app: APP,
            install_id: &self.settings.install_id,
            version: &self.meta.version,
            platform: &self.meta.platform,
            arch: &self.meta.arch,
            os_version: &self.meta.os_version,
            locale: &self.meta.locale,
            channel: CHANNEL,
            tz_offset: self.meta.tz_offset,
            device_id: shared_device_id(),
            events,
        };
        serde_json::to_string(&payload).unwrap_or_default()
    }

    /// 取一批待发事件（不超过 100 条 / 64KB）。只读队列，回执确认后才删除。
    pub fn make_batch(&mut self, now_ms: u64) -> Option<FlushBatch> {
        if !self.settings.enabled || self.queue.is_empty() || self.in_flight {
            return None;
        }
        if self.next_retry_at_ms != 0 && now_ms < self.next_retry_at_ms {
            return None;
        }
        self.next_retry_at_ms = 0;

        let max_count = self.queue.len().min(MAX_EVENTS_PER_REQUEST);
        let mut take = 0usize;
        let mut size = 0usize;
        for event in self.queue.iter().take(max_count) {
            let event_size = payload_size(event) + 1;
            if take > 0 && size + event_size > MAX_PAYLOAD_BYTES {
                break;
            }
            size += event_size;
            take += 1;
        }
        if take == 0 {
            return None;
        }
        let events: Vec<UsageEvent> = self.queue.iter().take(take).cloned().collect();
        let body = self.serialize_batch(&events);
        if body.is_empty() || body.len() > 65_536 {
            self.schedule_retry(now_ms);
            return None;
        }
        self.in_flight = true;
        Some(FlushBatch {
            endpoint: self.endpoint.clone(),
            body,
            eids: events.iter().map(|event| event.eid.clone()).collect(),
        })
    }

    fn remove_eids(&mut self, eids: &[String]) -> usize {
        let set: HashSet<&str> = eids.iter().map(String::as_str).collect();
        let before = self.queue.len();
        self.queue.retain(|event| !set.contains(event.eid.as_str()));
        let removed = before - self.queue.len();
        if removed > 0 {
            self.persist_queue();
        }
        removed
    }

    fn schedule_retry(&mut self, now_ms: u64) {
        self.failures = self.failures.saturating_add(1);
        let delay = backoff_ms(self.failures);
        self.next_retry_at_ms = now_ms.saturating_add(delay);
    }

    /// 应用一次发送结果：按回执逐事件删除；失败/429/旧服务端/404 分别处理。
    pub fn apply_result(&mut self, batch: &FlushBatch, outcome: SendOutcome) {
        self.in_flight = false;
        if !self.settings.enabled {
            return;
        }
        let now = self.now();
        match outcome {
            SendOutcome::NetworkError(err) => {
                debug!("usage: 上报失败（网络），稍后重试: {err}");
                self.schedule_retry(now);
            }
            SendOutcome::Response {
                status,
                retry_after,
                body,
            } => {
                if (200..300).contains(&status) {
                    self.apply_success_body(batch, &body, now);
                } else if status == 429 {
                    self.failures = self.failures.saturating_add(1);
                    let delay_ms = match retry_after {
                        Some(seconds) => {
                            seconds.clamp(1, RETRY_AFTER_MAX_SECS).saturating_mul(1_000)
                        }
                        None => backoff_ms(self.failures),
                    };
                    self.next_retry_at_ms = now.saturating_add(delay_ms);
                    debug!("usage: 被限流（429），{}ms 后重试", delay_ms);
                } else if matches!(status, 404 | 405 | 501) {
                    // 旧服务端没有 usage 接口：静默、保留队列，较长时间后再试。
                    self.next_retry_at_ms = now.saturating_add(UNSUPPORTED_RETRY_MS);
                    debug!("usage: 服务端暂不支持统计接口（HTTP {status}），保留队列");
                } else if status == 408 || status >= 500 {
                    self.schedule_retry(now);
                } else if (400..500).contains(&status) {
                    // 整批被服务端判定为非法请求：记录原因并丢弃该批，避免堵死队列。
                    warn!(
                        "usage: 服务端拒绝本批事件（HTTP {status}），丢弃 {} 条；响应: {}",
                        batch.eids.len(),
                        body.chars().take(200).collect::<String>()
                    );
                    self.remove_eids(&batch.eids);
                    self.failures = 0;
                    self.next_retry_at_ms = 0;
                } else {
                    self.schedule_retry(now);
                }
            }
        }
    }

    fn apply_success_body(&mut self, batch: &FlushBatch, body: &str, now: u64) {
        let parsed = match serde_json::from_str::<UsageResponse>(body) {
            Ok(parsed) => parsed,
            Err(_) => {
                debug!("usage: 响应不是合法 JSON，保留队列稍后重试");
                self.schedule_retry(now);
                return;
            }
        };
        if let Some(results) = parsed.results {
            let batch_set: HashSet<&str> = batch.eids.iter().map(String::as_str).collect();
            let mut resolved: Vec<String> = Vec::new();
            for result in results {
                if !batch_set.contains(result.eid.as_str()) {
                    continue;
                }
                match result.status.as_str() {
                    "accepted" | "duplicate" => resolved.push(result.eid),
                    "rejected" => {
                        // rejected 带原因：记日志后丢弃该事件（修字段后再由新版客户端上报）。
                        warn!(
                            "usage: 事件被服务端拒绝 eid={} reason={}",
                            result.eid,
                            result.reason.as_deref().unwrap_or("unknown")
                        );
                        resolved.push(result.eid);
                    }
                    other => {
                        debug!("usage: 未知回执状态 {other}，保留事件");
                    }
                }
            }
            if resolved.is_empty() {
                self.schedule_retry(now);
                return;
            }
            let removed = self.remove_eids(&resolved);
            self.failures = 0;
            if removed < batch.eids.len() {
                // 部分回执：未确认的事件稍后重试，不立即打满服务端。
                self.next_retry_at_ms = now.saturating_add(BACKOFF_BASE_MS);
            } else {
                self.next_retry_at_ms = 0;
            }
        } else if parsed.ok {
            // 旧服务端（v1）响应：没有逐事件回执，按整批接收处理。
            self.remove_eids(&batch.eids);
            self.failures = 0;
            self.next_retry_at_ms = 0;
        } else {
            self.schedule_retry(now);
        }
    }
}

// ---------------------------------------------------------------------------
// 运行时（全局单例 + 调度线程）
// ---------------------------------------------------------------------------

struct Runtime {
    engine: Mutex<UsageEngine>,
    condvar: Condvar,
    stopping: AtomicBool,
    transport: Arc<dyn UsageTransport>,
    scheduler: Mutex<Option<JoinHandle<()>>>,
}

impl Runtime {
    fn new(engine: UsageEngine, transport: Arc<dyn UsageTransport>) -> Self {
        Self {
            engine: Mutex::new(engine),
            condvar: Condvar::new(),
            stopping: AtomicBool::new(false),
            transport,
            scheduler: Mutex::new(None),
        }
    }

    fn lock(&self) -> MutexGuard<'_, UsageEngine> {
        self.engine.lock().unwrap_or_else(|err| err.into_inner())
    }

    fn shutdown_with_budget(&self, budget: Duration) {
        if self.stopping.swap(true, Ordering::SeqCst) {
            return;
        }
        let start = Instant::now();
        let deadline = start + budget;
        let inflight_deadline = start + budget / 2;
        let mut engine = self.lock();

        // 若调度线程正有一个请求在途，先等它把回执写进队列（最多用一半预算）。
        while engine.in_flight && Instant::now() < inflight_deadline {
            let wait = (inflight_deadline - Instant::now()).min(Duration::from_millis(20));
            let (guard, _) = self
                .condvar
                .wait_timeout(engine, wait)
                .unwrap_or_else(|err| err.into_inner());
            engine = guard;
        }

        // 结束活跃区间 + 入队唯一一条 exit，并立即落盘（先写队列再发）。
        engine.on_process_exit();

        // 同步尽力 flush：退避中 / 队列空 / 预算用尽即停，不阻塞退出过久。
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            let now = engine.now();
            let Some(batch) = engine.make_batch(now) else {
                break;
            };
            drop(engine);
            let timeout = remaining.min(EXIT_REQUEST_TIMEOUT);
            let outcome = self.transport.post(&batch.endpoint, &batch.body, timeout);
            engine = self.lock();
            engine.apply_result(&batch, outcome);
        }

        if !engine.queue.is_empty() {
            info!(
                "usage: 退出时仍有 {} 条事件待发（已持久化，下次启动补报）",
                engine.queue.len()
            );
        }
        drop(engine);
        self.condvar.notify_all();
    }
}

fn scheduler_loop(runtime: Arc<Runtime>) {
    loop {
        if runtime.stopping.load(Ordering::SeqCst) {
            break;
        }
        let batch = {
            let mut engine = runtime.lock();
            if runtime.stopping.load(Ordering::SeqCst) {
                break;
            }
            engine.maybe_heartbeat();
            let now = engine.now();
            engine.make_batch(now)
        };
        if let Some(batch) = batch {
            let outcome = runtime
                .transport
                .post(&batch.endpoint, &batch.body, REQUEST_TIMEOUT);
            let mut engine = runtime.lock();
            engine.apply_result(&batch, outcome);
            drop(engine);
            runtime.condvar.notify_all();
            continue;
        }
        let guard = runtime.lock();
        if runtime.stopping.load(Ordering::SeqCst) {
            break;
        }
        let _ = runtime
            .condvar
            .wait_timeout(guard, Duration::from_millis(500));
    }
}

static RUNTIME: OnceLock<Arc<Runtime>> = OnceLock::new();

fn endpoint() -> String {
    std::env::var(ENDPOINT_ENV)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_ENDPOINT.to_string())
}

fn parse_windows_version(output: &str) -> Option<String> {
    output
        .split_whitespace()
        .map(|token| token.trim_matches(|c: char| !c.is_ascii_digit() && c != '.'))
        .find(|token| {
            token.contains('.')
                && token.starts_with(|c: char| c.is_ascii_digit())
                && token.chars().all(|c| c.is_ascii_digit() || c == '.')
        })
        .map(str::to_string)
}

fn detect_os_version(platform: &str) -> String {
    if platform == "macos" {
        if let Ok(output) = std::process::Command::new("sw_vers")
            .arg("-productVersion")
            .output()
            && output.status.success()
        {
            let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !version.is_empty() {
                return version;
            }
        }
    }
    #[cfg(target_os = "windows")]
    if platform == "windows" {
        if let Ok(output) = std::process::Command::new("cmd").args(["/C", "ver"]).output()
            && output.status.success()
            && let Some(version) =
                parse_windows_version(&String::from_utf8_lossy(&output.stdout))
        {
            return version;
        }
    }
    let _ = parse_windows_version;
    "unknown".to_string()
}

fn detect_meta(version: String) -> ClientMeta {
    let platform = match std::env::consts::OS {
        "macos" => "macos",
        "windows" => "windows",
        "linux" => "linux",
        other => other,
    };
    let arch = match std::env::consts::ARCH {
        "aarch64" => "aarch64",
        "x86_64" => "x86_64",
        other => other,
    };
    ClientMeta {
        version,
        platform: platform.to_string(),
        arch: arch.to_string(),
        os_version: detect_os_version(platform),
        locale: "unknown".to_string(),
        tz_offset: 0,
    }
}

/// 应用启动时调用一次（lib.rs 里 `build()` 之后）。创建持久目录、恢复离线队列、
/// 入队 launch + active_start(open)，并启动调度线程。
pub fn initialize(app: &tauri::AppHandle) {
    if RUNTIME.get().is_some() {
        return;
    }
    // reqwest 的 rustls-no-provider 需要安装一个进程级 CryptoProvider，否则 HTTPS 握手会 panic。
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();

    let dir = match app.path().app_data_dir() {
        Ok(dir) => dir.join("usage"),
        Err(err) => {
            warn!("usage: 无法定位应用数据目录，统计未启用: {err}");
            return;
        }
    };
    let version = app.package_info().version.to_string();
    let store: Arc<dyn UsageStore> = Arc::new(FileStore::new(dir));
    let clock: Arc<dyn UsageClock> = Arc::new(SystemClock);
    let engine = UsageEngine::new(clock, store, detect_meta(version), endpoint());
    let runtime = Arc::new(Runtime::new(engine, Arc::new(ReqwestTransport)));
    if RUNTIME.set(runtime.clone()).is_err() {
        return;
    }
    match std::thread::Builder::new()
        .name("usage-reporter".into())
        .spawn({
            let runtime = runtime.clone();
            move || scheduler_loop(runtime)
        }) {
        Ok(handle) => {
            *runtime.scheduler.lock().unwrap_or_else(|err| err.into_inner()) = Some(handle);
        }
        Err(err) => warn!("usage: 启动上报线程失败，仅本地入队: {err}"),
    }
    runtime.condvar.notify_all();
    info!(
        "usage: 匿名使用统计 v2 已初始化（enabled={}）",
        runtime.lock().enabled()
    );
}

/// 进程退出前调用（ExitRequested / Exit 都会调用，内部幂等）：同步尽力 flush。
pub fn shutdown(budget: Duration) {
    if let Some(runtime) = RUNTIME.get() {
        // 传 0 时使用默认预算；调用方给出的预算按原值采用（调用处为 1200ms）。
        let budget = if budget.is_zero() { SHUTDOWN_BUDGET } else { budget };
        runtime.shutdown_with_budget(budget);
    }
}

pub fn get_enabled() -> bool {
    RUNTIME
        .get()
        .map(|runtime| runtime.lock().enabled())
        .unwrap_or(true)
}

pub fn set_enabled(enabled: bool) -> bool {
    match RUNTIME.get() {
        Some(runtime) => {
            let result = runtime.lock().set_enabled(enabled);
            runtime.condvar.notify_all();
            result
        }
        None => enabled,
    }
}

pub fn report_action(action: String, props: Option<BTreeMap<String, Value>>) {
    if let Some(runtime) = RUNTIME.get() {
        runtime.lock().record_action(&action, props.as_ref());
        runtime.condvar.notify_all();
    }
}

pub fn report_visibility(hidden: bool) {
    if let Some(runtime) = RUNTIME.get() {
        runtime.lock().on_page_visibility(hidden);
        runtime.condvar.notify_all();
    }
}

pub fn report_window_focus(focused: bool) {
    if let Some(runtime) = RUNTIME.get() {
        runtime.lock().on_focus(focused);
        runtime.condvar.notify_all();
    }
}

pub fn report_window_hidden(reason: &str) {
    if let Some(runtime) = RUNTIME.get() {
        runtime.lock().on_window_hidden(reason);
        runtime.condvar.notify_all();
    }
}

pub fn configure(locale: Option<String>, tz_offset: Option<i32>) {
    if let Some(runtime) = RUNTIME.get() {
        runtime.lock().configure(locale, tz_offset);
    }
}

// ---------------------------------------------------------------------------
// Tauri commands（renderer 只通过这些命令报告状态/选择，不接触事件字段）
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn usage_get_enabled() -> bool {
    get_enabled()
}

#[tauri::command]
pub fn usage_set_enabled(enabled: bool) -> bool {
    set_enabled(enabled)
}

#[tauri::command]
pub fn usage_report_action(action: String, props: Option<BTreeMap<String, Value>>) {
    report_action(action, props);
}

#[tauri::command]
pub fn usage_report_visibility(hidden: bool) {
    report_visibility(hidden);
}

#[tauri::command]
pub fn usage_configure(locale: Option<String>, tz_offset: Option<i32>) {
    configure(locale, tz_offset);
}

// ---------------------------------------------------------------------------
// 测试
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    struct ManualClock {
        state: Mutex<u64>,
    }

    impl ManualClock {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                state: Mutex::new(1_700_000_000_000),
            })
        }

        fn advance(&self, ms: u64) {
            let mut state = self.state.lock().unwrap();
            *state += ms;
        }
    }

    impl UsageClock for ManualClock {
        fn unix_secs(&self) -> i64 {
            (*self.state.lock().unwrap() / 1000) as i64
        }

        fn mono_millis(&self) -> u64 {
            *self.state.lock().unwrap()
        }
    }

    struct MemStore {
        settings: Mutex<Settings>,
        queue: Mutex<Vec<UsageEvent>>,
        queue_saves: AtomicUsize,
    }

    impl MemStore {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                settings: Mutex::new(Settings::default()),
                queue: Mutex::new(Vec::new()),
                queue_saves: AtomicUsize::new(0),
            })
        }

        fn persisted_queue(&self) -> Vec<UsageEvent> {
            self.queue.lock().unwrap().clone()
        }
    }

    impl UsageStore for MemStore {
        fn load_settings(&self) -> Settings {
            self.settings.lock().unwrap().clone()
        }

        fn save_settings(&self, settings: &Settings) {
            *self.settings.lock().unwrap() = settings.clone();
        }

        fn load_queue(&self) -> Vec<UsageEvent> {
            self.queue.lock().unwrap().clone()
        }

        fn save_queue(&self, queue: &[UsageEvent]) {
            self.queue_saves.fetch_add(1, Ordering::SeqCst);
            *self.queue.lock().unwrap() = queue.to_vec();
        }
    }

    struct ScriptedTransport {
        calls: Mutex<Vec<(String, String)>>,
        responses: Mutex<VecDeque<SendOutcome>>,
        accept_all: AtomicBool,
    }

    impl ScriptedTransport {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                calls: Mutex::new(Vec::new()),
                responses: Mutex::new(VecDeque::new()),
                accept_all: AtomicBool::new(true),
            })
        }

        fn push(&self, outcome: SendOutcome) {
            self.responses.lock().unwrap().push_back(outcome);
        }

        fn calls(&self) -> usize {
            self.calls.lock().unwrap().len()
        }

        fn last_events(&self) -> Vec<Value> {
            let body = self.calls.lock().unwrap().last().unwrap().1.clone();
            let parsed: Value = serde_json::from_str(&body).unwrap();
            parsed["events"].as_array().cloned().unwrap_or_default()
        }

        fn last_payload(&self) -> Value {
            let body = self.calls.lock().unwrap().last().unwrap().1.clone();
            serde_json::from_str(&body).unwrap()
        }
    }

    impl UsageTransport for ScriptedTransport {
        fn post(&self, url: &str, body: &str, _timeout: Duration) -> SendOutcome {
            self.calls
                .lock()
                .unwrap()
                .push((url.to_string(), body.to_string()));
            if let Some(outcome) = self.responses.lock().unwrap().pop_front() {
                return outcome;
            }
            if self.accept_all.load(Ordering::SeqCst) {
                let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
                let results: Vec<Value> = parsed["events"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .iter()
                    .map(|event| {
                        serde_json::json!({
                            "eid": event["eid"],
                            "status": "accepted",
                        })
                    })
                    .collect();
                return SendOutcome::Response {
                    status: 200,
                    retry_after: None,
                    body: serde_json::json!({
                        "ok": true,
                        "schema": 2,
                        "results": results,
                    })
                    .to_string(),
                };
            }
            SendOutcome::NetworkError("offline".to_string())
        }
    }

    fn meta() -> ClientMeta {
        ClientMeta {
            version: "1.0.0".to_string(),
            platform: "macos".to_string(),
            arch: "aarch64".to_string(),
            os_version: "14.0".to_string(),
            locale: "zh-CN".to_string(),
            tz_offset: 480,
        }
    }

    fn engine_with(
        store: Arc<MemStore>,
        clock: Arc<ManualClock>,
    ) -> UsageEngine {
        UsageEngine::new(
            clock,
            store,
            meta(),
            "https://example.invalid/api/usage.php".to_string(),
        )
    }

    struct Harness {
        store: Arc<MemStore>,
        clock: Arc<ManualClock>,
        transport: Arc<ScriptedTransport>,
        engine: UsageEngine,
    }

    impl Harness {
        fn new() -> Self {
            let store = MemStore::new();
            let clock = ManualClock::new();
            let transport = ScriptedTransport::new();
            let engine = engine_with(store.clone(), clock.clone());
            Self {
                store,
                clock,
                transport,
                engine,
            }
        }

        /// 模拟调度线程的一轮：取批并发送，直到队列清空 / 退避 / 无事件。
        fn flush_all(&mut self) {
            let mut rounds = 0;
            loop {
                rounds += 1;
                assert!(rounds < 100, "flush_all 可能死循环");
                let now = *self.clock.state.lock().unwrap();
                let Some(batch) = self.engine.make_batch(now) else {
                    break;
                };
                let outcome = self
                    .transport
                    .post(&batch.endpoint, &batch.body, Duration::from_millis(10));
                self.engine.apply_result(&batch, outcome);
            }
        }

        fn send_next_batch(&mut self) -> Option<FlushBatch> {
            let now = *self.clock.state.lock().unwrap();
            let batch = self.engine.make_batch(now)?;
            let outcome = self
                .transport
                .post(&batch.endpoint, &batch.body, Duration::from_millis(10));
            self.engine.apply_result(&batch, outcome);
            Some(batch)
        }
    }

    fn kinds(events: &[UsageEvent]) -> Vec<String> {
        events.iter().map(|event| event.kind.clone()).collect()
    }

    #[test]
    fn process_start_enqueues_launch_then_active_start_and_persists_before_send() {
        let mut h = Harness::new();
        let queue = h.engine.queue();
        assert_eq!(kinds(&queue), vec!["launch", "active_start"]);
        assert_eq!(queue[0].reason, None);
        assert_eq!(queue[1].reason.as_deref(), Some("open"));
        assert_eq!(queue[0].version.as_deref(), Some("1.0.0"));
        assert_eq!(queue[0].session, queue[1].session);
        assert_eq!(queue[0].session.len(), 12);
        assert!(is_lower_hex(&queue[0].session));
        assert_eq!(queue[0].eid.len(), 32);
        let aid = queue[1].aid.clone().unwrap();
        assert_eq!(aid.len(), 12);
        assert!(is_lower_hex(&aid));
        // 还没发任何请求，队列已经写进持久存储（先写队列再发）。
        assert_eq!(h.transport.calls(), 0);
        assert_eq!(h.store.persisted_queue().len(), 2);
        assert_eq!(h.engine.install_id().len(), 32);
        assert!(is_lower_hex(h.engine.install_id()));

        let batch = h.engine.make_batch(*h.clock.state.lock().unwrap()).unwrap();
        let payload: Value = serde_json::from_str(&batch.body).unwrap();
        assert_eq!(payload["schema"], 2);
        assert_eq!(payload["app"], "cihai");
        assert_eq!(payload["channel"], "cihai");
        assert_eq!(payload["version"], "1.0.0");
        assert_eq!(payload["install_id"], h.engine.install_id());
        assert_eq!(payload["tz_offset"], 480);
        let events = payload["events"].as_array().unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0]["session"], events[1]["session"]);
        for (event, expected) in events.iter().zip(["launch", "active_start"]) {
            assert_eq!(event["type"], expected);
            assert_eq!(event["version"], "1.0.0");
            assert!(event["eid"].as_str().unwrap().len() == 32);
            assert!(event["t"].as_i64().unwrap() > 0);
        }
        assert_eq!(events[1]["reason"], "open");
    }

    #[test]
    fn windows_version_parser_handles_localized_ver_output() {
        assert_eq!(
            parse_windows_version("Microsoft Windows [Version 10.0.22631.4890]"),
            Some("10.0.22631.4890".to_string())
        );
        assert_eq!(
            parse_windows_version("Microsoft Windows [版本 10.0.19045.5371]"),
            Some("10.0.19045.5371".to_string())
        );
        assert_eq!(parse_windows_version(""), None);
    }

    #[test]
    fn heartbeat_and_active_end_use_monotonic_clock() {
        let mut h = Harness::new();
        // 清掉启动留下的 launch + active_start，只看后续。
        h.flush_all();
        assert_eq!(h.engine.queue().len(), 0);

        h.clock.advance(29_000);
        h.engine.maybe_heartbeat();
        assert_eq!(h.engine.queue().len(), 0, "29s 尚未到心跳周期");

        h.clock.advance(1_000);
        h.engine.maybe_heartbeat();
        let queue = h.engine.queue();
        assert_eq!(kinds(&queue), vec!["heartbeat"]);
        assert_eq!(queue[0].seq, Some(1));
        assert_eq!(queue[0].active_s, Some(30));
        let aid = queue[0].aid.clone().unwrap();
        assert!(is_lower_hex(&aid));

        h.clock.advance(31_000);
        h.engine.maybe_heartbeat();
        let queue = h.engine.queue();
        let beat2 = queue.last().unwrap();
        assert_eq!(beat2.kind, "heartbeat");
        assert_eq!(beat2.aid.as_deref(), Some(aid.as_str()));
        assert_eq!(beat2.seq, Some(2));
        assert_eq!(beat2.active_s, Some(61));

        // 失焦：只结束活跃区间，不发 exit。
        h.clock.advance(4_000);
        h.engine.on_focus(false);
        let queue = h.engine.queue();
        let end = queue.last().unwrap();
        assert_eq!(end.kind, "active_end");
        assert_eq!(end.aid.as_deref(), Some(aid.as_str()));
        assert_eq!(end.seq, Some(3));
        assert_eq!(end.active_s, Some(65));
        assert_eq!(end.reason.as_deref(), Some("hidden"));
        assert!(!queue.iter().any(|event| event.kind == "exit"));
        assert!(!queue.iter().any(|event| event.kind == "open"));

        // 失焦状态下心跳不应继续。
        h.clock.advance(60_000);
        h.engine.maybe_heartbeat();
        assert_eq!(h.engine.queue().len(), queue.len());

        // 重新获得焦点：新的 aid 开始新的活跃区间，active_s 从 0 重新计。
        h.engine.on_focus(true);
        let queue = h.engine.queue();
        let start = queue.last().unwrap();
        assert_eq!(start.kind, "active_start");
        assert_eq!(start.reason.as_deref(), Some("foreground"));
        assert_ne!(start.aid.as_deref(), Some(aid.as_str()));
        h.clock.advance(30_000);
        h.engine.maybe_heartbeat();
        let beat = h.engine.queue().last().unwrap().clone();
        assert_eq!(beat.kind, "heartbeat");
        assert_eq!(beat.seq, Some(1));
        assert_eq!(beat.active_s, Some(30));
    }

    #[test]
    fn hidden_minimized_and_window_close_only_end_active_never_exit() {
        let mut h = Harness::new();
        h.flush_all();
        h.engine.on_page_visibility(true);
        let end = h.engine.queue().last().unwrap().clone();
        assert_eq!(end.kind, "active_end");
        assert_eq!(end.reason.as_deref(), Some("page_hidden"));

        h.engine.on_page_visibility(false);
        let start = h.engine.queue().last().unwrap().clone();
        assert_eq!(start.kind, "active_start");
        assert_eq!(start.reason.as_deref(), Some("visible"));

        h.engine.on_window_hidden("window_closed");
        let end = h.engine.queue().last().unwrap().clone();
        assert_eq!(end.kind, "active_end");
        assert_eq!(end.reason.as_deref(), Some("window_closed"));

        h.engine.on_window_hidden("minimized");
        // 已不在活跃区间，重复的隐藏 / 最小化不应再产生事件。
        assert_eq!(h.engine.queue().last().unwrap().kind, "active_end");
        assert_eq!(h.engine.queue().last().unwrap().reason.as_deref(), Some("window_closed"));

        h.flush_all();
        let all: Vec<UsageEvent> = h
            .store
            .persisted_queue();
        assert!(all.is_empty());
        for call in h.transport.calls.lock().unwrap().iter() {
            let payload: Value = serde_json::from_str(&call.1).unwrap();
            for event in payload["events"].as_array().unwrap() {
                assert_ne!(event["type"], "exit");
                assert_ne!(event["type"], "open");
            }
        }
    }

    #[test]
    fn quit_emits_one_active_end_and_one_exit_with_uptime() {
        let mut h = Harness::new();
        h.flush_all();
        h.clock.advance(125_000);
        h.engine.on_process_exit();
        let queue = h.engine.queue();
        let tail = &queue[queue.len() - 2..];
        assert_eq!(kinds(tail), vec!["active_end", "exit"]);
        assert_eq!(tail[0].reason.as_deref(), Some("quit"));
        assert_eq!(tail[0].active_s, Some(125));
        assert_eq!(tail[1].uptime_s, Some(125));
        assert_eq!(tail[1].duration_s, Some(125));
        assert_eq!(tail[1].reason.as_deref(), Some("quit"));
        assert_eq!(tail[0].session, tail[1].session);

        // 重复调用（ExitRequested + Exit）不重复入队。
        h.engine.on_process_exit();
        assert_eq!(
            h.engine.queue().iter().filter(|event| event.kind == "exit").count(),
            1
        );
        // 退出后的动作 / 心跳不再采集。
        let len = h.engine.queue().len();
        h.engine.record_action("search", None);
        h.clock.advance(60_000);
        h.engine.maybe_heartbeat();
        assert_eq!(h.engine.queue().len(), len);
    }

    #[test]
    fn action_whitelist_and_props_are_scrubbed() {
        let mut h = Harness::new();
        h.flush_all();
        let mut props = BTreeMap::new();
        props.insert("has_query".to_string(), Value::Bool(true));
        props.insert("query".to_string(), Value::String("/Users/me/秘密文件.pdf".to_string()));
        props.insert("path".to_string(), Value::String("/Users/me/秘密文件.pdf".to_string()));
        h.engine.record_action("search", Some(&props));

        let mut reveal_props = BTreeMap::new();
        reveal_props.insert("source".to_string(), Value::String("context_menu".to_string()));
        h.engine.record_action("reveal", Some(&reveal_props));

        let mut bad_source = BTreeMap::new();
        bad_source.insert("source".to_string(), Value::String("/Users/me/secret".to_string()));
        h.engine.record_action("folder_open", Some(&bad_source));

        let mut copy_props = BTreeMap::new();
        copy_props.insert("count".to_string(), Value::from(3));
        copy_props.insert("path".to_string(), Value::String("/tmp/x".to_string()));
        h.engine.record_action("copy_path", Some(&copy_props));

        // 不在白名单的动作（含旧的 v1 名称与带隐私字段的自定义动作）全部丢弃。
        h.engine.record_action("open_path", None);
        h.engine.record_action("Search", None);
        h.engine.record_action("search query", None);
        h.engine.record_action("open", None);
        h.engine.record_action("exit", None);

        let queue = h.engine.queue();
        let actions: Vec<&UsageEvent> = queue.iter().filter(|event| event.kind == "action").collect();
        assert_eq!(actions.len(), 4);
        assert_eq!(actions[0].action.as_deref(), Some("search"));
        let search_props = actions[0].props.clone().unwrap();
        assert_eq!(search_props.len(), 1);
        assert_eq!(search_props.get("has_query"), Some(&Value::Bool(true)));
        assert!(!actions[0].props.as_ref().unwrap().contains_key("query"));
        assert_eq!(actions[1].action.as_deref(), Some("reveal"));
        assert_eq!(actions[1].props.as_ref().unwrap().get("source"), Some(&Value::String("context_menu".to_string())));
        assert_eq!(actions[2].action.as_deref(), Some("folder_open"));
        assert!(actions[2].props.is_none(), "非法 source 不进入 props");
        assert_eq!(actions[3].props.as_ref().unwrap().get("count"), Some(&Value::from(3)));
        assert!(!actions[3].props.as_ref().unwrap().contains_key("path"));
        // 所有入队事件里都不出现隐私字面量。
        let serialized = serde_json::to_string(&queue).unwrap();
        assert!(!serialized.contains("秘密文件"));
        assert!(!serialized.contains("/Users/me"));
    }

    #[test]
    fn disabling_stops_collection_clears_queue_and_reports_nothing() {
        let mut h = Harness::new();
        h.flush_all();
        h.engine.record_action("search", None);
        assert!(!h.engine.queue().is_empty());

        let returned = h.engine.set_enabled(false);
        assert!(!returned);
        assert!(!h.engine.enabled());
        assert!(h.engine.queue().is_empty());
        assert!(h.store.persisted_queue().is_empty());
        assert_eq!(h.engine.install_id(), "");
        let calls_before = h.transport.calls();
        let queue_saves_after_disable = h.store.queue_saves.load(Ordering::SeqCst);

        // 关闭后所有事件入口都不再入队、不落盘、不发请求。
        h.clock.advance(60_000);
        h.engine.maybe_heartbeat();
        h.engine.on_focus(false);
        h.engine.on_focus(true);
        h.engine.on_page_visibility(true);
        h.engine.on_page_visibility(false);
        h.engine.on_window_hidden("window_closed");
        h.engine.record_action("search", None);
        h.engine.on_process_exit();
        assert!(h.engine.queue().is_empty());
        assert!(h.store.persisted_queue().is_empty());
        h.flush_all();
        assert_eq!(h.transport.calls(), calls_before, "关闭统计后不能发出任何统计请求");
        // 关闭时的清空写入已经发生；其后不再有新的 save_queue。
        assert_eq!(
            h.store.queue_saves.load(Ordering::SeqCst),
            queue_saves_after_disable
        );
    }

    #[test]
    fn re_enabling_resets_install_id_and_starts_new_active_interval() {
        let mut h = Harness::new();
        let old_install = h.engine.install_id().to_string();
        h.flush_all();
        h.engine.set_enabled(false);
        h.clock.advance(10_000);

        // 关闭时进程退出过，再开启也应可用（模拟重新打开开关）。
        let returned = h.engine.set_enabled(true);
        assert!(returned);
        let new_install = h.engine.install_id().to_string();
        assert_eq!(new_install.len(), 32);
        assert_ne!(new_install, old_install);
        assert_eq!(h.store.settings.lock().unwrap().install_id, new_install);

        let queue = h.engine.queue();
        // 进程启动时的 launch 已经发过（同进程只发一条）；开启后从新的 active_start(open) 开始。
        assert!(!queue.iter().any(|event| event.kind == "launch"));
        let start = queue.last().unwrap();
        assert_eq!(start.kind, "active_start");
        assert_eq!(start.reason.as_deref(), Some("open"));

        h.flush_all();
        let payload = h.transport.last_payload();
        assert_eq!(payload["install_id"], new_install);
        assert_eq!(payload["schema"], 2);
        let events = payload["events"].as_array().unwrap();
        assert!(!events.is_empty());
        assert!(events.iter().all(|event| event["type"] != "open"));
    }

    #[test]
    fn enabling_from_disabled_start_emits_launch_once() {
        let store = MemStore::new();
        *store.settings.lock().unwrap() = Settings {
            enabled: false,
            install_id: String::new(),
            locale: None,
            tz_offset: None,
        };
        let clock = ManualClock::new();
        let mut engine = engine_with(store.clone(), clock.clone());
        assert!(engine.queue().is_empty());
        assert_eq!(clock.unix_secs(), 1_700_000_000);
        engine.set_enabled(true);
        let queue = engine.queue();
        assert_eq!(kinds(&queue), vec!["launch", "active_start"]);
        assert_eq!(queue[0].session, queue[1].session);
        assert_eq!(engine.queue().iter().filter(|event| event.kind == "launch").count(), 1);
    }

    #[test]
    fn persisted_queue_survives_restart_and_retries_old_events() {
        let store = MemStore::new();
        let clock = ManualClock::new();
        let transport = ScriptedTransport::new();
        {
            transport.accept_all.store(false, Ordering::SeqCst);
            let mut engine = engine_with(store.clone(), clock.clone());
            let now = *clock.state.lock().unwrap();
            let batch = engine.make_batch(now).unwrap();
            // 离线：发送失败，事件保留在内存与磁盘。
            let outcome = transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
            engine.apply_result(&batch, outcome);
            assert_eq!(engine.queue().len(), 2);
            assert_eq!(store.persisted_queue().len(), 2);
            // 失败后进入退避：马上重试拿不到批次。
            assert!(engine.make_batch(now + 1_000).is_none());
            drop(engine);
        }
        // 模拟下一次进程启动：离线队列被恢复并在退避到期后补发（补发带原 t）。
        let old_events: Vec<UsageEvent> = store.persisted_queue();
        let mut engine2 = engine_with(store.clone(), clock.clone());
        let queue2 = engine2.queue();
        assert!(queue2.len() >= 2);
        for old in &old_events {
            assert!(queue2.iter().any(|event| event.eid == old.eid), "旧事件丢失");
        }
        let old_t = old_events[0].t;
        // 第二次启动是新的 session / 新 launch，但旧事件仍保留原 t 与原 session。
        let old_count = old_events.len();
        assert_eq!(queue2.len(), old_count + 2);
        for (index, old) in old_events.iter().enumerate() {
            assert_eq!(queue2[index].session, old.session);
            assert_eq!(queue2[index].t, old.t);
        }
        assert_ne!(queue2[old_count].session, old_events[0].session);
        assert_eq!(queue2[old_count].kind, "launch");
        assert_eq!(queue2[old_count + 1].kind, "active_start");
        let _ = old_t;
        let transport2 = ScriptedTransport::new();
        let mut rounds = 0;
        loop {
            rounds += 1;
            assert!(rounds < 10);
            let now = *clock.state.lock().unwrap();
            let Some(batch) = engine2.make_batch(now) else { break };
            let outcome = transport2.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
            engine2.apply_result(&batch, outcome);
        }
        assert!(engine2.queue().is_empty());
        let sent: Vec<String> = transport2
            .calls
            .lock()
            .unwrap()
            .iter()
            .flat_map(|(_, body)| {
                let payload: Value = serde_json::from_str(body).unwrap();
                payload["events"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(|event| event["eid"].as_str().map(str::to_string))
                    .collect::<Vec<_>>()
            })
            .collect();
        assert!(sent.contains(&old_events[0].eid));
    }

    #[test]
    fn per_event_receipts_delete_confirmed_and_keep_unconfirmed() {
        let mut h = Harness::new();
        h.flush_all();
        h.engine.record_action("search", None);
        h.engine.record_action("reveal", None);
        h.engine.record_action("folder_open", None);
        let eids: Vec<String> = h.engine.queue().iter().map(|event| event.eid.clone()).collect();
        assert_eq!(eids.len(), 3);

        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        assert_eq!(batch.eids, eids);
        h.transport.push(SendOutcome::Response {
            status: 200,
            retry_after: None,
            body: serde_json::json!({
                "ok": true,
                "schema": 2,
                "results": [
                    { "eid": eids[0], "status": "accepted" },
                    { "eid": eids[1], "status": "duplicate" },
                ],
            })
            .to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        let remaining = h.engine.queue();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].eid, eids[2]);
        assert_eq!(h.store.persisted_queue().len(), 1);
        // 部分回执后进入短暂退避，而不是无限刷请求。
        assert!(h.engine.make_batch(now + 1_000).is_none());

        // 退避到期后重试剩余事件；rejected 带原因也删除（记日志）。
        h.clock.advance(31_000);
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        assert_eq!(batch.eids, vec![eids[2].clone()]);
        h.transport.push(SendOutcome::Response {
            status: 200,
            retry_after: None,
            body: serde_json::json!({
                "ok": true,
                "schema": 2,
                "results": [{ "eid": eids[2], "status": "rejected", "reason": "invalid_field" }],
            })
            .to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert!(h.engine.queue().is_empty());
        assert!(h.store.persisted_queue().is_empty());
    }

    #[test]
    fn legacy_server_ok_without_results_clears_batch() {
        let mut h = Harness::new();
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        h.transport.push(SendOutcome::Response {
            status: 200,
            retry_after: None,
            body: serde_json::json!({
                "ok": true,
                "received": 2,
                "accepted": 2,
                "duplicates": 0,
                "stored": 2,
            })
            .to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert!(h.engine.queue().is_empty());
        assert!(h.store.persisted_queue().is_empty());
    }

    #[test]
    fn malformed_or_failed_response_keeps_queue_and_backs_off() {
        let mut h = Harness::new();
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        h.transport.push(SendOutcome::Response {
            status: 200,
            retry_after: None,
            body: "<html>not json</html>".to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert_eq!(h.engine.queue().len(), 2, "解析失败的响应不能删除事件");
        assert!(h.engine.make_batch(now + 1_000).is_none());
        assert!(h.engine.make_batch(now + 29_999).is_none());
        assert!(h.engine.make_batch(now + 30_000).is_some());
    }

    #[test]
    fn rate_limit_429_respects_retry_after_header() {
        let mut h = Harness::new();
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        h.transport.push(SendOutcome::Response {
            status: 429,
            retry_after: Some(60),
            body: "{}".to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert_eq!(h.engine.queue().len(), 2);
        assert_eq!(h.engine.next_retry_at_ms(), now + 60_000);
        assert!(h.engine.make_batch(now + 59_999).is_none());
        assert!(h.engine.make_batch(now + 60_000).is_some(), "Retry-After 到期后应重新尝试");
    }

    #[test]
    fn server_errors_and_missing_endpoint_keep_queue_with_backoff() {
        let mut h = Harness::new();
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        h.transport.push(SendOutcome::Response {
            status: 503,
            retry_after: None,
            body: String::new(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert_eq!(h.engine.queue().len(), 2);
        assert_eq!(h.engine.next_retry_at_ms(), now + 30_000);

        h.clock.advance(30_000);
        let now2 = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now2).unwrap();
        // 404：旧服务端没有该接口 —— 保留队列，静默长退避。
        h.transport.push(SendOutcome::Response {
            status: 404,
            retry_after: None,
            body: String::new(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert_eq!(h.engine.queue().len(), 2);
        assert_eq!(h.engine.next_retry_at_ms(), now2 + UNSUPPORTED_RETRY_MS);
        assert!(h.engine.make_batch(now2 + 1_000).is_none());
    }

    #[test]
    fn http_400_drops_poison_batch_after_logging() {
        let mut h = Harness::new();
        let now = *h.clock.state.lock().unwrap();
        let batch = h.engine.make_batch(now).unwrap();
        h.transport.push(SendOutcome::Response {
            status: 400,
            retry_after: None,
            body: "{\"ok\":false,\"error\":\"bad_request\"}".to_string(),
        });
        let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        h.engine.apply_result(&batch, outcome);
        assert!(h.engine.queue().is_empty(), "整批被拒的毒丸事件不能堵死队列");
        assert!(h.store.persisted_queue().is_empty());
    }

    #[test]
    fn queue_prunes_events_older_than_ttl() {
        let mut h = Harness::new();
        h.flush_all();
        h.engine.record_action("search", None);
        assert_eq!(h.engine.queue().len(), 1);
        // 14 天窗口之后：旧事件被裁剪，不会无限堆积。
        h.clock.advance((QUEUE_TTL_SECS as u64 + 10) * 1_000);
        h.engine.record_action("reveal", None);
        let queue = h.engine.queue();
        assert_eq!(queue.len(), 1);
        assert_eq!(queue[0].action.as_deref(), Some("reveal"));
    }

    #[test]
    fn configure_sanitizes_locale_and_tz_and_persists() {
        let mut h = Harness::new();
        h.engine.configure(Some("zh-CN/../../etc".to_string()), Some(99_999));
        assert_eq!(h.engine.meta.locale, "zh-CNetc");
        assert_eq!(h.engine.meta.tz_offset, 86_400);
        let settings = h.store.settings.lock().unwrap().clone();
        assert_eq!(settings.locale.as_deref(), Some("zh-CNetc"));
        assert_eq!(settings.tz_offset, Some(86_400));
    }

    #[test]
    fn shutdown_flushes_exit_synchronously_within_budget() {
        let store = MemStore::new();
        let clock = ManualClock::new();
        let transport = ScriptedTransport::new();
        let mut engine = engine_with(store.clone(), clock.clone());
        // 先让启动事件正常送达。
        let now = *clock.state.lock().unwrap();
        let batch = engine.make_batch(now).unwrap();
        let outcome = transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
        engine.apply_result(&batch, outcome);
        assert!(engine.queue().is_empty());

        clock.advance(42_000);
        let runtime = Runtime::new(engine, transport.clone());
        let start = Instant::now();
        runtime.shutdown_with_budget(Duration::from_millis(500));
        let elapsed = start.elapsed();
        assert!(elapsed < Duration::from_millis(1_000), "退出 flush 不能阻塞太久: {elapsed:?}");
        // 退出时同步补发了 active_end(quit) + exit(uptime_s=42)，队列清空并持久化。
        let payload = transport.last_payload();
        let events = payload["events"].as_array().unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0]["type"], "active_end");
        assert_eq!(events[0]["reason"], "quit");
        assert_eq!(events[1]["type"], "exit");
        assert_eq!(events[1]["uptime_s"], 42);
        assert_eq!(events[1]["duration_s"], 42);
        assert!(store.persisted_queue().is_empty());
        // 幂等：再次调用不重复发 exit。
        let calls = transport.calls();
        runtime.shutdown_with_budget(Duration::from_millis(500));
        assert_eq!(transport.calls(), calls);
    }

    #[test]
    fn shutdown_keeps_queue_when_offline_and_does_not_block() {
        let store = MemStore::new();
        let clock = ManualClock::new();
        let transport = ScriptedTransport::new();
        transport.accept_all.store(false, Ordering::SeqCst);
        let engine = engine_with(store.clone(), clock.clone());
        let runtime = Runtime::new(engine, transport.clone());
        let start = Instant::now();
        runtime.shutdown_with_budget(Duration::from_millis(400));
        assert!(start.elapsed() < Duration::from_millis(900));
        // 离线：launch/active_start/active_end/exit 都在队列里，等下次启动补发。
        let queue = store.persisted_queue();
        assert_eq!(kinds(&queue), vec!["launch", "active_start", "active_end", "exit"]);
        assert_eq!(transport.calls(), 1, "离线失败后立即退避，不在退出时反复重试");
    }

    #[test]
    fn request_payload_stays_under_transport_limit_with_many_events() {
        let mut h = Harness::new();
        h.flush_all();
        // 大量带到 props 上限的动作：确保单批载荷不超过 64KB 且批次不超过 100 条。
        let mut props = BTreeMap::new();
        props.insert("has_query".to_string(), Value::Bool(true));
        for _ in 0..250 {
            h.engine.record_action("search", Some(&props));
        }
        let mut batches = 0;
        loop {
            let now = *h.clock.state.lock().unwrap();
            let Some(batch) = h.engine.make_batch(now) else { break };
            let payload: Value = serde_json::from_str(&batch.body).unwrap();
            assert!(batch.body.len() <= 65_536, "载荷超过 64KB: {}", batch.body.len());
            let events = payload["events"].as_array().unwrap();
            assert!(!events.is_empty() && events.len() <= 100);
            assert_eq!(events.len(), batch.eids.len());
            let outcome = h.transport.post(&batch.endpoint, &batch.body, Duration::from_millis(10));
            h.engine.apply_result(&batch, outcome);
            batches += 1;
            assert!(batches < 20);
        }
        assert_eq!(h.engine.queue().len(), 0);
    }

    #[test]
    fn event_fields_match_v2_schema() {
        let mut h = Harness::new();
        h.clock.advance(30_000);
        h.engine.maybe_heartbeat();
        h.engine.record_action("search", None);
        h.clock.advance(30_000);
        h.engine.maybe_heartbeat();
        h.engine.on_page_visibility(true);
        h.clock.advance(5_000);
        h.engine.on_process_exit();

        let queue = h.engine.queue();
        let types: Vec<&str> = queue.iter().map(|event| event.kind.as_str()).collect();
        assert_eq!(
            types,
            vec![
                "launch",
                "active_start",
                "heartbeat",
                "action",
                "heartbeat",
                "active_end",
                "exit"
            ]
        );
        for event in &queue {
            assert!(is_lower_hex(&event.eid) && event.eid.len() == 32);
            assert!(is_lower_hex(&event.session) && (12..=32).contains(&event.session.len()));
            assert_eq!(event.version.as_deref(), Some("1.0.0"));
            assert!(event.t >= 1_700_000_000);
        }
        let launch = &queue[0];
        assert!(launch.aid.is_none() && launch.reason.is_none());
        let start = &queue[1];
        assert!(start.aid.is_some() && start.reason.as_deref() == Some("open"));
        assert!(start.seq.is_none());
        let beat1 = &queue[2];
        assert_eq!(beat1.seq, Some(1));
        assert_eq!(beat1.active_s, Some(30));
        let beat2 = &queue[4];
        assert_eq!(beat2.seq, Some(2));
        assert_eq!(beat2.active_s, Some(60));
        let end = &queue[5];
        assert_eq!(end.reason.as_deref(), Some("page_hidden"));
        assert_eq!(end.aid, beat1.aid);
        assert_eq!(end.seq, Some(3));
        assert_eq!(end.active_s, Some(60));
        let exit = &queue[6];
        assert_eq!(exit.uptime_s, Some(65));
        assert_eq!(exit.duration_s, Some(65));
        assert!(!types.contains(&"open"));
    }
}
