/**
 * 搜索范围（watchRoot）与排除路径之间的关系判断。
 *
 * 排除清单里的路径可以写成 `~/Library` 这种相对主目录的形式，也可以写成
 * `/Users/me/Library` 这种绝对形式（系统目录选择器返回的就是绝对路径）。
 * 因此带上 home（真实主目录）就能把两种写法归一到同一套比较上；拿不到 home 时
 * 只做保守的同写法比较。
 */

/** 忽略清单里形如 #blk: / #chat:off 的内部指令行，不是路径。 */
import { isWindowsPlatform } from './platform';

export const isIgnoreMarkerLine = (line: string): boolean => line.trim().startsWith('#');

/** 归一化到可比较形式：展开 ~、合并重复斜杠、去掉末尾斜杠（根目录除外）。 */
export const normalizeScopePath = (input: string, home?: string | null): string => {
  let value = input.trim();
  if (!value) {
    return '';
  }
  if (home) {
    const homeClean = home.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (homeClean) {
      if (value === '~') {
        value = homeClean;
      } else if (value.startsWith('~/') || value.startsWith('~\\')) {
        value = `${homeClean}/${value.slice(2)}`;
      }
    }
  }
  value = value.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (value.length > 1) {
    value = value.replace(/\/+$/, '');
  }
  if (isWindowsPlatform() && /^[A-Za-z]:/.test(value)) {
    value = value.slice(0, 2).toLowerCase() + value.slice(2);
  }
  return value;
};

/** 两个写法是否指向同一个路径（如 `~/Library` 与 `/Users/me/Library`）。 */
export const isSameScopePath = (left: string, right: string, home?: string | null): boolean => {
  const a = normalizeScopePath(left, home);
  const b = normalizeScopePath(right, home);
  if (a.length === 0 || b.length === 0) return false;
  return isWindowsPlatform() ? a.toLowerCase() === b.toLowerCase() : a === b;
};

/** child 是否等于 parent 或位于 parent 之下。 */
export const isPathInsideScope = (
  parent: string,
  child: string,
  home?: string | null,
): boolean => {
  const p = normalizeScopePath(parent, home);
  const c = normalizeScopePath(child, home);
  if (!p || !c) {
    return false;
  }
  if (p === c) {
    return true;
  }
  if (p === '/') {
    return c.startsWith('/') || c === '~' || c.startsWith('~/');
  }
  if (/^[A-Za-z]:$/.test(p)) {
    return c.toLowerCase().startsWith(`${p.toLowerCase()}/`);
  }
  const pCmp = isWindowsPlatform() ? p.toLowerCase() : p;
  const cCmp = isWindowsPlatform() ? c.toLowerCase() : c;
  return cCmp.startsWith(`${pCmp}/`);
};

export type SearchScopeKind = 'home' | 'disk' | 'custom';

/** 把当前根路径归类到三种场景：主目录 / 整台 Mac / 指定文件夹。 */
export const getSearchScopeKind = (
  watchRoot: string,
  home?: string | null,
): SearchScopeKind => {
  const root = normalizeScopePath(watchRoot, home);
  if (!root) {
    return 'custom';
  }
  if (root === '/' || /^[A-Za-z]:$/.test(root)) {
    return 'disk';
  }
  if (root === '~') {
    return 'home';
  }
  if (home) {
    const homePath = normalizeScopePath(home, home);
    if (homePath && root === homePath) {
      return 'home';
    }
  }
  return 'custom';
};

/** 搜索范围是否覆盖（包含）主目录。 */
export const scopeIncludesHome = (watchRoot: string, home?: string | null): boolean => {
  const root = normalizeScopePath(watchRoot, home);
  if (!root) {
    return false;
  }
  if (root === '/' || root === '~' || /^[A-Za-z]:$/.test(root)) {
    return true;
  }
  if (home) {
    const homePath = normalizeScopePath('~', home);
    if (homePath !== '~') {
      return isPathInsideScope(root, homePath, home);
    }
  }
  return false;
};

/**
 * 搜索范围是否与 ~/Library 有交集（决定「跳过 ~/Library」开关是否可用）。
 * 范围覆盖整个 ~/Library 时要能排除它；范围本身就在 ~/Library 里面时，
 * 开启这一项会排除全部范围（由冲突提示拦截），所以开关同样要可用，才能关掉它。
 */
export const scopeIncludesLibrary = (watchRoot: string, home?: string | null): boolean => {
  const root = normalizeScopePath(watchRoot, home);
  if (!root) {
    return false;
  }
  if (root === '/' || root === '~') {
    return true;
  }
  const skipRel = isWindowsPlatform() ? '~/AppData' : '~/Library';
  const library = normalizeScopePath(skipRel, home);
  if (library === skipRel) {
    // 拿不到主目录时只能按 ~ 相对写法比较
    if (root === skipRel) {
      return true;
    }
    if (!root.startsWith('~/')) {
      return false;
    }
    return (
      isPathInsideScope(root, skipRel, home) ||
      isPathInsideScope(skipRel, root, home)
    );
  }
  return (
    isPathInsideScope(root, library, home) || isPathInsideScope(library, root, home)
  );
};

export type ExcludedPathStatus = 'conflict' | 'outside' | 'effective';

export type ClassifiedExcludedPath = {
  path: string;
  /** conflict: 会排除整个搜索范围；outside: 不在范围内、不影响结果；effective: 正常生效 */
  status: ExcludedPathStatus;
};

export const classifyExcludedPaths = (
  paths: string[],
  watchRoot: string,
  home?: string | null,
): ClassifiedExcludedPath[] => {
  const root = watchRoot.trim();
  return paths.map((path) => {
    if (isPathInsideScope(path, root, home)) {
      return { path, status: 'conflict' };
    }
    if (!isPathInsideScope(root, path, home)) {
      return { path, status: 'outside' };
    }
    return { path, status: 'effective' };
  });
};

/** 会排除全部搜索范围的排除项（保存前必须解决）。 */
export const findScopeConflicts = (
  paths: string[],
  watchRoot: string,
  home?: string | null,
): ClassifiedExcludedPath[] =>
  classifyExcludedPaths(paths, watchRoot, home).filter((item) => item.status === 'conflict');
