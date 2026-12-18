import i18n from '../i18n/config';

// 文件类型树：大类 -> 子类 -> 扩展名（不含点、小写）。
// 需求：需求.md R5（不少于 Everything 的 8 项：音频 / 压缩 / 文档 / 可执行 / 文件夹 /
// 图片 / 视频，加上「全部」）、R8（.rp 原型必须有归属）、R2（每个子类都列出全部后缀）。
// 文件夹不在这里：它由顶部的「仅文件 / 全部 / 仅文件夹」范围切换承担。

export type SubType = {
  id: string;
  labelKey: string;
  exts: string[];
};

export type TypeGroup = {
  id: string;
  labelKey: string;
  subs: SubType[];
  /** 默认不索引、因而不在左侧展示（例如代码、数据库） */
  hiddenByDefault?: boolean;
};

export type GroupSelectionState = 'none' | 'some' | 'all';

export const FILE_TYPE_GROUPS: readonly TypeGroup[] = [
  {
    id: 'doc',
    labelKey: 'fileTypes.groups.doc',
    subs: [
      { id: 'doc.word', labelKey: 'fileTypes.subs.doc.word', exts: ['doc', 'docx', 'docm', 'rtf', 'odt', 'pages', 'wps'] },
      { id: 'doc.text', labelKey: 'fileTypes.subs.doc.text', exts: ['txt', 'text'] },
      { id: 'doc.md', labelKey: 'fileTypes.subs.doc.md', exts: ['md', 'markdown', 'mdx'] },
      { id: 'doc.pdf', labelKey: 'fileTypes.subs.doc.pdf', exts: ['pdf'] },
      { id: 'doc.tex', labelKey: 'fileTypes.subs.doc.tex', exts: ['tex', 'latex', 'bib'] },
      { id: 'doc.ebook', labelKey: 'fileTypes.subs.doc.ebook', exts: ['epub', 'mobi', 'azw', 'azw3', 'fb2', 'djvu', 'chm'] },
      { id: 'doc.mail', labelKey: 'fileTypes.subs.doc.mail', exts: ['eml', 'msg', 'mbox', 'pst', 'ost'] },
      { id: 'doc.mind', labelKey: 'fileTypes.subs.doc.mind', exts: ['xmind', 'mm', 'opml'] },
    ],
  },
  {
    id: 'sheet',
    labelKey: 'fileTypes.groups.sheet',
    subs: [
      { id: 'sheet.excel', labelKey: 'fileTypes.subs.sheet.excel', exts: ['xls', 'xlsx', 'xlsm', 'xlsb', 'et'] },
      { id: 'sheet.csv', labelKey: 'fileTypes.subs.sheet.csv', exts: ['csv', 'tsv'] },
      { id: 'sheet.numbers', labelKey: 'fileTypes.subs.sheet.numbers', exts: ['numbers', 'ods'] },
    ],
  },
  {
    id: 'slide',
    labelKey: 'fileTypes.groups.slide',
    subs: [
      { id: 'slide.ppt', labelKey: 'fileTypes.subs.slide.ppt', exts: ['ppt', 'pptx', 'pps', 'ppsx', 'potx', 'dps'] },
      { id: 'slide.key', labelKey: 'fileTypes.subs.slide.key', exts: ['key'] },
      { id: 'slide.odp', labelKey: 'fileTypes.subs.slide.odp', exts: ['odp'] },
    ],
  },
  {
    id: 'image',
    labelKey: 'fileTypes.groups.image',
    subs: [
      {
        id: 'image.raster', labelKey: 'fileTypes.subs.image.raster',
        exts: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'heif', 'avif'],
      },
      { id: 'image.vector', labelKey: 'fileTypes.subs.image.vector', exts: ['svg', 'eps'] },
      { id: 'image.raw', labelKey: 'fileTypes.subs.image.raw', exts: ['raw', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'rw2', 'orf'] },
      { id: 'image.icon', labelKey: 'fileTypes.subs.image.icon', exts: ['ico', 'icns'] },
    ],
  },
  {
    id: 'video',
    labelKey: 'fileTypes.groups.video',
    subs: [
      {
        id: 'video.common', labelKey: 'fileTypes.subs.video.common',
        exts: ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'flv', 'webm', 'mpg', 'mpeg'],
      },
      { id: 'video.pro', labelKey: 'fileTypes.subs.video.pro', exts: ['mxf', 'r3d', 'braw', 'prproj', 'fcpxml'] },
      { id: 'video.stream', labelKey: 'fileTypes.subs.video.stream', exts: ['ts', 'm3u8', 'mpd'] },
      { id: 'video.sub', labelKey: 'fileTypes.subs.video.sub', exts: ['srt', 'ass', 'ssa', 'vtt'] },
    ],
  },
  {
    id: 'audio',
    labelKey: 'fileTypes.groups.audio',
    subs: [
      { id: 'audio.common', labelKey: 'fileTypes.subs.audio.common', exts: ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'wma', 'opus'] },
      { id: 'audio.lossless', labelKey: 'fileTypes.subs.audio.lossless', exts: ['flac', 'ape', 'aiff', 'alac', 'dsf'] },
      { id: 'audio.project', labelKey: 'fileTypes.subs.audio.project', exts: ['aup', 'logicx', 'ptx', 'als', 'flp', 'band'] },
    ],
  },
  {
    id: 'proto',
    labelKey: 'fileTypes.groups.proto',
    subs: [
      { id: 'proto.axure', labelKey: 'fileTypes.subs.proto.axure', exts: ['rp', 'rplib', 'rppkg'] },
      { id: 'proto.source', labelKey: 'fileTypes.subs.proto.source', exts: ['psd', 'psb', 'ai', 'sketch', 'fig', 'xd', 'afdesign', 'cdr'] },
    ],
  },
  {
    id: 'archive',
    labelKey: 'fileTypes.groups.archive',
    subs: [
      { id: 'archive.common', labelKey: 'fileTypes.subs.archive.common', exts: ['zip', 'rar', '7z'] },
      { id: 'archive.tar', labelKey: 'fileTypes.subs.archive.tar', exts: ['tar', 'gz', 'bz2', 'xz', 'tgz', 'zst'] },
      { id: 'archive.image', labelKey: 'fileTypes.subs.archive.image', exts: ['iso', 'img', 'dmg'] },
    ],
  },
  {
    id: 'code',
    labelKey: 'fileTypes.groups.code',
    subs: [
      {
        id: 'code.frontend', labelKey: 'fileTypes.subs.code.frontend',
        exts: ['html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'ts', 'tsx', 'vue', 'svelte'],
      },
      {
        id: 'code.backend', labelKey: 'fileTypes.subs.code.backend',
        exts: ['py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'cs', 'c', 'h', 'cpp', 'hpp', 'swift', 'm', 'mm'],
      },
      { id: 'code.script', labelKey: 'fileTypes.subs.code.script', exts: ['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'] },
      {
        id: 'code.data', labelKey: 'fileTypes.subs.code.data',
        exts: ['json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'conf',  'sql'],
      },
    ],
  },
  {
    id: 'cad',
    labelKey: 'fileTypes.groups.cad',
    subs: [
      { id: 'cad.drawing', labelKey: 'fileTypes.subs.cad.drawing', exts: ['dwg', 'dxf', 'dwf'] },
      {
        id: 'cad.model', labelKey: 'fileTypes.subs.cad.model',
        exts: ['skp', '3dm', 'stl', 'obj', 'fbx', 'gltf', 'glb', 'step', 'stp', 'igs', 'iges'],
      },
      { id: 'cad.bim', labelKey: 'fileTypes.subs.cad.bim', exts: ['rvt', 'ifc'] },
    ],
  },
  {
    id: 'exec',
    labelKey: 'fileTypes.groups.exec',
    subs: [
      {
        id: 'exec.installer', labelKey: 'fileTypes.subs.exec.installer',
        exts: ['dmg', 'pkg', 'mpkg', 'exe', 'msi', 'deb', 'rpm', 'appimage'],
      },
    ],
  },
  {
    id: 'font',
    labelKey: 'fileTypes.groups.font',
    subs: [{ id: 'font.all', labelKey: 'fileTypes.subs.font.all', exts: ['ttf', 'otf', 'ttc', 'woff', 'woff2', 'fon'] }],
  },
  {
    id: 'db',
    labelKey: 'fileTypes.groups.db',
    subs: [{ id: 'db.all', labelKey: 'fileTypes.subs.db.all', exts: ['db', 'sqlite', 'sqlite3', 'mdb', 'accdb', 'sql'] }],
  },
  {
    id: 'misc',
    labelKey: 'fileTypes.groups.misc',
    subs: [
      { id: 'misc.torrent', labelKey: 'fileTypes.subs.misc.torrent', exts: ['torrent'] },
      { id: 'misc.calendar', labelKey: 'fileTypes.subs.misc.calendar', exts: ['ics', 'vcf'] },
      { id: 'misc.link', labelKey: 'fileTypes.subs.misc.link', exts: ['webloc', 'url', 'alias'] },
    ],
  },
];

const SUB_TYPE_INDEX = new Map<string, { group: TypeGroup; sub: SubType }>();

for (const group of FILE_TYPE_GROUPS) {
  for (const sub of group.subs) {
    SUB_TYPE_INDEX.set(sub.id, { group, sub });
  }
}

export function getTypeGroup(groupId: string): TypeGroup | undefined {
  return FILE_TYPE_GROUPS.find((group) => group.id === groupId);
}

export function getSubType(subId: string): { group: TypeGroup; sub: SubType } | undefined {
  return SUB_TYPE_INDEX.get(subId);
}

export function isKnownSubTypeId(subId: string): boolean {
  return SUB_TYPE_INDEX.has(subId);
}

export function getGroupExts(groupId: string): string[] {
  const group = getTypeGroup(groupId);
  if (!group) {
    return [];
  }
  return group.subs.flatMap((sub) => sub.exts);
}

export function getGroupSubIds(groupId: string): string[] {
  return getTypeGroup(groupId)?.subs.map((sub) => sub.id) ?? [];
}

// 大类状态由子类推导，避免父子两份状态互相打架。
export function getGroupState(selected: ReadonlySet<string>, groupId: string): GroupSelectionState {
  const group = getTypeGroup(groupId);
  if (!group || group.subs.length === 0) {
    return 'none';
  }

  let count = 0;
  for (const sub of group.subs) {
    if (selected.has(sub.id)) {
      count += 1;
    }
  }

  if (count === 0) {
    return 'none';
  }
  return count === group.subs.length ? 'all' : 'some';
}

// 条件文字：单个子类的大类直接用大类名，多子类显示「大类 · 子类」。
export function getSubChipLabel(subId: string): string {
  const entry = SUB_TYPE_INDEX.get(subId);
  if (!entry) {
    return subId;
  }
  return entry.group.subs.length === 1
    ? i18n.t(entry.group.labelKey)
    : `${i18n.t(entry.group.labelKey)} · ${i18n.t(entry.sub.labelKey)}`;
}

// 规范化单个后缀：去空白、转小写、去掉前导点；含非法字符则丢弃。
// 允许字符：字母、数字、下划线、短横线（点仅作为前导标记）。
export function normalizeExtToken(token: string): string | null {
  const cleaned = token.trim().toLowerCase().replace(/^\.+/, '');
  if (!cleaned) {
    return null;
  }
  return /^[a-z0-9_-]+$/.test(cleaned) ? cleaned : null;
}

// 解析用户输入的自定义后缀，支持逗号/顿号/分号/空白分隔，非法片段忽略。
export function parseExtInput(input: string): string[] {
  const tokens = input.split(/[,，、;；\s]+/);
  const result: string[] = [];
  for (const token of tokens) {
    const normalized = normalizeExtToken(token);
    if (normalized && !result.includes(normalized)) {
      result.push(normalized);
    }
  }
  return result;
}

// 去重、小写、去点、按字母序。
export function normalizeExts(exts: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const ext of exts) {
    const normalized = normalizeExtToken(ext);
    if (normalized) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).sort();
}
