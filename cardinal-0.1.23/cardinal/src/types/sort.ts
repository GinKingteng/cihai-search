export type SortKey =
  | 'filename'
  | 'directory'
  | 'fullPath'
  | 'type'
  | 'extension'
  | 'size'
  | 'mtime'
  | 'ctime';

export type SortDirection = 'asc' | 'desc';

export type SortState = {
  key: SortKey;
  direction: SortDirection;
} | null;
