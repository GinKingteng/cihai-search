import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFolderFavorites } from '../useFolderFavorites';

describe('useFolderFavorites', () => {
  beforeEach(() => window.localStorage.clear());

  it('加入常用并持久化，重复加入不新增', () => {
    const first = renderHook(() => useFolderFavorites());
    act(() => first.result.current.addFavorite({ path: '/Users/me/工作', name: '工作' }));
    expect(first.result.current.favorites).toHaveLength(1);
    expect(first.result.current.isFavorite('/Users/me/工作')).toBe(true);

    act(() => first.result.current.addFavorite({ path: '/Users/me/工作', name: '工作' }));
    expect(first.result.current.favorites).toHaveLength(1);
    first.unmount();

    const second = renderHook(() => useFolderFavorites());
    expect(second.result.current.favorites[0]?.path).toBe('/Users/me/工作');
  });

  it('可以移除', () => {
    const { result } = renderHook(() => useFolderFavorites());
    act(() => result.current.addFavorite({ path: '/a', name: 'a' }));
    act(() => result.current.removeFavorite('/a'));
    expect(result.current.favorites).toHaveLength(0);
  });
});
