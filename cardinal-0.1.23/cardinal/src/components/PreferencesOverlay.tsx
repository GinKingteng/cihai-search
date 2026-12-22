import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getWatchRootValidation, isPathInputValid } from '../utils/watchRoot';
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
  isValidSuffix,
  parseIgnoreConfig,
  removeBlockedSuffix,
  restoreDefaultBlocked,
  sameSuffix,
} from '../utils/blockedList';
import {
  APP_AUTHOR,
  APP_DATA_DIR,
  APP_LICENSE,
  APP_RELEASE_DATE,
  APP_UPSTREAM,
  APP_VERSION,
} from '../constants/appInfo';


// 二选一控件：比开关更容易看清当前状态
const OnOffChoice = ({
  name,
  value,
  onChange,
}: {
  name: string;
  value: boolean;
  onChange: (next: boolean) => void;
}): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <div className="preferences-segmented" role="radiogroup" aria-label={name}>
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
          className={`preferences-segmented__btn${value === option.on ? ' is-on' : ''}`}
          onClick={() => onChange(option.on)}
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

const SHORTCUTS: Array<[string, string]> = [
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
  const [pickError, setPickError] = useState<string | null>(null);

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

  const ignorePathsErrorMessage = useMemo(() => {
    const invalid = parsedIgnorePaths.find((line) => !isPathInputValid(line));
    return invalid ? t('ignorePaths.errors.absolute') : null;
  }, [parsedIgnorePaths, t]);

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
    setBlockedDraft((prev) => addBlockedSuffix(prev, clean));
    setCustomSuffix('');
    setSuffixError(null);
  };

  const toggleSuffix = (suffix: string, active: boolean): void => {
    setBlockedDraft((prev) =>
      active ? removeBlockedSuffix(prev, suffix) : addBlockedSuffix(prev, suffix),
    );
  };

  const draftIgnoreList = buildIgnoreList({
    paths: parsedIgnorePaths,
    blocked: blockedDraft,
    chatIndexed,
  });

  // 不属于任何预设分组的后缀（用户自己补的），要单独列出来，否则看不见也删不掉
  const customBlocked = useMemo(() => {
    const preset = new Set(BLOCKED_GROUPS.flatMap((group) => group.suffixes));
    return blockedDraft.filter((suffix) => !preset.has(suffix)).sort();
  }, [blockedDraft]);

  const dirty =
    thresholdInput !== sortThreshold.toString() ||
    watchRootInput.trim() !== watchRoot ||
    draftIgnoreList.join('\n') !== ignorePaths.join('\n');

  // 用系统目录选择器，省得手抄路径
  const pickDirectories = useCallback(
    async (multiple: boolean): Promise<string[]> => {
      setPickError(null);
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
        setPickError(t('preferences.index.pickerError'));
        return [];
      }
    },
    [watchRootInput],
  );

  const handlePickWatchRoot = async (): Promise<void> => {
    const [picked] = await pickDirectories(false);
    if (picked) {
      setWatchRootInput(picked);
    }
  };

  const handlePickIgnorePaths = async (): Promise<void> => {
    const picked = await pickDirectories(true);
    if (picked.length === 0) {
      return;
    }
    const merged = [...parsedIgnorePaths];
    for (const item of picked) {
      if (!merged.includes(item)) {
        merged.push(item);
      }
    }
    setIgnorePathsInput(merged.join('\n'));
  };

  const handleSave = (): void => {
    if (watchRootErrorMessage || ignorePathsErrorMessage) {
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
    setBlockedDraft(restoreDefaultBlocked());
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
            disabled={Boolean(watchRootErrorMessage || ignorePathsErrorMessage)}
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

        <div className="preferences-page__content">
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
            </section>
          ) : null}

          {section === 'index' ? (
            <section className="preferences-section" aria-label={t('preferences.sections.index')}>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.index.scope')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.scopeHint1')}
                    {t('preferences.index.scopeHint2')}
                    <span className="preferences-hint__count">
                      {t('preferences.index.indexed', { n: scannedFiles.toLocaleString() })}
                    </span>
                  </p>
                </div>
                <div className="preferences-control">
                  <div className="preferences-preset">
                    {(
                      [
                        { key: 'disk', label: i18n.t('preferences.index.presetDisk'), root: '/', ignoreLibrary: false },
                        { key: 'home', label: i18n.t('preferences.index.presetHome'), root: '~', ignoreLibrary: true },
                      ] as const
                    ).map((preset) => {
                      const active = preset.ignoreLibrary
                        ? watchRootInput === '~'
                        : watchRootInput === '/';
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          className={`preferences-preset__btn${active ? ' is-on' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            setWatchRootInput(preset.root);
                            const next = ignorePathsInput
                              .split('\n')
                              .map((item) => item.trim())
                              .filter((item) => item && item !== '~/Library');
                            setIgnorePathsInput(
                              (preset.ignoreLibrary ? [...next, '~/Library'] : next).join('\n'),
                            );
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label" title={t('watchRoot.help')}>
                    {t('watchRoot.label')}
                  </p>
                </div>
                <div className="preferences-control">
                  <input
                    className="preferences-field preferences-field--path"
                    type="text"
                    value={watchRootInput}
                    onChange={(event) => setWatchRootInput(event.target.value)}
                    aria-label={t('watchRoot.label')}
                    spellCheck={false}
                  />
                  {watchRootErrorMessage ? (
                    <p className="preferences-hint preferences-hint--error">
                      {t(watchRootErrorMessage)}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.index.chatFiles')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.chatHint1')}
                    {t('preferences.index.chatHint2')}
                  </p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name={t('preferences.index.chatFiles')}
                    value={chatIndexed}
                    onChange={setChatIndexed}
                  />
                </div>
              </div>

              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.index.library')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.libraryHint1')}
                    {t('preferences.index.libraryHint2')}
                  </p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name={t('preferences.index.libraryShort')}
                    value={!ignorePathsInput.split('\n').includes('~/Library')}
                    onChange={(next) => {
                      const rest = ignorePathsInput
                        .split('\n')
                        .map((item) => item.trim())
                        .filter((item) => item && item !== '~/Library');
                      setIgnorePathsInput((next ? rest : [...rest, '~/Library']).join('\n'));
                    }}
                  />
                </div>
              </div>

              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.index.excluded')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.excludedHint')}
                  </p>
                </div>
                <div className="preferences-control">
                  <textarea
                    className="preferences-field preferences-textarea"
                    value={ignorePathsInput}
                    onChange={(event) => setIgnorePathsInput(event.target.value)}
                    aria-label={t('ignorePaths.label')}
                    spellCheck={false}
                  />
                  {ignorePathsErrorMessage ? (
                    <p className="preferences-hint preferences-hint--error">
                      {t(ignorePathsErrorMessage)}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="preferences-row preferences-row--stack">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.index.blocked')}</p>
                  <p className="preferences-hint">
                    {t('preferences.index.blockedHint1')}
                    {t('preferences.index.blockedHint2')}
                  </p>
                </div>
                <div className="blocked-groups">
                  {BLOCKED_GROUPS.map((group) => (
                    <div className="blocked-group" key={group.id}>
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">{t(group.labelKey)}</span>
                        <span className="blocked-group__hint">{t(group.hintKey)}</span>
                      </div>
                      <div className="blocked-group__chips">
                        {group.suffixes.map((suffix) => {
                          const active = blockedDraft.some((item) => sameSuffix(item, suffix));
                          return (
                            <button
                              key={suffix}
                              type="button"
                              className={`blocked-chip${active ? ' is-on' : ''}`}
                              aria-pressed={active}
                              title={active ? t('preferences.index.clickUnblock') : t('preferences.index.clickBlock')}
                              onClick={() => toggleSuffix(suffix, active)}
                            >
                              .{suffix}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  <div className="blocked-group">
                    <div className="blocked-group__head">
                      <span className="blocked-group__label">{t('preferences.index.groupChat')}</span>
                      <span className="blocked-group__hint">{t('preferences.index.groupChatHint')}</span>
                    </div>
                    <div className="blocked-group__chips">
                      {CHAT_SCOPED_SUFFIXES.map((suffix) => (
                        <span key={suffix} className="blocked-chip is-locked" title={t('preferences.index.fixedRule')}>
                          .{suffix}
                        </span>
                      ))}
                    </div>
                  </div>

                  {customBlocked.length > 0 ? (
                    <div className="blocked-group">
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">{t('preferences.index.groupCustom')}</span>
                        <span className="blocked-group__hint">{t('preferences.index.groupCustomHint')}</span>
                      </div>
                      <div className="blocked-group__chips">
                        {customBlocked.map((suffix) => (
                          <button
                            key={suffix}
                            type="button"
                            className="blocked-chip is-on"
                            aria-pressed
                            title={t('preferences.index.unblockClick')}
                            onClick={() => toggleSuffix(suffix, true)}
                          >
                            .{suffix}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <p className="blocked-note">{t(CHAT_SCOPED_NOTE_KEY)}</p>

                <div className="blocked-groups">
                  {SKIP_DIR_GROUPS.map((group) => (
                    <div className="blocked-group" key={group.id}>
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">{t('preferences.index.groupDir', { name: t(group.labelKey) })}</span>
                        <span className="blocked-group__hint">{t(group.hintKey)}</span>
                      </div>
                      <div className="blocked-group__chips">
                        {group.dirs.map((dir) => (
                          <span key={dir} className="blocked-chip is-locked" title={t('preferences.index.dirRule')}>
                            {dir}/
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}

                  <div className="blocked-group">
                    <div className="blocked-group__head">
                      <span className="blocked-group__label">{t('preferences.index.groupByName')}</span>
                      <span className="blocked-group__hint">{t('preferences.index.groupByNameHint')}</span>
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
                    {t('preferences.index.blockedCount', { n: blockedDraft.length })}
                  </span>
                  <button
                    type="button"
                    className="preferences-link"
                    onClick={() => setBlockedDraft(restoreDefaultBlocked())}
                  >
                    {t('preferences.index.restoreList')}
                  </button>
                </div>
                {suffixError ? (
                  <p className="preferences-hint preferences-hint--error">{suffixError}</p>
                ) : null}
              </div>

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
                    <span className="about-row__label">{t('preferences.about.upstream')}</span>
                    <span className="about-row__value">
                      {t('preferences.about.upstreamText', { upstream: APP_UPSTREAM, license: APP_LICENSE })}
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
                      {t('preferences.about.requirementsText')}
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
