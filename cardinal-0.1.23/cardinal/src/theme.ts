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

/// 原生标题栏跟随应用主题（Windows 上由 tao 设置 DWMWA_USE_IMMERSIVE_DARK_MODE，
/// 避免界面选了浅色而系统是深色时标题栏仍是黑色）。只在 Tauri WebView 里调用。
const syncNativeWindowTheme = (preference: ThemePreference): void => {
  if (!isBrowser) return;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  if (!internals) return;
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(preference === 'system' ? null : preference))
    .catch(() => {
      // 原生标题栏同步失败不影响界面主题
    });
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
