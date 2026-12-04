import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FolderPathBar } from '../FolderPathBar';

describe('FolderPathBar（访达式路径栏）', () => {
  it('按层级展开路径，点某一级就跳到那一级', () => {
    const onChange = vi.fn();
    render(<FolderPathBar scopedPath="/Users/me/工作" onChange={onChange} onExit={vi.fn()} isFavorite={false} onToggleFavorite={vi.fn()} />);

    expect(screen.getByRole('button', { name: /整块磁盘/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Users/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /me/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Users/ }));
    expect(onChange).toHaveBeenCalledWith('/Users');
  });

  it('「全盘」退出文件夹模式', () => {
    const onExit = vi.fn();
    render(<FolderPathBar scopedPath="/Users" onChange={vi.fn()} onExit={onExit} isFavorite={false} onToggleFavorite={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '全盘' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('上一级回到父目录', () => {
    const onChange = vi.fn();
    render(<FolderPathBar scopedPath="/Users/me/工作" onChange={onChange} onExit={vi.fn()} isFavorite={false} onToggleFavorite={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '上一级' }));
    expect(onChange).toHaveBeenCalledWith('/Users/me');
  });
});
