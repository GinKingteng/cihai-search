export type SplitPathResult = {
  name: string;
  directory: string;
};

export const splitPath = (path: string | undefined): SplitPathResult => {
  if (!path) {
    return { name: '', directory: '' };
  }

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
