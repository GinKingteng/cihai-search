import { useCallback, useEffect, useMemo, useState } from 'react';
import { COLUMN_KEYS, DEFAULT_COLUMN_ORDER } from '../constants';
import type { ColumnKey } from '../constants';

export type ColumnConfig = {
  // 所有列的先后顺序（含隐藏列）；用户可自定义左右位置
  order: ColumnKey[];
  // 被隐藏的列；文件名始终显示，不允许隐藏
  hidden: ColumnKey[];
};

export const DEFAULT_COLUMN_CONFIG: ColumnConfig = {
  order: DEFAULT_COLUMN_ORDER,
  hidden: [],
};

const STORAGE_KEY = 'cardinal.columnConfig';
const VALID_KEYS = new Set<ColumnKey>(COLUMN_KEYS);

const isColumnKey = (value: unknown): value is ColumnKey =>
  typeof value === 'string' && VALID_KEYS.has(value as ColumnKey);

const unique = <T,>(list: T[]): T[] => list.filter((item, index) => list.indexOf(item) === index);

export const normalizeColumnConfig = (value: unknown): ColumnConfig => {
  if (!value || typeof value !== 'object') {
    return DEFAULT_COLUMN_CONFIG;
  }
  const raw = value as { order?: unknown; hidden?: unknown };
  const order = unique(Array.isArray(raw.order) ? raw.order.filter(isColumnKey) : []);
  // 版本升级新增的列自动补到末尾，老配置不会丢列
  for (const key of DEFAULT_COLUMN_ORDER) {
    if (!order.includes(key)) {
      order.push(key);
    }
  }
  const hidden = unique(
    Array.isArray(raw.hidden)
      ? raw.hidden.filter((key): key is ColumnKey => isColumnKey(key) && key !== 'filename')
      : [],
  );
  return { order, hidden };
};

const readStoredConfig = (): ColumnConfig => {
  if (typeof window === 'undefined') {
    return DEFAULT_COLUMN_CONFIG;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_COLUMN_CONFIG;
    }
    return normalizeColumnConfig(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_COLUMN_CONFIG;
  }
};

export type ColumnPreferencesControls = {
  columnConfig: ColumnConfig;
  setColumnConfig: (next: ColumnConfig) => void;
  // 按用户顺序排好的可见列
  visibleColumns: ColumnKey[];
};

export const useColumnPreferences = (): ColumnPreferencesControls => {
  const [columnConfig, setColumnConfigState] = useState<ColumnConfig>(() => readStoredConfig());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(columnConfig));
    } catch {
      /* 存不下就算了，不影响使用 */
    }
  }, [columnConfig]);

  const setColumnConfig = useCallback((next: ColumnConfig) => {
    setColumnConfigState(normalizeColumnConfig(next));
  }, []);

  const visibleColumns = useMemo(
    () =>
      columnConfig.order.filter(
        (key) => key === 'filename' || !columnConfig.hidden.includes(key),
      ),
    [columnConfig],
  );

  return { columnConfig, setColumnConfig, visibleColumns };
};
