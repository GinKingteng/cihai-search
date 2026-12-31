export type ThemePreference = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'cardinal.theme';

const isBrowser = typeof window !== 'undefined';
const isDocumentAvailable = typeof document !== 'undefined';

const isThemePreference = (value: string | null): value is ThemePreference =>
  value === 'system' || value === 'light' || value === 'dark';

const readStoredPreference = (): ThemePreference => {
  if (!isBrowser) {
    return 'system';
  }

  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (isThemePreference(stored)) {
    return stored;
  }

  return 'system';
};

const writeStoredPreference = (preference: ThemePreference): void => {
  if (!isBrowser) return;

  window.localStorage.setItem(THEME_STORAGE_KEY, preference);
};

const clearStoredPreference = (): void => {
  if (!isBrowser) return;
  window.localStorage.removeItem(THEME_STORAGE_KEY);
};

/// 界面实际采用的颜色：显式设置优先，跟随系统时看 prefers-color-scheme（与 App.css 一致）。
const isEffectiveDarkTheme = (preference: ThemePreference): boolean => {
  if (preference === 'dark') return true;
  if (preference === 'light') return false;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/// 原生标题栏与界面实际颜色保持一致（Windows 上由 tao 设置 DWMWA_USE_IMMERSIVE_DARK_MODE，
/// 界面是浅色时标题栏也是浅色，不再出现界面浅色而顶部标题栏黑色的一块）。只在 Tauri WebView 里调用。
const syncNativeWindowTheme = (preference: ThemePreference): void => {
  if (!isBrowser) return;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  if (!internals) return;
  const effective: 'light' | 'dark' = isEffectiveDarkTheme(preference) ? 'dark' : 'light';
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(effective))
    .catch(() => {
      // 原生标题栏同步失败不影响界面主题
    });
};

let systemThemeListenerBound = false;
const bindSystemThemeListener = (): void => {
  if (systemThemeListenerBound || typeof window.matchMedia !== 'function') return;
  systemThemeListenerBound = true;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = (): void => syncNativeWindowTheme(readStoredPreference());
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onChange);
  } else if (typeof media.addListener === 'function') {
    media.addListener(onChange);
  }
};

const applyPreferenceToDocument = (preference: ThemePreference): void => {
  if (!isDocumentAvailable) {
    return;
  }

  const root = document.documentElement;
  if (!root) return;

  if (preference === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', preference);
  }

  syncNativeWindowTheme(preference);
};

export const getStoredThemePreference = (): ThemePreference => readStoredPreference();

export const initializeThemePreference = (): ThemePreference => {
  const preference = readStoredPreference();
  applyPreferenceToDocument(preference);
  bindSystemThemeListener();
  return preference;
};

export const persistThemePreference = (preference: ThemePreference): void => {
  if (preference === 'system') {
    clearStoredPreference();
  } else {
    writeStoredPreference(preference);
  }
};

export const applyThemePreference = (preference: ThemePreference): void => {
  applyPreferenceToDocument(preference);
};
