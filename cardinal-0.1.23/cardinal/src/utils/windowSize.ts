import { getCurrentWindow, currentMonitor } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';

// 布局所需宽度：不够就自动把窗口拉宽（不超过屏幕可用宽度）
export const LAYOUT_WIDTH = {
  // 筛选栏 + 文件夹栏 + 列表（列表至少 ~640 才能显示四列）
  threePane: 1520,
  // 筛选栏 + 列表
  twoPane: 1120,
};

export function computeTargetWidth(current: number, required: number, max: number): number {
  if (current >= required) {
    return current;
  }
  const target = Math.min(required, max);
  return Math.max(current, target);
}

// 只拉宽、不缩窄；拿不到信息就安静放弃
export async function ensureWindowWidth(required: number): Promise<void> {
  try {
    const win = getCurrentWindow();
    const [size, scale, monitor] = await Promise.all([
      win.innerSize(),
      win.scaleFactor(),
      currentMonitor(),
    ]);
    const factor = scale || 1;
    const current = size.width / factor;
    const max = monitor ? monitor.size.width / factor - 80 : required;
    const target = computeTargetWidth(current, required, max);
    if (target > current + 4) {
      await win.setSize(new LogicalSize(Math.round(target), Math.round(size.height / factor)));
    }
  } catch (error) {
    console.warn('调整窗口宽度失败', error);
  }
}
