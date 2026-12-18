import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TypeFilterBar, type TypeFilterBarProps } from '../TypeFilterBar';
import type { ActiveCondition } from '../../hooks/useTypeFilters';

vi.mock('react-i18next', async () => {
  const zh = (await import('../../i18n/resources/zh-CN.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zh);
  const translate = (key: string, options?: Record<string, unknown>): string => {
    const raw = lookup(key);
    if (typeof raw !== 'string') return key;
    return raw.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (options && name in options ? String(options[name]) : match));
  };
  return { useTranslation: () => ({ t: translate }), initReactI18next: { type: '3rdParty', init: () => {} } };
});

function condition(label: string): ActiveCondition {
  return { key: label, label, remove: vi.fn() };
}

function renderBar(overrides: Partial<TypeFilterBarProps> = {}) {
  const props: TypeFilterBarProps = {
    conditions: [],
    sidebarCollapsed: false,
    restored: false,
    onDismissRestored: vi.fn(),
    onClearAll: vi.fn(),
    onShowSidebar: vi.fn(),
    ...overrides,
  };
  render(<TypeFilterBar {...props} />);
  return props;
}

describe('TypeFilterBar', () => {
  it('没加条件时只写一句说明，保持高度稳定', () => {
    renderBar();
    expect(screen.queryByRole('button', { name: '清除' })).toBeNull();
    expect(screen.getByText('未加筛选条件')).toBeInTheDocument();
  });

  it('条件逐个显示，点 × 只移除这一条', () => {
    const first = condition('文档 · Word');
    renderBar({ conditions: [first, condition('图片 · 位图')] });

    fireEvent.click(screen.getByRole('button', { name: /文档 · Word/ }));
    expect(first.remove).toHaveBeenCalledTimes(1);
  });

  it('超过 4 个条件：展开时写「等 N 项」，收起时变「更多」并打开筛选栏', () => {
    const conditions = ['A', 'B', 'C', 'D', 'E'].map(condition);
    const first = render(
      <TypeFilterBar
        conditions={conditions}
        sidebarCollapsed={false}
        restored={false}
        onDismissRestored={vi.fn()}
        onClearAll={vi.fn()}
        onShowSidebar={vi.fn()}
      />,
    );
    expect(screen.getByText('等 1 项')).toBeInTheDocument();
    first.unmount();

    const onShowSidebar = vi.fn();
    render(
      <TypeFilterBar
        conditions={conditions}
        sidebarCollapsed
        restored={false}
        onDismissRestored={vi.fn()}
        onClearAll={vi.fn()}
        onShowSidebar={onShowSidebar}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(onShowSidebar).toHaveBeenCalledTimes(1);
  });

  it('有筛选时出现「清除」，一次回调清空', () => {
    const props = renderBar({ conditions: [condition('PDF')] });
    fireEvent.click(screen.getByRole('button', { name: '清除' }));
    expect(props.onClearAll).toHaveBeenCalledTimes(1);
  });

  it('筛选栏收起时出现「筛选」按钮', () => {
    const props = renderBar({ sidebarCollapsed: true });
    fireEvent.click(screen.getByRole('button', { name: '筛选' }));
    expect(props.onShowSidebar).toHaveBeenCalled();
  });

  it('筛选栏展开时没有「筛选」按钮', () => {
    renderBar();
    expect(screen.queryByRole('button', { name: '筛选' })).toBeNull();
  });

  it('沿用上次筛选时给一句提示，点掉不影响条件', () => {
    const props = renderBar({ conditions: [condition('PDF')], restored: true });
    fireEvent.click(screen.getByRole('button', { name: '已沿用上次筛选' }));
    expect(props.onDismissRestored).toHaveBeenCalledTimes(1);
    expect(props.onClearAll).not.toHaveBeenCalled();
  });

  it('条件文字就是条件本身（不编数字）', () => {
    renderBar({ conditions: [condition('Axure 原型'), condition('大于 10 MB')] });
    expect(screen.getByRole('button', { name: /Axure 原型/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /大于 10 MB/ })).toBeInTheDocument();
  });
});
