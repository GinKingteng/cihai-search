import { afterAll, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';

const hoisted = vi.hoisted(() => ({
  openedUrls: [] as string[],
  lastMenu: null as null | { items: Array<Record<string, unknown>> },
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: (url: string) => {
    hoisted.openedUrls.push(url);
    return Promise.resolve();
  },
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: hoisted.invoke }));
vi.mock('@tauri-apps/api/menu', () => {
  class Menu {
    items: Array<Record<string, unknown>>;
    constructor(options: { items: Array<Record<string, unknown>> }) {
      this.items = options.items;
    }
    static async new(options: { items: Array<Record<string, unknown>> }) {
      return new Menu(options);
    }
    async setAsAppMenu() {
      hoisted.lastMenu = { items: this.items };
    }
  }
  class Submenu {
    constructor(options: Record<string, unknown>) {
      Object.assign(this, options);
    }
    static async new(options: Record<string, unknown>) {
      return new Submenu(options);
    }
    async setAsHelpMenuForNSApp() {}
  }
  class MenuItem {
    constructor(options: Record<string, unknown>) {
      Object.assign(this, options);
    }
    static async new(options: Record<string, unknown>) {
      return new MenuItem(options);
    }
  }
  class PredefinedMenuItem extends MenuItem {}
  return { Menu, Submenu, MenuItem, PredefinedMenuItem };
});

describe('应用菜单', () => {
  afterAll(async () => {
    const i18n = (await import('../i18n/config')).default;
    await i18n.changeLanguage('zh-CN');
  });

  it('Windows 不创建应用菜单，避免窗口标题栏下方出现 Edit/View/Window/Help 菜单栏', async () => {
    vi.resetModules();
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32' });
    try {
      const mod = await import('../menu');
      await mod.initializeAppMenu();
      // 切换语言后会触发语言变化监听，也不能重新创建菜单
      const i18n = (await import('../i18n/config')).default;
      await i18n.changeLanguage('en-US');
      await new Promise((resolve) => setTimeout(resolve, 20));
      await i18n.changeLanguage('zh-CN');
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      vi.unstubAllGlobals();
    }
    expect(hoisted.lastMenu).toBeNull();
  });

  it('中英文菜单使用本地化应用名，获取更新打开官网下载页', async () => {
    const i18n = (await import('../i18n/config')).default;
    await i18n.changeLanguage('zh-CN');
    const { initializeAppMenu } = await import('../menu');
    await initializeAppMenu();
    await waitFor(() => expect(hoisted.lastMenu).not.toBeNull());

    const appSubmenuZh = hoisted.lastMenu!.items[0] as { text: string; items: Array<{ text?: string }> };
    const helpSubmenuZh = hoisted.lastMenu!.items[4] as {
      text: string;
      items: Array<{ text?: string; action?: () => void }>;
    };
    expect(appSubmenuZh.text).toBe('磁海拾贝');
    expect(appSubmenuZh.items[0].text).toBe('关于 磁海拾贝');
    expect(appSubmenuZh.items[5].text).toBe('退出 磁海拾贝');
    expect(helpSubmenuZh.text).toBe('帮助');
    expect(helpSubmenuZh.items[0].text).toBe('获取更新');

    helpSubmenuZh.items[0].action!();
    await waitFor(() => expect(hoisted.openedUrls).toContain('https://www.jianqingteng.com/qingtengfang/app/cihai/download?c=cihai'));

    await i18n.changeLanguage('en-US');
    await waitFor(() => {
      const app = hoisted.lastMenu!.items[0] as { text: string };
      expect(app.text).toBe('Cihai');
    });
    const appSubmenuEn = hoisted.lastMenu!.items[0] as { text: string; items: Array<{ text?: string }> };
    const helpSubmenuEn = hoisted.lastMenu!.items[4] as { text: string; items: Array<{ text?: string }> };
    expect(appSubmenuEn.items[0].text).toBe('About Cihai');
    expect(appSubmenuEn.items[2].text).toBe('Preferences');
    expect(appSubmenuEn.items[5].text).toBe('Quit Cihai');
    expect(helpSubmenuEn.text).toBe('Help');
    expect(helpSubmenuEn.items[0].text).toBe('Get Updates');
    expect(hoisted.openedUrls.every((url) => !/github\.com\/cardisoft/.test(url))).toBe(true);
  });
});
