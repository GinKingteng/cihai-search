import { useCallback, useEffect, useState } from 'react';

export type FavoriteFolder = { path: string; name: string };

const STORAGE_KEY = 'fs.favoriteFolders.v1';
const MAX_FAVORITES = 12;

function readFavorites(): FavoriteFolder[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((item): item is FavoriteFolder => {
        const record = item as Record<string, unknown> | null;
        return Boolean(record && typeof record.path === 'string' && typeof record.name === 'string');
      })
      .slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

// 常用文件夹：下次进「按文件夹」时直接出现在树顶部，不用逐级展开
export function useFolderFavorites() {
  const [favorites, setFavorites] = useState<FavoriteFolder[]>(readFavorites);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      /* 存不下就算了，不影响使用 */
    }
  }, [favorites]);

  const addFavorite = useCallback((folder: FavoriteFolder) => {
    setFavorites((prev) => {
      if (!folder.path || prev.some((item) => item.path === folder.path)) {
        return prev;
      }
      return [folder, ...prev].slice(0, MAX_FAVORITES);
    });
  }, []);

  const removeFavorite = useCallback((path: string) => {
    setFavorites((prev) => prev.filter((item) => item.path !== path));
  }, []);

  const isFavorite = useCallback(
    (path: string) => favorites.some((item) => item.path === path),
    [favorites],
  );

  return { favorites, addFavorite, removeFavorite, isFavorite };
}
