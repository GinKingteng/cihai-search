import { afterAll, describe, expect, it } from 'vitest';
import i18n, { LANGUAGE_OPTIONS } from '../config';
import enUS from '../resources/en-US.json';
import zhCN from '../resources/zh-CN.json';
import { CHANGELOG } from '../../constants/changelog';

type Resource = Record<string, unknown>;

function flatten(input: unknown, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return out;
  }
  for (const [key, value] of Object.entries(input as Resource)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatten(value, path));
    } else {
      out[path] = value;
    }
  }
  return out;
}

const normalizePlural = (key: string): string => key.replace(/_(one|other|zero|two|few|many)$/, '');

function collectCjkStrings(input: unknown, path = ''): string[] {
  if (typeof input === 'string') {
    return /[\u4e00-\u9fff]/.test(input) ? [path] : [];
  }
  if (Array.isArray(input)) {
    return input.flatMap((item, index) => collectCjkStrings(item, `${path}[${index}]`));
  }
  if (input && typeof input === 'object') {
    return Object.entries(input as Resource).flatMap(([key, value]) =>
      collectCjkStrings(value, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe('i18n 资源完整性', () => {
  afterAll(async () => {
    await i18n.changeLanguage('zh-CN');
  });

  it('保留 15 个语种', () => {
    expect(LANGUAGE_OPTIONS).toHaveLength(15);
  });

  it('en-US 与 zh-CN 的 key 完整对齐（忽略复数后缀）', () => {
    const en = new Set(Object.keys(flatten(enUS)).map(normalizePlural));
    const zh = new Set(Object.keys(flatten(zhCN)).map(normalizePlural));
    expect([...en].filter((key) => !zh.has(key))).toEqual([]);
    expect([...zh].filter((key) => !en.has(key))).toEqual([]);
  });

  it('英文资源不含中文字符（含数组与嵌套对象）', () => {
    expect(collectCjkStrings(enUS)).toEqual([]);
  });

  it('changelog 本地化条目数与数据条目数一致（en/zh）', async () => {
    const en = flatten(enUS).changelog as unknown[];
    const zh = flatten(zhCN).changelog as unknown[];
    expect(Array.isArray(en)).toBe(true);
    expect(Array.isArray(zh)).toBe(true);
    expect((en as unknown[]).length).toBe(CHANGELOG.length);
    expect((zh as unknown[]).length).toBe(CHANGELOG.length);
  });

  it('缺失 key 回退到英文而不是中文', async () => {
    await i18n.changeLanguage('ja-JP');
    const enValue = (flatten(enUS) as Record<string, string>)['preferences.usage.label'];
    expect(i18n.t('preferences.usage.label')).toBe(enValue);
    // 已有日文翻译的 key 仍使用日文
    expect(i18n.t('preferences.title')).not.toBe((flatten(enUS) as Record<string, string>)['preferences.title']);
    await i18n.changeLanguage('zh-CN');
  });
});
