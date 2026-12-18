import { invoke } from '@tauri-apps/api/core';
import i18n from '../i18n/config';

export type SubdirEntry = {
  name: string;
  path: string;
};

// 列某个目录下的一级子目录（文件夹树逐级展开用）
export async function listSubdirectories(path: string): Promise<SubdirEntry[]> {
  return invoke<SubdirEntry[]>('list_subdirectories', { path });
}

export function parentOf(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : trimmed.slice(0, index);
}

export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/') {
    return i18n.t('folderTree.wholeDisk');
  }
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
}

// 把路径拆成面包屑：/Users/a/b → ['/', '/Users', '/Users/a', '/Users/a/b']
export function breadcrumbOf(path: string): Array<{ label: string; path: string }> {
  const trimmed = path.replace(/\/+$/, '');
  if (!trimmed || trimmed === '/') {
    return [{ label: i18n.t('folderTree.wholeDisk'), path: '/' }];
  }
  const parts = trimmed.split('/').filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [
    { label: i18n.t('folderTree.wholeDisk'), path: '/' },
  ];
  let acc = '';
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}
