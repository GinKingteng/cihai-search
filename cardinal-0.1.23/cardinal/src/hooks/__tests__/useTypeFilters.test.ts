import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTypeFilters } from '../useTypeFilters';
import { getGroupExts, getGroupSubIds } from '../../constants/fileTypes';

const WORD_EXTS = ['doc', 'docm', 'docx', 'odt', 'pages', 'rtf', 'wps'];

describe('useTypeFilters', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('默认：只要文件、没选任何后缀', () => {
    const { result } = renderHook(() => useTypeFilters());

    expect(result.current.state.scope).toBe('files');
    expect(result.current.exts).toEqual([]);
    expect(result.current.activeConditions).toEqual([]);
    expect(result.current.restored).toBe(false);
  });

  it('勾一个后缀就只筛这一个', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleExt('docx'));

    expect(result.current.exts).toEqual(['docx']);
    expect(result.current.getSubSelection('doc.word').state).toBe('some');
    expect(result.current.getSubSelection('doc.word').chosen).toEqual(['docx']);
    expect(result.current.activeConditions[0].label).toBe('文档 · Word（docx）');
  });

  it('勾一个类型 = 它的全部后缀；再点一次整类取消', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleSub('doc.word'));
    expect(result.current.exts).toEqual(WORD_EXTS);
    expect(result.current.getSubSelection('doc.word').state).toBe('all');

    act(() => result.current.toggleSub('doc.word'));
    expect(result.current.exts).toEqual([]);
  });

  it('类型全勾时点其中一个后缀，只取消这个后缀', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleSub('doc.word'));
    act(() => result.current.toggleExt('docx'));

    expect(result.current.exts).toEqual(WORD_EXTS.filter((ext) => ext !== 'docx'));
    expect(result.current.getSubSelection('doc.word').state).toBe('some');
  });

  it('大类：全勾 / 半选 / 取消', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleGroup('doc'));
    expect(result.current.getGroupState('doc')).toBe('all');
    expect(result.current.exts).toEqual([...getGroupExts('doc')].sort());

    act(() => result.current.toggleExt('pdf'));
    expect(result.current.getGroupState('doc')).toBe('some');

    act(() => result.current.toggleGroup('doc'));
    expect(result.current.getGroupState('doc')).toBe('all');
    expect(result.current.exts).toEqual([...getGroupExts('doc')].sort());

    act(() => result.current.toggleGroup('doc'));
    expect(result.current.getGroupState('doc')).toBe('none');
  });

  it('多个大类是并集', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleGroup('image'));
    act(() => result.current.toggleGroup('video'));

    expect(result.current.getGroupState('image')).toBe('all');
    expect(result.current.getGroupState('video')).toBe('all');
    expect(result.current.exts).toEqual([...getGroupExts('image'), ...getGroupExts('video')].sort());
  });

  it('范围与更多条件进入当前条件', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.setScope('folders'));
    act(() =>
      result.current.setAdvanced({ inPath: '/Users/我/工作', size: 'gt10mb', date: 'pastmonth' }),
    );

    const labels = result.current.activeConditions.map((item) => item.label);
    expect(labels).toContain('仅文件夹');
    expect(labels).toContain('位置：/Users/我/工作');
    expect(labels).toContain('大于 10 MB');
    expect(labels).toContain('近 30 天修改');

    act(() => result.current.clearAll());
    expect(result.current.activeConditions).toEqual([]);
  });

  it('排除词与排除后缀进入条件，也可以单条移除', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.setAdvanced({ excludeKeywords: '备份, 副本', excludeExts: '.bak' }));

    expect(result.current.excludeKeywords).toEqual(['备份', '副本']);
    expect(result.current.excludeExts).toEqual(['bak']);
    const labels = result.current.activeConditions.map((item) => item.label);
    expect(labels).toContain('排除「备份」');
    expect(labels).toContain('排除后缀 .bak');

    const backupCondition = result.current.activeConditions.find((item) => item.label === '排除「备份」');
    expect(backupCondition).toBeTruthy();
    act(() => backupCondition!.remove());
    expect(result.current.excludeKeywords).toEqual(['副本']);
  });

  it('自建筛选：名称 + 后缀 + 关键词，建完直接勾上', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: 'Axure 原型', exts: '.rp, rplib', keyword: '' }));

    const item = result.current.config.custom[0];
    expect(item.name).toBe('Axure 原型');
    expect(result.current.state.selectedCustom.has(item.id)).toBe(true);
    expect(result.current.exts).toEqual(['rp', 'rplib']);
    expect(result.current.activeConditions[0].label).toBe('Axure 原型');
  });

  it('自建筛选的关键词进入条件，可以取消勾选', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: '合同 Word', exts: 'docx', keyword: '合同' }));
    expect(result.current.keywords).toEqual(['合同']);

    act(() => result.current.toggleCustom(result.current.config.custom[0].id));
    expect(result.current.keywords).toEqual([]);
    expect(result.current.exts).toEqual([]);
  });

  it('自建筛选什么都没填时不创建', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: '  ', exts: ' ', keyword: '' }));
    expect(result.current.config.custom).toHaveLength(0);
  });

  it('删除自建筛选会一并取消勾选', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: '原型', exts: 'rp', keyword: '' }));
    const id = result.current.config.custom[0].id;
    act(() => result.current.removeCustom(id));

    expect(result.current.config.custom).toHaveLength(0);
    expect(result.current.exts).toEqual([]);
  });

  it('拖拽重排：把后一个拖到前一个的位置', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: 'A', exts: 'rp', keyword: '' }));
    act(() => result.current.addCustom({ name: 'B', exts: 'rplib', keyword: '' }));
    const [aId, bId] = result.current.config.custom.map((item) => item.id);

    act(() => result.current.reorderCustom(bId, aId));
    expect(result.current.config.custom.map((item) => item.name)).toEqual(['B', 'A']);

    act(() => result.current.reorderGroup('sheet', 'doc'));
    expect(result.current.config.groupOrder.slice(0, 2)).toEqual(['sheet', 'doc']);
  });

  it('拖拽落点：按索引把项插到指定位置（0 起，含末尾）', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: 'A', exts: 'rp', keyword: '' }));
    act(() => result.current.addCustom({ name: 'B', exts: 'rplib', keyword: '' }));
    act(() => result.current.addCustom({ name: 'C', exts: 'sketch', keyword: '' }));

    const idOf = (name: string): string =>
      result.current.config.custom.find((item) => item.name === name)!.id;

    // A 拖到最后
    act(() => result.current.moveCustomTo(idOf('A'), 2));
    expect(result.current.config.custom.map((item) => item.name)).toEqual(['B', 'C', 'A']);

    // C 拖到最前
    act(() => result.current.moveCustomTo(idOf('C'), 0));
    expect(result.current.config.custom.map((item) => item.name)).toEqual(['C', 'B', 'A']);

    // 越界索引自动夹到末尾，不会丢项
    act(() => result.current.moveCustomTo(idOf('C'), 99));
    expect(result.current.config.custom.map((item) => item.name)).toEqual(['B', 'A', 'C']);

    // 大类同样按索引移动
    const first = result.current.config.groupOrder[0] ?? 'doc';
    act(() => result.current.moveGroupTo(first, 3));
    const visible = result.current.config.groupOrder;
    expect(visible[3]).toBe(first);
    expect(new Set(visible).size).toBe(visible.length);
  });

  it('自建筛选与大类可以上下排序', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.addCustom({ name: 'A', exts: 'rp', keyword: '' }));
    act(() => result.current.addCustom({ name: 'B', exts: 'rplib', keyword: '' }));
    act(() => result.current.moveCustom(result.current.config.custom[1].id, -1));
    expect(result.current.config.custom.map((item) => item.name)).toEqual(['B', 'A']);

    act(() => result.current.moveGroup('sheet', -1));
    expect(result.current.config.groupOrder.slice(0, 2)).toEqual(['sheet', 'doc']);
  });

  it('默认不记住上次筛选；打开开关并重开后才沿用', () => {
    const first = renderHook(() => useTypeFilters());
    act(() => first.result.current.toggleExt('docx'));
    act(() => first.result.current.setScope('folders'));
    first.unmount();

    const second = renderHook(() => useTypeFilters());
    expect(second.result.current.exts).toEqual([]);
    expect(second.result.current.state.scope).toBe('files');

    act(() => second.result.current.setRemember(true));
    act(() => second.result.current.toggleExt('docx'));
    second.unmount();

    const third = renderHook(() => useTypeFilters());
    expect(third.result.current.exts).toEqual(['docx']);
    expect(third.result.current.state.scope).toBe('files');
    expect(third.result.current.restored).toBe(true);

    act(() => third.result.current.clearAll());
    expect(third.result.current.restored).toBe(false);
  });

  it('未知后缀与未知类型不改状态', () => {
    const { result } = renderHook(() => useTypeFilters());

    act(() => result.current.toggleExt(''));
    act(() => result.current.toggleSub('nope'));
    act(() => result.current.toggleGroup('nope'));

    expect(result.current.exts).toEqual([]);
  });
});
