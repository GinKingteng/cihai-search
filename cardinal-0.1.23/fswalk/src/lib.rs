use rayon::{iter::ParallelBridge, prelude::ParallelIterator};
use serde::{Deserialize, Serialize};
use serde_repr::{Deserialize_repr, Serialize_repr};
use std::{
    fs::{self, Metadata},
    io::{Error, ErrorKind},
    num::NonZeroU64,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicUsize, Ordering},
    time::UNIX_EPOCH,
};

#[derive(Serialize, Debug)]
pub struct Node {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Node>,
    pub name: Box<str>,
    pub metadata: Option<NodeMetadata>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
pub struct NodeMetadata {
    pub r#type: NodeFileType,
    pub size: u64,
    pub ctime: Option<NonZeroU64>,
    pub mtime: Option<NonZeroU64>,
}

impl From<Metadata> for NodeMetadata {
    fn from(metadata: Metadata) -> Self {
        Self::new(&metadata)
    }
}

impl NodeMetadata {
    fn new(metadata: &Metadata) -> Self {
        let r#type = metadata.file_type().into();
        let size = metadata.len();
        let ctime = metadata
            .created()
            .ok()
            .and_then(|x| x.duration_since(UNIX_EPOCH).ok())
            .and_then(|x| NonZeroU64::new(x.as_secs()));
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|x| x.duration_since(UNIX_EPOCH).ok())
            .and_then(|x| NonZeroU64::new(x.as_secs()));
        Self {
            r#type,
            size,
            ctime,
            mtime,
        }
    }
}

#[derive(Debug, Serialize_repr, Deserialize_repr, Clone, Copy, enumn::N, PartialEq, Eq)]
#[repr(u8)]
pub enum NodeFileType {
    // File occurs a lot, assign it to 0 for better compression ratio(I guess... maybe useful).
    File = 0,
    Dir = 1,
    Symlink = 2,
    Unknown = 3,
}

impl From<fs::FileType> for NodeFileType {
    fn from(file_type: fs::FileType) -> Self {
        if file_type.is_file() {
            NodeFileType::File
        } else if file_type.is_dir() {
            NodeFileType::Dir
        } else if file_type.is_symlink() {
            NodeFileType::Symlink
        } else {
            NodeFileType::Unknown
        }
    }
}

/// 这些后缀的目录是「包」：包本身可见，但不再往里遍历。
/// 应用内部资源（Frameworks、Resources、Patches…）对日常检索没有价值，
/// 一个 /Applications 就能贡献几十万条噪音。
const BUNDLE_SUFFIXES: &[&str] = &[
    ".app", ".framework", ".bundle", ".plugin", ".appex", ".xpc", ".kext", ".component",
    ".photoslibrary", ".imovielibrary", ".tvlibrary", ".musiclibrary",
];

/// 这些名字的目录是生成物或版本库内部，重建即可，不必索引。
const SKIP_SEGMENTS: &[&str] = &[
    // ① 依赖与构建产物（任何项目里都一样，重建即得）
    // 说明：build / dist 这类名字在办公目录里也常见（"资料/build/立项书.docx"），
    // 误伤代价比收益大，所以只跳过明确的依赖与构建目录。
    "node_modules", "bower_components", "jspm_packages", "Pods", "DerivedData",
    "__pycache__", "target", "coverage", "htmlcov",
    // ② 缓存、日志、IDE 内部数据
    "Caches", "Logs", "CodeCache", "GPUCache", "ShaderCache", "DawnCache", "CacheStorage",
    "Service Worker", "Session Storage", "Local Storage", "IndexedDB", "blob_storage",
    ".pytest_cache", ".mypy_cache", ".ruff_cache", ".ipynb_checkpoints", ".parcel-cache",
    ".sass-cache", ".nyc_output", ".expo", ".angular", ".vercel", ".netlify",
    // ③ 工具与版本库的点目录：明确列举，不用「点开头一律跳过」——
    //    用户也会用点开头命名自己的目录（如 .功能拆解），一刀切会误伤真实文件。
    ".git", ".svn", ".hg", ".Trash", ".Trashes", ".Spotlight-V100", ".fseventsd",
    "$RECYCLE.BIN", "System Volume Information",
    ".TemporaryItems", ".DocumentRevisions-V100", ".cargo", ".rustup", ".npm", ".yarn",
    ".pnpm-store", ".cache", ".local", ".dotnet", ".gradle", ".m2", ".conda", ".pyenv",
    ".nvm", ".workbuddy", ".dsh", ".next", ".nuxt", ".turbo", ".idea",
    // ④ 编辑器 / 助手 / CLI 自己的数据目录（按本机实测逐条确认过，不是猜的）
    ".trae", ".cursor", ".vscode", ".vscode-insiders", ".fleet", ".windsurf", ".zed",
    ".codebuddy", ".claude", ".codeium", ".continue", ".perplexity", ".mnemon",
    ".agent-browser", ".ai_completion", ".cc-safety-net", ".launchpal",
    ".workbuddy-computer-use", ".workbuddy-key-fallback", ".sheetagent",
    ".sogouinput", ".leigod", ".perfdog", ".snipaste", ".icube-remote-ssh",
    ".android", ".matplotlib", ".zsh_sessions", ".docker", ".kube", ".terraform",
    ".cabal", ".stack", ".opam", ".gem", ".composer", ".nuget", ".sbt", ".coursier",
    ".bun", ".deno", ".volta", ".asdf", ".sdkman", ".jenv", ".rbenv", ".go",
    // ⑤ 应用数据里的机器目录：即使把 ~/Library 打开索引，这些也不进
    //    （聊天容器在 whitelist 那一步就返回了，不受这里影响）
    "Containers", "Group Containers", "pnpm",
];

/// 虚拟环境目录：名字五花八门（.venv、venv、env、site-packages…），
/// 里面是几万条第三方库文件，搜出来只会挡路。
fn is_venv_like(name: &str) -> bool {
    name == "venv"
        || name == "virtualenv"
        || name == "site-packages"
        || name == "dist-packages"
        || name == "__pypackages__"
        || name.starts_with(".venv")
        || name.ends_with("-venv")
        || name.ends_with(".egg-info")
}

/// 机器命名的文件：30 多位十六进制哈希，后面可能跟 _0 / _t / _thumb。
/// 微信的加密图片、浏览器缓存的资源块、构建产物都长这样——名字本身没有信息量，
/// 用户不可能按名字搜到，进索引只会挤掉真结果。
fn looks_like_machine_name(name: &str) -> bool {
    let stem = match name.rsplit_once('.') {
        Some((left, _)) => left,
        None => name,
    };
    let core = match stem.rsplit_once('_') {
        // 只把 _0 / _t / _thumb 这种短英文尾巴剥掉；_合同 这类是给人看的名字，不能剥
        Some((head, tail))
            if !tail.is_empty()
                && tail.len() <= 8
                && tail.chars().all(|c| c.is_ascii_alphanumeric()) =>
        {
            head
        }
        _ => stem,
    };
    if core.len() < 16 {
        return false;
    }
    let mut has_letter = false;
    for ch in core.chars() {
        let lower = ch.to_ascii_lowercase();
        if !lower.is_ascii_hexdigit() {
            return false;
        }
        if lower.is_ascii_alphabetic() {
            has_letter = true;
        }
    }
    // 纯数字的 16 位以上多半是时间戳/流水号，不当机器命名处理
    has_letter
}

/// 这些文件名是系统/工具自动生成的元数据，对「找文件」毫无价值。
const SKIP_FILE_NAMES: &[&str] = &["Thumbs.db", "desktop.ini", "Icon\r", ".localized"];

/// 这些后缀是临时文件、编辑器交换文件、数据库日志或编译中间产物，
/// 人不会主动去搜；属于「按类型屏蔽」这一类，与目录规则互补。
const SKIP_SUFFIXES: &[&str] = &[
    // ① 临时文件、编辑器交换、下载中间态
    ".tmp", ".temp", ".swp", ".swo", ".part", ".crdownload", ".download",
    // ② 锁与进程标记
    ".lock", ".pid", ".lck",
    // ③ 数据库内部文件：人不会去搜，通常是 App 的存储实现
    ".ldb", ".sst", ".db-wal", ".db-shm", ".db-journal",
    ".idx", ".pack", ".ibd", ".frm", ".myd", ".myi", ".pma", ".cfs",
    // ④ 编译与字节码中间产物
    ".o", ".a", ".so", ".dylib", ".class", ".pyc", ".pyo", ".beam", ".hi",
    // ⑤ 日志
    ".log", ".plist",
    // 补全：补丁残留、转储、下载分片、套接字
    ".orig", ".rej", ".hprof", ".dmp", ".core", ".stackdump", ".partial", ".aria2", ".sock",
    ".socket", ".crc", ".thumb", ".sks", ".swiftmodule", ".npmrc",
    // ⑥ 构建中间产物与打包资源（Rust 元数据、Windows 库、源码映射、Electron 包）
    ".rmeta", ".rlib", ".d", ".dll", ".lib", ".pdb", ".tbd", ".map", ".asar", ".pak",
    ".timestamp",
    // Office/压缩包内部的关系文件
    ".rels",
];

/// 这些目录即使落在被忽略的父目录里也要索引：它们是「人产生的数据」。
/// 聊天工具（微信/QQ/企业微信/飞书/钉钉）默认放行——用户要搜的是聊天里收到的文件、图片、视频。
/// 可在忽略清单里写 `#chat:off` 关掉聊天放行；也可用 CARDINAL_ALLOW_PATHS（冒号分隔）整体覆盖。
#[cfg(not(target_os = "windows"))]
const DEFAULT_ALLOW_RELATIVE: &[&str] = &[
    "Library/Containers/com.tencent.xinWeChat",
    "Library/Containers/com.tencent.qq",
    "Library/Containers/com.tencent.WeWorkMac",
    "Library/Containers/com.bytedance.lark",
    "Library/Containers/com.alibaba.DingTalkMac",
    "Library/Group Containers/5A4RE8SF68.com.tencent.xinWeChat",
    "Library/Application Support/com.tencent.xinWeChat",
    "Library/Application Support/QQ",
    // 用户自己装的字体（~/.fonts 与 ~/Library/Fonts）
    "Library/Fonts",
];

#[cfg(target_os = "windows")]
const DEFAULT_ALLOW_RELATIVE: &[&str] = &[
    "Documents/WeChat Files",
    "Documents/xwechat_files",
    "Documents/Tencent Files",
    "Documents/WXWork",
    "Documents/DingTalk Files",
    "Documents/Lark",
];

/// 聊天工具的标识：命中的白名单目录按「聊天容器」的规则处理（挡数据库、缩略图、缓存）
const CHAT_ROOT_HINTS: &[&str] = &[
    "com.tencent.xinwechat",
    "com.tencent.qq",
    "com.tencent.weworkmac",
    "com.bytedance.lark",
    "com.alibaba.dingtalkmac",
    "wechat files",
    "xwechat_files",
    "tencent files",
    "wxwork",
    "dingtalk files",
    "lark",
];

/// 关掉聊天放行的标记（写在忽略清单里，与 `#blk:` 同一套约定）
pub const CHAT_OFF_MARKER: &str = "#chat:off";

/// 这个白名单根目录是不是聊天工具
fn is_chat_root(root: &Path) -> bool {
    let lower = root.to_string_lossy().to_lowercase();
    CHAT_ROOT_HINTS.iter().any(|hint| lower.contains(hint))
}

/// 跨平台的路径归一化（小写 + 正斜杠），主要给 Windows 的聊天缓存目录判断用。
fn lower_slash_path(path: &Path) -> String {
    let normalized = path.to_string_lossy().replace('\\', "/").to_lowercase();
    let trimmed = normalized.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

/// `path` 是否等于 `prefix` 或位于其下。Windows 下盘符与目录名不区分大小写，
/// 且用 `/` 或 `\` 拼接都要能匹配；其他平台沿用 std 的前缀比较。
fn path_starts_with(path: &Path, prefix: &Path) -> bool {
    #[cfg(target_os = "windows")]
    {
        let p = lower_slash_path(path);
        let r = lower_slash_path(prefix);
        if r == "/" {
            p.starts_with('/')
        } else {
            p == r || p.starts_with(&format!("{r}/"))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.starts_with(prefix)
    }
}

/// 用户在忽略清单里要求关掉聊天放行
fn chat_disabled(ignore_directories: &[PathBuf]) -> bool {
    ignore_directories
        .iter()
        .any(|item| item.as_os_str().to_string_lossy().eq_ignore_ascii_case(CHAT_OFF_MARKER))
}

/// 白名单根目录只解析一次：每个路径都读环境变量 + 分配 Vec 会把遍历拖死。
fn home_dir_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("USERPROFILE")
            .or_else(|| {
                let drive = std::env::var_os("HOMEDRIVE")?;
                let path = std::env::var_os("HOMEPATH")?;
                Some(format!("{}{}", drive.to_string_lossy(), path.to_string_lossy()).into())
            })
            .map(PathBuf::from)
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

fn allow_roots() -> &'static [PathBuf] {
    static ROOTS: std::sync::OnceLock<Vec<PathBuf>> = std::sync::OnceLock::new();
    ROOTS.get_or_init(|| {
        if let Ok(custom) = std::env::var("CARDINAL_ALLOW_PATHS") {
            let home = home_dir_path()
                .map(|h| h.to_string_lossy().into_owned())
                .unwrap_or_default();
            #[cfg(target_os = "windows")]
            let separator = ';';
            #[cfg(not(target_os = "windows"))]
            let separator = ':';
            return custom
                .split(separator)
                .filter(|item| !item.is_empty())
                .map(|item| {
                    if item == "~" {
                        PathBuf::from(&home)
                    } else if let Some(rest) =
                        item.strip_prefix("~/").or_else(|| item.strip_prefix("~\\"))
                    {
                        PathBuf::from(&home).join(rest)
                    } else {
                        PathBuf::from(item)
                    }
                })
                .collect();
        }
        let Some(home) = home_dir_path() else {
            return Vec::new();
        };
        let mut roots: Vec<PathBuf> = DEFAULT_ALLOW_RELATIVE
            .iter()
            .filter(|item| !item.contains('*'))
            .map(|item| home.join(item))
            .collect();
        // Windows 的「文档」可能被 OneDrive 接管，聊天文件会落在 OneDrive\Documents
        // 或中文显示名 OneDrive\文档 下；把这些目录也加进放行清单（只补已存在的）。
        #[cfg(target_os = "windows")]
        if let Some(onedrive) = std::env::var_os("OneDrive") {
            let one = PathBuf::from(onedrive);
            for docs in [one.join("Documents"), one.join("文档")] {
                for item in DEFAULT_ALLOW_RELATIVE {
                    let candidate = docs.join(item.trim_start_matches("Documents/"));
                    if !roots.iter().any(|root| root == &candidate) {
                        roots.push(candidate);
                    }
                }
            }
        }
        roots
    })
}

/// 这个目录是否是某个白名单目录的祖先：是的话即使被排除也要继续下降。
/// `#chat:off` 时聊天目录不再放行，这里的「祖先」判断也要一起失效，
/// 否则 ~/Library 会为了一个不放行的目录被整棵遍历。
pub fn is_ancestor_of_allowed(dir: &Path, ignore_directories: &[PathBuf]) -> bool {
    if chat_disabled(ignore_directories) {
        return allow_roots()
            .iter()
            .filter(|allowed| !is_chat_root(allowed))
            .any(|allowed| path_starts_with(allowed, dir));
    }
    allow_roots()
        .iter()
        .any(|allowed| path_starts_with(allowed, dir))
}

/// 聊天容器内仍然要挡掉的机器产物：
/// 聊天数据库（.db 打不开）、加密图片与语音块（.dat/.silk，名字是哈希，搜到也没用）、
/// 同步与缩略图索引。用户收到的文件保留原扩展名，照样能搜到。
const CHAT_BLOCKED_SUFFIXES: &[&str] = &[
    ".db",
    ".db-wal",
    ".db-shm",
    ".db-journal",
    ".dat",
    ".silk",
    ".idx",
    ".sync",
    ".ldb",
    ".sst",
    ".pack",
    ".rels",
    ".log",
    ".tmp",
    ".lock",
    ".pid",
    ".thumb",
    ".bak",
];

/// 聊天工具里的「机器生成」目录（统一小写比较，微信新版是 cache/、db_storage/…）。
/// 注意不要挡 video/ 与 file/：那是收到的视频和文件，用户要搜的正是它们。
const CHAT_CACHE_SEGMENTS: &[&str] = &[
    "/cache/",
    "/caches/",
    "/tmp/",
    "/sticker/",
    "/stickers/",
    "/emoticon/",
    "/crash/",
    "/log/",
    "/logs/",
    "/app_data/",
    "/db_storage/",
    // 聊天里的图片/视频/语音都以加密块存在 attach 下，文件名是哈希，搜到也打不开；
    // 收到的文件在 msg/file、视频在 msg/video，那两个目录要保留。
    "/attach/",
    "/head_image/",
    "/avatar/",
    "/thumb/",
    "/backup/",
    "/radium/",
    "/patrol/",
];

/// 微信/QQ 这类「应用数据里的用户内容」：即便父目录（~/Library）被排除也整棵放行，
/// 只跳过其中的缓存子目录与机器产物。
fn is_always_allowed(path: &Path, ignore_directories: &[PathBuf]) -> bool {
    if chat_disabled(ignore_directories) {
        let only_others = allow_roots()
            .iter()
            .find(|allowed| path_starts_with(path, allowed))
            .map(|root| !is_chat_root(root))
            .unwrap_or(false);
        if !only_others {
            return false;
        }
    } else if !allow_roots()
        .iter()
        .any(|allowed| path_starts_with(path, allowed))
    {
        return false;
    }
    // 聊天工具的缓存子目录仍然不进索引；字体等其他白名单目录整棵放行。
    // Windows 路径是反斜杠，先统一成正斜杠 + 小写再判断，否则 /cache/ 等规则永不命中。
    let lower = format!("{}/", lower_slash_path(path));
    if allow_roots()
        .iter()
        .any(|root| is_chat_root(root) && path_starts_with(path, root))
    {
        return !CHAT_CACHE_SEGMENTS
            .iter()
            .any(|segment| lower.contains(segment));
    }
    true
}

/// 用户在设置里维护的屏蔽后缀（#blk:a,b,c），与默认清单合并生效
fn user_blocked_suffixes(ignore_directories: &[PathBuf]) -> Vec<String> {
    ignore_directories
        .iter()
        .find_map(|p| {
            p.to_string_lossy().strip_prefix("#blk:").map(|list| {
                list.split(',')
                    .map(|item| item.trim().trim_start_matches('.').to_ascii_lowercase())
                    .filter(|item| !item.is_empty())
                    .map(|item| format!(".{item}"))
                    .collect::<Vec<_>>()
            })
        })
        .unwrap_or_default()
}

pub fn should_ignore_path(path: &Path, ignore_directories: &[PathBuf]) -> bool {
    // ① 文件级规则：隐藏文件、垃圾文件名、噪音后缀。
    //    这一层对白名单也生效，否则微信目录里的 .DS_Store / .rels 会全漏进来。
    if let Some(name) = path.file_name() {
        let name = name.to_string_lossy();
        // 隐藏「文件」默认跳过；隐藏「目录」交给 SKIP_SEGMENTS 精确列举
        let looks_like_a_dir = path.is_dir();
        if name.len() > 1 && name.starts_with('.') && !looks_like_a_dir {
            return true;
        }
        if SKIP_FILE_NAMES.iter().any(|skip| name == *skip) {
            return true;
        }
        // 机器命名的文件（长哈希名）不进索引；目录不管，跳过目录的规则在下面
        if !looks_like_a_dir && looks_like_machine_name(&name) {
            return true;
        }
        let lower = name.to_lowercase();
        let user_blocked = user_blocked_suffixes(ignore_directories);
        // 后缀规则只针对文件；目录名同样可能以 .d / .tmp 结尾（config.d、conf.d 等），
        // 不能因为后缀规则把整棵真实目录排除。目录由上面的 SKIP_SEGMENTS 单独控制。
        if !looks_like_a_dir
            && (SKIP_SUFFIXES.iter().any(|suffix| lower.ends_with(suffix))
                || user_blocked.iter().any(|suffix| lower.ends_with(suffix.as_str())))
        {
            return true;
        }
    }

    // ② 白名单（微信/QQ）：只放行「目录级」排除（~/Library 等），
    //    但聊天容器里的数据库、加密块、缓存等机器产物仍然挡掉。
    if is_always_allowed(path, ignore_directories) {
        let lower = path
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        return CHAT_BLOCKED_SUFFIXES
            .iter()
            .any(|suffix| lower.ends_with(suffix));
    }

    // ③ 用户配置的排除路径（前缀匹配）
    if ignore_directories
        .iter()
        .any(|ignore| path_starts_with(path, ignore))
    {
        return true;
    }

    // ④ 生成物目录名（任意层级）：固定清单 + 虚拟环境
    for component in path.components() {
        let name = component.as_os_str().to_string_lossy();
        if SKIP_SEGMENTS.iter().any(|skip| name == *skip) || is_venv_like(&name) {
            return true;
        }
    }

    // ⑤ 包内部跳过，但包本身要留着
    let mut current = path;
    while let Some(parent) = current.parent() {
        if let Some(name) = parent.file_name() {
            let name = name.to_string_lossy();
            if BUNDLE_SUFFIXES.iter().any(|suffix| name.ends_with(suffix)) {
                return true;
            }
        }
        current = parent;
    }
    false
}

pub struct WalkData<'w, F: Fn() -> bool> {
    pub num_files: AtomicUsize,
    pub num_dirs: AtomicUsize,
    /// Cancellation will be checked periodically.
    cancel: F,
    pub root_path: &'w Path,
    pub ignore_directories: &'w [PathBuf],
    /// If set, metadata will be collected for each file node(folder node will get free metadata).
    need_metadata: bool,
}

impl<F> std::fmt::Debug for WalkData<'_, F>
where
    F: Fn() -> bool,
{
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("WalkData")
            .field("num_files", &self.num_files.load(Ordering::Relaxed))
            .field("num_dirs", &self.num_dirs.load(Ordering::Relaxed))
            .field("cancel", &((self.cancel)()))
            .field("root_path", &self.root_path)
            .field("ignore_directories", &self.ignore_directories)
            .field("need_metadata", &self.need_metadata)
            .finish()
    }
}

impl<'w> WalkData<'w, fn() -> bool> {
    pub const fn simple(root_path: &'w Path, need_metadata: bool) -> Self {
        fn never_cancel() -> bool {
            false
        }

        Self {
            num_files: AtomicUsize::new(0),
            num_dirs: AtomicUsize::new(0),
            cancel: never_cancel,
            root_path,
            ignore_directories: &[],
            need_metadata,
        }
    }
}

impl<'w, F: Fn() -> bool> WalkData<'w, F> {
    pub fn new(
        root_path: &'w Path,
        ignore_directories: &'w [PathBuf],
        need_metadata: bool,
        cancel: F,
    ) -> Self {
        Self {
            num_files: AtomicUsize::new(0),
            num_dirs: AtomicUsize::new(0),
            cancel,
            root_path,
            ignore_directories,
            need_metadata,
        }
    }

    fn should_ignore(&self, path: &Path) -> bool {
        should_ignore_path(path, self.ignore_directories)
    }

    fn is_cancelled(&self) -> bool {
        (self.cancel)()
    }
}

/// return `Some(Node)` if walk is successful.
/// return `None` if walk is cancelled.
///
/// Note: if the root path is missing or inaccessible, it will still return
/// `Some(Node)` with empty children and None metadata.
pub fn walk_it_without_root_chain<F: Fn() -> bool + Send + Sync>(
    walk_data: &WalkData<'_, F>,
) -> Option<Node> {
    walk(walk_data.root_path, walk_data)
}

/// return `Some(Node)` if walk is successful.
/// return `None` if walk is cancelled.
///
/// Note: if the root path is missing or inaccessible, it will still return
/// `Some(Node)` with empty children and None metadata.
pub fn walk_it<F: Fn() -> bool + Send + Sync>(walk_data: &WalkData<'_, F>) -> Option<Node> {
    walk(walk_data.root_path, walk_data).map(|node_tree| {
        if let Some(parent) = walk_data.root_path.parent() {
            let mut path = PathBuf::from(parent);
            let mut node = Node {
                children: vec![node_tree],
                name: path
                    .iter()
                    .next_back()
                    .expect("at least one parent segment in root path")
                    .to_string_lossy()
                    .into_owned()
                    .into_boxed_str(),
                metadata: metadata_of_path(&path).map(NodeMetadata::from),
            };
            while path.pop() {
                node = Node {
                    children: vec![node],
                    name: path
                        .iter()
                        .next_back()
                        .expect("at least one parent segment in root path")
                        .to_string_lossy()
                        .into_owned()
                        .into_boxed_str(),
                    metadata: metadata_of_path(&path).map(NodeMetadata::from),
                };
            }
            node
        } else {
            node_tree
        }
    })
}

/// On Windows a directory junction/reparse point is reported as a directory by
/// `DirEntry::file_type()`. `symlink_metadata()` does not follow it, so the
/// FILE_ATTRIBUTE_REPARSE_POINT bit reliably identifies junctions and symlinks.
#[cfg(target_os = "windows")]
fn is_windows_reparse_dir(entry: &std::fs::DirEntry) -> bool {
    use std::os::windows::fs::MetadataExt;
    entry
        .path()
        .symlink_metadata()
        .map(|meta| (meta.file_attributes() & 0x400) != 0)
        .unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn is_windows_reparse_dir(_entry: &std::fs::DirEntry) -> bool {
    false
}

/// Note: this function will create a Node for the given path even if it's

/// missing or inaccessible, but the metadata will be None in that case.
fn walk<F: Fn() -> bool + Send + Sync>(path: &Path, walk_data: &WalkData<'_, F>) -> Option<Node> {
    let metadata = metadata_of_path(path);
    let children = if metadata.as_ref().map(|x| x.is_dir()).unwrap_or_default() {
        walk_data.num_dirs.fetch_add(1, Ordering::Relaxed);
        let read_dir = fs::read_dir(path);
        match read_dir {
            Ok(entries) => {
                let cancelled = AtomicBool::new(false);
                let results: Vec<_> = entries
                    .into_iter()
                    .par_bridge()
                    .map(|entry| {
                        match &entry {
                            Ok(entry) => {
                                if walk_data.is_cancelled() {
                                    cancelled.store(true, Ordering::Relaxed);
                                    return None;
                                }
                                let path = entry.path();
                                if walk_data.should_ignore(&path)
                                    && !is_ancestor_of_allowed(&path, walk_data.ignore_directories)
                                {
                                    return None;
                                }
                                // Never traverse symlinks or Windows reparse points (junctions).
                                // Windows profiles contain compatibility junctions such as
                                // `Application Data` / `Local Settings`; following them can loop.
                                if let Ok(data) = entry.file_type() {
                                    let is_dir = data.is_dir();
                                    let should_traverse = is_dir && !data.is_symlink() && !is_windows_reparse_dir(entry);
                                    if should_traverse {
                                        walk(&path, walk_data)
                                    } else {
                                        walk_data.num_files.fetch_add(1, Ordering::Relaxed);
                                        let name = entry
                                            .file_name()
                                            .to_string_lossy()
                                            .into_owned()
                                            .into_boxed_str();
                                        Some(Node {
                                            children: vec![],
                                            name,
                                            metadata: walk_data
                                                .need_metadata
                                                .then_some(entry)
                                                .and_then(|entry| {
                                                    // doesn't traverse symlink
                                                    entry.metadata().ok().map(NodeMetadata::from)
                                                }),
                                        })
                                    }
                                } else {
                                    None
                                }
                            }
                            Err(_) => None,
                        }
                    })
                    .collect();
                if cancelled.load(Ordering::Acquire) {
                    return None;
                }
                results.into_iter().flatten().collect()
            }
            Err(_) => Vec::new(),
        }
    } else {
        walk_data.num_files.fetch_add(1, Ordering::Relaxed);
        Vec::new()
    };
    if walk_data.is_cancelled() {
        return None;
    }
    let name = path
        .file_name()
        .map(|x| x.to_string_lossy().into_owned().into_boxed_str())
        .unwrap_or_default();
    let mut children = children;
    children.sort_unstable_by(|a, b| a.name.cmp(&b.name));
    Some(Node {
        children,
        name,
        metadata: metadata.map(NodeMetadata::from),
    })
}

fn handle_error_and_retry(failed: &Error) -> bool {
    failed.kind() == std::io::ErrorKind::Interrupted
}

fn metadata_of_path(path: &Path) -> Option<Metadata> {
    // doesn't traverse symlink
    match path.symlink_metadata() {
        Ok(metadata) => Some(metadata),
        // If it's not found, we definitely don't want it.
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        // If it's permission denied or something, we still want to insert it into the tree.
        Err(e) => {
            if handle_error_and_retry(&e) {
                // doesn't traverse symlink
                path.symlink_metadata().ok()
            } else {
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        io::Write,
        path::{Component, Path, PathBuf},
        sync::atomic::AtomicBool,
        time::{Duration, Instant},
    };
    use tempdir::TempDir;

    fn node_for_path<'a>(node: &'a Node, path: &Path) -> &'a Node {
        let mut current = node;
        for component in path.components() {
            match component {
                Component::RootDir => {
                    assert_eq!(&*current.name, "/");
                }
                Component::Normal(name) => {
                    let name = name.to_string_lossy();
                    current = current
                        .children
                        .iter()
                        .find(|child| *child.name == name)
                        .unwrap_or_else(|| panic!("missing path segment: {name}"));
                }
                _ => {}
            }
        }
        current
    }

    #[test]
    fn test_walk_simple_tree_without_metadata() {
        let tmp = TempDir::new("fswalk_simple").unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("dir_a")).unwrap();
        fs::File::create(root.join("file_a.txt")).unwrap();
        fs::File::create(root.join("dir_a/file_b.txt")).unwrap();
        let walk_data = WalkData::simple(root, false);
        let node = walk_it(&walk_data).unwrap();
        let root_node = node_for_path(&node, root);
        assert_eq!(
            &*root_node.name,
            root.file_name().unwrap().to_str().unwrap()
        );
        // Root + dir + 2 files
        let mut counts = (0, 0);
        fn traverse(n: &Node, counts: &mut (usize, usize)) {
            if n.children.is_empty() {
                counts.0 += 1;
            } else {
                counts.1 += 1;
            }
            for c in &n.children {
                traverse(c, counts);
            }
        }
        traverse(root_node, &mut counts);
        assert_eq!(counts.0 + counts.1, 4);
        // Metadata for files should be None (walk_data.need_metadata = false)
        fn assert_no_file_metadata(n: &Node) {
            if n.children.is_empty() {
                assert!(
                    n.metadata.is_none(),
                    "file node metadata should be None when not requested: {:?}",
                    n.name
                );
            } else {
                // directory metadata may be Some (free metadata) but it's optional; ensure type correctness when present
                if let Some(m) = n.metadata {
                    assert!(matches!(m.r#type, NodeFileType::Dir));
                }
                for c in &n.children {
                    assert_no_file_metadata(c);
                }
            }
        }
        assert_no_file_metadata(root_node);
    }

    #[test]
    fn test_walk_sorts_children_and_preserves_global_order() {
        let tmp = TempDir::new("fswalk_sorted_children").unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("dir_beta")).unwrap();
        fs::create_dir(root.join("dir_alpha")).unwrap();
        fs::File::create(root.join("file_delta.txt")).unwrap();
        fs::File::create(root.join("file_alpha.txt")).unwrap();
        fs::File::create(root.join("file_gamma.txt")).unwrap();

        let walk_data = WalkData::simple(root, false);
        let node = walk_it(&walk_data).expect("walked tree");
        let root_node = node_for_path(&node, root);

        let observed: Vec<&str> = root_node
            .children
            .iter()
            .map(|child| &*child.name)
            .collect();
        let expected = vec![
            "dir_alpha",
            "dir_beta",
            "file_alpha.txt",
            "file_delta.txt",
            "file_gamma.txt",
        ];
        assert_eq!(observed, expected);

        fn collect_paths(node: &Node, prefix: &Path, acc: &mut Vec<PathBuf>) {
            let current = if prefix.as_os_str().is_empty() {
                PathBuf::from(&*node.name)
            } else {
                prefix.join(&*node.name)
            };
            acc.push(current.clone());
            for child in &node.children {
                collect_paths(child, &current, acc);
            }
        }

        let mut preorder = Vec::new();
        collect_paths(root_node, Path::new(""), &mut preorder);
        let mut sorted = preorder.clone();
        sorted.sort();
        assert_eq!(
            preorder, sorted,
            "preorder traversal should match lexicographic path order"
        );
    }

    #[test]
    fn test_walk_with_metadata_enabled() {
        let tmp = TempDir::new("fswalk_meta").unwrap();
        let root = tmp.path();
        fs::File::create(root.join("meta_file.txt")).unwrap();
        let walk_data = WalkData::simple(root, true);
        let node = walk_it(&walk_data).unwrap();
        let root_node = node_for_path(&node, root);
        fn find<'a>(node: &'a Node, name: &str) -> Option<&'a Node> {
            if &*node.name == name {
                return Some(node);
            }
            for c in &node.children {
                if let Some(n) = find(c, name) {
                    return Some(n);
                }
            }
            None
        }
        let file_node = find(root_node, "meta_file.txt").unwrap();
        assert!(matches!(
            file_node.metadata.map(|m| m.r#type),
            Some(NodeFileType::File)
        ));
    }

    #[test]
    fn test_symlink_not_traversed() {
        let tmp = TempDir::new("fswalk_symlink").unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("real_dir")).unwrap();
        fs::File::create(root.join("real_dir/file.txt")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("real_dir"), root.join("link_dir")).unwrap();
        let walk_data = WalkData::simple(root, true);
        let node = walk_it(&walk_data).unwrap();
        let root_node = node_for_path(&node, root);
        // Ensure link_dir exists as a file system entry but not traversed (should be a file node with no children)
        fn get_child<'a>(n: &'a Node, name: &str) -> Option<&'a Node> {
            n.children.iter().find(|c| &*c.name == name)
        }
        let link = get_child(root_node, "link_dir").unwrap();
        assert!(
            link.children.is_empty(),
            "symlink directory should not be traversed"
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_walk_skips_windows_junction_loop() {
        let tmp = TempDir::new("fswalk_junction").unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("real")).unwrap();
        fs::File::create(root.join("real/file.txt")).unwrap();
        let link = root.join("loop");
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(root)
            .status()
            .unwrap();
        assert!(status.success(), "failed to create directory junction");
        let walk_data = WalkData::simple(root, true);
        let node = walk_it(&walk_data).expect("walk should terminate despite junction loop");
        let root_node = node_for_path(&node, root);
        assert!(root_node.children.iter().any(|c| &*c.name == "real"));
        fn depth(n: &Node) -> usize {
            1 + n.children.iter().map(depth).max().unwrap_or(0)
        }
        assert!(depth(root_node) <= 6, "junction loop must not be traversed");
        if let Some(junction) = root_node.children.iter().find(|c| &*c.name == "loop") {
            assert!(junction.children.is_empty());
        }
        let _ = fs::remove_dir(&link);
    }

    // ── should_ignore tests (prefix-based matching) ─────────────────────

    #[test]
    fn should_ignore_exact_match() {
        let ignore = vec![PathBuf::from("/a/b/c")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(wd.should_ignore(Path::new("/a/b/c")));
    }

    #[test]
    fn should_ignore_child_of_ignored_dir() {
        let ignore = vec![PathBuf::from("/a/b")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        // direct child
        assert!(wd.should_ignore(Path::new("/a/b/c")));
        // deeply nested
        assert!(wd.should_ignore(Path::new("/a/b/c/d/e")));
    }

    #[test]
    fn should_ignore_does_not_match_sibling_with_shared_prefix_string() {
        // "/tmp/abc" is NOT a child of "/tmp/ab" — Path::starts_with is
        // component-aware, not string-prefix.
        let ignore = vec![PathBuf::from("/tmp/ab")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(!wd.should_ignore(Path::new("/tmp/abc")));
        assert!(!wd.should_ignore(Path::new("/tmp/abc/d")));
    }

    #[test]
    fn should_ignore_unrelated_path() {
        let ignore = vec![PathBuf::from("/a/b")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(!wd.should_ignore(Path::new("/x/y")));
        assert!(!wd.should_ignore(Path::new("/a")));
    }

    #[test]
    fn should_ignore_empty_ignore_list() {
        let ignore: Vec<PathBuf> = vec![];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(!wd.should_ignore(Path::new("/anything")));
    }

    #[test]
    fn should_ignore_multiple_ignore_dirs() {
        let ignore = vec![PathBuf::from("/a"), PathBuf::from("/x/y")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(wd.should_ignore(Path::new("/a")));
        assert!(wd.should_ignore(Path::new("/a/b/c")));
        assert!(wd.should_ignore(Path::new("/x/y")));
        assert!(wd.should_ignore(Path::new("/x/y/z")));
        assert!(!wd.should_ignore(Path::new("/x")));
        assert!(!wd.should_ignore(Path::new("/b")));
    }

    #[test]
    fn should_ignore_parent_of_ignored_dir_is_not_ignored() {
        let ignore = vec![PathBuf::from("/a/b/c")];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || false);
        assert!(!wd.should_ignore(Path::new("/a")));
        assert!(!wd.should_ignore(Path::new("/a/b")));
    }

    // ── other unit tests ─────────────────────────────────────────────────

    #[test]
    fn walk_data_debug_shows_cancel_state() {
        let ignore = vec![PathBuf::from("/a")];
        let wd = WalkData::new(Path::new("/root"), &ignore, true, || false);
        let dbg = format!("{wd:?}");
        assert!(
            dbg.contains("cancel: false"),
            "Debug output should show cancel closure result: {dbg}"
        );
        assert!(
            dbg.contains("root_path"),
            "Debug output should include root_path: {dbg}"
        );
        assert!(
            dbg.contains("need_metadata: true"),
            "Debug output should include need_metadata: {dbg}"
        );

        let wd_cancelled = WalkData::new(Path::new("/root"), &ignore, false, || true);
        let dbg2 = format!("{wd_cancelled:?}");
        assert!(
            dbg2.contains("cancel: true"),
            "Debug output should reflect cancel=true: {dbg2}"
        );
    }

    #[test]
    fn walk_data_closure_cancellation_is_dynamic() {
        let flag = AtomicBool::new(false);
        let ignore: Vec<PathBuf> = vec![];
        let wd = WalkData::new(Path::new("/"), &ignore, false, || {
            flag.load(Ordering::Relaxed)
        });
        assert!(
            !wd.is_cancelled(),
            "should not be cancelled when flag is false"
        );

        flag.store(true, Ordering::Relaxed);
        assert!(
            wd.is_cancelled(),
            "should be cancelled after flag flipped to true"
        );

        flag.store(false, Ordering::Relaxed);
        assert!(
            !wd.is_cancelled(),
            "should reflect dynamic state of the closure"
        );
    }

    #[test]
    fn walk_data_simple_never_cancels() {
        let wd = WalkData::simple(Path::new("/tmp"), false);
        assert!(
            !wd.is_cancelled(),
            "simple WalkData should never report cancelled"
        );
    }

    #[test]
    fn test_handle_error_and_retry_only_interrupted() {
        let interrupted = Error::from(ErrorKind::Interrupted);
        assert!(handle_error_and_retry(&interrupted));
        let not_found = Error::from(ErrorKind::NotFound);
        assert!(!handle_error_and_retry(&not_found));
    }

    #[test]
    fn test_large_number_of_files_counts() {
        let tmp = TempDir::new("fswalk_many").unwrap();
        let root = tmp.path();
        for i in 0..50u32 {
            let mut f = fs::File::create(root.join(format!("f{i}.txt"))).unwrap();
            writeln!(f, "hello {i}").unwrap();
        }
        let walk_data = WalkData::simple(root, false);
        let node = walk_it(&walk_data).unwrap();
        let root_node = node_for_path(&node, root);
        // Expect 1 (root) + 50 file children
        assert_eq!(
            root_node.children.len(),
            50,
            "expected 50 files directly under root"
        );
    }

    #[test]
    fn regression_missing_root_path_currently_returns_some_node() {
        let tmp = TempDir::new("fswalk_missing_root").unwrap();
        let root = tmp.path().to_path_buf();
        drop(tmp);

        let ignore: Vec<PathBuf> = vec![];
        let walk_data = WalkData::new(&root, &ignore, false, || false);
        let node = match walk_it_without_root_chain(&walk_data) {
            Some(node) => node,
            None => panic!("current behavior regression: expected Some, got None"),
        };

        assert!(
            node.children.is_empty(),
            "missing root currently produces a leaf node"
        );
        assert!(
            node.metadata.is_none(),
            "missing root currently has no metadata"
        );
        assert_eq!(
            walk_data.num_files.load(Ordering::Relaxed),
            1,
            "missing root currently increments file counter"
        );
    }

    #[test]
    fn missing_root_via_walk_it_returns_some_with_none_metadata() {
        let tmp = TempDir::new("fswalk_missing_walk_it").unwrap();
        let root = tmp.path().to_path_buf();
        drop(tmp); // remove the directory

        let ignore: Vec<PathBuf> = vec![];
        let walk_data = WalkData::new(&root, &ignore, true, || false);
        let node = walk_it(&walk_data).expect("walk_it should return Some even for missing root");

        // Navigate to the leaf that represents the (now-missing) root.
        let root_node = node_for_path(&node, &root);
        assert!(
            root_node.children.is_empty(),
            "missing root should have no children"
        );
        assert!(
            root_node.metadata.is_none(),
            "missing root should have None metadata even when need_metadata is true"
        );
    }

    #[test]
    fn missing_root_metadata_is_none_regardless_of_need_metadata_flag() {
        let tmp = TempDir::new("fswalk_missing_meta_flag").unwrap();
        let root = tmp.path().to_path_buf();
        drop(tmp);

        for need_metadata in [false, true] {
            let ignore: Vec<PathBuf> = vec![];
            let walk_data = WalkData::new(&root, &ignore, need_metadata, || false);
            let node = walk_it_without_root_chain(&walk_data)
                .expect("walk should return Some for missing path");
            assert!(
                node.metadata.is_none(),
                "missing path metadata should be None (need_metadata={need_metadata})"
            );
            assert!(
                node.children.is_empty(),
                "missing path should have no children (need_metadata={need_metadata})"
            );
        }
    }

    #[test]
    fn missing_root_name_is_preserved() {
        let tmp = TempDir::new("fswalk_missing_name").unwrap();
        let root = tmp.path().to_path_buf();
        let expected_name = root.file_name().unwrap().to_string_lossy().into_owned();
        drop(tmp);

        let ignore: Vec<PathBuf> = vec![];
        let walk_data = WalkData::new(&root, &ignore, false, || false);
        let node = walk_it_without_root_chain(&walk_data)
            .expect("walk should return Some for missing path");
        assert_eq!(
            &*node.name, expected_name,
            "missing root node should preserve the directory name"
        );
    }

    #[test]
    #[ignore]
    fn test_search_root() {
        let done = AtomicBool::new(false);
        let path = [PathBuf::from("/System/Volumes/Data")];
        let walk_data = WalkData::new(Path::new("/"), &path, false, || false);
        std::thread::scope(|s| {
            s.spawn(|| {
                let node = walk_it(&walk_data).unwrap();
                println!("root has {} children", node.children.len());
                done.store(true, Ordering::Relaxed);
            });
            s.spawn(|| {
                while !done.load(Ordering::Relaxed) {
                    let files = walk_data.num_files.load(Ordering::Relaxed);
                    let dirs = walk_data.num_dirs.load(Ordering::Relaxed);
                    println!("so far: {files} files, {dirs} dirs");
                    std::thread::sleep(std::time::Duration::from_secs(1));
                }
            });
        });
    }

    #[test]
    #[ignore]
    fn test_search_simulator() {
        let done = AtomicBool::new(false);
        let ignore = vec![PathBuf::from("/System/Volumes/Data")];
        let walk_data = WalkData::new(
            Path::new("/Library/Developer/CoreSimulator/Volumes/iOS_23A343"),
            &ignore,
            true,
            || false,
        );
        std::thread::scope(|s| {
            s.spawn(|| {
                let node = walk_it(&walk_data).unwrap();
                println!("sim has {} children", node.children.len());
                done.store(true, Ordering::Relaxed);
            });
            s.spawn(|| {
                while !done.load(Ordering::Relaxed) {
                    let files = walk_data.num_files.load(Ordering::Relaxed);
                    let dirs = walk_data.num_dirs.load(Ordering::Relaxed);
                    println!("so far: {files} files, {dirs} dirs");
                    std::thread::sleep(std::time::Duration::from_secs(1));
                }
            });
        });
    }

    #[test]
    fn test_search_cancel() {
        let cancel = AtomicBool::new(false);
        let done = AtomicBool::new(false);
        let ignore = vec![PathBuf::from("/System/Volumes/Data")];
        let walk_data = WalkData::new(Path::new("/"), &ignore, false, || {
            cancel.load(Ordering::Relaxed)
        });
        std::thread::scope(|s| {
            s.spawn(|| {
                let node = walk_it(&walk_data);
                done.store(true, Ordering::Relaxed);
                assert!(node.is_none(), "expected walk to be cancelled");
            });
            s.spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(100));
                let time = Instant::now();
                cancel.store(true, Ordering::Relaxed);
                while !done.load(Ordering::Relaxed) {
                    std::thread::yield_now();
                }
                // Ensure cancellation happened quickly
                dbg!(time.elapsed());
                assert!(time.elapsed() < Duration::from_secs(1));
            });
        });
    }
}

#[cfg(test)]
mod ignore_rules_tests {
    use super::should_ignore_path;
    use std::path::{Path, PathBuf};

    fn ignored(path: &str, rules: &[&str]) -> bool {
        let rules: Vec<PathBuf> = rules.iter().map(PathBuf::from).collect();
        should_ignore_path(Path::new(path), &rules)
    }

    #[test]
    fn app_bundle_itself_visible_but_inside_skipped() {
        assert!(!ignored("/Applications/Xcode.app", &[]));
        assert!(ignored("/Applications/Xcode.app/Contents/MacOS/Xcode", &[]));
        assert!(ignored(
            "/Applications/GarageBand.app/Contents/Resources/Patches/Instrument/A.patch/#Root.cst",
            &[]
        ));
    }

    #[test]
    fn frameworks_and_plugins_are_skipped() {
        assert!(ignored("/System/Library/Frameworks/Ruby.framework/Versions/2.6/usr/lib/x.ri", &[]));
        assert!(ignored("/Library/Audio/Plug-Ins/Components/A.component/Contents/x", &[]));
    }

    #[test]
    fn generated_dirs_are_skipped_anywhere() {
        assert!(ignored("/Users/me/proj/node_modules/react/index.js", &[]));
        assert!(ignored("/Users/me/proj/.git/objects/ab/cdef", &[]));
        assert!(ignored("/Users/me/Library/Caches/com.foo/bar", &[]));
        assert!(!ignored("/Users/me/Documents/report.pdf", &[]));
    }

    #[test]
    fn hidden_and_junk_files_are_skipped() {
        assert!(ignored("/Users/me/dsh/.gitignore", &[]));
        assert!(ignored("/Users/me/dsh/.gitattributes", &[]));
        assert!(ignored("/Users/me/.cargo/registry/src/x/.git-blame-ignore-revs", &[]));
        assert!(ignored("/Users/me/Pictures/Thumbs.db", &[]));
        assert!(ignored("/Users/me/Desktop/desktop.ini", &[]));
        // 正常文件不能误伤
        assert!(!ignored("/Users/me/Desktop/报价单.xlsx", &[]));
        assert!(!ignored("/Users/me/Documents/README.md", &[]));
    }

    

    

    

    #[test]
    fn user_blocked_suffixes_take_effect() {
        assert!(super::should_ignore_path(
            Path::new("/Users/me/a.xyz"),
            &[PathBuf::from("#blk:.xyz")]
        ));
        assert!(!super::should_ignore_path(
            Path::new("/Users/me/a.docx"),
            &[PathBuf::from("#blk:.xyz")]
        ));
    }

    #[test]
    fn machine_generated_classes_are_skipped() {
        assert!(ignored("/Users/me/Library/Containers/x/000005.ldb", &[]));
        assert!(ignored("/Users/me/app/cache.sst", &[]));
        assert!(ignored("/Users/me/proj/.server.pid", &[]));
        assert!(ignored("/Users/me/proj/main.o", &[]));
        assert!(ignored("/Users/me/proj/libfoo.dylib", &[]));
        assert!(ignored("/Users/me/app/service.log", &[]));
        // 用户内容不能误伤
        assert!(!ignored("/Users/me/Desktop/合同.pdf", &[]));
        assert!(!ignored("/Users/me/Movies/旅行.mp4", &[]));
        assert!(!ignored("/Users/me/Documents/数据.xlsx", &[]));
    }

    #[test]
    fn noise_suffixes_are_skipped_but_normal_files_kept() {
        assert!(ignored("/Users/me/proj/a.tmp", &[]));
        assert!(ignored("/Users/me/proj/.main.rs.swp", &[]));
        assert!(ignored("/Users/me/app/cache.db-wal", &[]));
        assert!(ignored("/Users/me/Downloads/x.crdownload", &[]));
        assert!(!ignored("/Users/me/Desktop/方案.docx", &[]));
        assert!(!ignored("/Users/me/Movies/demo.mp4", &[]));
    }

    #[test]
    fn wechat_keeps_received_files_and_drops_machine_data() {
        let Ok(home) = std::env::var("HOME") else { return };
        let base = format!("{home}/Library/Containers/com.tencent.xinWeChat/Data/x");
        let library = PathBuf::from(format!("{home}/Library"));
        let check = |p: &str, extra: &[&str]| {
            let mut rules: Vec<PathBuf> = vec![library.clone()];
            rules.extend(extra.iter().map(PathBuf::from));
            super::should_ignore_path(Path::new(p), &rules)
        };

        // 收到的文件、图片、视频：必须能搜到
        for keep in [
            "msg/file/2024-01/采购合同.pdf",
            "msg/file/2024-01/报价单.xlsx",
            "msg/video/2024-01/会议录像.mp4",
            "msg/file/2024-01/照片.jpg",
            "Message/MessageTemp/abc/File/2019-05/方案.docx",
        ] {
            let path = format!("{base}/{keep}");
            assert!(!check(&path, &[]), "应索引：{keep}");
        }

        // 数据库、加密块、缓存、缩略图：不该出现在结果里
        for drop in [
            "db_storage/message/msg_0.db",
            "db_storage/contact/contact.db",
            "msg/attach/a1/b2/006c0e048855d40c0a24455e2e7c6e50.dat",
            "msg/attach/a1/b2/照片.jpg",
            "msg/voice/2024-01/abc.silk",
            "cache/2024-01/blob.jpg",
            "thumb/2024-01/t.jpg",
            "sticker/store/abc.gif",
            "msg/file/2024-01/下载.tmp",
        ] {
            let path = format!("{base}/{drop}");
            assert!(check(&path, &[]), "应屏蔽：{drop}");
        }
    }

    #[test]
    fn chat_off_marker_stops_messenger_whitelist() {
        let Ok(home) = std::env::var("HOME") else { return };
        let library = PathBuf::from(format!("{home}/Library"));
        let file = format!(
            "{home}/Library/Containers/com.tencent.xinWeChat/Data/msg/file/2024-01/a.pdf"
        );
        assert!(!super::should_ignore_path(
            Path::new(&file),
            std::slice::from_ref(&library)
        ));
        // 写 #chat:off 后，~/Library 整棵不索引，聊天目录也跟着不进
        let off = vec![library.clone(), PathBuf::from(super::CHAT_OFF_MARKER)];
        assert!(super::should_ignore_path(Path::new(&file), &off));
        // 字体这类非聊天白名单不受影响
        assert!(!super::should_ignore_path(
            Path::new(&format!("{home}/Library/Fonts/思源黑体.otf")),
            &off
        ));
    }

    #[test]
    fn allowlisted_ancestor_must_stay_traversable() {
        let Ok(home) = std::env::var("HOME") else { return };
        let library = PathBuf::from(format!("{home}/Library"));
        // ~/Library 整体被排除，但它包含微信白名单 → 必须继续下降
        assert!(super::is_ancestor_of_allowed(&library, &[]));
        assert!(!super::is_ancestor_of_allowed(Path::new("/System"), &[]));
        // 关掉聊天放行后，微信容器不再是「必须继续下降」的目录
        assert!(!super::is_ancestor_of_allowed(
            &PathBuf::from(format!("{home}/Library/Containers")),
            &[PathBuf::from(super::CHAT_OFF_MARKER)]
        ));
        assert!(super::is_ancestor_of_allowed(
            &PathBuf::from(format!("{home}/Library/Containers")),
            &[]
        ));
    }

    #[test]
    fn tool_venv_and_cache_dirs_are_skipped() {
        // 本机实测出来的噪音源：虚拟环境、编辑器数据、CLI 自己的目录
        assert!(ignored("/Users/me/.venv-html-to-docx/lib/python3.12/site-packages/requests/api.py", &[]));
        assert!(ignored("/Users/me/proj/venv/lib/python3.9/os.py", &[]));
        assert!(ignored("/Users/me/.trae/plugins/trae-remote-official/lark/bin/lark-cli", &[]));
        assert!(ignored("/Users/me/.mnemon/documents/notes.md", &[]));
        assert!(ignored("/Users/me/.agent-browser/browsers/chrome/ABOUT", &[]));
        assert!(ignored("/Users/me/.cc-safety-net/compile-cache/v24/106306f0", &[]));
        assert!(ignored("/Users/me/proj/.pytest_cache/v/cache/lastfailed", &[]));
        // 非聊天 App 的容器：即使把 ~/Library 打开索引也不进
        assert!(ignored("/Users/me/Library/Containers/com.example.app/Data/tmp.bin", &[]));
        // 聊天容器由白名单放行，不受这条影响（用真实 HOME，白名单是按 HOME 展开的）
        if let Ok(home) = std::env::var("HOME") {
            let chat = format!(
                "{home}/Library/Containers/com.tencent.xinWeChat/Data/msg/file/2024-01/a.pdf"
            );
            assert!(!super::should_ignore_path(
                Path::new(&chat),
                std::slice::from_ref(&PathBuf::from(format!("{home}/Library")))
            ));
        }
        // 用户自己的目录不能误伤
        assert!(!ignored("/Users/me/Documents/建设方案/site-packages说明.docx", &[]));
        assert!(!ignored("/Users/me/工作/资料/build/项目立项书.docx", &[]));
    }

    #[test]
    fn machine_named_files_are_skipped() {
        // 微信加密块、浏览器缓存块：名字是哈希，搜到也没用
        assert!(ignored("/Users/me/x/005ec4bfe6ed139d_0", &[]));
        assert!(ignored("/Users/me/x/0061fb5a0103478e2e2655d39820b32_t.dat", &[]));
        assert!(ignored("/Users/me/x/006857608731c3455d9f8406ee3960e55_thumb.jpg", &[]));
        assert!(ignored("/Users/me/x/0123456789abcdef0123456789abcdef", &[]));
        // 日期串、带中文的文件名、短文件名不能误伤
        assert!(!ignored("/Users/me/Desktop/2024010112304567.pdf", &[]));
        assert!(!ignored("/Users/me/Desktop/0061fb5a0103478e2e2655d39820b32_合同.pdf", &[]));
        assert!(!ignored("/Users/me/Desktop/预算-2024.xlsx", &[]));
    }

    #[test]
    fn windows_chat_cache_paths_are_normalized() {
        let win = super::lower_slash_path(Path::new(
            r"C:\Users\Me\Documents\xwechat_files\wxid_1\cache\2026-01\img.jpg",
        ));
        assert!(win.contains("/cache/"));
        let attach = format!(
            "{}/",
            super::lower_slash_path(Path::new(r"C:\Users\Me\Documents\WeChat Files\wxid_1\Attach\abc"))
        );
        assert!(attach.contains("/attach/"));
        let user_file = format!(
            "{}/",
            super::lower_slash_path(Path::new(r"C:\Users\Me\Documents\xwechat_files\wxid_1\msg\file\合同.pdf"))
        );
        assert!(!user_file.contains("/cache/"));
        assert!(!user_file.contains("/attach/"));
    }

    #[test]
    fn prefix_rules_still_apply() {
        assert!(ignored("/System/Library/CoreServices/x", &["/System"]));
        assert!(ignored("/Volumes/Ext/a.txt", &["/Volumes"]));
        assert!(!ignored("/Users/me/Desktop/a.txt", &["/Volumes", "/System"]));
    }
}
