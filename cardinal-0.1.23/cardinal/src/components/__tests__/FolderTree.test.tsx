import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FolderTree } from '../FolderTree';

const mocks = vi.hoisted(() => ({ listSubdirectories: vi.fn() }));

vi.mock('../../utils/folderTree', async () => {
  const actual = await vi.importActual<typeof import('../../utils/folderTree')>('../../utils/folderTree');
  return { ...actual, listSubdirectories: mocks.listSubdirectories };
});

describe('FolderTree（访达式文件夹树）', () => {
  it('根节点是启动磁盘名，默认展开一级', async () => {
    mocks.listSubdirectories.mockResolvedValue([
      { name: 'Users', path: '/Users' },
      { name: 'Applications', path: '/Applications' },
    ]);

    render(<FolderTree rootName="Macintosh HD" scopedPath="" onSelect={vi.fn()} onCollapse={vi.fn()} favorites={[]} onRemoveFavorite={vi.fn()} />);

    expect(screen.getByText('Macintosh HD')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Users')).toBeInTheDocument());
    expect(screen.getByText('Applications')).toBeInTheDocument();
    expect(mocks.listSubdirectories).toHaveBeenCalledWith('/');
  });

  it('点一个收起的文件夹：既选中，也自动展开让用户看到里面', async () => {
    mocks.listSubdirectories.mockImplementation(async (path: string) => {
      if (path === '/') return [{ name: 'Users', path: '/Users' }];
      if (path === '/Users') return [{ name: 'jianqingteng', path: '/Users/jianqingteng' }];
      return [];
    });

    const onSelect = vi.fn();
    render(<FolderTree rootName="Macintosh HD" scopedPath="" onSelect={onSelect} onCollapse={vi.fn()} favorites={[]} onRemoveFavorite={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('Users')).toBeInTheDocument());
    // 默认是收起的
    expect(screen.queryByText('jianqingteng')).toBeNull();

    fireEvent.click(screen.getByText('Users'));

    expect(onSelect).toHaveBeenCalledWith('/Users');
    await waitFor(() => expect(screen.getByText('jianqingteng')).toBeInTheDocument());
  });

  it('箭头可以单独展开/收起，不影响选中项', async () => {
    mocks.listSubdirectories.mockImplementation(async (path: string) => {
      if (path === '/') return [{ name: 'Users', path: '/Users' }];
      if (path === '/Users') return [{ name: 'jianqingteng', path: '/Users/jianqingteng' }];
      return [];
    });

    const onSelect = vi.fn();
    render(<FolderTree rootName="Macintosh HD" scopedPath="" onSelect={onSelect} onCollapse={vi.fn()} favorites={[]} onRemoveFavorite={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('Users')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '展开 Users' }));
    await waitFor(() => expect(screen.getByText('jianqingteng')).toBeInTheDocument());
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '收起 Users' }));
    expect(screen.queryByText('jianqingteng')).toBeNull();
  });
});
