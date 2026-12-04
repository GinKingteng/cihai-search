// 文件类型树：大类 -> 子类 -> 扩展名（不含点、小写）。
// 需求：需求.md R5（不少于 Everything 的 8 项：音频 / 压缩 / 文档 / 可执行 / 文件夹 /
// 图片 / 视频，加上「全部」）、R8（.rp 原型必须有归属）、R2（每个子类都列出全部后缀）。
// 文件夹不在这里：它由顶部的「仅文件 / 全部 / 仅文件夹」范围切换承担。

export type SubType = {
  id: string;
  label: string;
  exts: string[];
};

export type TypeGroup = {
  id: string;
  label: string;
  subs: SubType[];
  /** 默认不索引、因而不在左侧展示（例如代码、数据库） */
  hiddenByDefault?: boolean;
};

export type GroupSelectionState = 'none' | 'some' | 'all';

export const FILE_TYPE_GROUPS: readonly TypeGroup[] = [
  {
    id: 'doc',
    label: '文档',
    subs: [
      { id: 'doc.word', label: 'Word', exts: ['doc', 'docx', 'docm', 'rtf', 'odt', 'pages', 'wps'] },
      { id: 'doc.text', label: '纯文本', exts: ['txt', 'text'] },
      { id: 'doc.md', label: 'Markdown', exts: ['md', 'markdown', 'mdx'] },
      { id: 'doc.pdf', label: 'PDF', exts: ['pdf'] },
      { id: 'doc.tex', label: 'TeX', exts: ['tex', 'latex', 'bib'] },
      { id: 'doc.ebook', label: '电子书', exts: ['epub', 'mobi', 'azw', 'azw3', 'fb2', 'djvu', 'chm'] },
      { id: 'doc.mail', label: '邮件', exts: ['eml', 'msg', 'mbox', 'pst', 'ost'] },
      { id: 'doc.mind', label: '思维导图', exts: ['xmind', 'mm', 'opml'] },
    ],
  },
  {
    id: 'sheet',
    label: '表格',
    subs: [
      { id: 'sheet.excel', label: 'Excel', exts: ['xls', 'xlsx', 'xlsm', 'xlsb', 'et'] },
      { id: 'sheet.csv', label: 'CSV / TSV', exts: ['csv', 'tsv'] },
      { id: 'sheet.numbers', label: 'Numbers / ODS', exts: ['numbers', 'ods'] },
    ],
  },
  {
    id: 'slide',
    label: '演示',
    subs: [
      { id: 'slide.ppt', label: 'PowerPoint', exts: ['ppt', 'pptx', 'pps', 'ppsx', 'potx', 'dps'] },
      { id: 'slide.key', label: 'Keynote', exts: ['key'] },
      { id: 'slide.odp', label: 'ODP', exts: ['odp'] },
    ],
  },
  {
    id: 'image',
    label: '图片',
    subs: [
      {
        id: 'image.raster',
        label: '位图',
        exts: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'heif', 'avif'],
      },
      { id: 'image.vector', label: '矢量', exts: ['svg', 'eps'] },
      { id: 'image.raw', label: '相机原始', exts: ['raw', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'rw2', 'orf'] },
      { id: 'image.icon', label: '图标', exts: ['ico', 'icns'] },
    ],
  },
  {
    id: 'video',
    label: '视频',
    subs: [
      {
        id: 'video.common',
        label: '常见格式',
        exts: ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'flv', 'webm', 'mpg', 'mpeg'],
      },
      { id: 'video.pro', label: '专业素材', exts: ['mxf', 'r3d', 'braw', 'prproj', 'fcpxml'] },
      { id: 'video.stream', label: '流媒体', exts: ['ts', 'm3u8', 'mpd'] },
      { id: 'video.sub', label: '字幕', exts: ['srt', 'ass', 'ssa', 'vtt'] },
    ],
  },
  {
    id: 'audio',
    label: '音频',
    subs: [
      { id: 'audio.common', label: '常见格式', exts: ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'wma', 'opus'] },
      { id: 'audio.lossless', label: '无损', exts: ['flac', 'ape', 'aiff', 'alac', 'dsf'] },
      { id: 'audio.project', label: '音频工程', exts: ['aup', 'logicx', 'ptx', 'als', 'flp', 'band'] },
    ],
  },
  {
    id: 'proto',
    label: '原型 / 设计',
    subs: [
      { id: 'proto.axure', label: 'Axure', exts: ['rp', 'rplib', 'rppkg'] },
      { id: 'proto.source', label: '设计源文件', exts: ['psd', 'psb', 'ai', 'sketch', 'fig', 'xd', 'afdesign', 'cdr'] },
    ],
  },
  {
    id: 'archive',
    label: '压缩包',
    subs: [
      { id: 'archive.common', label: '压缩', exts: ['zip', 'rar', '7z'] },
      { id: 'archive.tar', label: '归档', exts: ['tar', 'gz', 'bz2', 'xz', 'tgz', 'zst'] },
      { id: 'archive.image', label: '镜像', exts: ['iso', 'img', 'dmg'] },
    ],
  },
  {
    id: 'code',
    label: '代码',
    subs: [
      {
        id: 'code.frontend',
        label: '前端',
        exts: ['html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'ts', 'tsx', 'vue', 'svelte'],
      },
      {
        id: 'code.backend',
        label: '后端 / 系统',
        exts: ['py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'cs', 'c', 'h', 'cpp', 'hpp', 'swift', 'm', 'mm'],
      },
      { id: 'code.script', label: '脚本', exts: ['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'] },
      {
        id: 'code.data',
        label: '数据 / 配置',
        exts: ['json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'conf',  'sql'],
      },
    ],
  },
  {
    id: 'cad',
    label: '图纸 / 三维',
    subs: [
      { id: 'cad.drawing', label: 'CAD 图纸', exts: ['dwg', 'dxf', 'dwf'] },
      {
        id: 'cad.model',
        label: '三维模型',
        exts: ['skp', '3dm', 'stl', 'obj', 'fbx', 'gltf', 'glb', 'step', 'stp', 'igs', 'iges'],
      },
      { id: 'cad.bim', label: 'BIM', exts: ['rvt', 'ifc'] },
    ],
  },
  {
    id: 'exec',
    label: '安装包 / 可执行',
    subs: [
      {
        id: 'exec.installer',
        label: '安装包',
        exts: ['dmg', 'pkg', 'mpkg', 'exe', 'msi', 'deb', 'rpm', 'appimage'],
      },
    ],
  },
  {
    id: 'font',
    label: '字体',
    subs: [{ id: 'font.all', label: '字体文件', exts: ['ttf', 'otf', 'ttc', 'woff', 'woff2', 'fon'] }],
  },
  {
    id: 'db',
    label: '数据库',
    subs: [{ id: 'db.all', label: '数据库文件', exts: ['db', 'sqlite', 'sqlite3', 'mdb', 'accdb', 'sql'] }],
  },
  {
    id: 'misc',
    label: '其他',
    subs: [
      { id: 'misc.torrent', label: '种子', exts: ['torrent'] },
      { id: 'misc.calendar', label: '日历 / 联系人', exts: ['ics', 'vcf'] },
      { id: 'misc.link', label: '快捷方式', exts: ['webloc', 'url', 'alias'] },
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
    ? entry.group.label
    : `${entry.group.label} · ${entry.sub.label}`;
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
