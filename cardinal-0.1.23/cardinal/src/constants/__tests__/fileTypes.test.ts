import { describe, expect, it } from 'vitest';
import { FILE_TYPE_GROUPS, getGroupExts } from '../fileTypes';
import { DEFAULT_BLOCKED_SUFFIXES } from '../blockedTypes';

describe('筛选项与索引规则一致', () => {
  it('左侧展示的每个类型，都不能被默认屏蔽后缀挡住（否则点开永远 0 条）', () => {
    const blocked = new Set(DEFAULT_BLOCKED_SUFFIXES.map((ext) => ext.toLowerCase()));
    const dead: string[] = [];
    for (const group of FILE_TYPE_GROUPS) {
      if (group.hiddenByDefault) {
        continue;
      }
      for (const ext of getGroupExts(group.id)) {
        if (blocked.has(`.${ext.toLowerCase()}`)) {
          dead.push(`${group.labelKey}:.${ext}`);
        }
      }
    }
    expect(dead).toEqual([]);
  });
});
