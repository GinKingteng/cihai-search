// UI constants

// Column width ratios derived from the viewport width percentages.
export const COL_WIDTH_RATIOS = {
  filename: 0.22,
  path: 0.2,
  type: 0.07,
  extension: 0.07,
  fullPath: 0.18,
  size: 0.08,
  modified: 0.09,
  created: 0.09,
} as const;

export type ColumnKey = keyof typeof COL_WIDTH_RATIOS;

// 每列至少要放得下自己那一列的内容：
// 时间列要装下 "2026-09-21 02:15:16"，大小列要装下 "14.6 KB"，否则会被截成 02:…
export const COL_MIN_WIDTHS: Record<ColumnKey, number> = {
  filename: 240,
  path: 170,
  type: 84,
  extension: 96,
  fullPath: 220,
  size: 84,
  // 「2026-09-21 02:15:16」19 个字符，13px 下需要约 170 才不被省略
  modified: 172,
  created: 172,
};

// 默认列顺序；用户可在设置里调整顺序和显示/隐藏（文件名始终显示）
export const DEFAULT_COLUMN_ORDER: ColumnKey[] = [
  'filename',
  'type',
  'extension',
  'path',
  'fullPath',
  'size',
  'modified',
  'created',
];

export const COLUMN_KEYS: ColumnKey[] = Object.keys(COL_WIDTH_RATIOS) as ColumnKey[];

// 空间不够时按这个顺序丢列：先丢「创建时间」，再丢「大小」，最后丢「路径」
export const COLUMN_DROP_ORDER: ColumnKey[] = ['created', 'size', 'path'];

export const ALL_COLUMNS: ColumnKey[] = [...DEFAULT_COLUMN_ORDER];

// 只给可见列分宽度：先满足各自最小宽度，剩余按比例分；隐藏列保持最小宽度备用
export const calculateColWidths = (
  windowWidth: number,
  visible: ColumnKey[],
): Record<ColumnKey, number> => {
  const availableWidth = windowWidth - CONTAINER_PADDING - SCROLLBAR_WIDTH;
  const widths = {} as Record<ColumnKey, number>;
  for (const key of COLUMN_KEYS) {
    widths[key] = COL_MIN_WIDTHS[key];
  }
  const minTotal = visible.reduce((sum, key) => sum + COL_MIN_WIDTHS[key], 0);
  const ratioTotal = visible.reduce((sum, key) => sum + COL_WIDTH_RATIOS[key], 0) || 1;

  if (availableWidth >= minTotal) {
    const extra = availableWidth - minTotal;
    for (const key of visible) {
      widths[key] = COL_MIN_WIDTHS[key] + Math.floor((extra * COL_WIDTH_RATIOS[key]) / ratioTotal);
    }
    return widths;
  }

  // 空间不够：每列保持最小可读宽度，总宽超出容器 → 出现横向滚动
  for (const key of visible) {
    widths[key] = COL_MIN_WIDTHS[key];
  }
  return widths;
};

// 先给每列留够最小宽度，剩下的按比例分；空间实在不够就退回按比例分（可横向滚动）。
export const calculateInitialColWidths = (windowWidth: number): Record<ColumnKey, number> => {
  const availableWidth = windowWidth - CONTAINER_PADDING - SCROLLBAR_WIDTH;
  const minTotal = COLUMN_KEYS.reduce((sum, key) => sum + COL_MIN_WIDTHS[key], 0);
  const ratioTotal = COLUMN_KEYS.reduce((sum, key) => sum + COL_WIDTH_RATIOS[key], 0);
  const widths = {} as Record<ColumnKey, number>;

  if (availableWidth >= minTotal) {
    const extra = availableWidth - minTotal;
    for (const key of COLUMN_KEYS) {
      widths[key] = COL_MIN_WIDTHS[key] + Math.floor((extra * COL_WIDTH_RATIOS[key]) / ratioTotal);
    }
    return widths;
  }

  for (const key of COLUMN_KEYS) {
    widths[key] = Math.max(Math.floor(availableWidth * COL_WIDTH_RATIOS[key]), MIN_COL_WIDTH);
  }
  return widths;
};

export const ROW_HEIGHT = 44;
export const CONTAINER_PADDING = 10;
// Keep in sync with the CSS variable --virtual-scrollbar-width.
export const SCROLLBAR_WIDTH = 14;

// Minimum thumb height for the virtual scrollbar (in px). Keep this in sync with
// the CSS variable --virtual-scrollbar-thumb-min in src/App.css.
export const SCROLLBAR_THUMB_MIN = 24;

// Cache and performance tuning
export const CACHE_SIZE = 1000;
export const SEARCH_DEBOUNCE_MS = 300;
export const STATUS_FADE_DELAY_MS = 2000;
export const OVERSCAN_ROW_COUNT = 1;

export const MIN_COL_WIDTH = 30;
export const MAX_COL_WIDTH = 10000;
