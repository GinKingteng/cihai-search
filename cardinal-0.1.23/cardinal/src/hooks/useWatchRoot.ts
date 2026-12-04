import { useCallback } from 'react';
import { useStoredState } from './useStoredState';

const STORAGE_KEY = 'cardinal.watchRoot';
// 默认只索引主目录：与 Raycast / Alfred 一致。
// 整块磁盘会把系统与应用内部数据一起吞进来（实测 40 万条里 37 万在主目录，
// 而主目录里 22 万又在 ~/Library），对「找自己的文件」没有帮助。
const DEFAULT_WATCH_ROOT = '~';

export function useWatchRoot() {
  const [watchRoot, setWatchRootState] = useStoredState<string>({
    key: STORAGE_KEY,
    defaultValue: DEFAULT_WATCH_ROOT,
    read: (raw) => {
      const trimmed = raw.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    write: (value) => value,
    readErrorMessage: 'Unable to read saved watch root',
    writeErrorMessage: 'Unable to persist default watch root',
  });

  const setWatchRoot = useCallback(
    (next: string) => {
      const trimmed = next.trim();
      const normalized = trimmed.length > 0 ? trimmed : DEFAULT_WATCH_ROOT;
      setWatchRootState(normalized);
    },
    [setWatchRootState],
  );

  return { watchRoot, setWatchRoot, defaultWatchRoot: DEFAULT_WATCH_ROOT };
}
