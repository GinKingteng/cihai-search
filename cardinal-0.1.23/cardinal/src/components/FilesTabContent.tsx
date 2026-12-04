import React, { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { ColumnHeader } from './ColumnHeader';
import { StateDisplay, type DisplayState } from './StateDisplay';
import { VirtualList } from './VirtualList';
import type { ColumnKey } from '../constants';
import type { VirtualListHandle } from './VirtualList';
import type { SearchResultItem } from '../types/search';
import type { SlabIndex } from '../types/slab';
import type { SortKey, SortState } from '../types/sort';

type FilesTabContentProps = {
  headerRef: React.Ref<HTMLDivElement>;
  visibleColumns: ColumnKey[];
  onResizeStart: (columnKey: ColumnKey) => (event: ReactMouseEvent<HTMLSpanElement>) => void;
  onHeaderContextMenu: (event: ReactMouseEvent<HTMLDivElement>) => void;
  displayState: DisplayState;
  hasTypeFilters?: boolean;
  emptyHint?: string;
  /** 索引还没建完时的说明（带扫描进度），避免把"没建完"说成"没有文件" */
  indexingHint?: string;
  onClearTypeFilters?: () => void;
  searchErrorMessage: string | null;
  currentQuery: string;
  virtualListRef: React.Ref<VirtualListHandle>;
  results: SlabIndex[];
  // Bumps when backend search results change; invalidates row metadata cache.
  dataResultsVersion: number;
  // Bumps when visible ordering changes; invalidates viewport-dependent state.
  displayedResultsVersion: number;
  rowHeight: number;
  overscan: number;
  renderRow: (
    rowIndex: number,
    item: SearchResultItem | undefined,
    rowStyle: CSSProperties,
  ) => ReactNode;
  onScrollSync: (scrollLeft: number) => void;
  sortState: SortState;
  onSortToggle: (sortKey: SortKey) => void;
  sortDisabled: boolean;
  sortDisabledTooltip: string | null;
};

export function FilesTabContent({
  headerRef,
  visibleColumns,
  onResizeStart,
  onHeaderContextMenu,
  displayState,
  hasTypeFilters,
  emptyHint,
  indexingHint,
  onClearTypeFilters,
  searchErrorMessage,
  currentQuery,
  virtualListRef,
  results,
  dataResultsVersion,
  displayedResultsVersion,
  rowHeight,
  overscan,
  renderRow,
  onScrollSync,
  sortState,
  onSortToggle,
  sortDisabled,
  sortDisabledTooltip,
}: FilesTabContentProps): React.JSX.Element {
  // 列宽拖动要跟着横向滚动走，所以这里记住滚动位置，叠一层边界热区。
  const [scrollLeft, setScrollLeft] = useState(0);
  const handleScrollSync = (left: number): void => {
    setScrollLeft(left);
    onScrollSync(left);
  };

  const boundaries: Array<{ key: ColumnKey; left: string }> = [
    { key: 'filename', left: 'calc(var(--w-filename) - 4px)' },
    { key: 'path', left: 'calc(var(--w-filename) + var(--w-path) - 4px)' },
    { key: 'size', left: 'calc(var(--w-filename) + var(--w-path) + var(--w-size) - 4px)' },
    {
      key: 'modified',
      left: 'calc(var(--w-filename) + var(--w-path) + var(--w-size) + var(--w-modified) - 4px)',
    },
  ];

  return (
    <div className="scroll-area">
      <ColumnHeader
        ref={headerRef}
        visibleColumns={visibleColumns}
        onResizeStart={onResizeStart}
        onContextMenu={onHeaderContextMenu}
        sortState={sortState}
        onSortToggle={onSortToggle}
        sortDisabled={sortDisabled}
        sortDisabledTooltip={sortDisabledTooltip}
      />
      <div className="flex-fill list-area">
        {displayState !== 'results' ? (
          <StateDisplay
            state={displayState}
            message={displayState === 'empty' ? emptyHint : searchErrorMessage}
            indexingHint={indexingHint}
            query={currentQuery}
            hasTypeFilters={hasTypeFilters}
            onClearTypeFilters={onClearTypeFilters}
          />
        ) : (
          <VirtualList
            ref={virtualListRef}
            results={results}
            dataResultsVersion={dataResultsVersion}
            displayedResultsVersion={displayedResultsVersion}
            rowHeight={rowHeight}
            overscan={overscan}
            renderRow={renderRow}
            onScrollSync={handleScrollSync}
          />
        )}
        {displayState === 'results' ? (
          <div
            className="col-resize-layer"
            aria-hidden="true"
            style={{ transform: `translateX(${-scrollLeft}px)` }}
          >
            {boundaries.map((boundary) => (
              <span
                key={boundary.key}
                className="col-resize-strip"
                style={{ left: boundary.left }}
                onMouseDown={onResizeStart(boundary.key)}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
