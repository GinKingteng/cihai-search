import { describe, expect, it } from 'vitest';
import { buildEffectiveQuery } from '../queryBuilder';

describe('buildEffectiveQuery', () => {
  it('默认只要文件：追加 file:', () => {
    expect(buildEffectiveQuery('报告', { exts: [], scope: 'files' })).toBe('报告 file:');
  });

  it('范围选全部时不加 file: / folder:', () => {
    expect(buildEffectiveQuery('报告', { exts: [], scope: 'all' })).toBe('报告');
  });

  it('范围选仅文件夹时加 folder:', () => {
    expect(buildEffectiveQuery('', { exts: [], scope: 'folders' })).toBe('folder:');
  });

  it('关键词为空、只选类型时不留前导空格', () => {
    expect(buildEffectiveQuery('', { exts: ['docx'], scope: 'files' })).toBe('file: ext:docx');
    expect(buildEffectiveQuery('', { exts: ['docx'], scope: 'all' })).toBe('ext:docx');
  });

  it('扩展名去点、小写、去重并按字母序', () => {
    expect(
      buildEffectiveQuery('报告', {
        exts: ['.DOCX', 'pdf', 'docx', 'Pdf', 'xlsx'],
        scope: 'files',
      }),
    ).toBe('报告 file: ext:docx;pdf;xlsx');
  });

  it('忽略空串与非法后缀', () => {
    expect(buildEffectiveQuery('', { exts: ['', '.', 'd wg', '!!', 'dwg'], scope: 'all' })).toBe('ext:dwg');
  });

  it('自建筛选项的关键词作为附加条件', () => {
    expect(buildEffectiveQuery('', { exts: ['rp'], scope: 'files', keywords: ['合同', ' '] })).toBe(
      '合同 file: ext:rp',
    );
  });

  it('位置：带空格时加引号', () => {
    expect(buildEffectiveQuery('', { exts: [], scope: 'all', inPath: '/Users/我/工作 文档' })).toBe(
      'in:"/Users/我/工作 文档"',
    );
    expect(buildEffectiveQuery('', { exts: [], scope: 'all', inPath: '/Users/我/工作' })).toBe(
      'in:/Users/我/工作',
    );
  });

  it('大小与时间条件原样追加', () => {
    expect(
      buildEffectiveQuery('', { exts: [], scope: 'all', sizeQuery: 'size:>10mb', dateQuery: 'dm:pastmonth' }),
    ).toBe('size:>10mb dm:pastmonth');
  });

  it('排除：默认命中任一就排除', () => {
    expect(
      buildEffectiveQuery('', { exts: [], scope: 'files', excludeKeywords: ['备份', '副本'], excludeMode: 'any' }),
    ).toBe('file: !备份 !副本');
  });

  it('排除：全部命中才排除时用 !(a b)', () => {
    expect(
      buildEffectiveQuery('', { exts: [], scope: 'files', excludeKeywords: ['备份', '副本'], excludeMode: 'all' }),
    ).toBe('file: !(备份 副本)');
  });

  it('排除：只有一个词时两种模式结果一致', () => {
    expect(
      buildEffectiveQuery('', { exts: [], scope: 'all', excludeKeywords: ['备份'], excludeMode: 'all' }),
    ).toBe('!备份');
  });

  it('所有条件为空时返回空串', () => {
    expect(buildEffectiveQuery('', { exts: [], scope: 'all' })).toBe('');
  });
});
