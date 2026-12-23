import { describe, expect, it } from 'vitest';
import {
  classifyExcludedPaths,
  findScopeConflicts,
  getSearchScopeKind,
  isIgnoreMarkerLine,
  isPathInsideScope,
  isSameScopePath,
  scopeIncludesHome,
  scopeIncludesLibrary,
} from '../ignoreScope';

const HOME = '/Users/me';

describe('搜索范围的三种场景', () => {
  it('~ 是主目录，/ 是整台 Mac，其余是指定文件夹', () => {
    expect(getSearchScopeKind('~')).toBe('home');
    expect(getSearchScopeKind('~/')).toBe('home');
    expect(getSearchScopeKind('/', HOME)).toBe('disk');
    expect(getSearchScopeKind(HOME, HOME)).toBe('home');
    expect(getSearchScopeKind(`${HOME}/`, HOME)).toBe('home');
    expect(getSearchScopeKind('~/Documents', HOME)).toBe('custom');
    expect(getSearchScopeKind(`${HOME}/Documents`, HOME)).toBe('custom');
    expect(getSearchScopeKind('/Volumes/Data', HOME)).toBe('custom');
    expect(getSearchScopeKind('', HOME)).toBe('custom');
  });

  it('~ 与 /Users/me 都指向同一个主目录', () => {
    expect(isSameScopePath('~', HOME, HOME)).toBe(true);
    expect(isSameScopePath('~/Library', `${HOME}/Library/`, HOME)).toBe(true);
    expect(isSameScopePath('~/Library', `${HOME}/Library`, null)).toBe(false);
    expect(isSameScopePath('~/Library', '/Library', HOME)).toBe(false);
  });
});

describe('范围覆盖关系', () => {
  it('覆盖主目录：~、/、主目录本身及其上级目录', () => {
    expect(scopeIncludesHome('~')).toBe(true);
    expect(scopeIncludesHome('/', null)).toBe(true);
    expect(scopeIncludesHome(HOME, HOME)).toBe(true);
    expect(scopeIncludesHome('/Users', HOME)).toBe(true);
    expect(scopeIncludesHome('~', HOME)).toBe(true);
    expect(scopeIncludesHome('~/Documents', HOME)).toBe(false);
    expect(scopeIncludesHome(`${HOME}/Documents`, HOME)).toBe(false);
    expect(scopeIncludesHome('/Volumes/Data', HOME)).toBe(false);
    expect(scopeIncludesHome('/Users/me', null)).toBe(false);
  });

  it('覆盖 ~/Library：~、/、~/Library 及其下/上级路径', () => {
    expect(scopeIncludesLibrary('~')).toBe(true);
    expect(scopeIncludesLibrary('/', null)).toBe(true);
    expect(scopeIncludesLibrary('~/Library')).toBe(true);
    expect(scopeIncludesLibrary(`${HOME}/Library`, HOME)).toBe(true);
    expect(scopeIncludesLibrary('~/Library/Application Support', HOME)).toBe(true);
    expect(scopeIncludesLibrary('/Users', HOME)).toBe(true);
    expect(scopeIncludesLibrary('~/Documents', HOME)).toBe(false);
    expect(scopeIncludesLibrary(`${HOME}/Documents`, HOME)).toBe(false);
    expect(scopeIncludesLibrary('~/LibraryFoo', HOME)).toBe(false);
    expect(scopeIncludesLibrary('/Volumes/Data', HOME)).toBe(false);
    expect(scopeIncludesLibrary('/Library', HOME)).toBe(false);
  });

  it('父子判断不会把 /Users/me2 错当成 /Users/me 的子目录', () => {
    expect(isPathInsideScope('/Users/me', '/Users/me2', HOME)).toBe(false);
    expect(isPathInsideScope('/Users/me', '/Users/me/Library', HOME)).toBe(true);
    expect(isPathInsideScope('~', '~/Documents', null)).toBe(true);
    expect(isPathInsideScope('~/Library', '~/Library/Caches', null)).toBe(true);
    expect(isPathInsideScope('/', '~/Library', null)).toBe(true);
  });
});

describe('排除路径的生效 / 不影响 / 冲突', () => {
  it('排除路径等于或包含整个搜索根时判为冲突，范围外的标为不影响结果', () => {
    const statuses = classifyExcludedPaths(
      ['~', `${HOME}/Documents/tmp`, '/System', `${HOME}/Documents2`],
      '~/Documents',
      HOME,
    );
    expect(statuses).toEqual([
      { path: '~', status: 'conflict' },
      { path: `${HOME}/Documents/tmp`, status: 'effective' },
      { path: '/System', status: 'outside' },
      { path: `${HOME}/Documents2`, status: 'outside' },
    ]);
  });

  it('范围本身就是 ~/Library 时，默认排除项 ~/Library 会排除全部范围', () => {
    expect(findScopeConflicts(['~/Library', '~/Library/Caches'], '~/Library', HOME).map((i) => i.path)).toEqual([
      '~/Library',
    ]);
    expect(findScopeConflicts(['~/Library', '~/Library/Caches'], '~/Library/Caches', HOME).map((i) => i.path)).toEqual([
      '~/Library',
      '~/Library/Caches',
    ]);
  });

  it('指定的文件夹落在 /Volumes 内：/Volumes 排除全部范围，/System 不影响结果', () => {
    const statuses = classifyExcludedPaths(['/Volumes', '/System'], '/Volumes/MyDisk', HOME);
    expect(statuses).toEqual([
      { path: '/Volumes', status: 'conflict' },
      { path: '/System', status: 'outside' },
    ]);
    expect(findScopeConflicts(['/Volumes', '/System'], '/Volumes/MyDisk', HOME)).toHaveLength(1);
  });

  it('整台 Mac：~/Library 与 /System 都属于范围内；根 / 本身才是冲突', () => {
    const statuses = classifyExcludedPaths(['~/Library', '/System', '/'], '/', HOME);
    expect(statuses.map((i) => i.status)).toEqual(['effective', 'effective', 'conflict']);
    const withoutHome = classifyExcludedPaths(['~/Library', '/Volumes'], '/', null);
    expect(withoutHome.map((i) => i.status)).toEqual(['effective', 'effective']);
  });

  it('#blk: 与 #chat:off 等内部标记不是路径', () => {
    expect(isIgnoreMarkerLine('#blk:.tmp,.bak')).toBe(true);
    expect(isIgnoreMarkerLine('  #chat:off')).toBe(true);
    expect(isIgnoreMarkerLine('~/Library')).toBe(false);
    expect(isIgnoreMarkerLine('/System')).toBe(false);
  });
});
