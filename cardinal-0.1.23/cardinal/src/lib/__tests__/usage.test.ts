import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../constants/appInfo';
import {
  __resetUsageStateForTests,
  __test__,
  flushUsageQueue,
  getInstallId,
  getUsageEnabled,
  initializeUsageTracking,
  readUsageQueue,
  recordUsageExit,
  setUsageEnabled,
} from '../usage';

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: vi.fn().mockResolvedValue(() => {}) }),
}));

const fetchMock = vi.fn();

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    eid: 'eid-0001',
    type: 'open',
    t: Math.floor(Date.now() / 1000),
    version: APP_VERSION,
    session: 'abcdef123456',
    ...overrides,
  };
}

describe('匿名使用统计', () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetUsageStateForTests();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as unknown as { __USAGE_DISABLED__?: boolean }).__USAGE_DISABLED__;
    window.localStorage.clear();
    __resetUsageStateForTests();
  });

  it('复用旧的 16 位 installId，没有时生成 32 位并持久化', () => {
    window.localStorage.setItem(__test__.INSTALL_ID_KEY, '0123456789abcdef');
    expect(getInstallId()).toBe('0123456789abcdef');

    window.localStorage.removeItem(__test__.INSTALL_ID_KEY);
    const created = getInstallId();
    expect(created).toMatch(/^[0-9a-f]{32}$/);
    expect(getInstallId()).toBe(created);
  });

  it('启动延迟 2–5 秒记 open 入队并异步补报，字段完整', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    window.localStorage.setItem(__test__.ENDPOINT_KEY, 'https://test.example/usage.php');

    initializeUsageTracking();
    // StrictMode 重复调用不应重复记 open
    initializeUsageTracking();

    await vi.advanceTimersByTimeAsync(1999);
    expect(readUsageQueue()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3001);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://test.example/usage.php');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      schema: 1,
      app: 'cihai',
      channel: 'cihai',
      version: APP_VERSION,
      locale: 'zh-CN',
    });
    expect(String(body.install_id)).toMatch(/^[0-9a-f]{32}$/);
    expect(['macos', 'windows', 'linux', 'unknown']).toContain(body.platform);
    expect(typeof body.arch).toBe('string');
    expect(typeof body.os_version).toBe('string');
    expect(typeof body.tz_offset).toBe('number');
    const events = body.events as Array<Record<string, unknown>>;
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('open');
    expect(String(events[0].session)).toMatch(/^[0-9a-f]{12}$/);
    expect(readUsageQueue()).toHaveLength(0);
  });

  it('退出只把 exit（同 session、duration_s）入队，不立即联网；失败保留队列', async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new Error('offline'));

    initializeUsageTracking();
    await vi.advanceTimersByTimeAsync(5000);
    // open 已记录，上报失败保留在队列
    expect(readUsageQueue()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(60000);
    recordUsageExit();
    // 重复记录（beforeunload + close 钩子）只写一条 exit
    recordUsageExit();
    const queue = readUsageQueue();
    expect(queue).toHaveLength(2);
    const open = queue.find((event) => event.type === 'open')!;
    const exit = queue.find((event) => event.type === 'exit')!;
    expect(exit.session).toBe(open.session);
    expect(typeof exit.duration_s).toBe('number');
    expect(exit.duration_s!).toBeGreaterThanOrEqual(60);
    expect(exit.duration_s!).toBeLessThanOrEqual(86400);
  });

  it('关闭开关清空队列并停止采集；测试用强制关闭生效', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(__test__.QUEUE_KEY, JSON.stringify([makeEvent()]));
    setUsageEnabled(false);
    expect(getUsageEnabled()).toBe(false);
    expect(window.localStorage.getItem(__test__.QUEUE_KEY)).toBeNull();

    initializeUsageTracking();
    await vi.advanceTimersByTimeAsync(6000);
    expect(readUsageQueue()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    setUsageEnabled(true);
    expect(getUsageEnabled()).toBe(true);

    (window as unknown as { __USAGE_DISABLED__?: boolean }).__USAGE_DISABLED__ = true;
    expect(getUsageEnabled()).toBe(false);
  });

  it('4xx（429 除外）丢弃该批，429/5xx 保留队列；损坏队列清空重建', async () => {
    window.localStorage.setItem(__test__.QUEUE_KEY, JSON.stringify([makeEvent()]));
    fetchMock.mockResolvedValue({ ok: false, status: 400 });
    await flushUsageQueue();
    expect(readUsageQueue()).toHaveLength(0);

    window.localStorage.setItem(__test__.QUEUE_KEY, JSON.stringify([makeEvent()]));
    fetchMock.mockResolvedValue({ ok: false, status: 429 });
    await flushUsageQueue();
    expect(readUsageQueue()).toHaveLength(1);

    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await flushUsageQueue();
    expect(readUsageQueue()).toHaveLength(1);
    __resetUsageStateForTests();

    window.localStorage.setItem(__test__.QUEUE_KEY, '{bad json');
    expect(readUsageQueue()).toEqual([]);
    expect(window.localStorage.getItem(__test__.QUEUE_KEY)).toBeNull();
  });

  it('队列 TTL 30 天、超过上限截断', () => {
    const now = Math.floor(Date.now() / 1000);
    const stale = makeEvent({ eid: 'stale', t: now - 31 * 24 * 60 * 60 });
    const fresh = makeEvent({ eid: 'fresh', t: now });
    window.localStorage.setItem(__test__.QUEUE_KEY, JSON.stringify([stale, fresh]));
    expect(readUsageQueue().map((event) => event.eid)).toEqual(['fresh']);

    const many = Array.from({ length: 250 }, (_, index) => makeEvent({ eid: `e-${index}`, t: now }));
    window.localStorage.setItem(__test__.QUEUE_KEY, JSON.stringify(many));
    expect(readUsageQueue()).toHaveLength(__test__.QUEUE_MAX);
  });

  it('默认端点与字段解析', () => {
    expect(__test__.DEFAULT_ENDPOINT).toBe('https://www.jianqingteng.com/qingtengfang/api/usage.php');
    const payload = __test__.buildPayload([makeEvent() as never]);
    expect(payload.app).toBe('cihai');
    expect(payload.schema).toBe(1);
    expect(payload.channel).toBe('cihai');
  });
});
