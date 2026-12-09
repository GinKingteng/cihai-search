import { useEffect, useRef, useState } from 'react';
import { bindToast, type ToastKind } from '../lib/toast';

interface ToastState {
  message: string;
  kind: ToastKind;
  /** 每次提示自增，用来重启动画（连点两次也能看到） */
  seq: number;
}

const DURATION = 1600;

/**
 * 全局提示条。挂在 App 根部，任何地方 notify() 都会到这里。
 * 位置在窗口底部居中、状态栏上方，不遮内容也不抢焦点。
 */
export default function ToastHost(): JSX.Element | null {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const unbind = bindToast(({ message, kind }) => {
      setToast((prev) => ({ message, kind, seq: (prev?.seq ?? 0) + 1 }));
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
      timer.current = window.setTimeout(() => {
        setToast(null);
        timer.current = null;
      }, DURATION);
    });
    return () => {
      unbind();
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
    };
  }, []);

  if (!toast) {
    return null;
  }

  return (
    <div className="toast-host" aria-live="polite" role="status">
      <div key={toast.seq} className={`toast toast--${toast.kind}`}>
        {toast.message}
      </div>
    </div>
  );
}
