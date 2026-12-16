import React, { memo, useCallback, DragEvent, useRef } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import { MiddleEllipsisHighlight } from './MiddleEllipsisHighlight';
import { formatBytes, formatTimestamp } from '../utils/format';
import type { SearchResultItem } from '../types/search';
import { ALL_COLUMNS } from '../constants';
import type { ColumnKey } from '../constants';
import { startNativeFileDrag } from '../utils/drag';
import { getFileExtension, splitPath } from '../utils/path';
import { useTranslation } from 'react-i18next';

type FileRowProps = {
  item: SearchResultItem;
  rowIndex: number;
  style?: CSSProperties;
  onContextMenu?: (event: ReactMouseEvent<HTMLDivElement>, path: string, rowIndex: number) => void;
  onOpen?: (path: string) => void;
  onSelect: (
    rowIndex: number,
    options: { isShift: boolean; isMeta: boolean; isCtrl: boolean },
  ) => void;
  isSelected?: boolean;
  selectedPathsForDrag?: string[];
  caseInsensitive?: boolean;
  highlightTerms?: readonly string[];
  visibleColumns?: ColumnKey[];
};

export const FileRow = memo(function FileRow({
  item,
  rowIndex,
  style,
  onContextMenu,
  onOpen,
  onSelect,
  isSelected = false,
  selectedPathsForDrag = [],
  caseInsensitive,
  highlightTerms,
  visibleColumns,
}: FileRowProps): React.JSX.Element {
  const { t } = useTranslation();
  const pendingSelectRef = useRef<{
    isShift: boolean;
    isMeta: boolean;
    isCtrl: boolean;
  } | null>(null);

  const path = item.path;
  const pathParts = splitPath(path);
  const filename = path === '/' ? '' : pathParts.name;
  const directoryPath = pathParts.directory;

  const metadata = item.metadata;
  const mtimeSec = metadata?.mtime ?? item.mtime;
  const ctimeSec = metadata?.ctime ?? item.ctime;
  const sizeBytes = metadata?.size ?? item.size;
  const sizeText = metadata?.type !== 1 ? formatBytes(sizeBytes) : null;
  // 0 当作「没有」，否则会显示成 1970-01-01
  const mtimeText = mtimeSec ? formatTimestamp(mtimeSec) : null;
  const ctimeText = ctimeSec ? formatTimestamp(ctimeSec) : null;
  const extensionText = metadata?.type === 1 ? null : getFileExtension(filename) || null;
  const typeText =
    metadata == null
      ? null
      : metadata.type === 0
        ? t('columns.types.file')
        : metadata.type === 1
          ? t('columns.types.dir')
          : metadata.type === 2
            ? t('columns.types.symlink')
            : t('columns.types.unknown');

  const handleContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (onContextMenu) {
      onContextMenu(e, path, rowIndex);
    }
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }

    const options = {
      isShift: e.shiftKey,
      isMeta: e.metaKey,
      isCtrl: e.ctrlKey,
    };

    const hasModifier = options.isShift || options.isMeta || options.isCtrl;
    if (!isSelected || hasModifier) {
      onSelect(rowIndex, options);
      pendingSelectRef.current = null;
      return;
    }

    pendingSelectRef.current = options;
  };

  const handleMouseUp = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }

    const pending = pendingSelectRef.current;
    if (!pending) {
      return;
    }

    pendingSelectRef.current = null;
    onSelect(rowIndex, pending);
  };

  const handleDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (path && onOpen) {
      onOpen(path);
    }
  };

  const handleDragStart = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!path) {
        return;
      }

      pendingSelectRef.current = null;

      const dataTransfer = e.dataTransfer;
      if (!dataTransfer) {
        return;
      }

      const isDraggingSelected = isSelected && selectedPathsForDrag.length > 0;
      const pathsToDrag = isDraggingSelected ? selectedPathsForDrag : [path];

      dataTransfer.effectAllowed = 'copy';
      dataTransfer.setData('text/plain', pathsToDrag.join('\n'));
      void startNativeFileDrag({ paths: pathsToDrag, icon: item.icon });
    },
    [isSelected, item.icon, path, selectedPathsForDrag],
  );

  const rowClassName = [
    'row',
    'columns',
    rowIndex % 2 === 0 ? 'row-even' : 'row-odd',
    isSelected ? 'row-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const columnsToRender =
    visibleColumns && visibleColumns.length > 0 ? visibleColumns : ALL_COLUMNS;

  const renderCell = (key: ColumnKey): React.ReactNode => {
    switch (key) {
      case 'filename':
        return (
          <div key={key} className="filename-column">
            {item.icon ? (
              <img src={item.icon} alt="icon" className="file-icon" />
            ) : (
              <span className="file-icon file-icon-placeholder" aria-hidden="true" />
            )}
            <MiddleEllipsisHighlight
              className="filename-text"
              text={filename}
              highlightTerms={highlightTerms}
              caseInsensitive={caseInsensitive}
            />
          </div>
        );
      case 'path':
        return (
          <span key={key} className="path-text" title={directoryPath}>
            {directoryPath}
          </span>
        );
      case 'type':
        return (
          <span key={key} className={`type-text ${!typeText ? 'muted' : ''}`}>
            {typeText || '—'}
          </span>
        );
      case 'extension':
        return (
          <span key={key} className={`extension-text ${!extensionText ? 'muted' : ''}`}>
            {extensionText || '—'}
          </span>
        );
      case 'fullPath':
        return (
          <span key={key} className="fullpath-text">
            {path}
          </span>
        );
      case 'size':
        return (
          <span key={key} className={`size-text ${!sizeText ? 'muted' : ''}`}>
            {sizeText || '—'}
          </span>
        );
      case 'modified':
        return (
          <span key={key} className={`mtime-text ${!mtimeText ? 'muted' : ''}`}>
            {mtimeText || '—'}
          </span>
        );
      case 'created':
        return (
          <span key={key} className={`ctime-text ${!ctimeText ? 'muted' : ''}`}>
            {ctimeText || '—'}
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div
      style={style}
      className={rowClassName}
      data-row-path={path}
      onContextMenu={handleContextMenu}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onDoubleClick={handleDoubleClick}
      draggable={true}
      onDragStart={handleDragStart}
      aria-selected={isSelected}
      title={path}
    >
      {columnsToRender.map(renderCell)}
    </div>
  );
});

FileRow.displayName = 'FileRow';
