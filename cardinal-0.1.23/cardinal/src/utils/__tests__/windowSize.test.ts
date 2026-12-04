import { describe, expect, it } from 'vitest';
import { computeTargetWidth } from '../windowSize';

describe('computeTargetWidth', () => {
  it('已经够宽就不动', () => {
    expect(computeTargetWidth(1400, 1280, 1600)).toBe(1400);
  });

  it('不够宽就拉到所需宽度', () => {
    expect(computeTargetWidth(1100, 1280, 1600)).toBe(1280);
  });

  it('屏幕放不下时拉到屏幕上限', () => {
    expect(computeTargetWidth(1100, 1280, 1180)).toBe(1180);
  });

  it('屏幕比当前还窄时保持不动', () => {
    expect(computeTargetWidth(1100, 1280, 1000)).toBe(1100);
  });
});
