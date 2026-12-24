import { useCallback, useEffect, useRef } from 'react';
import { useStoredState } from './useStoredState';
import { isWindowsPlatform } from '../utils/platform';

const STORAGE_KEY = 'cardinal.ignorePaths';
// 默认清单升级时用：老用户保存过的清单会缺新项，按版本合并一次
const DEFAULTS_VERSION_KEY = 'cardinal.ignorePaths.defaultsVersion';
// 5：默认清单补回 ~/Library（微信/QQ 走白名单例外）。
// 之前存过 4 的机器上，~/Library 整块进了索引——十几万条应用缓存，
// 表现为列表里全是 Containers 里的 .js / 百分号编码文件名。
const DEFAULTS_VERSION = isWindowsPlatform() ? '6-windows' : '6';
// Ignore generated, disposable, or high-churn macOS paths by default:
// - `/Volumes` can include external drives and network mounts that are large or slow to traverse.
// - `~/Library/CloudStorage` can contain cloud stubs that trigger downloads or network I/O.
// - `~/Library/Biome` stores system suggestions/activity data rather than user-authored files.
// - `~/Library/Caches`, `~/Library/Logs`, and `~/Library/Metadata` are cache/log/metadata stores rather than user-authored files.
// - `/Library/Caches` and `/System/Library/Caches` are transient system caches with low search value.
// - `/private/var` is a broad system runtime area for temp files, caches, logs, and databases.
// - `/private/tmp` is a temporary-file area with very high churn and little search value.
const MAC_DEFAULT_IGNORE_PATHS = [
  // 系统本体：几百万条二进制与资源，日常检索用不到
  '/System',
  '/usr',
  '/bin',
  '/sbin',
  '/cores',
  '/dev',
  '/net',
  // 系统级缓存、日志、开发者组件
  '/Library/Caches',
  '/Library/Logs',
  '/Library/Developer',
  '/Library/Apple',
  '/Library/Updates',
  '/Library/PrivateFrameworks',
  // 系统用户模板、说明文档、输入法、示例音频：属于系统资源，不是人的文件
  '/Library/User Template',
  '/Library/Documentation',
  '/Library/Input Methods',
  '/Library/Ruby',
  '/Library/Audio',
  // 包管理器与开发工具链
  '/opt/homebrew',
  // 运行时与挂载
  '/private/var',
  '/private/tmp',
  '/Volumes',
  // 用户侧缓存与元数据
  '~/Library/Caches',
  '~/Library/Logs',
  '~/Library/Metadata',
  '~/Library/Biome',
  '~/Library',
  '~/Library/Saved Application State',
  '~/Library/CloudStorage',
  '~/.Trash',
  // Xcode 派生数据、iPhone 备份：体积大、无检索价值
  '~/Library/Developer',
  '~/Library/Application Support/MobileSync',
];


const WINDOWS_DEFAULT_IGNORE_PATHS = [
  // 系统本体与程序目录
  'C:/Windows',
  'C:/Program Files',
  'C:/Program Files (x86)',
  'C:/ProgramData',
  'C:/$RECYCLE.BIN',
  // 用户侧缓存、应用数据与回收站
  '~/AppData',
  '~/AppData/Local/Temp',
  '~/AppData/Local/CrashDumps',
  '~/AppData/Local/Packages',
  '~/AppData/Local/Microsoft',
  '~/AppData/Roaming',
  '~/$RECYCLE.BIN',
];

const DEFAULT_IGNORE_PATHS = isWindowsPlatform()
  ? WINDOWS_DEFAULT_IGNORE_PATHS
  : MAC_DEFAULT_IGNORE_PATHS;

// 应用包内部（.app/.framework 里的 Frameworks、Resources、Patches）不再遍历，
// 由 fswalk 的包规则统一处理，这里不需要逐条列路径。
const cleanPaths = (next: string[]): string[] =>
  next.map((item) => item.trim()).filter((item) => item.length > 0);

export function useIgnorePaths() {
  const [ignorePaths, setIgnorePathsState] = useStoredState<string[]>({
    key: STORAGE_KEY,
    defaultValue: DEFAULT_IGNORE_PATHS,
    read: (raw) => {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      return cleanPaths(parsed.filter((item): item is string => typeof item === 'string'));
    },
    write: (value) => JSON.stringify(value),
    readErrorMessage: 'Unable to read saved ignore paths',
    writeErrorMessage: 'Unable to persist default ignore paths',
  });

  // 老配置迁移：合并新默认项，保留用户自己加/删的条目（只跑一次）
  const migratedRef = useRef(false);
  useEffect(() => {
    if (migratedRef.current) {
      return;
    }
    migratedRef.current = true;
    try {
      if (window.localStorage.getItem(DEFAULTS_VERSION_KEY) === DEFAULTS_VERSION) {
        return;
      }
      // 只在「用户还在用旧默认清单」时补新项；用户自己清空或改成别的清单，不强行塞回去
      const looksLikeOldDefaults = isWindowsPlatform()
        ? ignorePaths.includes('~/AppData/Roaming') || ignorePaths.includes('C:/Windows')
        : ignorePaths.includes('/private/var') ||
          ignorePaths.includes('/Volumes') ||
          ignorePaths.includes('~/Library/Caches');
      if (looksLikeOldDefaults) {
        // 默认应排除 ~/Library（微信/字体走白名单例外）；缺了就补回来
        const withLibrary = isWindowsPlatform()
          ? ignorePaths
          : ignorePaths.includes('~/Library')
            ? ignorePaths
            : [...ignorePaths, '~/Library'];
        const merged = Array.from(new Set([...withLibrary, ...DEFAULT_IGNORE_PATHS]));
        setIgnorePathsState(cleanPaths(merged));
      }
      window.localStorage.setItem(DEFAULTS_VERSION_KEY, DEFAULTS_VERSION);
    } catch {
      /* 迁移失败不影响使用 */
    }
  }, [setIgnorePathsState]);

  const setIgnorePaths = useCallback(
    (next: string[]) => {
      const cleaned = cleanPaths(next);
      setIgnorePathsState(cleaned);
    },
    [setIgnorePathsState],
  );

  return { ignorePaths, setIgnorePaths, defaultIgnorePaths: DEFAULT_IGNORE_PATHS };
}
