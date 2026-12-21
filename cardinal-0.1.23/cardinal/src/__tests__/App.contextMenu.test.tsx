import { fireEvent, render, screen } from '@testing-library/react';
import { forwardRef } from 'react';
import type { CSSProperties } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

const mocks = vi.hoisted(() => ({
  showFilesContextMenu: vi.fn(),
  showEventsContextMenu: vi.fn(),
  selectSingleRow: vi.fn(),
  useContextMenuMock: vi.fn(),
}));

const testState = vi.hoisted(() => ({
  activeTab: 'files' as 'files' | 'events',
  selectedIndices: [0] as number[],
  selectedPaths: ['/stale-a', '/stale-b'] as string[],
}));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: 'en-US',
      changeLanguage: vi.fn().mockResolvedValue(undefined),
    },
  }),
}));

vi.mock('../components/SearchBar', () => ({
  SearchBar: ({ inputRef }: { inputRef: React.Ref<HTMLInputElement> }) => (
    <input data-testid="search-input" ref={inputRef} />
  ),
}));

vi.mock('../components/FileRow', () => ({
  FileRow: ({
    item,
    rowIndex,
    onContextMenu,
  }: {
    item: { path: string };
    rowIndex: number;
    onContextMenu?: (
      event: React.MouseEvent<HTMLDivElement>,
      path: string,
      rowIndex: number,
    ) => void;
  }) => (
    <div
      data-testid="file-row"
      onContextMenu={(event) => onContextMenu?.(event, item.path, rowIndex)}
    />
  ),
}));

vi.mock('../components/FilesTabContent', () => ({
  FilesTabContent: ({
    renderRow,
  }: {
    renderRow: (
      rowIndex: number,
      item: { path: string } | undefined,
      rowStyle: CSSProperties,
    ) => React.ReactNode;
  }) => (
    <div data-testid="files-tab-content">
      {renderRow(1, { path: '/clicked' }, {} as CSSProperties)}
    </div>
  ),
}));

vi.mock('../components/PermissionOverlay', () => ({
  PermissionOverlay: () => null,
}));

vi.mock('../components/PreferencesOverlay', () => ({
  default: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <div data-testid="preferences-page">
        <button type="button" onClick={onClose}>
          close-preferences
        </button>
      </div>
    ) : null,
}));

vi.mock('../components/StatusBar', () => ({
  default: () => null,
}));

vi.mock('../components/FSEventsPanel', () => ({
  default: forwardRef(function MockFSEventsPanel(
    {
      onContextMenu,
    }: {
      onContextMenu: (event: React.MouseEvent<HTMLDivElement>, path: string) => void;
    },
    _ref: React.ForwardedRef<unknown>,
  ) {
    return (
      <div
        data-testid="event-row"
        onContextMenu={(event) => {
          onContextMenu(event, '/event-path');
        }}
      />
    );
  }),
}));

vi.mock('../hooks/useFileSearch', () => ({
  useFileSearch: () => ({
    state: {
      results: [101, 202],
      resultsVersion: 1,
      scannedFiles: 0,
      processedEvents: 0,
      rescanErrors: 0,
      currentQuery: '',
      highlightTerms: [],
      showLoadingUI: false,
      initialFetchCompleted: true,
      durationMs: 0,
      resultCount: 2,
      searchError: null,
      lifecycleState: 'Ready',
    },
    searchParams: {
      query: '',
      caseSensitive: false,
    },
    updateSearchParams: vi.fn(),
    queueSearch: vi.fn(),
    handleStatusUpdate: vi.fn(),
    setLifecycleState: vi.fn(),
    requestRescan: vi.fn(),
  }),
}));

vi.mock('../hooks/useColumnResize', () => ({
  useColumnResize: () => ({
    colWidths: {
      filename: 200,
      path: 300,
      size: 100,
      modified: 120,
      created: 120,
    },
    visibleColumns: ['filename', 'path', 'size', 'modified', 'created'],
    onResizeStart: vi.fn(() => vi.fn()),
    autoFitColumns: vi.fn(),
  }),
}));

vi.mock('../hooks/useEventColumnWidths', () => ({
  useEventColumnWidths: () => ({
    eventColWidths: {
      time: 120,
      event: 180,
      name: 180,
      path: 260,
    },
    onEventResizeStart: vi.fn(),
    autoFitEventColumns: vi.fn(),
  }),
}));

vi.mock('../hooks/useRecentFSEvents', () => ({
  useRecentFSEvents: () => ({
    filteredEvents: [],
  }),
}));

vi.mock('../hooks/useRemoteSort', () => ({
  DEFAULT_SORTABLE_RESULT_THRESHOLD: 20000,
  useRemoteSort: () => ({
    sortState: null,
    displayedResults: [101, 202],
    displayedResultsVersion: 1,
    sortThreshold: 20000,
    setSortThreshold: vi.fn(),
    canSort: true,
    isSorting: false,
    sortDisabledTooltip: null,
    sortButtonsDisabled: false,
    handleSortToggle: vi.fn(),
  }),
}));

vi.mock('../hooks/useSelection', () => ({
  useSelection: () => ({
    selectedIndices: testState.selectedIndices,
    selectedIndicesRef: { current: testState.selectedIndices },
    activeRowIndex: null,
    selectedPaths: testState.selectedPaths,
    handleRowSelect: vi.fn(),
    selectSingleRow: mocks.selectSingleRow,
    clearSelection: vi.fn(),
    moveSelection: vi.fn(),
  }),
}));

vi.mock('../hooks/useQuickLook', () => ({
  useQuickLook: () => ({
    toggleQuickLook: vi.fn(),
    updateQuickLook: vi.fn(),
    closeQuickLook: vi.fn(),
  }),
}));

vi.mock('../hooks/useSearchHistory', () => ({
  useSearchHistory: () => ({
    handleInputChange: vi.fn(),
    navigate: vi.fn(),
    ensureTailValue: vi.fn(),
    resetCursorToTail: vi.fn(),
  }),
}));

vi.mock('../hooks/useFullDiskAccessPermission', () => ({
  useFullDiskAccessPermission: () => ({
    status: 'granted',
    isChecking: false,
    requestPermission: vi.fn(),
  }),
}));

vi.mock('../hooks/useAppPreferences', async () => {
  const React = await import('react');
  return {
    useAppPreferences: () => {
      const [isPreferencesOpen, setIsPreferencesOpen] = React.useState(false);
      React.useEffect(() => {
        const onOpen = () => setIsPreferencesOpen(true);
        window.addEventListener('cardinal:open-preferences', onOpen);
        return () => window.removeEventListener('cardinal:open-preferences', onOpen);
      }, []);
      return {
        isPreferencesOpen,
        closePreferences: () => setIsPreferencesOpen(false),
        trayIconEnabled: false,
        setTrayIconEnabled: vi.fn(),
        watchRoot: '/',
        defaultWatchRoot: '/',
        ignorePaths: ['/Volumes'],
        defaultIgnorePaths: ['/Volumes'],
        preferencesResetToken: 0,
        handleWatchConfigChange: vi.fn(),
        handleResetPreferences: vi.fn(),
      };
    },
  };
});

vi.mock('../hooks/useAppWindowListeners', () => ({
  useAppWindowListeners: () => ({ isWindowFocused: true }),
}));

vi.mock('../hooks/useAppHotkeys', () => ({
  useAppHotkeys: () => undefined,
}));

vi.mock('../hooks/useFilesTabState', () => ({
  useFilesTabState: () => ({
    activeTab: testState.activeTab,
    isSearchFocused: false,
    handleSearchFocus: vi.fn(),
    handleSearchBlur: vi.fn(),
    eventFilterQuery: '',
    setEventFilterQuery: vi.fn(),
    onTabChange: vi.fn(),
    searchInputValue: '',
    onQueryChange: vi.fn(),
    onSearchInputKeyDown: vi.fn(),
    submitFilesQuery: vi.fn(),
  }),
}));

vi.mock('../hooks/useContextMenu', () => ({
  useContextMenu: (...args: unknown[]) => mocks.useContextMenuMock(...args),
}));

vi.mock('../hooks/useStableEvent', () => ({
  useStableEvent: <T extends (...args: any[]) => any>(handler: T): T => handler,
}));

describe('App context menu regression', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.activeTab = 'files';
    testState.selectedIndices = [0];
    testState.selectedPaths = ['/stale-a', '/stale-b'];

    // 事件页已移除，现在只有一处 useContextMenu
    mocks.useContextMenuMock.mockReturnValue({
      showContextMenu: mocks.showFilesContextMenu,
      showHeaderContextMenu: vi.fn(),
      menu: null,
      closeMenu: vi.fn(),
    });
  });

  it('uses clicked row path for context menu when row is not already selected', () => {
    render(<App />);

    fireEvent.contextMenu(screen.getByTestId('file-row'));

    expect(mocks.selectSingleRow).toHaveBeenCalledWith(1);
    expect(mocks.showFilesContextMenu).toHaveBeenCalledTimes(1);
    expect(mocks.showFilesContextMenu.mock.calls[0][1]).toEqual(['/clicked']);
  });

  it('uses selected paths for context menu when clicked row is already selected', () => {
    testState.selectedIndices = [1];
    testState.selectedPaths = ['/selected-a', '/selected-b'];

    render(<App />);

    fireEvent.contextMenu(screen.getByTestId('file-row'));

    expect(mocks.selectSingleRow).not.toHaveBeenCalled();
    expect(mocks.showFilesContextMenu).toHaveBeenCalledTimes(1);
    expect(mocks.showFilesContextMenu.mock.calls[0][1]).toEqual(['/selected-a', '/selected-b']);
  });

  it('falls back to clicked row path when selected row has no selected paths snapshot', () => {
    testState.selectedIndices = [1];
    testState.selectedPaths = [];

    render(<App />);

    fireEvent.contextMenu(screen.getByTestId('file-row'));

    expect(mocks.selectSingleRow).not.toHaveBeenCalled();
    expect(mocks.showFilesContextMenu).toHaveBeenCalledTimes(1);
    expect(mocks.showFilesContextMenu.mock.calls[0][1]).toEqual(['/clicked']);
  });
});

describe('设置入口与设置页面', () => {
  it('只有一个设置入口：顶栏右上角齿轮（36×36 可点区）', () => {
    render(<App />);

    const entries = screen.getAllByRole('button', { name: 'app.settingsAria' });
    expect(entries).toHaveLength(1);
    const gear = entries[0];
    expect(gear).toHaveClass('app-settings-button');
    expect(gear).toHaveAttribute('title', 'app.settingsAria');
    expect(gear).toHaveAttribute('aria-pressed', 'false');
    // 入口在顶栏卡片内（不在筛选栏，也不在侧栏/状态栏）
    expect(gear.closest('.toolbar-card')).not.toBeNull();
    expect(gear.closest('.filter-bar')).toBeNull();
    expect(gear.closest('.status-bar')).toBeNull();
    expect(document.querySelector('.filter-settings')).toBeNull();
  });

  it('打开设置不卸载工作区：再次点齿轮不关闭，关闭后搜索输入不丢', () => {
    render(<App />);

    const gear = screen.getByRole('button', { name: 'app.settingsAria' });
    const input = screen.getByTestId('search-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '合同' } });

    fireEvent.click(gear);
    expect(screen.getByTestId('preferences-page')).toBeInTheDocument();
    expect(gear).toHaveAttribute('aria-pressed', 'true');
    // 工作区留在 DOM 里（只是被隐藏/设为 inert），所以输入值还在
    expect(screen.getByTestId('search-input')).toBe(input);
    expect(input.value).toBe('合同');
    expect(document.querySelector('.toolbar-card')).toContainElement(gear);
    expect(document.querySelector('.workspace')).toHaveAttribute('inert');
    expect(document.querySelector('.toolbar-card__search')).toHaveAttribute('inert');
    // 齿轮本身不能 inert，否则设置打开后再也点不动
    expect(gear).not.toHaveAttribute('inert');

    // 再点一次齿轮：设置保持打开（而不是被切换关闭）
    fireEvent.click(gear);
    expect(screen.getByTestId('preferences-page')).toBeInTheDocument();

    // 返回：设置页面消失，工作区恢复，输入值仍是刚才的内容
    fireEvent.click(screen.getByRole('button', { name: 'close-preferences' }));
    expect(screen.queryByTestId('preferences-page')).not.toBeInTheDocument();
    expect(gear).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('search-input')).toBe(input);
    expect(input.value).toBe('合同');
    expect(document.querySelector('.workspace')).not.toHaveAttribute('inert');
  });
});
