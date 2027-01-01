import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { homeDir as resolveHomeDir } from '@tauri-apps/api/path';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getWatchRootValidation, isPathInputValid } from '../utils/watchRoot';
import { isWindowsPlatform } from '../utils/platform';

const SKIPPED_APP_DATA_PATH = isWindowsPlatform() ? '~/AppData' : '~/Library';
import {
  classifyExcludedPaths,
  getSearchScopeKind,
  isIgnoreMarkerLine,
  isSameScopePath,
  scopeIncludesHome,
  scopeIncludesLibrary,
} from '../utils/ignoreScope';
import i18n from '../i18n/config';
import LanguageSwitcher from './LanguageSwitcher';
import { notify } from '../lib/toast';
import { getUsageEnabled, setUsageEnabled } from '../lib/usage';
import ThemeSwitcher from './ThemeSwitcher';
import { CHANGELOG } from '../constants/changelog';
import {
  eventToAccelerator,
  formatAccelerator,
  getActiveShortcut,
  getConfiguredShortcut,
  registerQuickLaunch,
  saveConfiguredShortcut,
} from '../utils/globalShortcuts';
import {
  BLOCKED_GROUPS,
  CHAT_SCOPED_NOTE_KEY,
  CHAT_SCOPED_SUFFIXES,
  MACHINE_NAME_RULES,
  SKIP_DIR_GROUPS,
} from '../constants/blockedTypes';
import {
  addBlockedSuffix,
  buildIgnoreList,
  isFixedBlockedSuffix,
  isValidSuffix,
  parseIgnoreConfig,
  removeBlockedSuffix,
} from '../utils/blockedList';
import {
  APP_AUTHOR,
  APP_DATA_DIR,
  APP_LICENSE,
  APP_RELEASE_DATE,
  APP_UPSTREAM,
  APP_UPSTREAM_LICENSE,
  APP_VERSION,
} from '../constants/appInfo';

// 青藤坊官网入口（关于页固定展示）；渠道参数 c 用于来源归因
const OFFICIAL_SITE_URL = 'https://www.jianqingteng.com/qingtengfang/?c=cihai';

// 二选一控件：比开关更容易看清当前状态
const OnOffChoice = ({
  name,
  value,
  onChange,
  disabled = false,
}: {
  name: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <div
      className={`preferences-segmented${disabled ? ' is-disabled' : ''}`}
      role="radiogroup"
      aria-label={name}
      aria-disabled={disabled || undefined}
    >
      {[
        { label: t('preferences.off'), on: false },
        { label: t('preferences.on'), on: true },
      ].map((option) => (
        <button
          key={String(option.on)}
          type="button"
          role="radio"
          aria-checked={value === option.on}
          aria-label={t('preferences.choiceAria', { name, option: option.label })}
          disabled={disabled}
          className={`preferences-segmented__btn${value === option.on ? ' is-on' : ''}`}
          onClick={() => {
            if (!disabled) {
              onChange(option.on);
            }
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
};

type PreferencesOverlayProps = {
  open: boolean;
  onClose: () => void;
  sortThreshold: number;
  defaultSortThreshold: number;
  onSortThresholdChange: (value: number) => void;
  trayIconEnabled: boolean;
  onTrayIconEnabledChange: (enabled: boolean) => void;
  watchRoot: string;
  defaultWatchRoot: string;
  onWatchConfigChange: (next: { watchRoot: string; ignorePaths: string[] }) => void;
  ignorePaths: string[];
  defaultIgnorePaths: string[];
  onReset: () => void;
  themeResetToken: number;
  // 当前索引里的文件总数，用于让用户核对范围是否生效
  scannedFiles: number;
  // 搜索时额外排除的后缀（用户自己加的屏蔽类型）
  excludeExts: string;
  onExcludeExtsChange: (value: string) => void;
};

type SectionKey = 'general' | 'index' | 'keys' | 'changelog' | 'about';

type ChangelogLocalizedEntry = {
  status: string;
  groups: { title: string; items: string[] }[];
};

const SECTIONS: Array<{ key: SectionKey; labelKey: string }> = [
  { key: 'general', labelKey: 'preferences.sections.general' },
  { key: 'index', labelKey: 'preferences.sections.index' },
  { key: 'keys', labelKey: 'preferences.sections.keys' },
  { key: 'changelog', labelKey: 'preferences.sections.changelog' },
  { key: 'about', labelKey: 'preferences.sections.about' },
];

const SHORTCUTS: Array<[string, string]> = isWindowsPlatform()
  ? [
      ['Ctrl+F', 'shortcuts.focusSearch'],
      ['Space', 'shortcuts.quickLook'],
      ['Ctrl+O', 'shortcuts.open'],
      ['Ctrl+R', 'shortcuts.revealWin'],
      ['Ctrl+C', 'shortcuts.copyFile'],
      ['Ctrl+Shift+C', 'shortcuts.copyPath'],
      ['Ctrl+,', 'shortcuts.toggleSettings'],
    ]
  : [
      ['⌘F', 'shortcuts.focusSearch'],
      ['Space', 'shortcuts.quickLook'],
      ['⌘O', 'shortcuts.open'],
      ['⌘R', 'shortcuts.reveal'],
      ['⌘C', 'shortcuts.copyFile'],
      ['⇧⌘C', 'shortcuts.copyPath'],
      ['⌘,', 'shortcuts.toggleSettings'],
    ];

// 设置是一整页：左边自己的导航，右边对应内容，不再盖住列表。
export function PreferencesOverlay({
  open,
  onClose,
  sortThreshold,
  defaultSortThreshold,
  onSortThresholdChange,
  trayIconEnabled,
  onTrayIconEnabledChange,
  watchRoot,
  defaultWatchRoot,
  onWatchConfigChange,
  ignorePaths,
  defaultIgnorePaths,
  onReset,
  themeResetToken,
  scannedFiles,
  excludeExts,
  onExcludeExtsChange,
}: PreferencesOverlayProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const localizedChangelog = t('changelog', { returnObjects: true }) as unknown as ChangelogLocalizedEntry[];
  const changelogList = Array.isArray(localizedChangelog) ? localizedChangelog : [];
  const [section, setSection] = useState<SectionKey>('general');
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [usageEnabled, setUsageEnabledState] = useState(true);
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'uptodate' | 'available' | 'error'>('idle');
  const [latestVersion, setLatestVersion] = useState('');
  const [updateErrorKey, setUpdateErrorKey] = useState('');
  const [latestNotes, setLatestNotes] = useState('');
  const [latestDate, setLatestDate] = useState('');
  const [thresholdInput, setThresholdInput] = useState<string>(() => sortThreshold.toString());

  // 全局唤起快捷键：存 localStorage，改了立刻重注册，失败就退回原来的
  const [shortcutAccel, setShortcutAccel] = useState<string>(() => getConfiguredShortcut());
  const [recordingShortcut, setRecordingShortcut] = useState(false);
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  const applyShortcut = useCallback(async (accel: string) => {
    const previous = getConfiguredShortcut();
    saveConfiguredShortcut(accel);
    const result = await registerQuickLaunch(accel);
    if (!result.ok) {
      // 注册不上就退回原来的键，别让用户改完发现唤不出来
      saveConfiguredShortcut(previous);
      await registerQuickLaunch(previous);
      setShortcutAccel(previous);
      setShortcutError(t('preferences.keys.error', { key: formatAccelerator(accel) }));
    } else {
      setShortcutAccel(accel);
      setShortcutError(null);
    }
    setRecordingShortcut(false);
  }, []);

  useEffect(() => {
    if (!recordingShortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecordingShortcut(false);
        return;
      }
      const accel = eventToAccelerator(event);
      if (!accel) return; // 只按了修饰键，继续等
      void applyShortcut(accel);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingShortcut, applyShortcut]);
  const [watchRootInput, setWatchRootInput] = useState<string>(() => watchRoot);
  // 忽略清单一拆三：目录、屏蔽后缀、聊天文件开关。
  // 磁盘上仍是同一条清单（含 #blk: / #chat:off 标记），保存时再合回去。
  const initialConfig = useMemo(() => parseIgnoreConfig(ignorePaths), [ignorePaths]);
  const [ignorePathsInput, setIgnorePathsInput] = useState<string>(() =>
    initialConfig.paths.join('\n'),
  );
  const [blockedDraft, setBlockedDraft] = useState<string[]>(() => initialConfig.blocked);
  const [chatIndexed, setChatIndexed] = useState<boolean>(() => initialConfig.chatIndexed);
  const [customSuffix, setCustomSuffix] = useState<string>('');
  const [suffixError, setSuffixError] = useState<string | null>(null);
  const [pathPickError, setPathPickError] = useState<string | null>(null);
  const [ignorePickError, setIgnorePickError] = useState<string | null>(null);
  // 真实主目录：只用于把 ~/Library 与 /Users/xxx/Library 这类绝对路径对上。
  // 拿不到时（非 Tauri 环境/测试 mock）退回只比较同写法的保守规则。
  const [homePath, setHomePath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void resolveHomeDir()
      .then((value) => {
        if (!cancelled && typeof value === 'string' && value.trim().length > 0) {
          setHomePath(value.trim().replace(/\\/g, '/'));
        }
      })
      .catch(() => {
        // 解析失败不阻塞设置页：范围关系按保守写法判断
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 统计开关的权威值在 Rust 侧：打开设置页时读取一次，切换时立即生效（不等“保存”）。
  useEffect(() => {
    let cancelled = false;
    void getUsageEnabled().then((value) => {
      if (!cancelled) {
        setUsageEnabledState(value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUsageEnabledChange = useCallback((next: boolean) => {
    setUsageEnabledState(next);
    void setUsageEnabled(next).then((value) => {
      setUsageEnabledState(value);
    });
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setThresholdInput(sortThreshold.toString());
  }, [open, sortThreshold]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setWatchRootInput(watchRoot);
    const parsed = parseIgnoreConfig(ignorePaths);
    setIgnorePathsInput(parsed.paths.join('\n'));
    setBlockedDraft(parsed.blocked);
    setChatIndexed(parsed.chatIndexed);
    setSuffixError(null);
    setCustomSuffix('');
    setPathPickError(null);
    setIgnorePickError(null);
  }, [open, watchRoot, ignorePaths]);

  const commitThreshold = useCallback(() => {
    const numericText = thresholdInput.replace(/[^\d]/g, '');
    if (!numericText) {
      setThresholdInput(sortThreshold.toString());
      return;
    }
    const parsed = Number.parseInt(numericText, 10);
    if (Number.isNaN(parsed)) {
      setThresholdInput(sortThreshold.toString());
      return;
    }
    const normalized = Math.max(1, Math.round(parsed));
    onSortThresholdChange(normalized);
    setThresholdInput(normalized.toString());
  }, [onSortThresholdChange, sortThreshold, thresholdInput]);

  const handleThresholdChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const value = event.target.value;
    if (/^\d*$/.test(value)) {
      setThresholdInput(value);
    }
  };

  const { errorKey: watchRootErrorKey } = getWatchRootValidation(watchRootInput);
  const watchRootErrorMessage = watchRootErrorKey ? t(watchRootErrorKey) : null;

  const handleWatchRootKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      setWatchRootInput(watchRoot);
    }
  };

  const parsedIgnorePaths = useMemo(
    () =>
      ignorePathsInput
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    [ignorePathsInput],
  );

  const trimmedWatchRoot = watchRootInput.trim();
  const scopeKind = getSearchScopeKind(trimmedWatchRoot, homePath);
  const homeWithinScope = scopeIncludesHome(trimmedWatchRoot, homePath);
  const libraryWithinScope = scopeIncludesLibrary(trimmedWatchRoot, homePath);

  // 展示给用户的排除路径：内部标记（#blk:、#chat:off 等）不混进路径清单。
  // 保存时由 buildIgnoreList 依据状态重新拼回标记，不会丢。
  const excludedDisplayPaths = useMemo(
    () => parsedIgnorePaths.filter((line) => !isIgnoreMarkerLine(line)),
    [parsedIgnorePaths],
  );

  const excludedPathStatuses = useMemo(
    () => classifyExcludedPaths(excludedDisplayPaths, trimmedWatchRoot, homePath),
    [excludedDisplayPaths, trimmedWatchRoot, homePath],
  );

  const scopeConflicts = useMemo(
    () => excludedPathStatuses.filter((item) => item.status === 'conflict'),
    [excludedPathStatuses],
  );

  const librarySkipped = excludedDisplayPaths.some((line) =>
    isSameScopePath(line, SKIPPED_APP_DATA_PATH, homePath),
  );

  const ignorePathsErrorMessage = useMemo(() => {
    const invalid = excludedDisplayPaths.find((line) => !isPathInputValid(line));
    return invalid ? t('ignorePaths.errors.absolute') : null;
  }, [excludedDisplayPaths, t]);

  const handleIgnorePathsKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Escape') {
      setIgnorePathsInput(initialConfig.paths.join('\n'));
    }
  };

  const handleAddSuffix = (): void => {
    const clean = customSuffix.trim();
    if (!clean) {
      return;
    }
    if (!isValidSuffix(clean)) {
      setSuffixError(t('preferences.index.suffixError'));
      return;
    }
    if (isFixedBlockedSuffix(clean)) {
      setSuffixError(t('preferences.index.fixedSuffixError'));
      return;
    }
    setBlockedDraft((prev) => addBlockedSuffix(prev, clean));
    setCustomSuffix('');
    setSuffixError(null);
  };

  const draftIgnoreList = buildIgnoreList({
    paths: parsedIgnorePaths,
    blocked: blockedDraft,
    chatIndexed,
    extraMarkers: initialConfig.extraMarkers,
  });

  const handleRemoveIgnorePath = (target: string): void => {
    let removed = false;
    const next = parsedIgnorePaths.filter((line) => {
      if (!removed && !isIgnoreMarkerLine(line) && line === target) {
        removed = true;
        return false;
      }
      return true;
    });
    setIgnorePathsInput(next.join('\n'));
  };

  const handleLibrarySkippedChange = (skipped: boolean): void => {
    const rest = parsedIgnorePaths.filter((line) => !isSameScopePath(line, SKIPPED_APP_DATA_PATH, homePath));
    setIgnorePathsInput((skipped ? [...rest, SKIPPED_APP_DATA_PATH] : rest).join('\n'));
  };

  const dirty =
    thresholdInput !== sortThreshold.toString() ||
    watchRootInput.trim() !== watchRoot ||
    draftIgnoreList.join('\n') !== ignorePaths.join('\n');

  // 用系统目录选择器，省得手抄路径
  const pickDirectories = useCallback(
    async (multiple: boolean): Promise<string[] | null> => {
      try {
        const selection = await openDialog({
          directory: true,
          multiple,
          title: multiple ? t('preferences.index.pickMulti') : t('preferences.index.pickOne'),
          defaultPath: watchRootInput.trim() || undefined,
        });
        if (!selection) {
          return [];
        }
        return Array.isArray(selection) ? selection : [selection];
      } catch (error) {
        console.error('failed to open directory picker', error);
        return null;
      }
    },
    [watchRootInput, t],
  );

  const handlePickWatchRoot = async (): Promise<void> => {
    const picked = await pickDirectories(false);
    if (picked === null) {
      setPathPickError(t('preferences.index.pickerError'));
      return;
    }
    setPathPickError(null);
    if (picked[0]) {
      setWatchRootInput(picked[0].replace(/\\/g, '/'));
    }
  };

  const handlePickIgnorePaths = async (): Promise<void> => {
    const picked = await pickDirectories(true);
    if (picked === null) {
      setIgnorePickError(t('preferences.index.pickerError'));
      return;
    }
    setIgnorePickError(null);
    if (picked.length === 0) {
      return;
    }
    const merged = [...parsedIgnorePaths];
    for (const item of picked) {
      if (!merged.some((entry) => isSameScopePath(entry, item, homePath))) {
        merged.push(item);
      }
    }
    setIgnorePathsInput(merged.join('\n'));
  };

  // 三种搜索位置的联动：主目录/整台 Mac 会同步 ~/Library 这一条排除项
  // （与「跳过 ~/Library」开关、下方路径清单是同一份 ignorePathsInput）。
  const handleSelectHomeScope = (): void => {
    setWatchRootInput('~');
    if (!parsedIgnorePaths.some((line) => isSameScopePath(line, SKIPPED_APP_DATA_PATH, homePath))) {
      setIgnorePathsInput([...parsedIgnorePaths, SKIPPED_APP_DATA_PATH].join('\n'));
    }
  };

  const handleSelectDiskScope = (): void => {
    // Windows 没有统一的 `/` 根目录；整盘索引从系统盘根开始（如 C:/）。
    // 其他盘（D:/ 等）通过自定义目录填写或选择。
    const driveMatch = homePath?.match(/^[A-Za-z]:/) || watchRootInput.trim().match(/^[A-Za-z]:/);
    setWatchRootInput(isWindowsPlatform() ? `${driveMatch?.[0] ?? 'C:'}/` : '/');
    setIgnorePathsInput(
      parsedIgnorePaths.filter((line) => !isSameScopePath(line, SKIPPED_APP_DATA_PATH, homePath)).join('\n'),
    );
  };

  const handleSave = (): void => {
    if (watchRootErrorMessage || ignorePathsErrorMessage || scopeConflicts.length > 0) {
      return;
    }
    commitThreshold();
    const trimmedWatchRoot = watchRootInput.trim();
    onWatchConfigChange({ watchRoot: trimmedWatchRoot, ignorePaths: draftIgnoreList });
    setWatchRootInput(trimmedWatchRoot);
    setIgnorePathsInput(parsedIgnorePaths.join('\n'));
    notify(t('toast.saved'));
  };

  const handleReset = (): void => {
    setThresholdInput(defaultSortThreshold.toString());
    setWatchRootInput(defaultWatchRoot);
    const defaults = parseIgnoreConfig(defaultIgnorePaths);
    setIgnorePathsInput(defaults.paths.join('\n'));
    setBlockedDraft(defaults.blocked);
    setChatIndexed(true);
    onReset();
    notify(t('toast.resetDone'));
  };

  // 检查更新：只访问官网版本清单（Tauri updater latest.json），不再发送任何计数/上报请求。
  const checkForUpdates = useCallback(async () => {
    setUpdateState('checking');
    setUpdateErrorKey('');
    try {
      const result = await invoke<{
        version: string;
        current?: string;
        notes?: string | null;
        date?: string | null;
      } | null>('check_update');
      if (result && result.version) {
        setLatestVersion(result.version);
        setLatestNotes(result.notes ?? '');
        setLatestDate(result.date ?? '');
        setUpdateState('available');
      } else {
        setLatestVersion('');
        setLatestNotes('');
        setLatestDate('');
        setUpdateState('uptodate');
      }
    } catch (err) {
      const raw = String(err ?? '');
      let key = 'preferences.about.errors.generic';
      if (/429|rate.?limit|too many/i.test(raw)) {
        key = 'preferences.about.errors.rateLimited';
      } else if (/json|parse|deserial|invalid/i.test(raw)) {
        key = 'preferences.about.errors.parse';
      } else if (/timed?\s*out|timeout|dns|connect|network|request|unreachable|resolve|offline/i.test(raw)) {
        key = 'preferences.about.errors.network';
      }
      setUpdateErrorKey(key);
      setUpdateState('error');
    }
  }, []);

  // 设置页内容区的滚轮兜底：Windows（WebView2）上滚轮事件不应只落在滚动条上才生效。
  // 外层 .preferences-page__content 是唯一滚动容器；若指针在内部真正还能滚的列表/文本框上，
  // 先让内层原生滚动；否则把纵向滚轮增量转成内容区的 scrollTop。
  useEffect(() => {
    if (!open) return;
    const el = contentRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      let node = event.target as HTMLElement | null;
      while (node && node !== el) {
        const style = window.getComputedStyle(node);
        const oy = style.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
          const canScrollDown = node.scrollTop + node.clientHeight < node.scrollHeight - 1;
          const canScrollUp = node.scrollTop > 0;
          if ((event.deltaY > 0 && canScrollDown) || (event.deltaY < 0 && canScrollUp)) return;
        }
        node = node.parentElement;
      }
      if (el.scrollHeight <= el.clientHeight + 1) return;
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= el.clientHeight;
      if (!delta) return;
      event.preventDefault();
      el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + delta));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div className="preferences-page" role="region" aria-label={t('preferences.pageTitle')}>
      <header className="preferences-page__bar">
        <div className="preferences-page__bar-lead">
          <button type="button" className="preferences-back" onClick={onClose}>
            <svg
              className="preferences-back__icon"
              viewBox="0 0 16 16"
              width="14"
              height="14"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M9.75 3.25 5 8l4.75 4.75"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{t('preferences.back')}</span>
          </button>
          <div className="preferences-page__heading">
            <h1 className="preferences-page__title">{t('preferences.pageTitle')}</h1>
            <p className="preferences-page__subtitle">{t('preferences.pageDescription')}</p>
          </div>
        </div>
        <div className="preferences-page__bar-actions">
          {dirty ? <span className="preferences-page__dirty">{t('preferences.unsaved')}</span> : null}
          <button className="preferences-reset" type="button" onClick={handleReset}>
            {t('preferences.reset')}
          </button>
          <button
            className="preferences-save"
            type="button"
            onClick={handleSave}
            disabled={Boolean(
              watchRootErrorMessage || ignorePathsErrorMessage || scopeConflicts.length > 0,
            )}
          >
            {t('preferences.save')}
          </button>
        </div>
      </header>

      <div className="preferences-page__body">
        <nav className="preferences-nav" aria-label={t('preferences.navLabel')}>
          {SECTIONS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`preferences-nav__item${section === item.key ? ' is-on' : ''}`}
              aria-current={section === item.key ? 'page' : undefined}
              onClick={() => setSection(item.key)}
            >
              {t(item.labelKey)}
            </button>
          ))}
        </nav>

        <div className="preferences-page__content" ref={contentRef}>
          {section === 'general' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.general')}>
              <div className="preferences-row">
                <p className="preferences-label">{t('preferences.appearance')}</p>
                <div className="preferences-control">
                  <ThemeSwitcher resetToken={themeResetToken} />
                </div>
              </div>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.language')}</p>
                  <p className="preferences-hint">{t('preferences.languageHint')}</p>
                </div>
                <div className="preferences-control">
                  <LanguageSwitcher className="preferences-language" />
                </div>
              </div>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.usage.label')}</p>
                  <p className="preferences-hint">{t('preferences.usage.hint')}</p>
                  <p className="preferences-hint">{t('preferences.usage.privacy')}</p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name={t('preferences.usage.label')}
                    value={usageEnabled}
                    onChange={handleUsageEnabledChange}
                  />
                </div>
              </div>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.trayIcon.label')}</p>
                  <p className="preferences-hint">{t('preferences.general.trayHint')}</p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name={t('preferences.trayIcon.label')}
                    value={trayIconEnabled}
                    onChange={onTrayIconEnabledChange}
                  />
                </div>
              </div>
              {/* 排序上限不属于索引范围，放在「常规」里 */}
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.sortingLimit.label')}</p>
                </div>
                <div className="preferences-control">
                  <input
                    className="preferences-field preferences-number-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={thresholdInput}
                    onChange={handleThresholdChange}
                    aria-label={t('preferences.sortingLimit.label')}
                  />
                </div>
              </div>
            </section>
          ) : null}

          {section === 'index' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.index')}>
              <div className="index-scope">
                <div className="index-group-head">
                  <p className="preferences-label">{t('preferences.index.scope')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.scopeHint')}
                    <span className="preferences-hint__count">
                      {t('preferences.index.indexed', { n: scannedFiles.toLocaleString() })}
                    </span>
                  </p>
                </div>

                <div
                  className="index-scope__options"
                  role="radiogroup"
                  aria-label={t('preferences.index.scope')}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scopeKind === 'home'}
                    className={`index-scope__card${scopeKind === 'home' ? ' is-on' : ''}`}
                    onClick={handleSelectHomeScope}
                  >
                    <span className="index-scope__title">
                      {t('preferences.index.scopeHomeTitle')}
                      <span className="index-badge">{t('preferences.index.scopeHomeBadge')}</span>
                    </span>
                    <span className="index-scope__desc">
                      {isWindowsPlatform() ? t('preferences.index.scopeHomeDescWin', { defaultValue: t('preferences.index.scopeHomeDesc') }) : t('preferences.index.scopeHomeDesc')}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scopeKind === 'custom'}
                    className={`index-scope__card${scopeKind === 'custom' ? ' is-on' : ''}`}
                    onClick={() => void handlePickWatchRoot()}
                  >
                    <span className="index-scope__title">
                      {t('preferences.index.scopeCustomTitle')}
                    </span>
                    <span className="index-scope__desc">
                      {t('preferences.index.scopeCustomDesc')}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scopeKind === 'disk'}
                    className={`index-scope__card${scopeKind === 'disk' ? ' is-on' : ''}`}
                    onClick={handleSelectDiskScope}
                  >
                    <span className="index-scope__title">
                      {isWindowsPlatform() ? t('preferences.index.scopeDiskTitleWin', { defaultValue: '整台电脑' }) : t('preferences.index.scopeDiskTitle')}
                      <span className="index-badge">{t('preferences.index.scopeDiskBadge')}</span>
                    </span>
                    <span className="index-scope__desc">
                      {isWindowsPlatform() ? t('preferences.index.scopeDiskDescWin', { defaultValue: t('preferences.index.scopeDiskDesc') }) : t('preferences.index.scopeDiskDesc')}
                    </span>
                  </button>
                </div>

                <div className="index-scope__path">
                  <p className="preferences-label index-scope__path-label">
                    {t('preferences.index.currentPath')}
                  </p>
                  <div className="preferences-field-row">
                    <input
                      className="preferences-field preferences-field--path"
                      type="text"
                      value={watchRootInput}
                      onChange={(event) => setWatchRootInput(event.target.value)}
                      aria-label={t('preferences.index.currentPath')}
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="preferences-pick"
                      onClick={() => void handlePickWatchRoot()}
                    >
                      {t('preferences.index.chooseFolder')}
                    </button>
                  </div>
                  {watchRootErrorMessage ? (
                    <p className="preferences-hint preferences-hint--error">
                      {t(watchRootErrorMessage)}
                    </p>
                  ) : null}
                  {pathPickError ? (
                    <p className="preferences-hint preferences-hint--error">{pathPickError}</p>
                  ) : null}
                  {scopeConflicts.length > 0 ? (
                    <div className="index-conflict" role="alert">
                      <p className="index-conflict__title">
                        {t('preferences.index.conflictTitle')}
                      </p>
                      {scopeConflicts.map((item) => (
                        <p key={item.path} className="index-conflict__line">
                          {t('preferences.index.conflictBody', { path: item.path })}
                        </p>
                      ))}
                      <p className="index-conflict__hint">
                        {t('preferences.index.conflictHint')}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="index-folders">
                  <p className="preferences-label index-folders__title">
                    {t('preferences.index.foldersTitle')}
                  </p>

                  <div className="preferences-row">
                    <div className="preferences-row__details">
                      <p className="preferences-label">
                        {isWindowsPlatform() ? t('preferences.index.appDataSkipTitle', { defaultValue: '跳过 AppData 应用数据' }) : t('preferences.index.librarySkipTitle')}
                        <span className="index-badge">
                          {t('preferences.index.librarySkipBadge')}
                        </span>
                      </p>
                      <p className="preferences-hint">
                        {isWindowsPlatform() ? t('preferences.index.appDataSkipHint', { defaultValue: '应用数据、缓存与配置不进索引，日常找文件更快；与下方排除清单中的 ~/AppData 是同一项。' }) : t('preferences.index.librarySkipHint')}
                      </p>
                      {!libraryWithinScope ? (
                        <p className="preferences-hint index-hint--inactive">
                          {t('preferences.index.librarySkipUnavailable')}
                        </p>
                      ) : null}
                    </div>
                    <div className="preferences-control">
                      <OnOffChoice
                        name={isWindowsPlatform() ? t('preferences.index.appDataSkipTitle', { defaultValue: '跳过 AppData 应用数据' }) : t('preferences.index.librarySkipName')}
                        value={librarySkipped}
                        onChange={handleLibrarySkippedChange}
                        disabled={!libraryWithinScope}
                      />
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row__details">
                      <p className="preferences-label">{t('preferences.index.chatFiles')}</p>
                      <p className="preferences-hint">
                        {t('preferences.index.chatHint1')}
                        {t('preferences.index.chatHint2')}
                      </p>
                      {!homeWithinScope ? (
                        <p className="preferences-hint index-hint--inactive">
                          {t('preferences.index.chatDisabledHint')}
                        </p>
                      ) : null}
                    </div>
                    <div className="preferences-control">
                      <OnOffChoice
                        name={t('preferences.index.chatFiles')}
                        value={chatIndexed}
                        onChange={setChatIndexed}
                        disabled={!homeWithinScope}
                      />
                    </div>
                  </div>

                  <div className="preferences-row preferences-row--stack">
                    <div className="preferences-row__details">
                      <p className="preferences-label">
                        {t('preferences.index.excluded')}
                        {excludedPathStatuses.length > 0 ? (
                          <span className="index-badge">{excludedPathStatuses.length}</span>
                        ) : null}
                      </p>
                      <p className="preferences-hint">{t('preferences.index.excludedHint')}</p>
                    </div>
                    <div className="preferences-control">
                      {excludedPathStatuses.length > 0 ? (
                        <ul
                          className="index-path-list"
                          aria-label={t('preferences.index.excluded')}
                        >
                          {excludedPathStatuses.map((item, index) => (
                            <li
                              key={`${item.path}-${index}`}
                              className={`index-path-item${
                                item.status === 'outside' ? ' is-outside' : ''
                              }${item.status === 'conflict' ? ' is-conflict' : ''}`}
                            >
                              <span
                                className="index-path-item__path"
                                title={
                                  item.status === 'outside'
                                    ? t('preferences.index.outsideScopeHint')
                                    : item.path
                                }
                              >
                                {item.path}
                              </span>
                              {item.status === 'outside' ? (
                                <span className="index-path-item__tag">
                                  {t('preferences.index.outsideScope')}
                                </span>
                              ) : null}
                              {item.status === 'conflict' ? (
                                <span className="index-path-item__tag index-path-item__tag--error">
                                  {t('preferences.index.conflictTag')}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                className="index-path-item__remove"
                                aria-label={t('preferences.index.removePath', {
                                  path: item.path,
                                })}
                                onClick={() => handleRemoveIgnorePath(item.path)}
                              >
                                ×
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="preferences-hint index-path-empty">
                          {t('preferences.index.excludedEmpty')}
                        </p>
                      )}

                      <div className="blocked-tools index-path-tools">
                        <button
                          type="button"
                          className="preferences-pick"
                          onClick={() => void handlePickIgnorePaths()}
                        >
                          {t('preferences.index.addFolder')}
                        </button>
                        {ignorePickError ? (
                          <span className="preferences-hint preferences-hint--error">
                            {ignorePickError}
                          </span>
                        ) : null}
                      </div>
                      {ignorePathsErrorMessage ? (
                        <p className="preferences-hint preferences-hint--error">
                          {t(ignorePathsErrorMessage)}
                        </p>
                      ) : null}

                      <details className="blocked-details index-manual-edit">
                        <summary>{t('preferences.index.manualEdit')}</summary>
                        <p className="preferences-hint">
                          {t('preferences.index.manualEditHint')}
                        </p>
                        <textarea
                          className="preferences-field preferences-textarea"
                          value={ignorePathsInput}
                          onChange={(event) => setIgnorePathsInput(event.target.value)}
                          onKeyDown={handleIgnorePathsKeyDown}
                          aria-label={t('ignorePaths.label')}
                          spellCheck={false}
                        />
                      </details>
                    </div>
                  </div>
                </div>
              </div>

              <div className="index-blocked">
                <div className="preferences-row preferences-row--stack">
                  <div className="preferences-row__details">
                    <p className="preferences-label">{t('preferences.index.blocked')}</p>
                    <p className="preferences-hint">{t('preferences.index.blockedHint')}</p>
                  </div>

                  <details className="blocked-details index-fixed">
                    <summary>{t('preferences.index.fixedTitle')}</summary>
                    <p className="preferences-hint">{t('preferences.index.fixedHint')}</p>
                    <div className="blocked-groups index-fixed__groups">
                      {BLOCKED_GROUPS.map((group) => (
                        <div className="blocked-group" key={group.id}>
                          <div className="blocked-group__head">
                            <span className="blocked-group__label">{t(group.labelKey)}</span>
                            <span className="blocked-group__hint">{t(group.hintKey)}</span>
                          </div>
                          <div className="blocked-group__chips">
                            {group.suffixes.map((suffix) => (
                              <span
                                key={suffix}
                                className="blocked-chip is-locked"
                                title={t('preferences.index.fixedRule')}
                              >
                                .{suffix}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}

                      <div className="blocked-group">
                        <div className="blocked-group__head">
                          <span className="blocked-group__label">
                            {t('preferences.index.groupChat')}
                          </span>
                          <span className="blocked-group__hint">
                            {t('preferences.index.groupChatHint')}
                          </span>
                        </div>
                        <div className="blocked-group__chips">
                          {CHAT_SCOPED_SUFFIXES.map((suffix) => (
                            <span
                              key={suffix}
                              className="blocked-chip is-locked"
                              title={t('preferences.index.fixedRule')}
                            >
                              .{suffix}
                            </span>
                          ))}
                        </div>
                      </div>

                      {SKIP_DIR_GROUPS.map((group) => (
                        <div className="blocked-group" key={group.id}>
                          <div className="blocked-group__head">
                            <span className="blocked-group__label">
                              {t('preferences.index.groupDir', { name: t(group.labelKey) })}
                            </span>
                            <span className="blocked-group__hint">{t(group.hintKey)}</span>
                          </div>
                          <div className="blocked-group__chips">
                            {group.dirs.map((dir) => (
                              <span
                                key={dir}
                                className="blocked-chip is-locked"
                                title={t('preferences.index.dirRule')}
                              >
                                {dir}/
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}

                      <div className="blocked-group">
                        <div className="blocked-group__head">
                          <span className="blocked-group__label">
                            {t('preferences.index.groupByName')}
                          </span>
                          <span className="blocked-group__hint">
                            {t('preferences.index.groupByNameHint')}
                          </span>
                        </div>
                        <ul className="blocked-rules">
                          {MACHINE_NAME_RULES.map((rule) => (
                            <li key={rule.id}>
                              <b>{t(rule.labelKey)}</b>
                              {t('preferences.colon')}
                              {t(rule.detailKey)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <p className="blocked-note">{t(CHAT_SCOPED_NOTE_KEY)}</p>
                  </details>

                  <div className="index-extra">
                    <p className="preferences-label">{t('preferences.index.extraTitle')}</p>
                    <p className="preferences-hint">{t('preferences.index.extraHint')}</p>
                    {blockedDraft.length > 0 ? (
                      <div className="blocked-group__chips index-extra__chips">
                        {blockedDraft.map((suffix) => (
                          <button
                            key={suffix}
                            type="button"
                            className="blocked-chip is-on index-extra__chip"
                            aria-label={t('preferences.index.removeExtra', { suffix })}
                            title={t('preferences.index.unblockClick')}
                            onClick={() =>
                              setBlockedDraft((prev) => removeBlockedSuffix(prev, suffix))
                            }
                          >
                            .{suffix}
                            <span className="index-extra__remove" aria-hidden="true">
                              ×
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="preferences-hint index-extra__empty">
                        {t('preferences.index.extraEmpty')}
                      </p>
                    )}
                    <div className="blocked-tools">
                      <input
                        className="preferences-field blocked-tools__input"
                        type="text"
                        value={customSuffix}
                        placeholder={t('preferences.index.suffixPlaceholder')}
                        aria-label={t('preferences.index.suffixLabel')}
                        spellCheck={false}
                        onChange={(event) => {
                          setCustomSuffix(event.target.value);
                          setSuffixError(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            handleAddSuffix();
                          }
                        }}
                      />
                      <button type="button" className="preferences-link" onClick={handleAddSuffix}>
                        {t('preferences.index.add')}
                      </button>
                      <span className="blocked-tools__count">
                        {t('preferences.index.extraCount', { n: blockedDraft.length })}
                      </span>
                    </div>
                    {suffixError ? (
                      <p className="preferences-hint preferences-hint--error">{suffixError}</p>
                    ) : null}
                  </div>

                  <p className="blocked-note">{t('preferences.index.blockedNote')}</p>
                </div>
              </div>
            </section>
          ) : null}

          {section === 'keys' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.keys')}>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.keys.global')}</p>
                  <p className="preferences-hint">
                    {t('preferences.keys.globalHint')}
                  </p>
                </div>
                <div className="preferences-control">
                  {recordingShortcut ? (
                    <span className="preferences-hint preferences-hint--inline">
                      {t('preferences.keys.recording')}
                    </span>
                  ) : (
                    <>
                      <kbd className="preferences-shortcut__kbd">{formatAccelerator(shortcutAccel)}</kbd>
                      {getActiveShortcut() ? null : (
                        <span className="preferences-hint preferences-hint--inline">
                          {t('preferences.keys.conflict')}
                        </span>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className="preferences-link"
                    onClick={() => {
                      setShortcutError(null);
                      setRecordingShortcut((prev) => !prev);
                    }}
                  >
                    {recordingShortcut ? t('preferences.keys.cancel') : t('preferences.keys.change')}
                  </button>
                </div>
              </div>

              {shortcutError ? (
                <p className="preferences-hint preferences-hint--error">{shortcutError}</p>
              ) : null}

              <div className="preferences-shortcuts">
                {SHORTCUTS.map(([keys, labelKey]) => (
                  <div className="preferences-shortcut" key={keys}>
                    <kbd>{keys}</kbd>
                    <span>{t(labelKey)}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {section === 'changelog' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.changelog')}>
              <div className="changelog">
                {CHANGELOG.map((entry, index) => {
                  const localized = changelogList[index];
                  if (!localized) {
                    return null;
                  }
                  return (
                    // 同一版本可能有多条（不同批次），key 里带上序号，避免条目被 React 丢掉
                    <article className="changelog__entry" key={`${entry.version}-${entry.date}-${index}`}>
                      <header className="changelog__head">
                        <span className="changelog__version">{entry.version}</span>
                        <span className="changelog__date">
                          {entry.date} {entry.time}
                        </span>
                        <span className="changelog__status">{localized.status}</span>
                      </header>
                      {localized.groups.map((group, groupIndex) => (
                        // 同一版本里「新增/优化」可能各写两段，key 带上序号
                        <div className="changelog__group" key={`${group.title}-${groupIndex}`}>
                          <p className="changelog__group-title">{group.title}</p>
                          <ul className="changelog__list">
                            {group.items.map((item, itemIndex) => (
                              <li key={`${item}-${itemIndex}`}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {section === 'about' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.about')}>
              <div className="preferences-about">
                <div className="about-hero">
                  <p className="about-hero__name">{t('app.name')}</p>
                  <p className="about-hero__version">
                    {t('preferences.about.versionLine', { version: APP_VERSION, date: APP_RELEASE_DATE })}
                  </p>
                  <p className="about-hero__tagline">{t('preferences.about.tagline')}</p>
                </div>

                <div className="about-rows">
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.features')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.featuresText')}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.version')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.versionText', { version: APP_VERSION })}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.released')}</span>
                    <span className="about-row__value">{APP_RELEASE_DATE}</span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.author')}</span>
                    <span className="about-row__value">{t('preferences.about.authorName', { author: APP_AUTHOR })}</span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.officialSite')}</span>
                    <span className="about-row__value">
                      <a
                        className="about-update__link about-site-link"
                        href={OFFICIAL_SITE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          void openUrl(OFFICIAL_SITE_URL);
                        }}
                      >
                        {t('preferences.about.officialSiteLink')}
                      </a>
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.upstream')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.upstreamText', { upstream: APP_UPSTREAM, license: APP_UPSTREAM_LICENSE })}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.license')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.licenseText', { license: APP_LICENSE })}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.requirements')}</span>
                    <span className="about-row__value">
                      {t(isWindowsPlatform() ? 'preferences.about.requirementsTextWin' : 'preferences.about.requirementsText')}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.dataLocation')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.dataHint', { dir: APP_DATA_DIR })}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.update')}</span>
                    <span className="about-row__value">
                      <button
                        type="button"
                        className="about-update__btn"
                        onClick={checkForUpdates}
                        disabled={updateState === 'checking'}
                      >
                        {updateState === 'checking' ? t('preferences.about.checking') : t('preferences.about.checkUpdate')}
                      </button>
                      <span className="about-update__hint">{t('preferences.about.updateHint')}</span>
                      {updateState === 'available' ? (
                        <span className="about-update__hint">
                          {t('preferences.about.newVersion', { version: latestVersion })}
                          <a
                            className="about-update__link"
                            onClick={(e) => {
                              e.preventDefault();
                              void openUrl('https://www.jianqingteng.com/qingtengfang/app/cihai/download?c=cihai');
                            }}
                            href="https://www.jianqingteng.com/qingtengfang/app/cihai/download?c=cihai"
                          >
                            {t('preferences.about.goDownload')}
                          </a>
                          {latestDate ? (
                            <span className="about-update__date">
                              {t('preferences.about.updateDate', { date: latestDate })}
                            </span>
                          ) : null}
                          {latestNotes ? (
                            <span className="about-update__notes">
                              <span className="about-update__notes-label">
                                {t('preferences.about.updateNotes')}
                              </span>
                              <span className="about-update__notes-body">{latestNotes}</span>
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                      {updateState === 'uptodate' ? (
                        <span className="about-update__hint about-update__hint--ok">
                          {t('preferences.about.uptodateWithVersion', { version: APP_VERSION })}
                        </span>
                      ) : null}
                      {updateState === 'error' ? (
                        <span className="about-update__hint about-update__hint--error">
                          {t('preferences.about.checkFailed', { message: t(updateErrorKey) })}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">{t('preferences.about.feedback')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.feedbackText', { version: APP_VERSION })}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

        </div>
      </div>
    </div>
  );
}

export default PreferencesOverlay;
