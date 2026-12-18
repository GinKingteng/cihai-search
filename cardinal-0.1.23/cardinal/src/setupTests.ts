import '@testing-library/jest-dom';

// 测试环境固定为中文界面，避免 jsdom 的 navigator.language 让断言随机器变化。
if (typeof window !== 'undefined' && !window.localStorage.getItem('cardinal.language')) {
  window.localStorage.setItem('cardinal.language', 'zh-CN');
}

class ResizeObserverStub implements ResizeObserver {
  callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

if (typeof window !== 'undefined' && !window.ResizeObserver) {
  window.ResizeObserver = ResizeObserverStub;
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverStub;
}
