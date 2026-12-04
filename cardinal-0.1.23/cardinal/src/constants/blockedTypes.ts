// 索引层默认屏蔽的文件类型。
//
// 这里写的每一条都要与 fswalk/src/lib.rs 的 SKIP_SUFFIXES / SKIP_FILE_NAMES 保持一致：
// 界面负责「让用户看见屏蔽了什么」，真正的过滤在建索引时完成。
//
// 判据（加新条目之前先问）：这个文件用户会主动去搜吗？
//   · 不会，而且名字是哈希、时间戳、随机串的 → 进黑名单
//   · 会（哪怕很少）→ 不进黑名单，宁可多一条结果

export type BlockedGroup = {
  id: string;
  label: string;
  hint: string;
  /** 不带点，便于在界面上直接显示成 .tmp 这种标签 */
  suffixes: string[];
};

/** 按「为什么屏蔽」分组，用户一眼能对号入座 */
export const BLOCKED_GROUPS: BlockedGroup[] = [
  {
    id: 'temp',
    label: '临时文件与下载中间态',
    hint: '写到一半的、下载没完成的，留着也没法用',
    suffixes: [
      'tmp', 'temp', 'part', 'partial', 'crdownload', 'download', 'aria2', 'orig', 'rej',
    ],
  },
  {
    id: 'editor',
    label: '编辑器交换文件',
    hint: '关掉编辑器就没了',
    suffixes: ['swp', 'swo'],
  },
  {
    id: 'lock',
    label: '锁文件与进程标记',
    hint: '程序运行时的占用标记',
    suffixes: ['lock', 'pid', 'lck', 'sock', 'socket'],
  },
  {
    id: 'db',
    label: '数据库内部文件',
    hint: '数据库的分片、索引、日志，单独拿出来打不开',
    suffixes: [
      'ldb', 'sst', 'db-wal', 'db-shm', 'db-journal', 'idx', 'pack',
      'ibd', 'frm', 'myd', 'myi', 'pma', 'cfs',
    ],
  },
  {
    id: 'build',
    label: '编译与字节码产物',
    hint: '构建时自动生成，删了会重新生成',
    suffixes: [
      'o', 'a', 'so', 'dylib', 'class', 'pyc', 'pyo', 'beam', 'hi',
      'hprof', 'dmp', 'core', 'stackdump',
    ],
  },
  {
    id: 'log',
    label: '日志与系统配置',
    hint: '程序自己记的流水账',
    suffixes: ['log', 'plist'],
  },
  {
    id: 'artifact',
    label: '构建中间产物与打包资源',
    hint: '编译、打包时生成，重建即得',
    suffixes: ['rmeta', 'rlib', 'd', 'dll', 'lib', 'pdb', 'tbd', 'map', 'asar', 'pak', 'timestamp'],
  },
  {
    id: 'meta',
    label: '包内部的关系与缓存表',
    hint: 'Office、压缩包、Swift 模块内部的登记表',
    suffixes: ['rels', 'sks', 'crc', 'swiftmodule', 'npmrc', 'thumb'],
  },
];

/** 微信 / QQ 等聊天目录里额外屏蔽的类型（只在这些目录内生效，不影响普通目录） */
export const CHAT_SCOPED_SUFFIXES = ['db', 'dat', 'silk', 'idx', 'sync'];
export const CHAT_SCOPED_NOTE =
  '聊天记录数据库（.db）、加密图片与语音块（.dat/.silk）、同步索引（.idx/.sync）在聊天目录里屏蔽；收到的文件、图片、视频保留原扩展名，照样能搜到。';

export const DEFAULT_BLOCKED_SUFFIXES = BLOCKED_GROUPS.flatMap((group) =>
  group.suffixes.map((suffix) => `.${suffix}`),
);

export const DEFAULT_BLOCKED_NAMES = ['Thumbs.db', 'desktop.ini', '.DS_Store', '.localized'];

export const DEFAULT_BLOCKED_ALL = [...DEFAULT_BLOCKED_SUFFIXES, ...DEFAULT_BLOCKED_NAMES];

/** 屏蔽清单的存储标记：写在忽略列表里，形如 `#blk:.tmp,.swp` */
export const BLOCKED_MARKER_PREFIX = '#blk:';

/** 关掉聊天放行的标记：写了它，微信/QQ 目录不再单独放行 */
export const CHAT_OFF_MARKER = '#chat:off';

/** 微信 / QQ 目录默认放行，所以界面上这个开关默认是开的 */
export const CHAT_INDEX_DEFAULT = true;

// 隐藏文件/目录（点开头）与常见生成目录，也属于「默认不索引」，一并说明
export const DEFAULT_BLOCKED_CATEGORIES = [
  { title: '隐藏文件与目录', detail: '.gitignore、.gitattributes、.DS_Store 等点开头的名字' },
  {
    title: '机器生成的文件',
    detail: '数据库内部（.ldb/.sst/.db）、编译产物（.o/.dylib）、锁与日志（.lock/.log）',
  },
  { title: '生成目录', detail: 'node_modules、.git、DerivedData、__pycache__、Caches、Logs' },
  { title: '应用包内部', detail: '.app / .framework / .photoslibrary 里的内容（包本身可搜）' },
];

/** 归类：给一个后缀，找出它属于哪一组（界面上显示「为什么屏蔽」） */
export const groupOfSuffix = (suffix: string): BlockedGroup | null => {
  const clean = suffix.replace(/^\./, '').toLowerCase();
  return (
    BLOCKED_GROUPS.find((group) => group.suffixes.includes(clean)) ?? null
  );
};

/** 不进索引的目录（任意层级）。与 fswalk 的 SKIP_SEGMENTS / is_venv_like 逐条对应 */
export type SkipDirGroup = { id: string; label: string; hint: string; dirs: string[] };

export const SKIP_DIR_GROUPS: SkipDirGroup[] = [
  {
    id: 'deps',
    label: '依赖与构建目录',
    hint: '删掉能重新生成，不是你写的文件',
    dirs: ['node_modules', 'bower_components', 'jspm_packages', 'Pods', 'DerivedData', '__pycache__', 'target', 'coverage', 'htmlcov'],
  },
  {
    id: 'cache',
    label: '缓存与日志目录',
    hint: '程序自己用的暂存区',
    dirs: [
      'Caches', 'Logs', 'CodeCache', 'GPUCache', 'ShaderCache', 'DawnCache', 'CacheStorage',
      'Service Worker', 'Local Storage', 'Session Storage', 'IndexedDB', 'blob_storage',
      '.pytest_cache', '.mypy_cache', '.ruff_cache', '.ipynb_checkpoints', '.parcel-cache',
      '.sass-cache', '.nyc_output', '.expo', '.angular', '.vercel', '.netlify',
    ],
  },
  {
    id: 'tooling',
    label: '工具与版本库目录',
    hint: 'Git、包管理器、开发工具的内部数据',
    dirs: [
      '.git', '.svn', '.hg', '.Trash', '.Spotlight-V100', '.fseventsd', '.cargo', '.rustup',
      '.npm', '.yarn', '.pnpm-store', '.cache', '.local', '.dotnet', '.gradle', '.m2',
      '.conda', '.pyenv', '.nvm', '.next', '.nuxt', '.turbo', '.idea', '.bun', '.deno',
      '.volta', '.asdf', '.sdkman', '.docker', '.kube', '.terraform',
    ],
  },
  {
    id: 'editor',
    label: '编辑器与 AI 工具的数据目录',
    hint: '按本机实测逐条确认过的噪音源',
    dirs: [
      '.trae', '.cursor', '.vscode', '.fleet', '.windsurf', '.zed', '.codebuddy', '.claude',
      '.codeium', '.continue', '.mnemon', '.agent-browser', '.ai_completion',
      '.cc-safety-net', '.workbuddy', '.dsh', '.android', '.matplotlib', '.zsh_sessions',
    ],
  },
  {
    id: 'venv',
    label: '虚拟环境',
    hint: '名字匹配即跳过：这个目录里全是第三方库',
    dirs: ['.venv*', 'venv', 'virtualenv', 'site-packages', 'dist-packages', '__pypackages__'],
  },
  {
    id: 'appdata',
    label: '应用数据里的机器目录',
    hint: '即使把「其他应用数据」打开索引，这些也不进；聊天目录另有白名单',
    dirs: ['Containers', 'Group Containers', 'pnpm'],
  },
];

/** 按文件名屏蔽的规则（不是后缀，也不是目录） */
export const MACHINE_NAME_RULES: Array<{ label: string; detail: string }> = [
  {
    label: '长哈希文件名',
    detail: '16 位以上的十六进制名字（如 0061fb5a0103478e2e2655d39820b32）；带 _0 / _t / _thumb 尾巴也算。微信加密图片、浏览器缓存块都是这种名字，搜到也打不开。',
  },
  {
    label: '系统垃圾文件名',
    detail: 'Thumbs.db、desktop.ini、.DS_Store、.localized。',
  },
];
