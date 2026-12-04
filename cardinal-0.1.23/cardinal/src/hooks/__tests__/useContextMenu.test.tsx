import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/config';
import { useContextMenu } from '../useContextMenu';

const mocks = vi.hoisted(() => ({
  invokeMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: mocks.invokeMock,
}));

vi.mock('../../utils/openResultPath', () => ({
  openResultPath: vi.fn(),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

const createEvent = () =>
  ({
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    clientX: 320,
    clientY: 240,
  }) as unknown as React.MouseEvent<HTMLElement>;

type MenuItem = { id: string; label: string; shortcut?: string; action?: () => void };

describe('useContextMenu（自绘菜单）', () => {
  beforeEach(async () => {
    mocks.invokeMock.mockClear();
    await i18n.changeLanguage('en-US');
  });

  it('多选时用复数文案，快捷键按 macOS 显示', () => {
    const { result } = renderHook(() => useContextMenu(null), { wrapper });

    act(() => result.current.showContextMenu(createEvent(), ['/a', '/b']));

    const items = result.current.menu?.items as MenuItem[];
    const copyPaths = items.find((item) => item.id === 'context_menu.copy_paths');
    expect(copyPaths?.label).toBe('Copy Paths');
    expect(copyPaths?.shortcut).toBe('⇧⌘C');
    expect(result.current.menu?.x).toBe(320);
    expect(result.current.menu?.y).toBe(240);
  });

  it('单选时用单数文案', () => {
    const { result } = renderHook(() => useContextMenu(null), { wrapper });

    act(() => result.current.showContextMenu(createEvent(), ['/a']));

    const items = result.current.menu?.items as MenuItem[];
    expect(items.find((item) => item.id === 'context_menu.copy_paths')?.label).toBe('Copy Path');
  });

  it('忽略空路径，复制的是真实目标', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { result } = renderHook(() => useContextMenu(null), { wrapper });

    act(() => result.current.showContextMenu(createEvent(), ['', '/clicked']));

    const items = result.current.menu?.items as MenuItem[];
    items.find((item) => item.id === 'context_menu.copy_paths')?.action?.();

    expect(writeText).toHaveBeenCalledWith('/clicked');
  });

  it('复制路径用换行连接；关闭菜单清空状态', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { result } = renderHook(() => useContextMenu(null), { wrapper });
    act(() => result.current.showContextMenu(createEvent(), ['/a', '/b']));

    const items = result.current.menu?.items as MenuItem[];
    items.find((item) => item.id === 'context_menu.copy_paths')?.action?.();
    expect(writeText).toHaveBeenCalledWith('/a\n/b');

    act(() => result.current.closeMenu());
    expect(result.current.menu).toBeNull();
  });
});
