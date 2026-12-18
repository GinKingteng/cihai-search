import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExcludeControl } from '../ExcludeControl';
import type { ExcludeMode } from '../../hooks/useTypeFilters';
import '../../i18n/config';

describe('ExcludeControl（关键字排除）', () => {
  it('默认收起，点开出现输入框和说明', () => {
    render(<ExcludeControl value="" mode="any" onChange={vi.fn()} onModeChange={vi.fn()} />);

    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /排除/ }));

    expect(screen.getByRole('dialog', { name: '排除设置' })).toBeInTheDocument();
    expect(screen.getByLabelText('排除关键词')).toBeInTheDocument();
    expect(screen.getByText(/含其中任意一个词的文件都会排除/)).toBeInTheDocument();
  });

  it('输入直接回传，多个词按分隔符计数', () => {
    const onChange = vi.fn();
    render(<ExcludeControl value="" mode="any" onChange={onChange} onModeChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /排除/ }));
    fireEvent.change(screen.getByLabelText('排除关键词'), { target: { value: '备份' } });

    expect(onChange).toHaveBeenCalledWith('备份');
  });

  it('已有排除词时按钮上显示数量，可一键清空', () => {
    const onChange = vi.fn();
    render(<ExcludeControl value="备份, 副本、草稿" mode="any" onChange={onChange} onModeChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: /排除 3/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /排除 3/ }));
    fireEvent.click(screen.getByRole('button', { name: '清空排除' }));

    expect(onChange).toHaveBeenCalledWith('');
  });

  it('Esc 关闭', () => {
    render(<ExcludeControl value="" mode="any" onChange={vi.fn()} onModeChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /排除/ }));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ExcludeControl 的排除方式', () => {
  it('可以在「任一」和「全部」之间切换', () => {
    const onModeChange = vi.fn();
    render(<ExcludeControl value="备份, 副本" mode="any" onChange={vi.fn()} onModeChange={onModeChange} />);

    fireEvent.click(screen.getByRole('button', { name: /排除 2/ }));
    expect(screen.getByRole('button', { name: '命中任一就排除' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '全部命中才排除' }));
    expect(onModeChange).toHaveBeenCalledWith('all');
  });

  it('全部命中时说明文字跟着变', () => {
    render(<ExcludeControl value="备份, 副本" mode="all" onChange={vi.fn()} onModeChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /排除 2/ }));
    expect(screen.getByText(/只有同时含这两个词的文件才排除/)).toBeInTheDocument();
  });
});
