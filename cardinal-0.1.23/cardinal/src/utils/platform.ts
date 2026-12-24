/** 运行平台判断（只在浏览器/WebView 中调用）。默认按 macOS 处理，除非 UA/platform 明确是 Windows。 */
export const isWindowsPlatform = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
  const platform = typeof navigator.platform === 'string' ? navigator.platform : '';
  return /Windows/i.test(ua) || /^Win/i.test(platform);
};

export const isMacPlatform = (): boolean => !isWindowsPlatform();

/** 主修饰键：macOS ⌘ / Windows Ctrl */
export const isPrimaryModifier = (event: { metaKey: boolean; ctrlKey: boolean }): boolean =>
  isWindowsPlatform() ? event.ctrlKey : event.metaKey;
