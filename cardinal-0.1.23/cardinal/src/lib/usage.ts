// 匿名使用统计（青藤坊客户端使用监测）。
//
// 行为约定见《青藤坊-客户端使用监测-技术方案-v1.md》：
// - 启动后延迟 2–5 秒记一条 open 入本地队列，并异步尝试上报（队列里的历史事件一并补报）；
// - 正常退出（beforeunload / pagehide / 窗口隐藏）只把 exit 写入队列，不联网；
// - 失败静默、保留队列、下次启动重试；不发心跳、不设周期定时器；
// - 设置里可关闭「匿名使用统计」：关闭后清空队列并停止采集/上报，开启后下次启动恢复。
//
// 该模块不依赖任何新插件；平台/系统/架构尽量从 UA 解析（识别不到时为 unknown）。

import { APP_VERSION } from '../constants/appInfo';
import i18n from '../i18n/config';

export type UsageEventType = 'open' | 'exit';

export type UsageEvent = {
  eid: string;
  type: UsageEventType;
  /** Unix 秒 */
  t: number;
  version: string;
  /** 本次运行的随机会话 id（12 位 hex），open / exit 共用 */
  session: string;
  /** 仅 exit：本次运行时长（秒，0–86400） */
  duration_s?: number;
};

type UsagePayload = {
  schema: 1;
  app: 'cihai';
  install_id: string;
  version: string;
  platform: string;
  arch: string;
  os_version: string;
  locale: string;
  channel: 'cihai';
  tz_offset: number;
  events: UsageEvent[];
};

const INSTALL_ID_KEY = 'cardinal.installId';
const QUEUE_KEY = 'cardinal.usageQueue';
const DISABLED_KEY = 'cardinal.usageDisabled';
const ENDPOINT_KEY = 'cardinal.usageEndpoint';
const DAILY_KEY = 'cardinal.usageDaily';

const DEFAULT_ENDPOINT = 'https://www.jianqingteng.com/qingtengfang/api/usage.php';

const QUEUE_MAX = 200;
const QUEUE_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_EVENTS_PER_REQUEST = 100;
const REQUEST_TIMEOUT_MS = 6000;
const RETRY_DELAY_MS = 30000;
const DAILY_REQUEST_LIMIT = 20;
const OPEN_DELAY_MIN_MS = 2000;
const OPEN_DELAY_MAX_MS = 5000;

// 模块级状态：保证同一次运行最多记一条 open、一条 exit（React StrictMode 下也不会重复）。
let sessionId: string | null = null;
let sessionStartedAt = 0;
let openRecorded = false;
let exitRecorded = false;
let openTimer: number | null = null;
let retryTimer: number | null = null;
let retriedThisSession = false;
let flushing = false;
let listenersAttached = false;

function safeStorageGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    /* 存储不可用时静默 */
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(key);
    }
  } catch {
    /* ignore */
  }
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// 仅测试/调试用：window.__USAGE_DISABLED__ = true 可整体关闭采集（不暴露在设置界面里）。
function isForceDisabled(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  return Boolean((window as unknown as { __USAGE_DISABLED__?: boolean }).__USAGE_DISABLED__);
}

export function getUsageEnabled(): boolean {
  if (isForceDisabled()) {
    return false;
  }
  const stored = safeStorageGet(DISABLED_KEY);
  return stored !== '1' && stored !== 'true';
}

/** 持久化匿名使用统计开关；关闭时立即清空队列并停止采集/上报。开启在下次启动生效。 */
export function setUsageEnabled(enabled: boolean): void {
  if (enabled) {
    safeStorageRemove(DISABLED_KEY);
    return;
  }
  safeStorageSet(DISABLED_KEY, '1');
  clearOpenTimer();
  clearRetryTimer();
  safeStorageRemove(QUEUE_KEY);
  openRecorded = false;
  exitRecorded = false;
}

export function getUsageEndpoint(): string {
  const override = safeStorageGet(ENDPOINT_KEY);
  return override && override.trim() ? override.trim() : DEFAULT_ENDPOINT;
}

export function getInstallId(): string {
  const existing = safeStorageGet(INSTALL_ID_KEY);
  if (existing && /^[0-9a-f]{16,64}$/.test(existing)) {
    return existing;
  }
  const created = randomHex(16); // 32 位小写 hex，兼容旧用户的 16 位 id
  safeStorageSet(INSTALL_ID_KEY, created);
  return created;
}

function isUsageEvent(value: unknown): value is UsageEvent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const event = value as Partial<UsageEvent>;
  return (
    typeof event.eid === 'string' &&
    (event.type === 'open' || event.type === 'exit') &&
    typeof event.t === 'number' &&
    Number.isFinite(event.t) &&
    typeof event.version === 'string' &&
    typeof event.session === 'string'
  );
}

function pruneQueue(queue: UsageEvent[]): UsageEvent[] {
  const cutoff = Math.floor(Date.now() / 1000) - QUEUE_TTL_SECONDS;
  return queue.filter((event) => event.t >= cutoff).slice(-QUEUE_MAX);
}

export function readUsageQueue(): UsageEvent[] {
  const raw = safeStorageGet(QUEUE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('usage queue is not an array');
    }
    return pruneQueue(parsed.filter(isUsageEvent));
  } catch {
    safeStorageRemove(QUEUE_KEY);
    return [];
  }
}

function writeUsageQueue(queue: UsageEvent[]): void {
  if (queue.length === 0) {
    safeStorageRemove(QUEUE_KEY);
    return;
  }
  safeStorageSet(QUEUE_KEY, JSON.stringify(pruneQueue(queue)));
}

function enqueueEvent(event: UsageEvent): void {
  const queue = readUsageQueue();
  queue.push(event);
  writeUsageQueue(queue);
}

function removeEventsFromQueue(eids: ReadonlySet<string>): void {
  if (eids.size === 0) {
    return;
  }
  const queue = readUsageQueue().filter((event) => !eids.has(event.eid));
  writeUsageQueue(queue);
}

function clearOpenTimer(): void {
  if (openTimer != null) {
    window.clearTimeout(openTimer);
    openTimer = null;
  }
}

function clearRetryTimer(): void {
  if (retryTimer != null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function detectPlatform(): { platform: string; arch: string; os_version: string } {
  if (typeof navigator === 'undefined') {
    return { platform: 'unknown', arch: 'unknown', os_version: 'unknown' };
  }
  const ua = navigator.userAgent || '';
  const navPlatform = navigator.platform || '';
  const uaData = (
    navigator as unknown as {
      userAgentData?: { architecture?: string; platform?: string; platformVersion?: string };
    }
  ).userAgentData;

  let platform = 'unknown';
  if (/Windows/i.test(ua) || /Win/i.test(navPlatform)) {
    platform = 'windows';
  } else if (/Mac OS X|Macintosh|MacIntel/i.test(ua) || /Mac/i.test(navPlatform)) {
    platform = 'macos';
  } else if (/Linux|X11/i.test(ua) || /Linux/i.test(navPlatform)) {
    platform = 'linux';
  }

  let osVersion = 'unknown';
  const macMatch = ua.match(/Mac OS X[ _](\d+(?:[._]\d+)*)/i);
  if (macMatch?.[1]) {
    osVersion = macMatch[1].replace(/_/g, '.');
  } else {
    const winMatch = ua.match(/Windows NT[ ]([\d.]+)/i);
    if (winMatch?.[1]) {
      osVersion = winMatch[1];
    } else if (platform === 'linux') {
      osVersion = 'Linux';
    }
  }

  let arch = 'unknown';
  const rawArch = (uaData?.architecture || '').toLowerCase();
  if (rawArch === 'arm') {
    arch = 'arm64';
  } else if (rawArch === 'x86') {
    arch = 'x64';
  } else if (/arm64|aarch64/i.test(ua)) {
    arch = 'arm64';
  } else if (/x86_64|Win64|x64|Intel Mac/i.test(ua)) {
    arch = 'x64';
  }

  return { platform, arch, os_version: osVersion };
}

type DailyState = { date: string; count: number };

function localDateKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function takeDailyBudget(): boolean {
  let state: DailyState = { date: localDateKey(), count: 0 };
  const raw = safeStorageGet(DAILY_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<DailyState>;
      if (
        typeof parsed.date === 'string' &&
        typeof parsed.count === 'number' &&
        parsed.date === state.date
      ) {
        state = { date: parsed.date, count: parsed.count };
      }
    } catch {
      /* 损坏则重建 */
    }
  }
  if (state.count >= DAILY_REQUEST_LIMIT) {
    return false;
  }
  state.count += 1;
  safeStorageSet(DAILY_KEY, JSON.stringify(state));
  return true;
}

function buildPayload(events: UsageEvent[]): UsagePayload {
  const installId = getInstallId();
  const { platform, arch, os_version: osVersion } = detectPlatform();
  return {
    schema: 1,
    app: 'cihai',
    install_id: installId,
    version: APP_VERSION,
    platform,
    arch,
    os_version: osVersion,
    locale: i18n.language || 'en-US',
    channel: 'cihai',
    tz_offset: -new Date().getTimezoneOffset(),
    events,
  };
}

type SendResult = 'ok' | 'drop' | 'rateLimited' | 'keep';

async function sendBatch(events: UsageEvent[]): Promise<SendResult> {
  if (typeof fetch !== 'function') {
    return 'keep';
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(getUsageEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload(events)),
      signal: controller.signal,
    });
    if (response.ok) {
      return 'ok';
    }
    if (response.status === 429) {
      return 'rateLimited';
    }
    if (response.status >= 400 && response.status < 500) {
      return 'drop';
    }
    return 'keep';
  } catch {
    return 'keep';
  } finally {
    window.clearTimeout(timer);
  }
}

function scheduleRetry(): void {
  if (retriedThisSession || retryTimer != null) {
    return;
  }
  retriedThisSession = true;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void flushUsageQueue();
  }, RETRY_DELAY_MS);
}

/** 异步补报队列里的事件（open/exit 都走这里）。失败静默、保留队列。 */
export async function flushUsageQueue(): Promise<void> {
  if (flushing || !getUsageEnabled()) {
    return;
  }
  flushing = true;
  try {
    while (getUsageEnabled()) {
      const queue = readUsageQueue();
      if (queue.length === 0) {
        break;
      }
      const batch = queue.slice(0, MAX_EVENTS_PER_REQUEST);
      if (!takeDailyBudget()) {
        break;
      }
      const result = await sendBatch(batch);
      if (result === 'ok' || result === 'drop') {
        removeEventsFromQueue(new Set(batch.map((event) => event.eid)));
        if (result === 'drop') {
          break; // 4xx（429 除外）丢弃该批，其余留待下次
        }
        continue;
      }
      if (result === 'rateLimited') {
        break; // 429：本次不再重试，队列保留
      }
      scheduleRetry();
      break;
    }
  } finally {
    flushing = false;
  }
}

function startSession(): void {
  if (sessionId) {
    return;
  }
  sessionId = randomHex(6); // 12 位 hex
  sessionStartedAt = Date.now();
  openRecorded = false;
  exitRecorded = false;
}

function recordOpenEvent(): void {
  if (!sessionId || openRecorded || !getUsageEnabled()) {
    return;
  }
  openRecorded = true;
  enqueueEvent({
    eid: randomHex(8),
    type: 'open',
    t: Math.floor(sessionStartedAt / 1000),
    version: APP_VERSION,
    session: sessionId,
  });
}

/** 正常退出：把 exit（带 session/duration_s）写入本地队列，不立即联网。 */
export function recordUsageExit(): void {
  if (!sessionId || exitRecorded || !getUsageEnabled()) {
    return;
  }
  // 若启动后 2–5 秒内就退出，open 还没记：补上 open，保证同一 session 成对。
  if (!openRecorded) {
    recordOpenEvent();
  }
  exitRecorded = true;
  const durationSeconds = Math.max(
    0,
    Math.min(86400, Math.round((Date.now() - sessionStartedAt) / 1000)),
  );
  enqueueEvent({
    eid: randomHex(8),
    type: 'exit',
    t: Math.floor(Date.now() / 1000),
    version: APP_VERSION,
    session: sessionId,
    duration_s: durationSeconds,
  });
}

function attachExitListeners(): void {
  if (listenersAttached || typeof window === 'undefined') {
    return;
  }
  listenersAttached = true;
  window.addEventListener('beforeunload', recordUsageExit);
  window.addEventListener('pagehide', recordUsageExit);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      recordUsageExit();
    }
  });
  // Tauri 窗口关闭/隐藏：只旁听，不 preventDefault、不拦截关闭。
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) =>
      getCurrentWindow().onCloseRequested(() => {
        recordUsageExit();
      }),
    )
    .catch(() => {
      /* 非 Tauri 环境（测试/浏览器）忽略 */
    });
}

let initializedBefore = false;

/**
 * 在应用启动时调用一次（main.tsx 模块级，幂等；React StrictMode 不会重复记 open）。
 * 不等待网络、不阻塞启动。
 */
export function initializeUsageTracking(): void {
  if (initializedBefore || typeof window === 'undefined') {
    return;
  }
  initializedBefore = true;
  if (!getUsageEnabled()) {
    return;
  }
  startSession();
  attachExitListeners();
  const delay = OPEN_DELAY_MIN_MS + Math.floor(Math.random() * (OPEN_DELAY_MAX_MS - OPEN_DELAY_MIN_MS + 1));
  openTimer = window.setTimeout(() => {
    openTimer = null;
    if (!getUsageEnabled()) {
      return;
    }
    recordOpenEvent();
    void flushUsageQueue();
  }, delay);
}

/** 仅供测试：重置模块内部状态（不清 localStorage）。 */
export function __resetUsageStateForTests(): void {
  clearOpenTimer();
  clearRetryTimer();
  initializedBefore = false;
  sessionId = null;
  sessionStartedAt = 0;
  openRecorded = false;
  exitRecorded = false;
  retriedThisSession = false;
  flushing = false;
  listenersAttached = false;
}

export const __test__ = {
  QUEUE_MAX,
  QUEUE_TTL_SECONDS,
  MAX_EVENTS_PER_REQUEST,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
  DAILY_REQUEST_LIMIT,
  DEFAULT_ENDPOINT,
  INSTALL_ID_KEY,
  QUEUE_KEY,
  DISABLED_KEY,
  ENDPOINT_KEY,
  DAILY_KEY,
  buildPayload,
  detectPlatform,
};
