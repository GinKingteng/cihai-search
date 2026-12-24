import { invoke } from '@tauri-apps/api/core';
import i18n from '../i18n/config';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';
import { isWindowsPlatform } from './platform';

// 全局唤起快捷键：默认 ⌘Space，用户可以在「设置 → 快捷键」里改成别的。
// 之所以要能改：⌘Space 是系统 Spotlight 的默认键，用户很可能不想为了这个工具
// 去关掉 Spotlight；也可能被别的软件先占了。注册失败不算致命错误，但要如实告诉用户。
export const DEFAULT_SHORTCUT = isWindowsPlatform()
  ? 'Control+Alt+Space'
  : 'Command+Space';
export const FALLBACK_SHORTCUT = isWindowsPlatform()
  ? 'Control+Shift+Space'
  : 'Command+Shift+Space';
const STORAGE_KEY = 'cardinal.quickLaunchShortcut';

export function getConfiguredShortcut(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && saved.trim() ? saved : DEFAULT_SHORTCUT;
  } catch {
    return DEFAULT_SHORTCUT;
  }
}

export function saveConfiguredShortcut(accelerator: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, accelerator);
  } catch {
    /* 存不了就算了，下次启动回到默认值 */
  }
}

/** 当前真正注册成功的键；null 表示一个都没成 */
let activeShortcut: string | null = null;

export function getActiveShortcut(): string | null {
  return activeShortcut;
}

export interface RegisterResult {
  ok: boolean;
  /** 失败原因（通常是「已被别的程序占用」） */
  error?: string;
}

// macOS 上插件多数情况只回调 Pressed，Windows/Linux 可能两者都给；
// 所以两种状态都当成一次按下，再用时间窗去重，避免按一下切两次。
let lastTriggerAt = 0;
const handler = (event: { state: string }) => {
  if (event.state !== 'Pressed' && event.state !== 'Released') return;
  const now = Date.now();
  if (now - lastTriggerAt < 300) return;
  lastTriggerAt = now;
  void invoke('toggle_main_window');
};

/**
 * 把某个组合键注册成全局唤起。
 * 会先注销上一个，注册失败时把上一个装回去——避免「改坏了反而唤不出来」。
 */
export async function registerQuickLaunch(accelerator: string): Promise<RegisterResult> {
  const previous = activeShortcut;

  if (previous) {
    try {
      await unregister(previous);
    } catch {
      /* 注销失败不影响后面重新注册 */
    }
    activeShortcut = null;
  }

  try {
    await register(accelerator, handler);
    activeShortcut = accelerator;
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (previous) {
      try {
        await register(previous, handler);
        activeShortcut = previous;
      } catch {
        /* 回不去了，就这样吧，至少界面会告诉用户 */
      }
    }
    return { ok: false, error: message };
  }
}

/** 启动时调用：优先用用户配置的键，不成再退回备用键 */
export async function initializeGlobalShortcuts(): Promise<void> {
  const wanted = getConfiguredShortcut();
  const result = await registerQuickLaunch(wanted);

  if (!result.ok) {
    console.warn(`[shortcut] ${wanted} 注册失败：`, result.error);
    if (wanted !== FALLBACK_SHORTCUT) {
      const fallback = await registerQuickLaunch(FALLBACK_SHORTCUT);
      if (fallback.ok) {
        // 记住真正生效的备用键，设置页和下次启动就不会再显示/尝试失效的默认键。
        saveConfiguredShortcut(FALLBACK_SHORTCUT);
      } else {
        console.warn(`[shortcut] ${FALLBACK_SHORTCUT} 也注册失败：`, fallback.error);
      }
    }
  }
}

/** 把键盘事件翻译成 Tauri 认的组合键字符串；不认识的键返回 null */
export function eventToAccelerator(event: KeyboardEvent): string | null {
  const parts: string[] = [];
  if (event.metaKey) parts.push('Command');
  if (event.ctrlKey) parts.push('Control');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');

  const code = event.code;
  let key: string | null = null;

  if (code.startsWith('Key')) {
    key = code.slice(3); // KeyK -> K
  } else if (code.startsWith('Digit')) {
    key = code.slice(5);
  } else if (code.startsWith('F') && /^F\d{1,2}$/.test(code)) {
    key = code;
  } else if (code === 'Space') {
    key = 'Space';
  } else if (code === 'Enter' || code === 'NumpadEnter') {
    key = 'Enter';
  } else if (code === 'Tab') {
    key = 'Tab';
  } else if (code === 'Backspace') {
    key = 'Backspace';
  } else if (code === 'Escape') {
    key = 'Escape';
  } else if (code === 'ArrowUp') {
    key = 'Up';
  } else if (code === 'ArrowDown') {
    key = 'Down';
  } else if (code === 'ArrowLeft') {
    key = 'Left';
  } else if (code === 'ArrowRight') {
    key = 'Right';
  } else if (code === 'Minus') {
    key = '-';
  } else if (code === 'Equal') {
    key = '=';
  } else if (code === 'BracketLeft') {
    key = '[';
  } else if (code === 'BracketRight') {
    key = ']';
  } else if (code === 'Backslash') {
    key = '\\';
  } else if (code === 'Semicolon') {
    key = ';';
  } else if (code === 'Quote') {
    key = "'";
  } else if (code === 'Comma') {
    key = ',';
  } else if (code === 'Period') {
    key = '.';
  } else if (code === 'Slash') {
    key = '/';
  } else if (code === 'Backquote') {
    key = '`';

  }

  if (!key) return null;
  // 只有修饰键本身，不能当快捷键
  if (['Space', 'Enter', 'Tab', 'Backspace', 'Escape'].includes(key) && parts.length === 0) {
    return null;
  }
  if (parts.length === 0) return null;

  parts.push(key);
  return parts.join('+');
}

/** 把组合键字符串显示成人看的样子：Command+Shift+Space -> ⌘⇧Space */
export function formatAccelerator(accelerator: string): string {
  if (isWindowsPlatform()) {
    const winMap: Record<string, string> = {
      Command: 'Win',
      Cmd: 'Win',
      Control: 'Ctrl',
      Ctrl: 'Ctrl',
      Alt: 'Alt',
      Option: 'Alt',
      Shift: 'Shift',
      Space: i18n.t('shortcuts.space'),
    };
    return accelerator
      .split('+')
      .map((part) => winMap[part] ?? part)
      .join('+');
  }
  const map: Record<string, string> = {
    Command: '⌘',
    Cmd: '⌘',
    Control: '⌃',
    Ctrl: '⌃',
    Alt: '⌥',
    Option: '⌥',
    Shift: '⇧',
    Space: i18n.t('shortcuts.space'),
  };
  return accelerator
    .split('+')
    .map((part) => map[part] ?? part)
    .join('');
}
