import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n/config';
import StatusBar from '../components/StatusBar';
import { FolderPathBar } from '../components/FolderPathBar';
import { FolderTree } from '../components/FolderTree';
import { PermissionOverlay } from '../components/PermissionOverlay';
import { ExcludeControl } from '../components/ExcludeControl';
import { TypeFilterBar } from '../components/TypeFilterBar';
import { StateDisplay } from '../components/StateDisplay';
import { Sidebar } from '../components/Sidebar';
import { PreferencesOverlay } from '../components/PreferencesOverlay';
import { FILE_TYPE_GROUPS } from '../constants/fileTypes';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../components/ThemeSwitcher', () => ({ __esModule: true, default: () => <div /> }));
vi.mock('../utils/folderTree', async () => {
  const actual = await vi.importActual<typeof import('../utils/folderTree')>('../utils/folderTree');
  return { ...actual, listSubdirectories: vi.fn().mockResolvedValue([{ name: 'Users', path: '/Users' }]) };
});

function assertNoCjk(container: HTMLElement): void {
  const attrs = Array.from(container.querySelectorAll('*')).flatMap((el) =>
    ['aria-label', 'title', 'placeholder', 'alt'].map((attr) => el.getAttribute(attr) || ''),
  );
  const combined = `${container.textContent || ''}\n${attrs.join('\n')}`.replace(/简体中文|繁體中文|日本語/g, '');
  const hits = combined.match(/[\u4e00-\u9fff]+/g);
  expect(hits, hits ? `CJK hits: ${hits.join(' | ')}` : '').toBeNull();
}

const DOC_GROUP = FILE_TYPE_GROUPS.find((g) => g.id === 'doc')!;

describe('English UI has no Chinese residue', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US');
  });
  afterAll(async () => {
    await i18n.changeLanguage('zh-CN');
  });

  it('StatusBar / FolderPathBar / FolderTree / PermissionOverlay / ExcludeControl / TypeFilterBar / StateDisplay', async () => {
    const status = render(
      <StatusBar scannedFiles={1234567} lifecycleState="Ready" searchDurationMs={120} resultCount={23456} selectedCount={2} searching={false} onPreview={vi.fn()} onCopyPaths={vi.fn()} permissionWarning={{ label: 'Full Disk Access is off', actionLabel: 'Open Settings', onAction: vi.fn() }} />,
    );
    assertNoCjk(status.container);

    const path = render(<FolderPathBar scopedPath="/Users/me/Work" onChange={vi.fn()} onExit={vi.fn()} isFavorite={false} onToggleFavorite={vi.fn()} />);
    assertNoCjk(path.container);

    const tree = render(<FolderTree rootName="Macintosh HD" scopedPath="" onSelect={vi.fn()} onCollapse={vi.fn()} favorites={[{ path: '/Users/me', name: 'me' }]} onRemoveFavorite={vi.fn()} />);
    await waitFor(() => expect(tree.container.textContent).toContain('Users'));
    assertNoCjk(tree.container);

    const perm = render(<PermissionOverlay title="Full Disk Access" description="desc" steps={['one']} statusMessage={null} onRequestPermission={vi.fn()} disabled={false} actionLabel="Open Settings" onLater={vi.fn()} laterLabel="Later" onRecheck={vi.fn()} recheckLabel="Recheck" autoHint="auto" />);
    assertNoCjk(perm.container);

    const excl = render(<ExcludeControl value="backup, copy" mode="any" onChange={vi.fn()} onModeChange={vi.fn()} />);
    fireEvent.click(excl.container.querySelector('.exclude__btn')!);
    assertNoCjk(document.body);

    const filter = render(<TypeFilterBar conditions={[{ key: 'a', label: 'PDF', remove: vi.fn() }]} sidebarCollapsed={false} restored onDismissRestored={vi.fn()} onClearAll={vi.fn()} onShowSidebar={vi.fn()} />);
    assertNoCjk(filter.container);

    const state = render(<StateDisplay state="empty" message="No matches" hasTypeFilters onClearTypeFilters={vi.fn()} />);
    assertNoCjk(state.container);
    cleanup();
  });

  it('Sidebar', () => {
    const state = {
      selectedExts: new Set<string>(),
      selectedCustom: new Set<string>(),
      scope: 'files' as const,
      advanced: { inPath: '/Users/me', size: 'gt100mb' as const, date: 'today' as const, excludeKeywords: 'backup', excludeMode: 'any' as const, excludeExts: 'bak' },
      remember: false,
    };
    const props: any = {
      state,
      config: { groupOrder: [], custom: [] },
      getGroupState: () => 'none' as const,
      getSubSelection: (_subId: string) => ({ state: 'none' as const, chosen: [] as string[] }),
      onToggleExt: vi.fn(), onToggleSub: vi.fn(), onToggleGroup: vi.fn(), onToggleCustom: vi.fn(), onSetScope: vi.fn(), onSetAdvanced: vi.fn(), onSetRemember: vi.fn(), onAddCustom: vi.fn(), onUpdateCustom: vi.fn(), onRemoveCustom: vi.fn(), onReorderGroup: vi.fn(), onReorderCustom: vi.fn(), onMoveGroup: vi.fn(), onMoveCustom: vi.fn(), onOpenPreferences: vi.fn(), onCollapse: vi.fn(),
    };
    const view = render(<Sidebar {...props} />);
    assertNoCjk(view.container);
    fireEvent.click(view.container.querySelector('.sb-help')!);
    assertNoCjk(document.body);
    cleanup();
  });

  it('PreferencesOverlay all sections', () => {
    const baseProps: any = {
      open: true, onClose: vi.fn(), sortThreshold: 200, defaultSortThreshold: 100, onSortThresholdChange: vi.fn(), trayIconEnabled: false, onTrayIconEnabledChange: vi.fn(), watchRoot: '/old/root', defaultWatchRoot: '/default/root', ignorePaths: ['/ignore/a'], defaultIgnorePaths: ['/default/ignore'], onReset: vi.fn(), themeResetToken: 0, onWatchConfigChange: vi.fn(), scannedFiles: 409192, excludeExts: '', onExcludeExtsChange: vi.fn(),
    };
    const view = render(<PreferencesOverlay {...baseProps} />);
    assertNoCjk(view.container);
    let clicked = 0;
    for (const label of ['General', 'Index', 'Shortcuts', 'Changelog', 'About']) {
      const btn = Array.from(view.container.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
      expect(btn, `section button ${label}`).toBeTruthy();
      fireEvent.click(btn!);
      assertNoCjk(view.container);
      clicked += 1;
    }
    expect(clicked).toBe(5);
    cleanup();
  });
});
