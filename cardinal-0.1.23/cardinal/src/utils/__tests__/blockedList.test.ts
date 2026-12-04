import { describe, expect, it } from 'vitest';
import {
  addBlockedSuffix,
  buildIgnoreList,
  isDefaultBlockedList,
  isValidSuffix,
  parseIgnoreConfig,
  removeBlockedSuffix,
  restoreDefaultBlocked,
} from '../blockedList';
import {
  CHAT_OFF_MARKER,
  DEFAULT_BLOCKED_SUFFIXES,
} from '../../constants/blockedTypes';

describe('忽略清单的拆分与合并', () => {
  it('默认没有标记时：走默认屏蔽清单，聊天文件开启', () => {
    const config = parseIgnoreConfig(['~/Library', '/System']);
    expect(config.paths).toEqual(['~/Library', '/System']);
    expect(config.chatIndexed).toBe(true);
    expect(config.blocked).toEqual(DEFAULT_BLOCKED_SUFFIXES.map((item) => item.slice(1)));
  });

  it('标记行不会混进目录列表（用户不该在目录框里看到 #blk:）', () => {
    const config = parseIgnoreConfig([
      '~/Library',
      '#blk:.tmp, .bak',
      CHAT_OFF_MARKER,
      '/Volumes',
    ]);
    expect(config.paths).toEqual(['~/Library', '/Volumes']);
    expect(config.blocked).toEqual(['tmp', 'bak']);
    expect(config.chatIndexed).toBe(false);
  });

  it('保存后再读出来，内容不飘（往返一致）', () => {
    const first = buildIgnoreList({
      paths: ['~/Library'],
      blocked: ['tmp', 'bak'],
      chatIndexed: false,
    });
    const roundTrip = parseIgnoreConfig(first);
    expect(roundTrip.paths).toEqual(['~/Library']);
    expect(roundTrip.blocked).toEqual(['tmp', 'bak']);
    expect(roundTrip.chatIndexed).toBe(false);
  });

  it('清单与默认完全一致时不写标记，保持配置干净', () => {
    const lines = buildIgnoreList({
      paths: ['~/Library'],
      blocked: restoreDefaultBlocked(),
      chatIndexed: true,
    });
    expect(lines).toEqual(['~/Library']);
  });

  it('增删后缀：带不带点都算同一个，重复添加不会出现两条', () => {
    const withBak = addBlockedSuffix(['tmp'], '.BAK');
    expect(withBak).toContain('bak');
    expect(addBlockedSuffix(withBak, 'bak')).toHaveLength(withBak.length);
    expect(removeBlockedSuffix(withBak, '.bak')).toEqual(['tmp']);
  });

  it('后缀输入校验：字母数字可以，路径与空格不行', () => {
    expect(isValidSuffix('bak')).toBe(true);
    expect(isValidSuffix('.db-wal')).toBe(true);
    expect(isValidSuffix('a/b')).toBe(false);
    expect(isValidSuffix('   ')).toBe(false);
  });

  it('默认清单判定与顺序无关', () => {
    const shuffled = [...restoreDefaultBlocked()].reverse();
    expect(isDefaultBlockedList(shuffled)).toBe(true);
    expect(isDefaultBlockedList(['tmp'])).toBe(false);
  });
});
