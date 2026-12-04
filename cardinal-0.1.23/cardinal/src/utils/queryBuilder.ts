// 合成最终查询：关键词 + 自建筛选项的关键词 + 范围（file: / folder:）
// + ext:a;b;c + 位置（in:）+ 大小（size:>10mb）+ 时间（dm:pastmonth）
// + 排除项（!关键词 / !ext:a;b）。关键词为空且只选类型时产出 "file: ext:docx"。
import { normalizeExts } from '../constants/fileTypes';

export type QueryScope = 'files' | 'all' | 'folders';

export type QueryFilterOptions = {
  exts: string[];
  scope?: QueryScope;
  keywords?: string[];
  inPath?: string;
  sizeQuery?: string;
  dateQuery?: string;
  excludeKeywords?: string[];
  // any = 命中任一即排除（!a !b）；all = 全部命中才排除（!(a b)）
  excludeMode?: 'any' | 'all';
  excludeExts?: string[];
};

export function buildEffectiveQuery(keyword: string, options: QueryFilterOptions): string {
  const parts: string[] = [];
  const base = keyword.trim();
  if (base) {
    parts.push(base);
  }

  for (const extra of options.keywords ?? []) {
    const term = extra.trim();
    if (term) {
      parts.push(term);
    }
  }

  if (options.scope === 'files') {
    parts.push('file:');
  } else if (options.scope === 'folders') {
    parts.push('folder:');
  }

  const exts = normalizeExts(options.exts);
  if (exts.length > 0) {
    parts.push(`ext:${exts.join(';')}`);
  }

  const inPath = (options.inPath ?? '').trim();
  if (inPath) {
    parts.push(inPath.includes(' ') ? `in:"${inPath}"` : `in:${inPath}`);
  }

  if (options.sizeQuery) {
    parts.push(options.sizeQuery);
  }
  if (options.dateQuery) {
    parts.push(options.dateQuery);
  }

  // 排除：文件名包含这些词的不要
  const excludeWords = (options.excludeKeywords ?? []).map((word) => word.trim()).filter(Boolean);
  if (excludeWords.length > 0) {
    if (options.excludeMode === 'all' && excludeWords.length > 1) {
      // 全部命中才排除：!(a b)
      parts.push(`!(${excludeWords.join(' ')})`);
    } else {
      for (const word of excludeWords) {
        parts.push(`!${word}`);
      }
    }
  }
  // 排除：这些后缀的不要
  const excluded = normalizeExts(options.excludeExts ?? []);
  if (excluded.length > 0) {
    parts.push(`!ext:${excluded.join(';')}`);
  }

  return parts.join(' ');
}
