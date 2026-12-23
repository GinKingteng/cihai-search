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
 *
 * 注意「固定跳过」的类型（临时/交换、数据库内部、编译中间产物、日志等）
 * 写死在索引程序（fswalk 的 SKIP_SUFFIXES）里，用户无法取消。`#blk:` 只表示
 * 「额外不索引」的自定义后缀；旧版本把内置类型整份写进 `#blk:` 的数据在读取时
 * 会被剔除内置项，只留下用户自己加的部分，保存时按新的语义写回。
 */
export type IgnoreConfig = {
  paths: string[];
  /** 用户额外添加的不带点后缀（不含内置固定类型），例如 bak */
  blocked: string[];
  /** 是否索引微信 / QQ 里的聊天文件 */
  chatIndexed: boolean;
  /** 其他内部标记（# 开头），原样保留，避免读写一轮丢数据 */
  extraMarkers?: string[];
};

const normalizeSuffix = (input: string): string =>
  input.trim().replace(/^\.+/, '').toLowerCase();

/** 索引层硬编码、界面无法取消的固定类型（不带点） */
const FIXED_BLOCKED_SUFFIXES = new Set(DEFAULT_BLOCKED_SUFFIXES.map(normalizeSuffix));

/** 是否属于写死在索引程序里的固定跳过类型。 */
export const isFixedBlockedSuffix = (input: string): boolean =>
  FIXED_BLOCKED_SUFFIXES.has(normalizeSuffix(input));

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
  const extraMarkers: string[] = [];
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
    if (line.startsWith('#')) {
      // 其他内部标记不是路径，原样带到保存阶段
      extraMarkers.push(line);
      continue;
    }
    paths.push(line);
  }

  // 旧的「取消屏蔽」会把内置类型从 #blk: 里删掉，但索引层仍然固定跳过它们。
  // 这里把内置类型统一过滤掉，只保留用户自己添加的「额外」后缀。
  const custom = (blocked ?? []).filter((item) => !FIXED_BLOCKED_SUFFIXES.has(item));

  const config: IgnoreConfig = { paths, blocked: custom, chatIndexed };
  if (extraMarkers.length > 0) {
    config.extraMarkers = extraMarkers;
  }
  return config;
};

export const formatBlockedList = (blocked: string[]): string =>
  blocked.map(normalizeSuffix).filter(Boolean).join(', ');

/** 写回忽略清单：#blk: 只在有「额外」类型时写；聊天关闭标记与未知标记原样保留 */
export const buildIgnoreList = (config: IgnoreConfig): string[] => {
  const lines = [...config.paths.map((item) => item.trim()).filter(Boolean)];
  const custom = (config.blocked ?? [])
    .map(normalizeSuffix)
    .filter((item) => item && !FIXED_BLOCKED_SUFFIXES.has(item));
  if (custom.length > 0) {
    lines.push(`${BLOCKED_MARKER_PREFIX}${formatBlockedList(custom)}`);
  }
  if (!config.chatIndexed) {
    lines.push(CHAT_OFF_MARKER);
  }
  for (const marker of config.extraMarkers ?? []) {
    const clean = marker.trim();
    if (clean) {
      lines.push(clean);
    }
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
