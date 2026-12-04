import { describe, expect, it } from 'vitest';
import { formatBytes } from '../format';

describe('formatBytes', () => {
  it('按量级切换单位，不再一律显示 KB', () => {
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB');
  });

  it('小于 1 KB 用字节', () => {
    expect(formatBytes(500)).toBe('500 B');
  });

  it('超过 100 不带小数', () => {
    expect(formatBytes(150 * 1024 * 1024)).toBe('150 MB');
  });

  it('非法输入返回 null', () => {
    expect(formatBytes(null)).toBeNull();
    expect(formatBytes(undefined)).toBeNull();
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
