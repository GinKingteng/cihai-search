import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';

/// Windows 版自绘标题栏：窗口使用无边框（decorations: false），顶部不再有原生标题栏。
/// 这一条与界面同色，只包含应用名与窗口控制按钮；可拖动，双击可最大化/还原
/// （拖动与双击由 Tauri 的 data-tauri-drag-region 处理）。
/// macOS 不渲染本组件，保持原来的系统标题栏。
const WindowsTitleBar = (): React.JSX.Element => {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    try {
      const win = getCurrentWindow();
      const refresh = (): void => {
        void win
          .isMaximized()
          .then((value) => {
            if (!disposed) setMaximized(value);
          })
          .catch(() => {});
      };
      refresh();
      void win
        .onResized(refresh)
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // 非 Tauri 环境（测试）忽略
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // 最大化时窗口占满屏幕，不应保留圆角（透明窗口的圆角由 CSS 控制）。
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('win-maximized', maximized);
    return () => root.classList.remove('win-maximized');
  }, [maximized]);

  const run = (action: (win: ReturnType<typeof getCurrentWindow>) => Promise<void>) => () => {
    try {
      void action(getCurrentWindow()).catch(() => {});
    } catch {
      // 忽略
    }
  };

  const minimizeLabel = t('windowControls.minimize', '最小化');
  const maximizeLabel = maximized ? t('windowControls.restore', '还原') : t('windowControls.maximize', '最大化');
  const closeLabel = t('windowControls.close', '关闭');

  return (
    <div className="win-titlebar" data-tauri-drag-region>
      <span className="win-titlebar__title" data-tauri-drag-region>
        {t('app.name')}
      </span>
      <div className="win-titlebar__controls">
        <button
          type="button"
          className="win-titlebar__button"
          aria-label={minimizeLabel}
          title={minimizeLabel}
          onClick={run((win) => win.minimize())}
        >
          <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false">
            <path d="M0 5h10" fill="none" stroke="currentColor" strokeWidth="1.1" />
          </svg>
        </button>
        <button
          type="button"
          className="win-titlebar__button"
          aria-label={maximizeLabel}
          title={maximizeLabel}
          onClick={run((win) => win.toggleMaximize())}
        >
          {maximized ? (
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false">
              <path
                d="M2.6 0.6h6.8v6.8M0.6 2.6h6.8v6.8H0.6z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false">
              <rect x="0.6" y="0.6" width="8.8" height="8.8" fill="none" stroke="currentColor" strokeWidth="1" />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="win-titlebar__button win-titlebar__button--close"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={run((win) => win.close())}
        >
          <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false">
            <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.1" />
          </svg>
        </button>
      </div>
    </div>
  );
};

export default WindowsTitleBar;
