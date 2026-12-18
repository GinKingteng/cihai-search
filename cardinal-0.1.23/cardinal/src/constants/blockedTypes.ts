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
  labelKey: string;
  hintKey: string;
  /** 不带点，便于在界面上直接显示成 .tmp 这种标签 */
  suffixes: string[];
};

/** 按「为什么屏蔽」分组，用户一眼能对号入座 */
export const BLOCKED_GROUPS: BlockedGroup[] = [
  {
    id: 'temp',
    labelKey: 'blockedTypes.groups.temp.label',
    hintKey: 'blockedTypes.groups.temp.hint',
    suffixes: [
      'tmp', 'temp', 'part', 'partial', 'crdownload', 'download', 'aria2', 'orig', 'rej',
    ],
  },
  {
    id: 'editor',
    labelKey: 'blockedTypes.groups.editor.label',
    hintKey: 'blockedTypes.groups.editor.hint',
    suffixes: ['swp', 'swo'],
  },
  {
    id: 'lock',
    labelKey: 'blockedTypes.groups.lock.label',
    hintKey: 'blockedTypes.groups.lock.hint',
    suffixes: ['lock', 'pid', 'lck', 'sock', 'socket'],
  },
  {
    id: 'db',
    labelKey: 'blockedTypes.groups.db.label',
    hintKey: 'blockedTypes.groups.db.hint',
    suffixes: [
      'ldb', 'sst', 'db-wal', 'db-shm', 'db-journal', 'idx', 'pack',
      'ibd', 'frm', 'myd', 'myi', 'pma', 'cfs',
    ],
  },
  {
    id: 'build',
    labelKey: 'blockedTypes.groups.build.label',
    hintKey: 'blockedTypes.groups.build.hint',
    suffixes: [
      'o', 'a', 'so', 'dylib', 'class', 'pyc', 'pyo', 'beam', 'hi',
      'hprof', 'dmp', 'core', 'stackdump',
    ],
  },
  {
    id: 'log',
    labelKey: 'blockedTypes.groups.log.label',
    hintKey: 'blockedTypes.groups.log.hint',
    suffixes: ['log', 'plist'],
  },
  {
    id: 'artifact',
    labelKey: 'blockedTypes.groups.artifact.label',
    hintKey: 'blockedTypes.groups.artifact.hint',
    suffixes: ['rmeta', 'rlib', 'd', 'dll', 'lib', 'pdb', 'tbd', 'map', 'asar', 'pak', 'timestamp'],
  },
  {
    id: 'meta',
    labelKey: 'blockedTypes.groups.meta.label',
    hintKey: 'blockedTypes.groups.meta.hint',
    suffixes: ['rels', 'sks', 'crc', 'swiftmodule', 'npmrc', 'thumb'],
  },
];

/** 微信 / QQ 等聊天目录里额外屏蔽的类型（只在这些目录内生效，不影响普通目录） */
export const CHAT_SCOPED_SUFFIXES = ['db', 'dat', 'silk', 'idx', 'sync'];
export const CHAT_SCOPED_NOTE_KEY = 'blockedTypes.chatScopedNote';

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

/** 归类：给一个后缀，找出它属于哪一组（界面上显示「为什么屏蔽」） */
export const groupOfSuffix = (suffix: string): BlockedGroup | null => {
  const clean = suffix.replace(/^\./, '').toLowerCase();
  return (
    BLOCKED_GROUPS.find((group) => group.suffixes.includes(clean)) ?? null
  );
};

/** 不进索引的目录（任意层级）。与 fswalk 的 SKIP_SEGMENTS / is_venv_like 逐条对应 */
export type SkipDirGroup = { id: string; labelKey: string; hintKey: string; dirs: string[] };

export const SKIP_DIR_GROUPS: SkipDirGroup[] = [
  {
    id: 'deps',
    labelKey: 'blockedTypes.dirGroups.deps.label',
    hintKey: 'blockedTypes.dirGroups.deps.hint',
    dirs: ['node_modules', 'bower_components', 'jspm_packages', 'Pods', 'DerivedData', '__pycache__', 'target', 'coverage', 'htmlcov'],
  },
  {
    id: 'cache',
    labelKey: 'blockedTypes.dirGroups.cache.label',
    hintKey: 'blockedTypes.dirGroups.cache.hint',
    dirs: [
      'Caches', 'Logs', 'CodeCache', 'GPUCache', 'ShaderCache', 'DawnCache', 'CacheStorage',
      'Service Worker', 'Local Storage', 'Session Storage', 'IndexedDB', 'blob_storage',
      '.pytest_cache', '.mypy_cache', '.ruff_cache', '.ipynb_checkpoints', '.parcel-cache',
      '.sass-cache', '.nyc_output', '.expo', '.angular', '.vercel', '.netlify',
    ],
  },
  {
    id: 'tooling',
    labelKey: 'blockedTypes.dirGroups.tooling.label',
    hintKey: 'blockedTypes.dirGroups.tooling.hint',
    dirs: [
      '.git', '.svn', '.hg', '.Trash', '.Spotlight-V100', '.fseventsd', '.cargo', '.rustup',
      '.npm', '.yarn', '.pnpm-store', '.cache', '.local', '.dotnet', '.gradle', '.m2',
      '.conda', '.pyenv', '.nvm', '.next', '.nuxt', '.turbo', '.idea', '.bun', '.deno',
      '.volta', '.asdf', '.sdkman', '.docker', '.kube', '.terraform',
    ],
  },
  {
    id: 'editor',
    labelKey: 'blockedTypes.dirGroups.editor.label',
    hintKey: 'blockedTypes.dirGroups.editor.hint',
    dirs: [
      '.trae', '.cursor', '.vscode', '.fleet', '.windsurf', '.zed', '.codebuddy', '.claude',
      '.codeium', '.continue', '.mnemon', '.agent-browser', '.ai_completion',
      '.cc-safety-net', '.workbuddy', '.dsh', '.android', '.matplotlib', '.zsh_sessions',
    ],
  },
  {
    id: 'venv',
    labelKey: 'blockedTypes.dirGroups.venv.label',
    hintKey: 'blockedTypes.dirGroups.venv.hint',
    dirs: ['.venv*', 'venv', 'virtualenv', 'site-packages', 'dist-packages', '__pypackages__'],
  },
  {
    id: 'appdata',
    labelKey: 'blockedTypes.dirGroups.appdata.label',
    hintKey: 'blockedTypes.dirGroups.appdata.hint',
    dirs: ['Containers', 'Group Containers', 'pnpm'],
  },
];

/** 按文件名屏蔽的规则（不是后缀，也不是目录） */
export const MACHINE_NAME_RULES: Array<{ id: string; labelKey: string; detailKey: string }> = [
  {
    id: 'hash',
    labelKey: 'blockedTypes.machineRules.hash.label',
    detailKey: 'blockedTypes.machineRules.hash.detail',
  },
  {
    id: 'junk',
    labelKey: 'blockedTypes.machineRules.junk.label',
    detailKey: 'blockedTypes.machineRules.junk.detail',
  },
];
