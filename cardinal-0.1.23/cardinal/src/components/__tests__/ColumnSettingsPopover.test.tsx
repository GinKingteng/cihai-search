import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColumnSettingsPopover } from '../ColumnSettingsPopover';
import { DEFAULT_COLUMN_CONFIG } from '../../hooks/useColumnPreferences';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }), initReactI18next: { type: '3rdParty', init: () => {} }, }));

describe('ColumnSettingsPopover', () => {
  it('点击「字段」打开弹层，显示全部字段，文件名不可隐藏', () => {
    render(
      <ColumnSettingsPopover columnConfig={DEFAULT_COLUMN_CONFIG} onChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'columnSettings.trigger' }));
    expect(screen.getByRole('dialog', { name: 'columnSettings.title' })).toBeInTheDocument();
    for (const key of DEFAULT_COLUMN_CONFIG.order) {
      expect(screen.getByLabelText(`columns.${key}`)).toBeInTheDocument();
    }
    expect(screen.getByLabelText('columns.filename')).toBeDisabled();
  });

  it('取消勾选字段 → 写入 hidden', () => {
    const onChange = vi.fn();
    render(<ColumnSettingsPopover columnConfig={DEFAULT_COLUMN_CONFIG} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'columnSettings.trigger' }));
    fireEvent.click(screen.getByLabelText('columns.extension'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_COLUMN_CONFIG,
      hidden: ['extension'],
    });
  });

  it('拖拽把手把字段从左拖到右 → 写入新顺序', () => {
    const onChange = vi.fn();
    render(
      <ColumnSettingsPopover columnConfig={DEFAULT_COLUMN_CONFIG} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'columnSettings.trigger' }));
    const rows = document.querySelectorAll('.column-settings-row');
    const firstGrip = rows[0].querySelector('.column-settings-grip') as HTMLElement;
    fireEvent.mouseDown(firstGrip);
    fireEvent.mouseEnter(rows[rows.length - 1]);
    fireEvent.mouseUp(window);
    const last = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0] as {
      order: string[];
    };
    expect(last.order[last.order.length - 1]).toBe('filename');
    expect(last.order[0]).toBe('type');
  });

  it('常驻：点击弹层外不关闭，再点「字段」按钮才收起', () => {
    render(<ColumnSettingsPopover columnConfig={DEFAULT_COLUMN_CONFIG} onChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'columnSettings.trigger' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'columnSettings.title' });
    fireEvent.mouseDown(document.body);
    fireEvent.scroll(document.body);
    expect(dialog).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog', { name: 'columnSettings.title' })).toBeNull();
  });

  it('恢复默认字段', () => {
    const onChange = vi.fn();
    render(
      <ColumnSettingsPopover
        columnConfig={{ order: ['path', 'filename', 'type', 'extension', 'fullPath', 'size', 'modified', 'created'], hidden: ['type'] }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'columnSettings.trigger' }));
    fireEvent.click(screen.getByRole('button', { name: 'columnSettings.reset' }));
    expect(onChange).toHaveBeenCalledWith(DEFAULT_COLUMN_CONFIG);
  });
});
