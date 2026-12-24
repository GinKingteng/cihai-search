import { isWindowsPlatform } from './platform';

export type SplitPathResult = {
  name: string;
  directory: string;
};

export const isRootPath = (value: string): boolean =>
  value === '/' || /^[A-Za-z]:[\\/]$/.test(value);

export const splitPath = (path: string | undefined): SplitPathResult => {
  if (!path) {
    return { name: '', directory: '' };
  }

  if (!isWindowsPlatform()) {
    if (path === '/') {
      return { name: '/', directory: '/' };
    }
    const slashIndex = path.lastIndexOf('/');
    if (slashIndex === -1) {
      return { name: path, directory: '' };
    }
    const directory = path.slice(0, slashIndex) || '/';
    const name = path.slice(slashIndex + 1);
    return { name, directory };
  }

  const normalized = path.replace(/\\/g, '/');
  if (/^[A-Za-z]:\/$/.test(normalized)) {
    return { name: normalized.slice(0, 2), directory: normalized };
  }
  const trimmed = normalized.replace(/\/+$/, '');
  const slashIndex = trimmed.lastIndexOf('/');
  if (slashIndex === -1) {
    return { name: trimmed, directory: '' };
  }
  const directory = trimmed.slice(0, slashIndex) || '/';
  const name = trimmed.slice(slashIndex + 1);
  return {
    name,
    directory: /^[A-Za-z]:$/.test(directory) ? `${directory}/` : directory,
  };
};

// 提取扩展名（不含点，转小写）；dotfile 和末尾的点不算扩展名
export const getFileExtension = (name: string): string => {
  if (!name) {
    return '';
  }
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === name.length - 1) {
    return '';
  }
  return name.slice(dotIndex + 1).toLowerCase();
};
