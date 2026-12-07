import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getWatchRootValidation, isPathInputValid } from '../utils/watchRoot';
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
  CHAT_SCOPED_NOTE,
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
  APP_NAME,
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
}): React.JSX.Element => (
  <div className="preferences-segmented" role="radiogroup" aria-label={name}>
    {[
      { label: '关闭', on: false },
      { label: '开启', on: true },
    ].map((option) => (
      <button
        key={option.label}
        type="button"
        role="radio"
        aria-checked={value === option.on}
        aria-label={`${name}：${option.label}`}
        className={`preferences-segmented__btn${value === option.on ? ' is-on' : ''}`}
        onClick={() => onChange(option.on)}
      >
        {option.label}
      </button>
    ))}
  </div>
);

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

const SECTIONS: Array<{ key: SectionKey; label: string }> = [
  { key: 'general', label: '常规' },
  { key: 'index', label: '索引' },
  { key: 'keys', label: '快捷键' },
  { key: 'changelog', label: '更新日志' },
  { key: 'about', label: '关于' },
];

const SHORTCUTS: Array<[string, string]> = [
  ['⌘F', '聚焦搜索框'],
  ['Space', '快速查看'],
  ['⌘O', '打开'],
  ['⌘R', '在 Finder 中显示'],
  ['⌘C', '复制文件'],
  ['⇧⌘C', '复制路径'],
  ['⌘,', '打开 / 关闭设置'],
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
  const [section, setSection] = useState<SectionKey>('general');
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'uptodate' | 'available' | 'error'>('idle');
  const [latestVersion, setLatestVersion] = useState('');
  const [updateError, setUpdateError] = useState('');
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
      setShortcutError(
        `「${formatAccelerator(accel)}」没能注册成功，一般是已经被系统或别的程序占用了。` +
          '换一个组合键试试；如果一定要用它，先去「系统设置 → 键盘 → 键盘快捷键」把占用它的功能关掉。',
      );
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
      setSuffixError('只填后缀字母，例如 bak 或 .db-wal');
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
          title: multiple ? '选择要跳过的目录（可多选）' : '选择监控目录',
          defaultPath: watchRootInput.trim() || undefined,
        });
        if (!selection) {
          return [];
        }
        return Array.isArray(selection) ? selection : [selection];
      } catch (error) {
        console.error('打开目录选择器失败', error);
        setPickError('打不开系统目录选择器，可以直接把路径粘贴到输入框。');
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
  };

  const handleReset = (): void => {
    setThresholdInput(defaultSortThreshold.toString());
    setWatchRootInput(defaultWatchRoot);
    const defaults = parseIgnoreConfig(defaultIgnorePaths);
    setIgnorePathsInput(defaults.paths.join('\n'));
    setBlockedDraft(restoreDefaultBlocked());
    setChatIndexed(true);
    onReset();
  };

  if (!open) {
    return null;
  }

  // 检查更新：先发一次匿名计数（只在用户主动点的时候发），再问 Tauri 有没有新版本。
  const checkForUpdates = useCallback(async () => {
    setUpdateState('checking');
    setUpdateError('');
    try {
      let vid = '';
      try {
        vid = window.localStorage.getItem('cardinal.installId') ?? '';
        if (!vid) {
          vid = Array.from(crypto.getRandomValues(new Uint8Array(8)))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
          window.localStorage.setItem('cardinal.installId', vid);
        }
      } catch {
        vid = '';
      }
      if (vid) {
        const qs = new URLSearchParams({ vid, v: APP_VERSION, os: 'macos' });
        fetch(`http://www.jianqingteng.com/qingtengfang/api/ping.php?${qs.toString()}`).catch(() => {});
      }

      const result = await invoke<{ version: string } | null>('check_update');
      if (result && result.version) {
        setLatestVersion(result.version);
        setUpdateState('available');
      } else {
        setUpdateState('uptodate');
      }
    } catch (err) {
      setUpdateError(String(err));
      setUpdateState('error');
    }
  }, []);

  return (
    <div className="preferences-page" role="region" aria-label="设置">
      <header className="preferences-page__bar">
        <h1 className="preferences-page__title">设置</h1>
        <div className="preferences-page__bar-actions">
          {dirty ? <span className="preferences-page__dirty">未保存</span> : null}
          <button className="preferences-reset" type="button" onClick={handleReset}>
            恢复默认
          </button>
          <button
            className="preferences-save"
            type="button"
            onClick={handleSave}
            disabled={Boolean(watchRootErrorMessage || ignorePathsErrorMessage)}
          >
            保存
          </button>
          <button type="button" className="preferences-close" onClick={onClose}>
            退出设置
          </button>
        </div>
      </header>

      <div className="preferences-page__body">
        <nav className="preferences-nav" aria-label="设置分组">
          {SECTIONS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`preferences-nav__item${section === item.key ? ' is-on' : ''}`}
              aria-current={section === item.key ? 'page' : undefined}
              onClick={() => setSection(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="preferences-page__content">
          {section === 'general' ? (
            <section className="preferences-section" aria-label="常规">
              <div className="preferences-row">
                <p className="preferences-label">{t('preferences.appearance')}</p>
                <div className="preferences-control">
                  <ThemeSwitcher resetToken={themeResetToken} />
                </div>
              </div>
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">{t('preferences.trayIcon.label')}</p>
                  <p className="preferences-hint">开启后在菜单栏留一个图标，关掉窗口也能唤起。</p>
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
            <section className="preferences-section" aria-label="索引">
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">搜索范围</p>
                  <p className="preferences-hint">
                    「仅我的文件」只索引你的主目录，应用内部数据整块跳过（微信 / QQ 聊天文件除外，由下面单独控制）；
                    「整块磁盘」会连系统目录一起索引，条目会多出十几万。
                    <span className="preferences-hint__count">
                      当前已索引 {scannedFiles.toLocaleString()} 个文件
                    </span>
                  </p>
                </div>
                <div className="preferences-control">
                  <div className="preferences-preset">
                    {(
                      [
                        { key: 'disk', label: '整块磁盘', root: '/', ignoreLibrary: false },
                        { key: 'home', label: '仅我的文件', root: '~', ignoreLibrary: true },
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
                  <p className="preferences-label">微信 / QQ 聊天文件</p>
                  <p className="preferences-hint">
                    开启后能搜到微信、QQ 里收到的文件、图片、视频和发出的附件（含企业微信、飞书、钉钉）。
                    聊天数据库、缓存、表情包、缩略图不进索引——它们搜到也打不开。
                  </p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name="微信 / QQ 聊天文件"
                    value={chatIndexed}
                    onChange={setChatIndexed}
                  />
                </div>
              </div>

              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">其他应用数据（~/Library）</p>
                  <p className="preferences-hint">
                    关闭时整块跳过 ~/Library（推荐）：里面十几万条缓存与配置，会让「找自己的文件」变慢；
                    微信、QQ 的聊天文件不受这个开关影响，由上一项单独控制。
                  </p>
                </div>
                <div className="preferences-control">
                  <OnOffChoice
                    name="其他应用数据"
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
                  <p className="preferences-label">不索引的目录</p>
                  <p className="preferences-hint">
                    每行一个路径，支持 ~。系统目录、缓存、包内部等已默认排除。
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
                  <p className="preferences-label">屏蔽的文件类型</p>
                  <p className="preferences-hint">
                    这些类型不进索引：用户不会主动去搜，或者搜到也打不开。点标签可以取消屏蔽（该类型恢复可搜），
                    也可以自己补一个后缀。改动保存后自动重建索引，约一分钟。
                  </p>
                </div>
                <div className="blocked-groups">
                  {BLOCKED_GROUPS.map((group) => (
                    <div className="blocked-group" key={group.id}>
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">{group.label}</span>
                        <span className="blocked-group__hint">{group.hint}</span>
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
                              title={active ? '点击取消屏蔽' : '点击恢复索引该类型'}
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
                      <span className="blocked-group__label">聊天目录内额外屏蔽</span>
                      <span className="blocked-group__hint">只在微信 / QQ 目录里生效</span>
                    </div>
                    <div className="blocked-group__chips">
                      {CHAT_SCOPED_SUFFIXES.map((suffix) => (
                        <span key={suffix} className="blocked-chip is-locked" title="固定规则">
                          .{suffix}
                        </span>
                      ))}
                    </div>
                  </div>

                  {customBlocked.length > 0 ? (
                    <div className="blocked-group">
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">自己补的</span>
                        <span className="blocked-group__hint">点一下就不屏蔽了</span>
                      </div>
                      <div className="blocked-group__chips">
                        {customBlocked.map((suffix) => (
                          <button
                            key={suffix}
                            type="button"
                            className="blocked-chip is-on"
                            aria-pressed
                            title="点击取消屏蔽"
                            onClick={() => toggleSuffix(suffix, true)}
                          >
                            .{suffix}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <p className="blocked-note">{CHAT_SCOPED_NOTE}</p>

                <div className="blocked-groups">
                  {SKIP_DIR_GROUPS.map((group) => (
                    <div className="blocked-group" key={group.id}>
                      <div className="blocked-group__head">
                        <span className="blocked-group__label">{group.label}（整个目录）</span>
                        <span className="blocked-group__hint">{group.hint}</span>
                      </div>
                      <div className="blocked-group__chips">
                        {group.dirs.map((dir) => (
                          <span key={dir} className="blocked-chip is-locked" title="目录规则，固定生效">
                            {dir}/
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}

                  <div className="blocked-group">
                    <div className="blocked-group__head">
                      <span className="blocked-group__label">按文件名屏蔽</span>
                      <span className="blocked-group__hint">名字本身就是机器生成的</span>
                    </div>
                    <ul className="blocked-rules">
                      {MACHINE_NAME_RULES.map((rule) => (
                        <li key={rule.label}>
                          <b>{rule.label}</b>：{rule.detail}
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
                    placeholder="补充后缀，例如 bak"
                    aria-label="补充要屏蔽的后缀"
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
                    添加
                  </button>
                  <span className="blocked-tools__count">已屏蔽 {blockedDraft.length} 项</span>
                  <button
                    type="button"
                    className="preferences-link"
                    onClick={() => setBlockedDraft(restoreDefaultBlocked())}
                  >
                    恢复默认清单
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
            <section className="preferences-section" aria-label="快捷键">
              <div className="preferences-row">
                <div className="preferences-row__details">
                  <p className="preferences-label">全局唤起窗口</p>
                  <p className="preferences-hint">
                    在任何应用里按这个组合键，就能把磁海拾贝叫到前面。
                  </p>
                </div>
                <div className="preferences-control">
                  {recordingShortcut ? (
                    <span className="preferences-hint preferences-hint--inline">
                      请按下新的组合键（Esc 取消）
                    </span>
                  ) : (
                    <>
                      <kbd className="preferences-shortcut__kbd">{formatAccelerator(shortcutAccel)}</kbd>
                      {getActiveShortcut() ? null : (
                        <span className="preferences-hint preferences-hint--inline">
                          目前没注册上，可能被别的程序占用了，换一个试试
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
                    {recordingShortcut ? '取消' : '修改'}
                  </button>
                </div>
              </div>

              {shortcutError ? (
                <p className="preferences-hint preferences-hint--error">{shortcutError}</p>
              ) : null}

              <div className="preferences-shortcuts">
                {SHORTCUTS.map(([keys, label]) => (
                  <div className="preferences-shortcut" key={keys}>
                    <kbd>{keys}</kbd>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {section === 'changelog' ? (
            <section className="preferences-section" aria-label="更新日志">
              <div className="changelog">
                {CHANGELOG.map((entry, index) => (
                  // 同一版本可能有多条（不同批次），key 里带上序号，避免条目被 React 丢掉
                  <article className="changelog__entry" key={`${entry.version}-${entry.date}-${index}`}>
                    <header className="changelog__head">
                      <span className="changelog__version">{entry.version}</span>
                      <span className="changelog__date">
                        {entry.date} {entry.time}
                      </span>
                      <span className="changelog__status">{entry.status}</span>
                    </header>
                    {entry.groups.map((group, groupIndex) => (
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
                ))}
              </div>
            </section>
          ) : null}

          {section === 'about' ? (
            <section className="preferences-section" aria-label="关于">
              <div className="preferences-about">
                <div className="about-hero">
                  <p className="about-hero__name">{APP_NAME}</p>
                  <p className="about-hero__version">
                    {APP_VERSION} · 非正式版 · {APP_RELEASE_DATE} 发布
                  </p>
                  <p className="about-hero__tagline">在磁盘之海里，捡出你要的那一枚。</p>
                </div>

                <div className="about-rows">
                  <div className="about-row">
                    <span className="about-row__label">功能</span>
                    <span className="about-row__value">
                      本地全盘搜索文件名、扩展名、路径；按类型与后缀精确筛选；支持排除、位置、大小、修改时间等条件；
                      常用条件可存为「我的筛选」并拖动排序。
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">版本</span>
                    <span className="about-row__value">
                      {APP_VERSION}（非正式版，功能仍可能变动）
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">发布时间</span>
                    <span className="about-row__value">{APP_RELEASE_DATE}</span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">改造作者</span>
                    <span className="about-row__value">{APP_AUTHOR}</span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">上游项目</span>
                    <span className="about-row__value">
                      {APP_UPSTREAM}（{APP_LICENSE} 许可），本应用为其改造版本
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">开源协议</span>
                    <span className="about-row__value">
                      {APP_LICENSE}：允许商用、修改与再分发；分发时需保留版权声明与许可文本。
                      许可全文随应用附带（Contents/Resources/LICENSE-*）。
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">运行要求</span>
                    <span className="about-row__value">
                      Apple Silicon（M1/M2/M3/M4）· macOS 13 及以上 · 需要授予「完全磁盘访问」
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">数据位置</span>
                    <span className="about-row__value">
                      索引与配置只存在本机：{APP_DATA_DIR}（不上传文件信息；只有你点「检查更新」时才会连一次官网）
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">更新</span>
                    <span className="about-row__value">
                      <button
                        type="button"
                        className="about-update__btn"
                        onClick={checkForUpdates}
                        disabled={updateState === 'checking'}
                      >
                        {updateState === 'checking' ? '正在检查…' : '检查更新'}
                      </button>
                      {updateState === 'uptodate' ? (
                        <span className="about-update__hint">已是最新版本</span>
                      ) : null}
                      {updateState === 'available' ? (
                        <span className="about-update__hint">
                          有新版本 {latestVersion}，
                          <a
                            className="about-update__link"
                            onClick={(e) => {
                              e.preventDefault();
                              void openUrl('http://www.jianqingteng.com/qingtengfang/app/cihai/download');
                            }}
                            href="http://www.jianqingteng.com/qingtengfang/app/cihai/download"
                          >
                            去下载
                          </a>
                        </span>
                      ) : null}
                      {updateState === 'error' ? (
                        <span className="about-update__hint about-update__hint--error">
                          检查失败：{updateError}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="about-row">
                    <span className="about-row__label">问题反馈</span>
                    <span className="about-row__value">
                      把这里的版本号一起发过来，便于定位：{APP_VERSION}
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
