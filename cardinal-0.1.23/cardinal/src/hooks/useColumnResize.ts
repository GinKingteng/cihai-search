import { useEffect, useRef, useState, useCallback } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  CONTAINER_PADDING,
  calculateColWidths,
  MAX_COL_WIDTH,
  MIN_COL_WIDTH,
  resolveVisibleColumns,
} from '../constants';
import type { ColumnKey } from '../constants';
import { startColumnResizeDrag } from './resizeDrag';

type ColumnWidths = Record<ColumnKey, number>;

// 列宽要铺满的是列表可视区，不是整个窗口：侧栏展开时它比窗口窄 220px。
// calculateInitialColWidths 会先扣掉一份内边距，这里补回去，量到多少就铺多少。
const measureListWidth = (): number => {
  const viewport = document.querySelector<HTMLElement>('.virtual-list-viewport');
  if (viewport && viewport.clientWidth > 0) {
    return viewport.clientWidth + CONTAINER_PADDING;
  }
  return window.innerWidth;
};

// getLayoutKey 返回值变了（侧栏开合、切换页签、列表从加载中变为有结果）
// 说明列表宽度变了，按实际宽度重新铺满。用户手动拖过的列宽在布局不变时保留。
export function useColumnResize(getLayoutKey: () => string) {
  const initialWidth = measureListWidth();
  const initialVisible = resolveVisibleColumns(initialWidth);
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(initialVisible);
  const [colWidths, setColWidths] = useState<ColumnWidths>(() =>
    calculateColWidths(initialWidth, initialVisible),
  );
  const lastLayoutKeyRef = useRef<string | null>(null);
  const observedViewportRef = useRef<Element | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  const clampWidth = useCallback(
    (value: number) => Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, value)),
    [],
  );

  const onResizeStart = useCallback(
    (key: ColumnKey) => (e: ReactMouseEvent<HTMLSpanElement>) => {
      const startWidth = colWidths[key];
      startColumnResizeDrag({
        event: e,
        startWidth,
        clampWidth,
        applyWidth: (newWidth) => {
          setColWidths((prev) => ({ ...prev, [key]: newWidth }));
        },
      });
    },
    [clampWidth, colWidths],
  );

  const autoFitColumns = useCallback(() => {
    const width = measureListWidth();
    const visible = resolveVisibleColumns(width);
    setVisibleColumns(visible);
    setColWidths(calculateColWidths(width, visible));
  }, []);

  // 列表容器宽度一变就重算：侧栏开合、文件夹栏开关、窗口缩放都走这里
  useEffect(() => {
    const viewport = document.querySelector<Element>('.virtual-list-viewport');
    if (viewport === observedViewportRef.current && resizeObserverRef.current) {
      return;
    }
    resizeObserverRef.current?.disconnect();
    observedViewportRef.current = viewport;
    if (!viewport) {
      resizeObserverRef.current = null;
      return;
    }
    const observer = new ResizeObserver(() => {
      autoFitColumns();
    });
    observer.observe(viewport);
    resizeObserverRef.current = observer;
  });

  useEffect(() => () => resizeObserverRef.current?.disconnect(), []);

  // 每次渲染后比对布局：首次渲染时列表还没出来，要等它出现才能量到宽度。
  useEffect(() => {
    const key = getLayoutKey();
    if (lastLayoutKeyRef.current === key) {
      return;
    }
    lastLayoutKeyRef.current = key;
    autoFitColumns();
  });

  return {
    colWidths,
    visibleColumns,
    onResizeStart,
    autoFitColumns,
  };
}
