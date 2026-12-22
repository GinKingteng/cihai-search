import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { i18n as I18nInstance } from 'i18next';
import { OPEN_PREFERENCES_EVENT } from '../constants/appEvents';
import { getBrowserLanguage } from '../i18n/config';
import { reportUsageAction } from '../lib/usage';
import { applyThemePreference, persistThemePreference } from '../theme';
import { setTrayEnabled } from '../tray';
import { getStoredTrayIconEnabled, persistTrayIconEnabled } from '../trayIconPreference';
import { setWatchConfig } from '../utils/watchConfig';
import type { FullDiskAccessStatus } from './useFullDiskAccessPermission';
import { useIgnorePaths } from './useIgnorePaths';
import { useWatchRoot } from './useWatchRoot';

type WatchConfigChangePayload = {
  watchRoot: string;
  ignorePaths: string[];
};

type UseAppPreferencesOptions = {
  fullDiskAccessStatus: FullDiskAccessStatus;
  isCheckingFullDiskAccess: boolean;
  i18n: Pick<I18nInstance, 'changeLanguage'>;
};

type UseAppPreferencesResult = {
  isPreferencesOpen: boolean;
  closePreferences: () => void;
  trayIconEnabled: boolean;
  setTrayIconEnabled: (enabled: boolean) => void;
  watchRoot: string;
  defaultWatchRoot: string;
  ignorePaths: string[];
  defaultIgnorePaths: string[];
  preferencesResetToken: number;
  handleWatchConfigChange: (next: WatchConfigChangePayload) => void;
  handleResetPreferences: () => void;
};

const areStringArraysEqual = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/**
 * Manages app preferences including watch config, tray, theme, language, and overlay state.
 * Provides actions for updating watch settings and resetting preferences to defaults.
 */
export function useAppPreferences({
  fullDiskAccessStatus,
  isCheckingFullDiskAccess,
  i18n,
}: UseAppPreferencesOptions): UseAppPreferencesResult {
  const { watchRoot, setWatchRoot, defaultWatchRoot } = useWatchRoot();
  const { ignorePaths, setIgnorePaths, defaultIgnorePaths } = useIgnorePaths();
  const logicStartedRef = useRef(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [trayIconEnabled, setTrayIconEnabled] = useState<boolean>(() => getStoredTrayIconEnabled());
  const [preferencesResetToken, setPreferencesResetToken] = useState(0);

  useEffect(() => {
    persistTrayIconEnabled(trayIconEnabled);
    void setTrayEnabled(trayIconEnabled);
  }, [trayIconEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleOpenPreferences = () => {
      reportUsageAction('open_settings');
      setIsPreferencesOpen(true);
    };
    window.addEventListener(OPEN_PREFERENCES_EVENT, handleOpenPreferences);
    return () => window.removeEventListener(OPEN_PREFERENCES_EVENT, handleOpenPreferences);
  }, []);

  useEffect(() => {
    if (isCheckingFullDiskAccess) {
      return;
    }
    if (fullDiskAccessStatus !== 'granted') {
      return;
    }
    if (!watchRoot) {
      return;
    }
    if (logicStartedRef.current) {
      return;
    }

    logicStartedRef.current = true;
    void invoke('start_logic', { watchRoot, ignorePaths });
  }, [fullDiskAccessStatus, ignorePaths, isCheckingFullDiskAccess, watchRoot]);

  const lastSyncedIgnoreRef = useRef<string>('');

  const applyWatchConfig = useCallback(
    (nextWatchRoot: string, nextIgnorePaths: string[]) => {
      const watchConfigChanged =
        nextWatchRoot !== watchRoot || !areStringArraysEqual(nextIgnorePaths, ignorePaths);

      if (!watchConfigChanged) {
        return;
      }

      setWatchRoot(nextWatchRoot);
      setIgnorePaths(nextIgnorePaths);
      // 只在这里下发一次配置：
      // 后端收到后会清空索引重建，此时立刻搜一次只会拿到空结果（列表显示"没有文件"），
      // 所以交给「索引就绪」那一刻统一重查（见 App 的 lifecycle 监听）。
      if (logicStartedRef.current && nextWatchRoot) {
        lastSyncedIgnoreRef.current = nextIgnorePaths.join('\n');
        void setWatchConfig({
          watchRoot: nextWatchRoot,
          ignorePaths: nextIgnorePaths,
        });
      }
    },
    [ignorePaths, setIgnorePaths, setWatchRoot, watchRoot],
  );

  // 老配置迁移后需要同步给后端（此时用户没点保存）。
  // 注意：保存路径已经由 applyWatchConfig 下发，这里只兜「清单变了但没走保存」的情况，
  // 靠 lastSyncedIgnoreRef 去重，避免同一份配置下发两次把第一次重建取消掉。
  useEffect(() => {
    if (!logicStartedRef.current || !watchRoot) {
      return;
    }
    const signature = ignorePaths.join('\n');
    if (!signature || signature === lastSyncedIgnoreRef.current) {
      return;
    }
    lastSyncedIgnoreRef.current = signature;
    void setWatchConfig({ watchRoot, ignorePaths });
  }, [ignorePaths, watchRoot]);

  // 一次性迁移：老用户仍在「整块磁盘」时，切到「仅我的文件」并忽略 ~/Library
  const scopeMigratedRef = useRef(false);
  useEffect(() => {
    if (scopeMigratedRef.current || !watchRoot) {
      return;
    }
    scopeMigratedRef.current = true;
    try {
      const key = 'cardinal.scope.v2';
      if (window.localStorage.getItem(key) === 'done') {
        return;
      }
      window.localStorage.setItem(key, 'done');
      if (watchRoot === '/' && !ignorePaths.includes('~/Library')) {
        applyWatchConfig('~', [...ignorePaths, '~/Library']);
      }
    } catch {
      /* 迁移失败不影响使用 */
    }
  }, [applyWatchConfig, ignorePaths, watchRoot]);

  const handleWatchConfigChange = useCallback(
    (next: WatchConfigChangePayload) => {
      applyWatchConfig(next.watchRoot, next.ignorePaths);
    },
    [applyWatchConfig],
  );

  const handleResetPreferences = useCallback(() => {
    setTrayIconEnabled(false);
    persistThemePreference('system');
    applyThemePreference('system');
    const nextLanguage = getBrowserLanguage();
    void i18n.changeLanguage(nextLanguage);
    setPreferencesResetToken((token) => token + 1);
  }, [i18n]);

  const closePreferences = useCallback(() => setIsPreferencesOpen(false), []);

  return {
    isPreferencesOpen,
    closePreferences,
    trayIconEnabled,
    setTrayIconEnabled,
    watchRoot,
    defaultWatchRoot,
    ignorePaths,
    defaultIgnorePaths,
    preferencesResetToken,
    handleWatchConfigChange,
    handleResetPreferences,
  };
}
