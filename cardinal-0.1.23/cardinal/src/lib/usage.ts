// 匿名使用统计（青藤坊客户端使用统计 v2）renderer 侧薄桥接。
//
// 采集、持久队列、生命周期（launch / active_start / heartbeat / active_end / exit）、
// 重试与上报全部在 Rust 侧（src-tauri/src/usage.rs）完成。这里只做三件事：
// 1. 把界面语言与时区告诉 Rust（usage_configure）；
// 2. 把页面可见性状态告诉 Rust（usage_report_visibility）；
// 3. 上报约定白名单里的用户动作与极少量短枚举/布尔/数字 props（usage_report_action）。
//
// 这里不再读写 localStorage 队列，不直接 fetch 统计接口，也不在关窗 / 隐藏时发 exit：
// 隐藏只结束活跃区间；只有 Rust 侧收到进程退出事件才会发 exit。

import { invoke } from '@tauri-apps/api/core';
import i18n from '../i18n/config';

/** 允许上报的动作白名单（与 Rust 侧 ALLOWED_ACTIONS 保持一致；Rust 侧仍会二次校验）。 */
export type UsageAction =
  | 'search'
  | 'reveal'
  | 'folder_open'
  | 'quicklook'
  | 'copy_path'
  | 'rescan'
  | 'open_settings';

/** props 只允许短枚举 / 布尔 / 数量，禁止路径、文件名、搜索词等隐私内容。 */
export type UsageProps = Record<string, string | number | boolean>;

const USAGE_ACTION_ALLOWLIST: readonly UsageAction[] = [
  'search',
  'reveal',
  'folder_open',
  'quicklook',
  'copy_path',
  'rescan',
  'open_settings',
];

let initialized = false;
let listenersAttached = false;
let detachListeners: (() => void) | null = null;
// Rust 侧是开关的唯一权威；这里只缓存最近一次读到的值，用于关闭时少发无意义 IPC。
let enabledCache: boolean | null = null;

function safeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T | undefined> {
  try {
    return Promise.resolve(invoke<T>(command, args)).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined);
  }
}

/** 读取开关状态（Rust 持久化设置）。环境不支持时返回 true，与默认开启保持一致。 */
export function getUsageEnabled(): Promise<boolean> {
  return safeInvoke<boolean>('usage_get_enabled').then((value) => {
    if (typeof value === 'boolean') {
      enabledCache = value;
      return value;
    }
    return enabledCache ?? true;
  });
}

/**
 * 修改开关：关闭时 Rust 立即停止采集并清空内存 + 磁盘队列，不再发任何统计请求；
 * 重新开启会生成新的 install_id。
 */
export function setUsageEnabled(enabled: boolean): Promise<boolean> {
  return safeInvoke<boolean>('usage_set_enabled', { enabled }).then((value) => {
    const next = typeof value === 'boolean' ? value : enabled;
    enabledCache = next;
    return next;
  });
}

function currentLocale(): string {
  const language = (i18n as { language?: unknown } | undefined)?.language;
  return typeof language === 'string' && language ? language : 'unknown';
}

/** 告诉 Rust 当前的界面语言与本地时区偏移（分钟，东八区为 +480）。 */
export function syncUsageLocale(): void {
  const locale = currentLocale();
  const tzOffset =
    typeof Date !== 'undefined' && typeof Date.prototype.getTimezoneOffset === 'function'
      ? -new Date().getTimezoneOffset()
      : 0;
  void safeInvoke('usage_configure', { locale, tzOffset });
}

/**
 * 上报一次白名单动作。绝不传路径、文件名、搜索词或任何输入内容；
 * props 只能是短枚举（如 source: 'hotkey'）或约定过的布尔/数量。
 */
export function reportUsageAction(action: UsageAction, props?: UsageProps): void {
  if (enabledCache === false || !USAGE_ACTION_ALLOWLIST.includes(action)) {
    return;
  }
  const payload: Record<string, unknown> = { action };
  if (props && Object.keys(props).length > 0) {
    payload.props = props;
  }
  void safeInvoke('usage_report_action', payload);
}

function reportVisibility(hidden: boolean): void {
  if (enabledCache === false) {
    return;
  }
  void safeInvoke('usage_report_visibility', { hidden });
}

function readDocumentHidden(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.visibilityState === 'hidden';
}

/**
 * 启动桥接（main.tsx 模块级调用一次；React StrictMode 下幂等）。
 * 不在这里记 open/exit：Rust 侧在进程启动时已经入队 launch + active_start(open)，
 * 进程退出由 Tauri RunEvent 触发 Rust 的 exit。
 */
export function initializeUsageTracking(): void {
  if (typeof window === 'undefined' || initialized) {
    return;
  }
  initialized = true;

  syncUsageLocale();
  try {
    const maybeOn = (i18n as { on?: (event: string, handler: () => void) => void }).on;
    if (typeof maybeOn === 'function') {
      maybeOn.call(i18n, 'languageChanged', syncUsageLocale);
    }
  } catch {
    /* 语言变化同步失败不影响统计主流程 */
  }

  if (!listenersAttached && typeof document !== 'undefined') {
    listenersAttached = true;
    const onVisibilityChange = (): void => {
      reportVisibility(readDocumentHidden());
    };
    // 页面被隐藏/卸载只代表页面不可见：结束活跃区间，不发 exit。
    const onPageHide = (): void => {
      reportVisibility(true);
    };
    const onPageShow = (): void => {
      reportVisibility(false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    detachListeners = (): void => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
    // 初始状态同步给 Rust（例如启动时窗口就在后台）。
    reportVisibility(readDocumentHidden());
  }

  // 读一次开关状态填充缓存；关闭后 reportUsageAction / visibility 不再发 IPC。
  void getUsageEnabled();
}

/** 仅测试用：重置桥接模块状态。 */
export function __resetUsageStateForTests(): void {
  detachListeners?.();
  detachListeners = null;
  initialized = false;
  listenersAttached = false;
  enabledCache = null;
}

export const __test__ = {
  USAGE_ACTION_ALLOWLIST,
  readDocumentHidden,
};
