import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import i18n from '../../i18n/config';
import {
  __resetUsageStateForTests,
  getUsageEnabled,
  initializeUsageTracking,
  reportUsageAction,
  setUsageEnabled,
  syncUsageLocale,
  type UsageAction,
} from '../usage';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
}

function calledCommands(): string[] {
  return mockedInvoke.mock.calls.map((call) => String(call[0]));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedInvoke.mockResolvedValue(undefined as never);
  __resetUsageStateForTests();
  setVisibility('visible');
});

afterEach(() => {
  __resetUsageStateForTests();
});

describe('usage bridge — renderer 只是薄桥接', () => {
  it('启动只同步语言/时区和页面可见性，不记 open/exit，也不碰 localStorage 或 fetch', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    initializeUsageTracking();

    expect(calledCommands()).toEqual(
      expect.arrayContaining(['usage_configure', 'usage_report_visibility', 'usage_get_enabled']),
    );
    expect(calledCommands()).not.toContain('open');
    expect(calledCommands()).not.toContain('exit');
    expect(calledCommands().every((cmd) => cmd.startsWith('usage_'))).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    const visibilityCall = mockedInvoke.mock.calls.find(
      (call) => call[0] === 'usage_report_visibility',
    );
    expect(visibilityCall?.[1]).toEqual({ hidden: false });
    vi.unstubAllGlobals();
    setItemSpy.mockRestore();
  });

  it('多次调用 initializeUsageTracking 只注册一次监听（StrictMode 幂等）', async () => {
    initializeUsageTracking();
    initializeUsageTracking();
    await Promise.resolve();

    const configureCalls = calledCommands().filter((cmd) => cmd === 'usage_configure');
    expect(configureCalls).toHaveLength(1);
  });

  it('上报白名单动作时原样透传短 props，不带路径/文件名/搜索词', () => {
    reportUsageAction('search', { has_query: true });
    expect(mockedInvoke).toHaveBeenLastCalledWith('usage_report_action', {
      action: 'search',
      props: { has_query: true },
    });

    reportUsageAction('reveal', { source: 'context_menu' });
    expect(mockedInvoke).toHaveBeenLastCalledWith('usage_report_action', {
      action: 'reveal',
      props: { source: 'context_menu' },
    });

    reportUsageAction('folder_open');
    expect(mockedInvoke).toHaveBeenLastCalledWith('usage_report_action', { action: 'folder_open' });
  });

  it('非白名单动作（含旧 v1 事件名）直接丢弃，不触发 IPC', () => {
    for (const action of ['open', 'exit', 'search_with_query', 'copy_file', '']) {
      reportUsageAction(action as unknown as UsageAction, { path: '/Users/me/secret.txt' });
    }
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('关闭开关：调用 usage_set_enabled(false)，之后不再发动作与可见性 IPC', async () => {
    mockedInvoke.mockImplementation((async (command: string, args?: Record<string, unknown>) => {
      if (command === 'usage_set_enabled') {
        return args?.enabled;
      }
      return undefined;
    }) as typeof invoke);

    await expect(setUsageEnabled(false)).resolves.toBe(false);
    expect(mockedInvoke).toHaveBeenCalledWith('usage_set_enabled', { enabled: false });

    mockedInvoke.mockClear();
    reportUsageAction('search', { has_query: true });
    reportUsageAction('reveal', { source: 'hotkey' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    expect(mockedInvoke).not.toHaveBeenCalled();

    await expect(setUsageEnabled(true)).resolves.toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('usage_set_enabled', { enabled: true });
    mockedInvoke.mockClear();
    reportUsageAction('search', { has_query: true });
    expect(mockedInvoke).toHaveBeenCalledWith('usage_report_action', {
      action: 'search',
      props: { has_query: true },
    });
  });

  it('getUsageEnabled 采用 Rust 返回的权威值；失败时回退为开启', async () => {
    mockedInvoke.mockResolvedValueOnce(false as never);
    await expect(getUsageEnabled()).resolves.toBe(false);
    mockedInvoke.mockClear();
    reportUsageAction('search', { has_query: true });
    expect(mockedInvoke).not.toHaveBeenCalled();

    mockedInvoke.mockRejectedValueOnce(new Error('ipc unavailable'));
    await expect(getUsageEnabled()).resolves.toBe(false);

    __resetUsageStateForTests();
    mockedInvoke.mockRejectedValueOnce(new Error('ipc unavailable'));
    await expect(getUsageEnabled()).resolves.toBe(true);
  });

  it('隐藏 / 页面卸载只通知 Rust 结束活跃区间，绝不发 exit；恢复可见时重新开始活跃', async () => {
    initializeUsageTracking();
    await Promise.resolve();
    mockedInvoke.mockClear();

    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));

    const visibilityCalls = mockedInvoke.mock.calls
      .filter((call) => call[0] === 'usage_report_visibility')
      .map((call) => call[1]);
    expect(visibilityCalls).toEqual([
      { hidden: true },
      { hidden: true },
      { hidden: false },
      { hidden: false },
    ]);
    expect(calledCommands().every((cmd) => cmd === 'usage_report_visibility')).toBe(true);
    expect(calledCommands()).not.toContain('exit');
    expect(calledCommands()).not.toContain('open');
  });

  it('syncUsageLocale 传递当前界面语言与本地时区偏移（分钟，东八区为正）', () => {
    const offsetSpy = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-480);
    syncUsageLocale();
    expect(mockedInvoke).toHaveBeenCalledWith('usage_configure', {
      locale: i18n.language || 'unknown',
      tzOffset: 480,
    });
    offsetSpy.mockRestore();
  });

  it('Tauri IPC 不可用（同步抛错 / 拒绝）时不崩溃', async () => {
    mockedInvoke.mockImplementation((() => {
      throw new Error('__TAURI_INTERNALS__ is undefined');
    }) as typeof invoke);
    expect(() => reportUsageAction('search', { has_query: true })).not.toThrow();
    await expect(setUsageEnabled(false)).resolves.toBe(false);
    // 切换失败后本地缓存与入参一致；重新初始化（新进程）读取失败时回退为开启。
    __resetUsageStateForTests();
    mockedInvoke.mockImplementation((() => {
      throw new Error('__TAURI_INTERNALS__ is undefined');
    }) as typeof invoke);
    await expect(getUsageEnabled()).resolves.toBe(true);
  });
});
