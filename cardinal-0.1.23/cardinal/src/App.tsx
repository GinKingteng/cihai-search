import { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import { isWindowsPlatform } from './utils/platform';
import { isRootPath } from './utils/path';
import WindowsTitleBar from './components/WindowsTitleBar';
import type { ChangeEvent, CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import './App.css';
import './focus.css';
import { FileRow } from './components/FileRow';
import { SearchBar } from './components/SearchBar';
import { ExcludeControl } from './components/ExcludeControl';
import { invoke } from '@tauri-apps/api/core';
import { LAYOUT_WIDTH, ensureWindowWidth } from './utils/windowSize';
import { useFolderFavorites } from './hooks/useFolderFavorites';
import { ContextMenu } from './components/ContextMenu';
import { FolderPathBar } from './components/FolderPathBar';
import { FolderTree } from './components/FolderTree';
import { TypeFilterBar } from './components/TypeFilterBar';
import { FilesTabContent } from './components/FilesTabContent';
import { PermissionOverlay } from './components/PermissionOverlay';
import PreferencesOverlay from './components/PreferencesOverlay';
import StatusBar from './components/StatusBar';
import ToastHost from './components/Toast';
import { notify } from './lib/toast';
import { openPreferences } from './utils/openPreferences';
import { reportUsageAction } from './lib/usage';
import { Sidebar } from './components/Sidebar';
import { ColumnSettingsPopover } from './components/ColumnSettingsPopover';

import type { SearchResultItem } from './types/search';
import { useColumnResize } from './hooks/useColumnResize';
import { DEFAULT_COLUMN_CONFIG, useColumnPreferences } from './hooks/useColumnPreferences';
import { useContextMenu } from './hooks/useContextMenu';
import { useFileSearch } from './hooks/useFileSearch';
import { DATE_OPTIONS, SIZE_OPTIONS, useTypeFilters } from './hooks/useTypeFilters';
import { DEFAULT_SORTABLE_RESULT_THRESHOLD, useRemoteSort } from './hooks/useRemoteSort';
import { useSelection } from './hooks/useSelection';
import { useQuickLook } from './hooks/useQuickLook';
import { COLUMN_KEYS, ROW_HEIGHT, OVERSCAN_ROW_COUNT } from './constants';
import type { VirtualListHandle } from './components/VirtualList';
import { useTranslation } from 'react-i18next';
import { useFullDiskAccessPermission } from './hooks/useFullDiskAccessPermission';
import type { DisplayState } from './components/StateDisplay';
import { openResultPath } from './utils/openResultPath';
import { buildEffectiveQuery } from './utils/queryBuilder';
import { useStableEvent } from './hooks/useStableEvent';
import { useAppHotkeys } from './hooks/useAppHotkeys';
import { useAppPreferences } from './hooks/useAppPreferences';
import { useAppWindowListeners } from './hooks/useAppWindowListeners';
import { useFilesTabEffects } from './hooks/useFilesTabEffects';
import { useFilesTabState } from './hooks/useFilesTabState';

function App() {
  // 类型筛选是独立状态：勾选结果会合成进查询串（file: / ext:），
  // 输入框仍只放关键词。
  const typeFilters = useTypeFilters();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('fs.sidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  // 侧栏开合是布局偏好，记住；筛选条件本身不记（重开回到默认）。
  useEffect(() => {
    try {
      window.localStorage.setItem('fs.sidebarCollapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      /* 忽略存储失败 */
    }
  }, [sidebarCollapsed]);
  // 界面上选的所有条件，合成成一份查询条件：类型、后缀、关键词、位置、大小、时间。
  const filterOptions = useMemo(
    () => ({
      exts: typeFilters.exts,
      scope: typeFilters.state.scope,
      keywords: typeFilters.keywords,
      inPath: typeFilters.state.advanced.inPath,
      sizeQuery: SIZE_OPTIONS.find((item) => item.value === typeFilters.state.advanced.size)?.query ?? '',
      dateQuery: DATE_OPTIONS.find((item) => item.value === typeFilters.state.advanced.date)?.query ?? '',
      excludeKeywords: typeFilters.excludeKeywords,
      excludeMode: typeFilters.state.advanced.excludeMode,
      excludeExts: typeFilters.excludeExts,
    }),
    [
      typeFilters.exts,
      typeFilters.state.scope,
      typeFilters.keywords,
      typeFilters.state.advanced,
      typeFilters.excludeKeywords,
      typeFilters.excludeExts,
    ],
  );
  const {
    state,
    searchParams,
    updateSearchParams,
    queueSearch,
    handleStatusUpdate,
    setLifecycleState,
    requestRescan,
  } = useFileSearch(filterOptions);
  const {
    results,
    resultsVersion,
    scannedFiles,
    processedEvents,
    rescanErrors,
    currentQuery,
    highlightTerms,
    showLoadingUI,
    initialFetchCompleted,
    durationMs,
    resultCount,
    searchError,
    lifecycleState,
  } = state;

  const eventsPanelRef = useRef<null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const virtualListRef = useRef<VirtualListHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const typeFilterWrapRef = useRef<HTMLDivElement | null>(null);

  const { columnConfig, setColumnConfig, visibleColumns } = useColumnPreferences();
  const { colWidths, onResizeStart, autoFitColumns } = useColumnResize(
    // 列表什么时候有结果、侧栏开没开、在哪个页签、显示哪些列，决定了列表有多宽
    () => `${sidebarCollapsed ? 'c' : 'e'}|${displayState === 'results'}|${visibleColumns.join(',')}`,
    visibleColumns,
  );
  const { caseSensitive } = searchParams;
  const { t, i18n } = useTranslation();
  // `resultsVersion` tracks raw backend search result-set changes.
  // `displayedResultsVersion` additionally tracks UI ordering/projection changes (e.g. sort toggle).
  const {
    sortState,
    displayedResults,
    displayedResultsVersion,
    sortThreshold,
    setSortThreshold,
    sortDisabledTooltip,
    sortButtonsDisabled,
    handleSortToggle,
  } = useRemoteSort(results, resultsVersion, i18n.language, (limit) =>
    t('sorting.disabled', { limit }),
  );

  const {
    activeTab,
    isSearchFocused,
    handleSearchFocus,
    handleSearchBlur,
    eventFilterQuery,
    setEventFilterQuery,
    onTabChange,
    searchInputValue,
    onQueryChange,
    onQueryClear,
    onSearchInputKeyDown,
    submitFilesQuery,
  } = useFilesTabState({
    searchQuery: searchParams.query,
    queueSearch,
  });

  // Centralized selection management for the virtualized files list.
  // Provides memoized helpers for click/keyboard selection and keeps Quick Look hooks fed.
  const {
    selectedIndices,
    selectedIndicesRef,
    activeRowIndex,
    selectedPaths,
    handleRowSelect,
    selectSingleRow,
    clearSelection,
    moveSelection,
  } = useSelection(displayedResults, displayedResultsVersion, virtualListRef);

  const getQuickLookPaths = useCallback(
    () => (activeTab === 'files' ? selectedPaths : []),
    [activeTab, selectedPaths],
  );
  // Quick Look controller keeps preview panel in sync with whichever rows are currently selected.
  const { toggleQuickLook, updateQuickLook, closeQuickLook } = useQuickLook({
    getPaths: getQuickLookPaths,
  });

  const {
    showContextMenu: showFilesContextMenu,
    showHeaderContextMenu: showFilesHeaderContextMenu,
    menu: filesMenu,
    closeMenu: closeFilesMenu,
  } = useContextMenu(autoFitColumns, toggleQuickLook);

  const {
    status: fullDiskAccessStatus,
    isChecking: isCheckingFullDiskAccess,
    requestPermission: requestFullDiskAccessPermission,
    recheck: recheckFullDiskAccess,
  } = useFullDiskAccessPermission();
  // 用户在权限遮罩上点「先看看界面」后，遮罩收起来，改成状态栏里提示
  // 用户选过「先看看界面」就记住，下次启动不再拿遮罩挡着（状态栏里会有提示）
  const [fdaDismissed, setFdaDismissedState] = useState(() => {
    try {
      return window.localStorage.getItem('cardinal.fdaDismissed') === '1';
    } catch {
      return false;
    }
  });
  const setFdaDismissed = useCallback((value: boolean) => {
    setFdaDismissedState(value);
    try {
      window.localStorage.setItem('cardinal.fdaDismissed', value ? '1' : '0');
    } catch {
      /* 存不了就算了，下次还会提示 */
    }
  }, []);
  // 按文件夹查找：不常用，入口放在条件条里，默认仍是全盘
  const [folderMode, setFolderMode] = useState(false);
  // 文件夹栏的「视觉收起」：收起后筛选仍然生效，只有关掉「按文件夹」才取消筛选
  const [folderPaneCollapsed, setFolderPaneCollapsed] = useState(false);
  const { favorites, addFavorite, removeFavorite, isFavorite } = useFolderFavorites();
  const [volumeName, setVolumeName] = useState(isWindowsPlatform() ? 'C:' : 'Macintosh HD');

  const focusSearchInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = searchInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    });
  }, []);

  useEffect(() => {
    focusSearchInput();
  }, [focusSearchInput]);

  // 事件视图下把类型筛选整块设为 inert：鼠标、键盘、辅助技术都进不去
  useEffect(() => {
    const node = typeFilterWrapRef.current as (HTMLDivElement & { inert: boolean }) | null;
    if (node) {
      node.inert = activeTab === 'events';
    }
  }, [activeTab]);

  const refreshSearchResults = useCallback(() => {
    queueSearch(currentQuery, { immediate: true });
  }, [currentQuery, queueSearch]);

  // 勾选/取消类型后立刻用同一关键词重跑一次，不用再按回车。
  const filterSignature = JSON.stringify(filterOptions);
  const lastFilterSignatureRef = useRef(filterSignature);
  useEffect(() => {
    if (lastFilterSignatureRef.current === filterSignature) {
      return;
    }
    lastFilterSignatureRef.current = filterSignature;
    queueSearch(searchInputValue, { immediate: true });
  }, [filterSignature, queueSearch, searchInputValue]);

  const {
    isPreferencesOpen,
    closePreferences,
    trayIconEnabled,
    setTrayIconEnabled,
    watchRoot,
    defaultWatchRoot,
    ignorePaths,
    defaultIgnorePaths,
    preferencesResetToken,
    handleWatchConfigChange,
    handleResetPreferences,
  } = useAppPreferences({
    fullDiskAccessStatus,
    isCheckingFullDiskAccess,
    i18n,
  });

  // 设置页打开时，顶栏的搜索/筛选区和背后的工作区不可交互（右上角齿轮本身仍可点）。
  const toolbarTopRef = useRef<HTMLDivElement | null>(null);
  const filterBarRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const nodes = [toolbarTopRef.current, filterBarRef.current, workspaceRef.current];
    for (const node of nodes) {
      if (node) {
        // 用属性写法：jsdom 没有实现 inert 的 IDL 属性，直接赋值在测试里不会留下痕迹
        node.toggleAttribute('inert', isPreferencesOpen);
      }
    }
  }, [isPreferencesOpen]);

  // 索引重建完成（Initializing/Updating → Ready）后用当前条件自动重查一次。
  // 保存设置、手动重建、首次建立索引都会走这里：
  // 之前没这一步，保存配置后列表停在空结果上，得随手点一下才出文件。
  const previousLifecycleRef = useRef(lifecycleState);
  useEffect(() => {
    const previous = previousLifecycleRef.current;
    previousLifecycleRef.current = lifecycleState;
    if (previous === 'Ready' || lifecycleState !== 'Ready') {
      return;
    }
    refreshSearchResults();
  }, [lifecycleState, refreshSearchResults]);

  useAppWindowListeners({
    activeTab,
    focusSearchInput,
    handleStatusUpdate,
    setLifecycleState,
    submitFilesQuery,
    setEventFilterQuery,
  });

  const navigateSelection = useStableEvent(moveSelection);
  const triggerQuickLook = useStableEvent(toggleQuickLook);

  useAppHotkeys({
    activeTab,
    selectedPaths,
    selectedIndicesRef,
    focusSearchInput,
    navigateSelection,
    triggerQuickLook,
  });

  useFilesTabEffects({
    activeTab,
    selectedIndices,
    activeRowIndex,
    closeQuickLook,
    updateQuickLook,
    clearSelection,
    resultsVersion,
    virtualListRef,
    eventsPanelRef,
  });

  const onToggleCaseSensitive = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.checked;
      updateSearchParams({ caseSensitive: nextValue });
    },
    [updateSearchParams],
  );

  const handleHorizontalSync = useCallback((scrollLeft: number) => {
    // VirtualList drives the scroll position; mirror it onto the sticky header for alignment.
    if (headerRef.current) {
      headerRef.current.scrollLeft = scrollLeft;
    }
  }, []);

  const selectedIndexSet = useMemo(() => new Set(selectedIndices), [selectedIndices]);

  const handleRowContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>, path: string, rowIndex: number) => {
      const isRowSelected = selectedIndexSet.has(rowIndex);
      if (!isRowSelected) {
        selectSingleRow(rowIndex);
      }
      const targetPaths = isRowSelected && selectedPaths.length > 0 ? selectedPaths : [path];
      showFilesContextMenu(event, targetPaths);
    },
    [selectedIndexSet, selectedPaths, selectSingleRow, showFilesContextMenu],
  );

  const renderRow = useCallback(
    (rowIndex: number, item: SearchResultItem | undefined, rowStyle: CSSProperties) => {
      if (!item) {
        return (
          <div
            key={`placeholder-${rowIndex}`}
            className="row columns row-loading"
            style={{ ...rowStyle, width: 'var(--columns-total)' }}
          />
        );
      }

      return (
        <FileRow
          key={item.path}
          rowIndex={rowIndex}
          item={item}
          style={{ ...rowStyle, width: 'var(--columns-total)' }}
          visibleColumns={visibleColumns}
          isSelected={selectedIndexSet.has(rowIndex)}
          selectedPathsForDrag={selectedPaths}
          caseInsensitive={!caseSensitive}
          highlightTerms={highlightTerms}
          onContextMenu={handleRowContextMenu}
          onSelect={handleRowSelect}
          onOpen={openResultPath}
        />
      );
    },
    [
      handleRowContextMenu,
      handleRowSelect,
      highlightTerms,
      caseSensitive,
      selectedIndexSet,
      selectedPaths,
      // 少了这个，列变化后数据行会用旧闭包，表头多一列、行少一列 → 错位
      visibleColumns,
    ],
  );

  // 索引没建好时别急着说"没有文件"：那多半不是没搜到，而是还没建完。
  const indexBuilding = lifecycleState !== 'Ready';
  const displayState: DisplayState = (() => {
    if (!initialFetchCompleted) return 'loading';
    if (showLoadingUI) return 'loading';
    if (searchError) return 'error';
    if (results.length === 0) return indexBuilding ? 'indexing' : 'empty';
    return 'results';
  })();
  const searchErrorMessage =
    typeof searchError === 'string' ? searchError : (searchError?.message ?? null);

  const containerStyle = useMemo(() => {
    const style: Record<string, string> = {};
    for (const key of COLUMN_KEYS) {
      style[`--w-${key}`] = `${colWidths[key]}px`;
    }
    style['--columns-template'] = visibleColumns.map((key) => `var(--w-${key})`).join(' ');
    style['--columns-total'] = `${visibleColumns.reduce((sum, key) => sum + colWidths[key], 0)}px`;
    return style as CSSProperties;
  }, [colWidths, visibleColumns]);

  const showFullDiskAccessOverlay = fullDiskAccessStatus === 'denied' && !fdaDismissed;
  useEffect(() => {
    void invoke<string>('volume_name')
      .then((name) => {
        if (name) {
          setVolumeName(name);
        }
      })
      .catch(() => {
        /* 拿不到就用默认名 */
      });
  }, []);

  // 主修饰键 + , 开关设置（macOS ⌘, / Windows Ctrl+,）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((isWindowsPlatform() ? event.ctrlKey : event.metaKey) && event.key === ',') {
        event.preventDefault();
        if (isPreferencesOpen) {
          closePreferences();
        } else {
          openPreferences();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPreferencesOpen, openPreferences, closePreferences]);

  const overlayStatusMessage = isCheckingFullDiskAccess
    ? t('app.fullDiskAccess.status.checking')
    : t('app.fullDiskAccess.status.disabled');
  const caseSensitiveLabel = t('search.options.caseSensitive');
  const searchPlaceholder =
    activeTab === 'files' ? t('search.placeholder.files') : t('search.placeholder.events');
  const permissionSteps = [
    t('app.fullDiskAccess.steps.one'),
    t('app.fullDiskAccess.steps.two'),
    t('app.fullDiskAccess.steps.three'),
  ];
  const openSettingsLabel = t('app.fullDiskAccess.openSettings');

  // 空结果时把实际发出的查询串也摆出来，用户能自己判断是筛选还是真没有。
  const effectiveQuery = buildEffectiveQuery(searchInputValue, filterOptions);

  const resultsContainerClassName = `results-container${
    isSearchFocused ? ' results-container--search-focused' : ''
  }`;
  const windowsChrome = isWindowsPlatform();

  return (
    <>
      {windowsChrome ? <WindowsTitleBar /> : null}
      <main
        className={windowsChrome ? 'container container--win-titlebar' : 'container'}
        aria-hidden={showFullDiskAccessOverlay}
      >
        <div className="toolbar-card">
        <div className="toolbar-card__top">
        <div className="toolbar-card__search" ref={toolbarTopRef}>
        <SearchBar
          inputRef={searchInputRef}
          placeholder={searchPlaceholder}
          value={searchInputValue}
          onChange={onQueryChange}
          onClear={onQueryClear}
          onKeyDown={onSearchInputKeyDown}
          caseSensitive={caseSensitive}
          onToggleCaseSensitive={onToggleCaseSensitive}
          caseSensitiveLabel={caseSensitiveLabel}
          onFocus={handleSearchFocus}
          onBlur={handleSearchBlur}
        >
          <ExcludeControl
            value={typeFilters.state.advanced.excludeKeywords}
            mode={typeFilters.state.advanced.excludeMode}
            onChange={(value) => typeFilters.setAdvanced({ excludeKeywords: value })}
            onModeChange={(mode) => typeFilters.setAdvanced({ excludeMode: mode })}
          />
          <button
            type="button"
            className="tb-icon"
            title={rescanErrors > 0 ? t('app.rescanWithErrors', { count: rescanErrors }) : t('app.rescan')}
            aria-label={t('app.rescanAria')}
            disabled={lifecycleState === 'Initializing'}
            onClick={requestRescan}
          >
            ↻
          </button>
        </SearchBar>
        </div>
        <button
          type="button"
          className={`app-settings-button${isPreferencesOpen ? ' is-on' : ''}`}
          title={t('app.settingsAria')}
          aria-label={t('app.settingsAria')}
          aria-pressed={isPreferencesOpen}
          onClick={() => openPreferences()}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path
              fill="currentColor"
              d="M19.14 12.936c.036-.304.06-.612.06-.936s-.024-.632-.07-.936l2.03-1.578a.5.5 0 0 0 .12-.642l-1.922-3.323a.5.5 0 0 0-.605-.216l-2.39.96a7.02 7.02 0 0 0-1.62-.936l-.36-2.54a.5.5 0 0 0-.496-.425h-3.844a.5.5 0 0 0-.497.425l-.36 2.54a7.02 7.02 0 0 0-1.62.936l-2.39-.96a.5.5 0 0 0-.605.216L2.74 8.844a.5.5 0 0 0 .12.642l2.03 1.578a7.994 7.994 0 0 0 0 1.872l-2.03 1.578a.5.5 0 0 0-.12.642l1.922 3.323a.5.5 0 0 0 .605.216l2.39-.96c.5.383 1.043.699 1.62.936l.36 2.54a.5.5 0 0 0 .497.425h3.844a.5.5 0 0 0 .496-.425l.36-2.54a7.02 7.02 0 0 0 1.62-.936l2.39.96a.5.5 0 0 0 .605-.216l1.922-3.323a.5.5 0 0 0-.12-.642l-2.03-1.578ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
            />
          </svg>
        </button>
        </div>

        <div className="filter-bar" ref={filterBarRef}>
          <button
            type="button"
            className={`filter-folder${folderMode ? ' is-on' : ''}`}
            aria-pressed={folderMode}
            title={folderMode ? t('app.folderModeOn') : t('app.folderModeOff')}
            onClick={() => {
              const next = !folderMode;
              setFolderMode(next);
              setFolderPaneCollapsed(false);
              if (next) {
                // 三栏放不下时自动拉宽窗口（上限为屏幕可用宽度）
                void ensureWindowWidth(sidebarCollapsed ? LAYOUT_WIDTH.twoPane : LAYOUT_WIDTH.threePane);
              } else {
                // 退出时清掉文件夹范围，回到全盘
                typeFilters.setAdvanced({ inPath: '' });
              }
            }}
          >
            <svg viewBox="0 0 16 14" width="14" height="12" aria-hidden="true">
              <path
                d="M1.5 3.2c0-.7.6-1.2 1.2-1.2h3l1.3 1.4h5.8c.7 0 1.2.6 1.2 1.2v6.2c0 .7-.6 1.2-1.2 1.2H2.7c-.6 0-1.2-.6-1.2-1.2V3.2Z"
                fill="currentColor"
              />
            </svg>
            {t('app.folderModeButton')}
          </button>
          <div className="filter-types" ref={typeFilterWrapRef}>
            <TypeFilterBar
              conditions={[
                ...typeFilters.activeConditions,
                ...(caseSensitive
                  ? [
                      {
                        key: 'case-sensitive',
                        label: caseSensitiveLabel,
                        remove: () => updateSearchParams({ caseSensitive: false }),
                      },
                    ]
                  : []),
              ]}
              sidebarCollapsed={sidebarCollapsed}
              restored={typeFilters.restored}
              onDismissRestored={typeFilters.dismissRestored}
              onClearAll={typeFilters.clearAll}
              onShowSidebar={() => {
                setSidebarCollapsed(false);
                if (folderMode) {
                  void ensureWindowWidth(LAYOUT_WIDTH.threePane);
                }
              }}
            />
          </div>
          <div className="filter-bar__spacer" />
          <ColumnSettingsPopover columnConfig={columnConfig} onChange={setColumnConfig} />
        </div>
        </div>

        <div
          className={`workspace${isPreferencesOpen ? ' is-hidden' : ''}`}
          ref={workspaceRef}
          aria-hidden={isPreferencesOpen || undefined}
        >
          {sidebarCollapsed ? null : (
            <Sidebar
              state={typeFilters.state}
              config={typeFilters.config}
              getGroupState={typeFilters.getGroupState}
              getSubSelection={typeFilters.getSubSelection}
              onToggleExt={typeFilters.toggleExt}
              onToggleSub={typeFilters.toggleSub}
              onToggleGroup={typeFilters.toggleGroup}
              onToggleCustom={typeFilters.toggleCustom}
              onSetScope={typeFilters.setScope}
              onSetAdvanced={typeFilters.setAdvanced}
              onSetRemember={typeFilters.setRemember}
              onAddCustom={typeFilters.addCustom}
              onUpdateCustom={typeFilters.updateCustom}
              onRemoveCustom={typeFilters.removeCustom}
              onReorderGroup={typeFilters.reorderGroup}
              onReorderCustom={typeFilters.reorderCustom}
              onMoveGroup={typeFilters.moveGroupTo}
              onMoveCustom={typeFilters.moveCustomTo}
              onCollapse={() => setSidebarCollapsed(true)}
            />
          )}
          <div className={resultsContainerClassName} style={containerStyle}>
          {folderMode ? (
            <FolderPathBar
              scopedPath={typeFilters.state.advanced.inPath}
              onChange={(path) => typeFilters.setAdvanced({ inPath: isRootPath(path) ? '' : path })}
              onExit={() => {
                setFolderMode(false);
                typeFilters.setAdvanced({ inPath: '' });
              }}
              isFavorite={isFavorite(typeFilters.state.advanced.inPath)}
              onToggleFavorite={() => {
                const path = typeFilters.state.advanced.inPath;
                if (!path) {
                  return;
                }
                if (isFavorite(path)) {
                  removeFavorite(path);
                } else {
                  const name = path.slice(path.lastIndexOf('/') + 1) || path;
                  addFavorite({ path, name });
                }
              }}
            />
          ) : null}
          <div className="results-body">
          {folderMode ? (
            folderPaneCollapsed ? (
              <button
                type="button"
                className="ftree-rail"
                aria-label={t('app.expandFolderBar')}
                title={t('app.expandFolderBarTitle')}
                onClick={() => {
                  setFolderPaneCollapsed(false);
                  void ensureWindowWidth(LAYOUT_WIDTH.threePane);
                }}
              >
                <svg viewBox="0 0 16 14" width="15" height="13" aria-hidden="true">
                  <path
                    d="M1.5 3.2c0-.7.6-1.2 1.2-1.2h3l1.3 1.4h5.8c.7 0 1.2.6 1.2 1.2v6.2c0 .7-.6 1.2-1.2 1.2H2.7c-.6 0-1.2-.6-1.2-1.2V3.2Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
            ) : (
              <FolderTree
                rootName={volumeName}
                rootPath={isWindowsPlatform() ? `${volumeName.replace(/:.*$/, '') || 'C'}:/` : '/'}
                scopedPath={typeFilters.state.advanced.inPath}
                onSelect={(path) => {
                  reportUsageAction('folder_open', { source: 'tree' });
                  typeFilters.setAdvanced({ inPath: isRootPath(path) ? '' : path });
                }}
                onCollapse={() => setFolderPaneCollapsed(true)}
                favorites={favorites}
                onRemoveFavorite={removeFavorite}
              />
            )
          ) : null}
          <FilesTabContent
              headerRef={headerRef}
              visibleColumns={visibleColumns}
              onResizeStart={onResizeStart}
              onHeaderContextMenu={showFilesHeaderContextMenu}
              displayState={displayState}
              hasTypeFilters={typeFilters.activeConditions.length > 0}
              onClearTypeFilters={typeFilters.clearAll}
              emptyHint={
                typeFilters.activeConditions.length > 0
                  ? t('app.emptyWithFilters', {
                      query: effectiveQuery,
                      exts:
                        typeFilters.exts.length > 0
                          ? t('app.emptyWithFiltersExts', {
                              count: typeFilters.exts.length,
                              exts: typeFilters.exts.join(' '),
                            })
                          : '',
                    })
                  : t('app.emptyNoFilters')
              }
              searchErrorMessage={searchErrorMessage}
              currentQuery={currentQuery}
              virtualListRef={virtualListRef}
              results={displayedResults}
              dataResultsVersion={resultsVersion}
              displayedResultsVersion={displayedResultsVersion}
              rowHeight={ROW_HEIGHT}
              overscan={OVERSCAN_ROW_COUNT}
              renderRow={renderRow}
              onScrollSync={handleHorizontalSync}
              sortState={sortState}
              onSortToggle={handleSortToggle}
            sortDisabled={sortButtonsDisabled}
            sortDisabledTooltip={sortDisabledTooltip}
          />
          </div>
          </div>
          </div>
        <StatusBar
          permissionWarning={
            fullDiskAccessStatus === 'denied' && fdaDismissed
              ? {
                  label: t('app.permissionWarning'),
                  actionLabel: t('app.permissionAction'),
                  onAction: () => {
                    setFdaDismissed(false);
                    void recheckFullDiskAccess();
                  },
                }
              : null
          }
          scannedFiles={scannedFiles}
          lifecycleState={lifecycleState}
          searchDurationMs={durationMs}
          resultCount={resultCount}
          selectedCount={selectedPaths.length}
          searching={showLoadingUI}
          onPreview={() => {
            reportUsageAction('quicklook', { source: 'button' });
            void toggleQuickLook();
          }}
          onCopyPaths={() => {
            if (selectedPaths.length > 0) {
              void navigator.clipboard
                .writeText(selectedPaths.join('\n'))
                .then(() => notify(t('toast.copied')))
                .catch(() => notify(t('toast.copyFailed'), 'err'));
            }
          }}
        />
        {isPreferencesOpen ? (
          <PreferencesOverlay
            open={isPreferencesOpen}
            onClose={closePreferences}
            sortThreshold={sortThreshold}
            defaultSortThreshold={DEFAULT_SORTABLE_RESULT_THRESHOLD}
            onSortThresholdChange={setSortThreshold}
            trayIconEnabled={trayIconEnabled}
            onTrayIconEnabledChange={setTrayIconEnabled}
            watchRoot={watchRoot ?? defaultWatchRoot}
            defaultWatchRoot={defaultWatchRoot}
            onWatchConfigChange={handleWatchConfigChange}
            ignorePaths={ignorePaths}
            defaultIgnorePaths={defaultIgnorePaths}
            onReset={() => {
              handleResetPreferences();
              setColumnConfig(DEFAULT_COLUMN_CONFIG);
            }}
            themeResetToken={preferencesResetToken}
            scannedFiles={scannedFiles}
            excludeExts={typeFilters.state.advanced.excludeExts}
            onExcludeExtsChange={(value) => typeFilters.setAdvanced({ excludeExts: value })}
          />
        ) : null}
      </main>
      <ContextMenu menu={filesMenu} onClose={closeFilesMenu} />
      {showFullDiskAccessOverlay && (
        <PermissionOverlay
          title={t('app.fullDiskAccess.title')}
          description={t('app.fullDiskAccess.description')}
          steps={permissionSteps}
          statusMessage={overlayStatusMessage}
          onRequestPermission={requestFullDiskAccessPermission}
          disabled={isCheckingFullDiskAccess}
          actionLabel={openSettingsLabel}
          onRecheck={recheckFullDiskAccess}
          recheckLabel={t('app.permissionRecheck')}
          onLater={() => setFdaDismissed(true)}
          laterLabel={t('app.permissionLater')}
          autoHint={t('app.permissionAutoHint')}
        />
      )}
      <ToastHost />
    </>
  );
}

export default App;
