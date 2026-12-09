/**
 * 轻量提示通道：任何地方调 notify()，由挂在根上的 <ToastHost /> 负责显示。
 *
 * 为什么不用 alert / console：复制、保存这类操作太快，用户看不见结果，
 * 会以为没生效又点一次。给一个 1.6 秒后自己消失的小条就够，不打断操作。
 */
export type ToastKind = 'ok' | 'err';

export interface ToastPayload {
  message: string;
  kind: ToastKind;
}

type Listener = (payload: ToastPayload) => void;

let listener: Listener | null = null;

/** 由 ToastHost 注册；返回解绑函数，组件卸载时调用。 */
export function bindToast(next: Listener | null): () => void {
  listener = next;
  return () => {
    if (listener === next) {
      listener = null;
    }
  };
}

export function notify(message: string, kind: ToastKind = 'ok'): void {
  if (!message) {
    return;
  }
  listener?.({ message, kind });
}
