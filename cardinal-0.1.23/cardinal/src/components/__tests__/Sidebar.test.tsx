import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../Sidebar';
import { FILE_TYPE_GROUPS, getGroupExts } from '../../constants/fileTypes';
import zhCN from '../../i18n/resources/zh-CN.json';

const tr = (key: string): string =>
  (key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zhCN) as string | undefined) ?? key;
import type { CustomFilter, FilterConfig, FilterState, SubSelection } from '../../hooks/useTypeFilters';

vi.mock('react-i18next', async () => {
  const zh = (await import('../../i18n/resources/zh-CN.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zh);
  const translate = (key: string, options?: Record<string, unknown>): string => {
    const raw = lookup(key);
    if (typeof raw !== 'string') return key;
    return raw.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (options && name in options ? String(options[name]) : match));
  };
  return { useTranslation: () => ({ t: translate }), initReactI18next: { type: '3rdParty', init: () => {} }, };
});

const DOC_GROUP = FILE_TYPE_GROUPS.find((group) => group.id === 'doc')!;

function renderSidebar(options: { state?: Partial<FilterState>; config?: Partial<FilterConfig> } = {}) {
  const state: FilterState = {
    selectedExts: new Set<string>(),
    selectedCustom: new Set<string>(),
    scope: 'files',
    advanced: {
      inPath: '',
      size: 'any',
      date: 'any',
      excludeKeywords: '',
      excludeMode: 'any',
      excludeExts: '',
    },
    remember: false,
    ...options.state,
  };
  const config: FilterConfig = { groupOrder: [], custom: [], ...options.config };
  const getSubSelection = (subId: string): SubSelection => {
    const sub = DOC_GROUP.subs.find((item) => item.id === subId);
    const exts = sub ? sub.exts : [];
    const chosen = exts.filter((ext) => state.selectedExts.has(ext));
    return {
      state: chosen.length === 0 ? 'none' : chosen.length === exts.length ? 'all' : 'some',
      chosen,
    };
  };
  const props = {
    state,
    config,
    getGroupState: (groupId: string) => {
      const exts = getGroupExts(groupId);
      const chosen = exts.filter((ext) => state.selectedExts.has(ext));
      if (chosen.length === 0) return 'none' as const;
      return chosen.length === exts.length ? ('all' as const) : ('some' as const);
    },
    getSubSelection,
    onToggleExt: vi.fn(),
    onToggleSub: vi.fn(),
    onToggleGroup: vi.fn(),
    onToggleCustom: vi.fn(),
    onSetScope: vi.fn(),
    onSetAdvanced: vi.fn(),
    onSetRemember: vi.fn(),
    onAddCustom: vi.fn(),
    onUpdateCustom: vi.fn(),
    onRemoveCustom: vi.fn(),
    onReorderGroup: vi.fn(),
    onReorderCustom: vi.fn(),
    onMoveGroup: vi.fn(),
  onMoveCustom: vi.fn(),
    onCollapse: vi.fn(),
  };
  render(<Sidebar {...props} />);
  return props;
}

describe('Sidebar：类型树', () => {
  it('每个类型都把自己的后缀摆出来，后缀本身可勾', () => {
    renderSidebar();
    const doc = screen.getByRole('region', { name: '文档' });
    for (const sub of DOC_GROUP.subs) {
      expect(within(doc).getByRole('checkbox', { name: tr(sub.labelKey) })).toBeInTheDocument();
      for (const ext of sub.exts) {
        expect(within(doc).getByRole('button', { name: `${tr(sub.labelKey)} .${ext}` })).toBeInTheDocument();
      }
    }
  });

  it('原型文件有明确归属（Axure 的 rp / rplib）', () => {
    renderSidebar();
    const proto = screen.getByRole('region', { name: '原型 / 设计' });
    expect(within(proto).getByRole('checkbox', { name: 'Axure' })).toBeInTheDocument();
    expect(within(proto).getByRole('button', { name: 'Axure .rp' })).toBeInTheDocument();
    expect(within(proto).getByRole('button', { name: 'Axure .rplib' })).toBeInTheDocument();
  });

  it('点单个后缀只回调这个后缀；点类型回调整类', () => {
    const props = renderSidebar();
    const doc = screen.getByRole('region', { name: '文档' });

    fireEvent.click(within(doc).getByRole('button', { name: 'Word .docx' }));
    expect(props.onToggleExt).toHaveBeenCalledWith('docx');

    fireEvent.click(within(doc).getByRole('checkbox', { name: 'Word' }));
    expect(props.onToggleSub).toHaveBeenCalledWith('doc.word');

    fireEvent.click(screen.getByRole('checkbox', { name: '表格' }));
    expect(props.onToggleGroup).toHaveBeenCalledWith('sheet');
  });

  it('只勾了一个后缀时，类型行是半选', () => {
    renderSidebar({ state: { selectedExts: new Set(['docx']) } });
    expect(screen.getByRole('checkbox', { name: 'Word' })).toHaveAttribute('aria-checked', 'mixed');
    expect(screen.getByRole('checkbox', { name: '文档' })).toHaveAttribute('aria-checked', 'mixed');
  });

  it('范围：仅文件 / 全部 / 仅文件夹', () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: '仅文件夹' }));
    expect(props.onSetScope).toHaveBeenCalledWith('folders');
  });

  it('更多条件默认收起，点开后才出现位置、大小、时间、排除后缀', () => {
    const props = renderSidebar();
    expect(screen.queryByLabelText('位置')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /更多条件/ }));

    fireEvent.change(screen.getByLabelText('位置'), { target: { value: '/Users/我/工作' } });
    expect(props.onSetAdvanced).toHaveBeenCalledWith({ inPath: '/Users/我/工作' });

    fireEvent.change(screen.getByLabelText('大小'), { target: { value: 'gt10mb' } });
    expect(props.onSetAdvanced).toHaveBeenCalledWith({ size: 'gt10mb' });

    fireEvent.change(screen.getByLabelText('修改时间'), { target: { value: 'pastmonth' } });
    expect(props.onSetAdvanced).toHaveBeenCalledWith({ date: 'pastmonth' });

    fireEvent.change(screen.getByLabelText('排除后缀'), { target: { value: 'bak' } });
    expect(props.onSetAdvanced).toHaveBeenCalledWith({ excludeExts: 'bak' });

    fireEvent.click(screen.getByLabelText('下次打开沿用这次筛选'));
    expect(props.onSetRemember).toHaveBeenCalledWith(true);
  });

  it('问号只讲索引范围说明，不再提供其他设置入口', () => {
    renderSidebar();
    const help = screen.getByRole('button', { name: '索引范围说明' });

    fireEvent.click(help);

    const dialog = screen.getByRole('dialog', { name: '索引范围' });
    expect(dialog.textContent).toContain('/Volumes');
    expect(dialog.textContent).toContain('/private/var');
    expect(screen.queryByRole('button', { name: '去设置里修改' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.queryByRole('dialog', { name: '索引范围' })).not.toBeInTheDocument();
  });

  it('整行都能拖：大类带排序标记，图标只是提示', () => {
    renderSidebar();
    const sheet = screen.getByRole('region', { name: '表格' });
    expect(sheet.getAttribute('data-sort-group')).toBe('sheet');
    expect(sheet.querySelector('.sb-drag')?.getAttribute('title')).toContain('任意位置拖动');
  });
});

const CUSTOM: CustomFilter = { id: 'my.1', name: 'Axure 原型', exts: ['rp', 'rplib'], keyword: '' };

describe('Sidebar：我的筛选', () => {
  it('显示名称、后缀和关键词，可勾选', () => {
    renderSidebar({ config: { custom: [{ ...CUSTOM, keyword: '原型' }] } });

    const row = screen.getByRole('checkbox', { name: 'Axure 原型' });
    expect(row.textContent).toContain('.rp');
    expect(row.textContent).toContain('.rplib');
    expect(row.textContent).toContain('文件名含「原型」');
  });

  it('已勾选的自建筛选：aria-checked 为 true，且带 is-on 类（勾号才会显示）', () => {
    renderSidebar({ config: { custom: [CUSTOM] }, state: { selectedCustom: new Set(['my.1']) } });

    const row = screen.getByRole('checkbox', { name: 'Axure 原型' });
    expect(row).toHaveAttribute('aria-checked', 'true');
    expect(row.className).toContain('is-on');
  });

  it('点自建筛选是勾上它', () => {
    const props = renderSidebar({ config: { custom: [CUSTOM] } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Axure 原型' }));
    expect(props.onToggleCustom).toHaveBeenCalledWith('my.1');
  });

  it('新建：填名称与后缀后提交', () => {
    const props = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: '新建' }));
    fireEvent.change(screen.getByLabelText('筛选名称'), { target: { value: 'Axure 原型' } });
    fireEvent.change(screen.getByLabelText('筛选后缀'), { target: { value: '.rp, rplib' } });
    fireEvent.submit(screen.getByLabelText('筛选名称').closest('form')!);

    expect(props.onAddCustom).toHaveBeenCalledWith({ name: 'Axure 原型', exts: '.rp, rplib', keyword: '' });
  });

  it('新建：什么都没填时给提示，不提交', () => {
    const props = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: '新建' }));
    fireEvent.submit(screen.getByLabelText('筛选名称').closest('form')!);

    expect(props.onAddCustom).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('至少填一项');
  });

  it('编辑、删除与排序标记', () => {
    const props = renderSidebar({ config: { custom: [CUSTOM, { ...CUSTOM, id: 'my.2', name: 'B' }] } });

    fireEvent.click(screen.getByRole('button', { name: '编辑 Axure 原型' }));
    fireEvent.change(screen.getByLabelText('筛选名称'), { target: { value: 'Axure' } });
    fireEvent.submit(screen.getByLabelText('筛选名称').closest('form')!);
    expect(props.onUpdateCustom).toHaveBeenCalledWith('my.1', {
      name: 'Axure',
      exts: '.rp .rplib',
      keyword: '',
    });

    fireEvent.click(screen.getByRole('button', { name: '删除 Axure 原型' }));
    expect(props.onRemoveCustom).toHaveBeenCalledWith('my.1');

    const firstRow = screen.getByRole('checkbox', { name: 'Axure 原型' }).closest('[data-sort-custom]');
    expect(firstRow?.getAttribute('data-sort-custom')).toBe('my.1');
  });
});

describe('Sidebar：收起', () => {
  it('右上角的收起按钮', () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: '收起筛选栏' }));
    expect(props.onCollapse).toHaveBeenCalledTimes(1);
  });
});

describe('Sidebar：拖拽排序', () => {
  const fakeRect = (el: Element, top: number, height: number): void => {
    (el as HTMLElement).getBoundingClientRect = () =>
      ({
        top,
        bottom: top + height,
        height,
        left: 0,
        right: 200,
        width: 200,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
  };

  const pointer = (
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    target: EventTarget,
    x: number,
    y: number,
  ): void => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    });
    target.dispatchEvent(event);
  };

  const setup = (): {
    props: ReturnType<typeof renderSidebar>;
    items: CustomFilter[];
  } => {
    const custom: CustomFilter[] = [
      { id: 'a', name: 'A', exts: ['rp'], keyword: '' },
      { id: 'b', name: 'B', exts: ['rplib'], keyword: '' },
      { id: 'c', name: 'C', exts: ['sketch'], keyword: '' },
    ];
    const props = renderSidebar({ config: { custom } });
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-sort-custom]'));
    rows.forEach((row, index) => fakeRect(row, index * 40, 40));
    return { props, items: custom };
  };

  it('按住整行往下拖：出现浮起态与虚线落点，松手才按落点换位', () => {
    const { props } = setup();
    const first = document.querySelector<HTMLElement>('[data-sort-custom="a"]')!;

    act(() => pointer('pointerdown', first, 10, 10));
    // 4px 之内当点击，不进入拖拽
    act(() => pointer('pointermove', window, 10, 12));
    expect(document.querySelector('.sb-drop-gap')).toBeNull();

    // 越过阈值：整行浮起，并出现落点提示
    act(() => pointer('pointermove', window, 10, 100));
    expect(first.className).toContain('is-dragging');
    expect(document.querySelector('.sb-drop-gap')).not.toBeNull();
    // 拖动过程中还没有真正换位
    expect(props.onMoveCustom).not.toHaveBeenCalled();

    act(() => pointer('pointerup', window, 10, 100));
    // 落点在第三行之前（B 中线 60 之上、C 中线 100 之上）→ 插到第 1 位
    expect(props.onMoveCustom).toHaveBeenCalledWith('a', 1);
    expect(document.querySelector('.sb-drop-gap')).toBeNull();
    expect(first.className).not.toContain('is-dragging');
  });

  it('只点击不移动：不触发排序，行内按钮照常响应', () => {
    const { props } = setup();
    const first = document.querySelector<HTMLElement>('[data-sort-custom="a"]')!;
    act(() => pointer('pointerdown', first, 10, 10));
    act(() => pointer('pointerup', window, 10, 10));
    expect(props.onMoveCustom).not.toHaveBeenCalled();

    // 点「编辑」按钮按下时，不该被当成拖拽起点
    const editBtn = within(first).getAllByRole('button')[0];
    act(() => pointer('pointerdown', editBtn, 10, 10));
    act(() => pointer('pointermove', window, 10, 120));
    expect(document.querySelector('.sb-drop-gap')).toBeNull();
  });

  it('拖到一半按 Esc 取消：不换位、状态复原', () => {
    const { props } = setup();
    const first = document.querySelector<HTMLElement>('[data-sort-custom="a"]')!;
    act(() => pointer('pointerdown', first, 10, 10));
    act(() => pointer('pointermove', window, 10, 100));
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(props.onMoveCustom).not.toHaveBeenCalled();
    expect(document.querySelector('.sb-drop-gap')).toBeNull();
  });
});
