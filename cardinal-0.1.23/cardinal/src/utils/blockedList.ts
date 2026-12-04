import {
  BLOCKED_MARKER_PREFIX,
  CHAT_OFF_MARKER,
  DEFAULT_BLOCKED_SUFFIXES,
} from '../constants/blockedTypes';

/**
 * 忽略清单在磁盘上是一条字符串数组，里面混着三种东西：
 *   1. 普通路径            `~/Library`
 *   2. 屏蔽后缀标记        `#blk:.tmp,.swp`
 *   3. 关掉聊天放行的标记  `#chat:off`
 *
 * 界面上要把它们拆成三个独立控件来编辑，所以这里做一次双向转换——
 * 单一数据源仍然是那条清单，避免「界面一份、磁盘一份」两套状态打架。
 */
export type IgnoreConfig = {
  paths: string[];
  /** 不带点的后缀，例如 tmp、swp */
  blocked: string[];
  /** 是否索引微信 / QQ 里的聊天文件 */
  chatIndexed: boolean;
};

const isMarker = (line: string): boolean =>
  line.startsWith(BLOCKED_MARKER_PREFIX) || line === CHAT_OFF_MARKER;

const normalizeSuffix = (input: string): string =>
  input.trim().replace(/^\.+/, '').toLowerCase();

/** 把「.tmp」和「tmp」看成同一个 */
export const sameSuffix = (left: string, right: string): boolean =>
  normalizeSuffix(left) === normalizeSuffix(right);

/** 后缀输入校验：允许字母数字，中划线点号（.db-wal 这种复合后缀） */
export const isValidSuffix = (input: string): boolean => {
  const clean = normalizeSuffix(input);
  return clean.length > 0 && /^[a-z0-9][a-z0-9.+_-]*$/i.test(clean);
};

export const parseIgnoreConfig = (lines: string[]): IgnoreConfig => {
  const paths: string[] = [];
  let blocked: string[] | null = null;
  let chatIndexed = true;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    if (line === CHAT_OFF_MARKER) {
      chatIndexed = false;
      continue;
    }
    if (line.startsWith(BLOCKED_MARKER_PREFIX)) {
      blocked = line
        .slice(BLOCKED_MARKER_PREFIX.length)
        .split(',')
        .map(normalizeSuffix)
        .filter(Boolean);
      continue;
    }
    paths.push(line);
  }

  return {
    paths,
    // 没有标记就用默认清单：与索引层的默认行为一致。
    // 注意只放后缀：Thumbs.db / .DS_Store 这类「按文件名」的规则由索引层固定处理，
    // 混进后缀清单只会让界面多出一堆看不懂的标签。
    blocked: blocked ?? DEFAULT_BLOCKED_SUFFIXES.map(normalizeSuffix),
    chatIndexed,
  };
};

export const isDefaultBlockedList = (blocked: string[]): boolean => {
  const defaults = DEFAULT_BLOCKED_SUFFIXES.map(normalizeSuffix);
  if (blocked.length !== defaults.length) {
    return false;
  }
  const set = new Set(blocked.map(normalizeSuffix));
  return defaults.every((item) => set.has(item));
};

export const formatBlockedList = (blocked: string[]): string =>
  blocked.map(normalizeSuffix).filter(Boolean).join(', ');

/** 写回忽略清单：与默认清单一致时不留标记，保持清单干净 */
export const buildIgnoreList = (config: IgnoreConfig): string[] => {
  const lines = [...config.paths.map((item) => item.trim()).filter(Boolean)];
  if (!isDefaultBlockedList(config.blocked)) {
    lines.push(`${BLOCKED_MARKER_PREFIX}${formatBlockedList(config.blocked)}`);
  }
  if (!config.chatIndexed) {
    lines.push(CHAT_OFF_MARKER);
  }
  return lines;
};

export const addBlockedSuffix = (blocked: string[], input: string): string[] => {
  const clean = normalizeSuffix(input);
  if (!isValidSuffix(clean) || blocked.some((item) => sameSuffix(item, clean))) {
    return blocked;
  }
  return [...blocked, clean].sort((left, right) => left.localeCompare(right));
};

export const removeBlockedSuffix = (blocked: string[], input: string): string[] =>
  blocked.filter((item) => !sameSuffix(item, input));

export const restoreDefaultBlocked = (): string[] =>
  DEFAULT_BLOCKED_SUFFIXES.map(normalizeSuffix);
