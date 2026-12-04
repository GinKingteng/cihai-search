import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useIgnorePaths } from '../useIgnorePaths';

const STORAGE_KEY = 'cardinal.ignorePaths';
const EXPECTED_DEFAULT_IGNORE_PATHS = [
  '/System',
  '/usr',
  '/bin',
  '/sbin',
  '/cores',
  '/dev',
  '/net',
  '/Library/Caches',
  '/Library/Logs',
  '/Library/Developer',
  '/Library/Apple',
  '/Library/Updates',
  '/Library/PrivateFrameworks',
  '/private/var',
  '/private/tmp',
  '/Volumes',
  '~/Library/Caches',
  '~/Library/Logs',
  '~/Library/Metadata',
  '~/Library/Biome',
  '/Library/User Template',
  '/Library/Documentation',
  '/Library/Input Methods',
  '/Library/Ruby',
  '/Library/Audio',
  '/opt/homebrew',
  '~/Library/Developer',
  '~/Library/Application Support/MobileSync',
  '~/Library',
  '~/Library/Saved Application State',
  '~/Library/CloudStorage',
  '~/.Trash',
];
const flushEffects = async () => {
  await act(async () => {});
};

describe('useIgnorePaths', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hydrates from stored values and filters invalid entries', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([' /tmp ', '', 42, '   ', '/var']));
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderHook(() => useIgnorePaths());

    expect(result.current.ignorePaths).toEqual(['/tmp', '/var']);

    await flushEffects();

    const listWrites = setItemSpy.mock.calls.filter(([key]) => key === STORAGE_KEY);
    expect(listWrites).toHaveLength(0);
  });

  it('uses defaults and persists when no stored value exists', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderHook(() => useIgnorePaths());

    // 顺序不影响语义，比较集合
    expect([...result.current.ignorePaths].sort()).toEqual([...EXPECTED_DEFAULT_IGNORE_PATHS].sort());
    expect([...result.current.defaultIgnorePaths].sort()).toEqual(
      [...EXPECTED_DEFAULT_IGNORE_PATHS].sort(),
    );

    await flushEffects();

    const setIgnored = setItemSpy.mock.calls.find(([key]) => key === STORAGE_KEY);
    expect(setIgnored).toBeTruthy();
    expect(JSON.parse(String(setIgnored?.[1])).sort()).toEqual([
      ...EXPECTED_DEFAULT_IGNORE_PATHS,
    ].sort());
  });

  it('includes cache, biome, logs, metadata, and system runtime folders in default ignore paths', () => {
    const { result } = renderHook(() => useIgnorePaths());

    expect(result.current.defaultIgnorePaths).toContain('~/Library/CloudStorage');
    expect(result.current.defaultIgnorePaths).toContain('~/Library/Caches');
    expect(result.current.defaultIgnorePaths).toContain('/Library/Caches');
    expect(result.current.defaultIgnorePaths).toContain('/System');
    expect(result.current.defaultIgnorePaths).toContain('~/Library/Biome');
    expect(result.current.defaultIgnorePaths).toContain('~/Library/Logs');
    expect(result.current.defaultIgnorePaths).toContain('~/Library/Metadata');
    expect(result.current.defaultIgnorePaths).toContain('/private/var');
    expect(result.current.defaultIgnorePaths).toContain('/private/tmp');
  });

  it('keeps an empty stored array without writing defaults', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['', '   ']));
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderHook(() => useIgnorePaths());

    expect(result.current.ignorePaths).toEqual([]);

    await flushEffects();

    const listWrites = setItemSpy.mock.calls.filter(([key]) => key === STORAGE_KEY);
    expect(listWrites).toHaveLength(0);
  });

  it('cleans and persists updates', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderHook(() => useIgnorePaths());

    await flushEffects();

    act(() => {
      result.current.setIgnorePaths([' /tmp ', '', '/var', '   ']);
    });

    expect(result.current.ignorePaths).toEqual(['/tmp', '/var']);
    expect(setItemSpy).toHaveBeenCalledWith(STORAGE_KEY, JSON.stringify(['/tmp', '/var']));
  });

  it('falls back to defaults when stored JSON is invalid', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.localStorage.setItem(STORAGE_KEY, '{');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderHook(() => useIgnorePaths());

    expect(result.current.ignorePaths).toEqual(result.current.defaultIgnorePaths);

    await flushEffects();

    expect(setItemSpy).toHaveBeenCalledWith(
      STORAGE_KEY,
      JSON.stringify(result.current.defaultIgnorePaths),
    );
    warnSpy.mockRestore();
  });
});
