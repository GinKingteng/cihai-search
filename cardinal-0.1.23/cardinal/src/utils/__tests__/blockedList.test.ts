import { describe, expect, it } from 'vitest';
import {
  addBlockedSuffix,
  buildIgnoreList,
  isFixedBlockedSuffix,
  isValidSuffix,
  parseIgnoreConfig,
  removeBlockedSuffix,
} from '../blockedList';
import {
  CHAT_OFF_MARKER,
  DEFAULT_BLOCKED_SUFFIXES,
} from '../../constants/blockedTypes';

describe('忽略清单的拆分与合并', () => {
  it('默认没有标记时：没有额外类型，聊天文件开启', () => {
    const config = parseIgnoreConfig(['~/Library', '/System']);
    expect(config.paths).toEqual(['~/Library', '/System']);
    expect(config.chatIndexed).toBe(true);
    expect(config.blocked).toEqual([]);
  });

  it('固定内置类型不会出现在自定义清单里（旧数据 #blk:.tmp,.bak 只保留 bak）', () => {
    const config = parseIgnoreConfig([
      '~/Library',
      '#blk:.tmp, .bak',
      CHAT_OFF_MARKER,
      '/Volumes',
    ]);
    expect(config.paths).toEqual(['~/Library', '/Volumes']);
    expect(config.blocked).toEqual(['bak']);
    expect(config.chatIndexed).toBe(false);
  });

  it('只含内置类型的旧 #blk: 标记被丢弃，保存后不再写出假的可取消清单', () => {
    const config = parseIgnoreConfig(['~/Library', '#blk:.tmp,.swp,.log']);
    expect(config.blocked).toEqual([]);
    expect(buildIgnoreList(config)).toEqual(['~/Library']);
  });

  it('其他内部 # 标记原样保留，不混进路径', () => {
    const config = parseIgnoreConfig([
      '~/Library',
      '#blk:.bak',
      '#future:on',
      CHAT_OFF_MARKER,
    ]);
    expect(config.paths).toEqual(['~/Library']);
    expect(config.extraMarkers).toEqual(['#future:on']);
    const lines = buildIgnoreList(config);
    expect(lines).toEqual(['~/Library', '#blk:bak', CHAT_OFF_MARKER, '#future:on']);
    expect(parseIgnoreConfig(lines).extraMarkers).toEqual(['#future:on']);
  });

  it('保存后再读出来，内容不飘（往返一致）', () => {
    const first = buildIgnoreList({
      paths: ['~/Library'],
      blocked: ['bak'],
      chatIndexed: false,
    });
    expect(first).toEqual(['~/Library', '#blk:bak', CHAT_OFF_MARKER]);
    const roundTrip = parseIgnoreConfig(first);
    expect(roundTrip.paths).toEqual(['~/Library']);
    expect(roundTrip.blocked).toEqual(['bak']);
    expect(roundTrip.chatIndexed).toBe(false);
  });

  it('内置固定类型无法作为额外类型写入', () => {
    for (const suffix of ['.tmp', 'swp', 'ldb', 'pyc', 'log', 'plist', 'map']) {
      expect(isFixedBlockedSuffix(suffix)).toBe(true);
    }
    expect(isFixedBlockedSuffix('bak')).toBe(false);
    const lines = buildIgnoreList({
      paths: ['/x'],
      blocked: ['bak', 'tmp', 'log'],
      chatIndexed: true,
    });
    expect(lines).toEqual(['/x', '#blk:bak']);
  });

  it('默认内置清单中的每一项都被识别为固定类型', () => {
    for (const item of DEFAULT_BLOCKED_SUFFIXES) {
      expect(isFixedBlockedSuffix(item)).toBe(true);
    }
  });

  it('增删后缀：带不带点都算同一个，重复添加不会出现两条', () => {
    const withBak = addBlockedSuffix(['foo'], '.BAK');
    expect(withBak).toContain('bak');
    expect(addBlockedSuffix(withBak, 'bak')).toHaveLength(withBak.length);
    expect(removeBlockedSuffix(withBak, '.bak')).toEqual(['foo']);
  });

  it('后缀输入校验：字母数字可以，路径与空格不行', () => {
    expect(isValidSuffix('bak')).toBe(true);
    expect(isValidSuffix('.db-wal')).toBe(true);
    expect(isValidSuffix('a/b')).toBe(false);
    expect(isValidSuffix('   ')).toBe(false);
  });
});
