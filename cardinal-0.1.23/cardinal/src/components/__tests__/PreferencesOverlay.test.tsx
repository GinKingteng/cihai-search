import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesOverlay } from '../PreferencesOverlay';
import zhCN from '../../i18n/resources/zh-CN.json';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { APP_VERSION } from '../../constants/appInfo';

const t = (key: string): string =>
  (key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zhCN) as string | undefined) ?? key;

vi.mock('react-i18next', async () => {
  const zh = (await import('../../i18n/resources/zh-CN.json')).default;
  const translate = (key: string, options?: Record<string, unknown>): string => {
    const raw = (key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zh) as unknown) ?? key;
    if (typeof raw !== 'string') return raw as unknown as string;
    return raw.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (options && name in options ? String(options[name]) : match));
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({
      t: translate,
      i18n: { language: 'zh-CN', changeLanguage: vi.fn() },
    }),
  };
});

vi.mock('../../i18n/config', async () => {
  const zh = (await import('../../i18n/resources/zh-CN.json')).default;
  const translate = (key: string, options?: Record<string, unknown>): string => {
    const raw = (key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), zh) as string | undefined) ?? key;
    return raw.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (options && name in options ? String(options[name]) : match));
  };
  return {
    default: {
      language: 'zh-CN',
      t: translate,
      changeLanguage: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
    },
    LANGUAGE_OPTIONS: [{ code: 'zh-CN', label: '简体中文' }],
    normalizeLanguageTag: (tag: string) => (tag || 'en-US') as string,
  };
});

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/path', () => ({
  homeDir: vi.fn(async () => '/Users/me'),
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));

vi.mock('../ThemeSwitcher', () => ({
  __esModule: true,
  default: () => <div data-testid="theme-switcher" />,
}));

const invokeMock = vi.mocked(invoke);
const openDialogMock = vi.mocked(openDialog);

const baseProps = {
  open: true,
  onClose: vi.fn(),
  sortThreshold: 200,
  defaultSortThreshold: 100,
  onSortThresholdChange: vi.fn(),
  trayIconEnabled: false,
  onTrayIconEnabledChange: vi.fn(),
  watchRoot: '/old/root',
  defaultWatchRoot: '/default/root',
  ignorePaths: ['/ignore/a', '/ignore/b'],
  defaultIgnorePaths: ['/default/ignore'],
  onReset: vi.fn(),
  themeResetToken: 0,
  onWatchConfigChange: vi.fn(),
  scannedFiles: 409192,
  excludeExts: '',
  onExcludeExtsChange: vi.fn(),
};

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) => {
    if (command === 'usage_get_enabled') return true;
    if (command === 'plugin:path|resolve_directory') return '/Users/me';
    return undefined;
  });
  openDialogMock.mockReset();
  openDialogMock.mockResolvedValue(null);
});

const openIndexSection = (): void => {
  fireEvent.click(screen.getByRole('button', { name: '索引' }));
};

describe('PreferencesOverlay', () => {
  it('默认停在「常规」，左侧导航有四组', () => {
    render(<PreferencesOverlay {...baseProps} />);
    for (const name of ['常规', '索引', '快捷键', '关于']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByTestId('theme-switcher')).toBeInTheDocument();
  });

  it('排序上限在「常规」区块里，不再出现在「索引」区块', () => {
    render(<PreferencesOverlay {...baseProps} />);
    expect(screen.getByLabelText('排序上限')).toHaveValue('200');
    openIndexSection();
    expect(screen.queryByLabelText('排序上限')).not.toBeInTheDocument();
    expect(screen.getByText('搜索哪里')).toBeInTheDocument();
  });

  it('更新日志按时间倒序，历史条目保留', () => {
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '更新日志' }));

    const entries = screen.getAllByText('0.1.0-beta.1');
    expect(entries.length).toBeGreaterThan(5);
    expect(screen.getAllByText(/2026-12-03 17:40/).length).toBe(1);
    expect(screen.getAllByText(/2026-12-03 13:40/).length).toBe(1);
  });

  it('「搜索哪里」三选项有场景化说明，切换时根路径与 ~/Library 排除项联动', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);
    openIndexSection();

    const homeRadio = screen.getByRole('radio', { name: /我的主目录/ });
    const customRadio = screen.getByRole('radio', { name: /指定文件夹/ });
    const diskRadio = screen.getByRole('radio', { name: /整台 Mac/ });

    // 三种场景各自有说明文案
    expect(screen.getByText(/索引文稿、桌面、下载、图片等日常文件；自动跳过 ~\/Library、系统目录和缓存。/)).toBeInTheDocument();
    expect(screen.getByText(/只索引某一个项目或资料盘/)).toBeInTheDocument();
    expect(screen.getByText(/范围扩到整块磁盘，并会索引 ~\/Library 应用数据，系统目录和缓存仍跳过；文件多，首次索引慢。/)).toBeInTheDocument();
    // 统一提示
    expect(screen.getByText(/这些设置只决定“搜得到什么”，不会删除或移动文件；保存后自动重建索引，可能约一分钟。/)).toBeInTheDocument();

    // 当前根路径 /old/root 属于「指定文件夹」
    expect(customRadio).toHaveAttribute('aria-checked', 'true');
    expect(homeRadio).toHaveAttribute('aria-checked', 'false');
    expect(diskRadio).toHaveAttribute('aria-checked', 'false');

    // 选主目录：根变 ~，~/Library 加入排除清单，Library 开关跟着变开启
    fireEvent.click(homeRadio);
    expect(homeRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('当前路径')).toHaveValue('~');
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：开启/ })).toBeEnabled();
    const list = screen.getByRole('list', { name: '已排除的文件夹' });
    expect(within(list).getByText('~/Library')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ watchRoot: '~' }),
    );
    const passedHome = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { ignorePaths: string[] };
    expect(passedHome.ignorePaths).toContain('~/Library');

    // 选整台 Mac：根变 /，~/Library 从排除清单移除，Library 开关变成关闭
    fireEvent.click(diskRadio);
    expect(diskRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('当前路径')).toHaveValue('/');
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：关闭' })).toHaveAttribute('aria-checked', 'true');
    expect(within(list).queryByText('~/Library')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const passedDisk = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { watchRoot: string; ignorePaths: string[] };
    expect(passedDisk.watchRoot).toBe('/');
    expect(passedDisk.ignorePaths).not.toContain('~/Library');
  });

  it('「指定文件夹」走系统目录选择器；范围不含主目录/Library 时两个开关置灰并提示不生效', async () => {
    openDialogMock.mockResolvedValue('/Users/me/Documents');
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="~"
        ignorePaths={['~/Library']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();

    expect(screen.getByRole('radio', { name: /我的主目录/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：开启/ })).toBeEnabled();

    // 用「选择文件夹…」按钮打开系统选择器
    fireEvent.click(screen.getByRole('button', { name: '选择文件夹…' }));
    await waitFor(() =>
      expect(screen.getByLabelText('当前路径')).toHaveValue('/Users/me/Documents'),
    );
    expect(openDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true, multiple: false }),
    );

    // 切到指定文件夹场景
    expect(screen.getByRole('radio', { name: /指定文件夹/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('当前搜索范围不包含主目录，此项不生效。')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：开启/ })).toBeDisabled();
    expect(screen.getByText('当前搜索范围不包含 ~/Library，此项不生效。')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' })).toBeDisabled();
    // 清单里的 ~/Library 不在当前范围内，标为不影响结果
    const list = screen.getByRole('list', { name: '已排除的文件夹' });
    expect(within(list).getByText('~/Library')).toBeInTheDocument();
    expect(within(list).getByText('不影响结果')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).toHaveBeenLastCalledWith({
      watchRoot: '/Users/me/Documents',
      ignorePaths: ['~/Library'],
    });

    // 先回主目录，再点「指定文件夹」卡片也能重新唤起选择器
    fireEvent.click(screen.getByRole('radio', { name: /我的主目录/ }));
    expect(screen.getByLabelText('当前路径')).toHaveValue('~');
    openDialogMock.mockResolvedValue('/Volumes/Data');
    fireEvent.click(screen.getByRole('radio', { name: /指定文件夹/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('当前路径')).toHaveValue('/Volumes/Data'),
    );
    expect(openDialogMock).toHaveBeenCalledTimes(2);
  });

  it('「跳过 ~/Library」与排除清单同源：开关改清单，清单/手动编辑改开关', () => {
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="~"
        ignorePaths={['~/Library', '/System']}
      />,
    );
    openIndexSection();
    const list = screen.getByRole('list', { name: '已排除的文件夹' });

    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' })).toHaveAttribute('aria-checked', 'true');
    expect(within(list).getByText('~/Library')).toBeInTheDocument();

    // 关闭开关 → 清单里同步去掉 ~/Library
    fireEvent.click(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：关闭' }));
    expect(within(list).queryByText('~/Library')).not.toBeInTheDocument();
    expect(within(list).getByText('/System')).toBeInTheDocument();
    expect(screen.getByText('不影响结果')).toBeInTheDocument();

    // 再开启 → 清单里回来
    fireEvent.click(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' }));
    expect(within(list).getByText('~/Library')).toBeInTheDocument();

    // 从清单里逐项移除 → 开关同步变成关闭
    fireEvent.click(screen.getByRole('button', { name: '移除排除路径 ~/Library' }));
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：关闭' })).toHaveAttribute('aria-checked', 'true');
    expect(within(list).queryByText('~/Library')).not.toBeInTheDocument();

    // 回复到有 ~/Library 的状态后，用「高级：手动编辑路径清单」改动，开关与列表跟随
    fireEvent.click(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' }));
    const manual = screen.getByLabelText('忽略路径');
    fireEvent.change(manual, { target: { value: '/System\n/tmp/x' } });
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：关闭' })).toHaveAttribute('aria-checked', 'true');
    expect(within(list).queryByText('~/Library')).not.toBeInTheDocument();
    expect(within(list).getByText('/tmp/x')).toBeInTheDocument();
  });

  it('已排除的文件夹以路径列表展示：可逐项移除、可添加文件夹，内部标记不展示但保存时保留', async () => {
    openDialogMock.mockResolvedValue(['/Volumes/Backup', '/tmp/extra']);
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="/"
        ignorePaths={['#blk:.tmp,.bak', '~/Library', '/System', '#chat:off']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();
    const list = screen.getByRole('list', { name: '已排除的文件夹' });
    expect(within(list).getByText('~/Library')).toBeInTheDocument();
    expect(within(list).getByText('/System')).toBeInTheDocument();
    expect(within(list).queryByText(/#blk:|#chat:off/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '添加文件夹…' }));
    await waitFor(() => expect(within(list).getByText('/Volumes/Backup')).toBeInTheDocument());
    expect(within(list).getByText('/tmp/extra')).toBeInTheDocument();
    expect(openDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true, multiple: true }),
    );

    fireEvent.click(screen.getByRole('button', { name: '移除排除路径 /System' }));
    expect(within(list).queryByText('/System')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const passed = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { watchRoot: string; ignorePaths: string[] };
    expect(passed.watchRoot).toBe('/');
    expect(passed.ignorePaths).toContain('~/Library');
    expect(passed.ignorePaths).toContain('/Volumes/Backup');
    expect(passed.ignorePaths).toContain('/tmp/extra');
    expect(passed.ignorePaths).not.toContain('/System');
    expect(passed.ignorePaths).toContain('#chat:off');
    // 旧 #blk: 里的内置类型 .tmp 被剔除，只保留用户的额外类型
    expect(passed.ignorePaths.find((line) => line.startsWith('#blk:'))).toBe('#blk:bak');
  });

  it('排除路径覆盖整个搜索范围时标红并阻止保存；移除冲突项后可保存', () => {
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="~/Documents"
        ignorePaths={['~', '/System']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('排除路径会排除全部搜索范围');
    expect(alert).toHaveTextContent('移除「~」');
    expect(alert).toHaveTextContent('如果所选文件夹位于默认排除目录');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).not.toHaveBeenCalled();

    // 范围外的 /System 标为不影响结果
    const list = screen.getByRole('list', { name: '已排除的文件夹' });
    expect(within(list).getByText('/System')).toBeInTheDocument();
    expect(within(list).getByText('不影响结果')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除排除路径 ~' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).toHaveBeenLastCalledWith({
      watchRoot: '~/Documents',
      ignorePaths: ['/System'],
    });
  });

  it('指定文件夹位于默认排除目录内（如 /Volumes）：给出冲突提示与解法并阻止保存', () => {
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="/Volumes/MyDisk"
        ignorePaths={['/Volumes', '/System']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();

    expect(screen.getByRole('radio', { name: /指定文件夹/ })).toHaveAttribute('aria-checked', 'true');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('移除「/Volumes」');
    expect(alert).toHaveTextContent('/Volumes、~/Library');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).not.toHaveBeenCalled();

    // 移除对应的上级排除项后冲突解除、可保存
    fireEvent.click(screen.getByRole('button', { name: '移除排除路径 /Volumes' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).toHaveBeenLastCalledWith({
      watchRoot: '/Volumes/MyDisk',
      ignorePaths: ['/System'],
    });
  });

  it('设置里显示当前索引条数，便于核对范围是否生效', () => {
    render(<PreferencesOverlay {...baseProps} />);
    openIndexSection();
    expect(screen.getByText(/当前已索引/)).toBeInTheDocument();
    expect(screen.getByText(/409,192|409192/)).toBeInTheDocument();
  });

  it('范围覆盖主目录时，聊天文件例外开关可切换并写入 #chat:off', () => {
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="~"
        ignorePaths={['~/Library']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();

    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：开启/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.queryByText('当前搜索范围不包含主目录，此项不生效。')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /仍索引聊天文件.*：关闭/ }));
    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：关闭/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const passed = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { ignorePaths: string[] };
    expect(passed.ignorePaths).toContain('#chat:off');
  });

  it('内置固定类型只读展示、不能点击取消；只列出自定义额外类型，可增可删', () => {
    const onWatchConfigChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="~"
        ignorePaths={['~/Library', '#blk:.tmp,.bak,.ldb', '#chat:off']}
        onWatchConfigChange={onWatchConfigChange}
      />,
    );
    openIndexSection();

    // 固定规则收在折叠摘要里
    const summary = screen.getByText('由应用固定跳过的类型（只读）');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('这些规则写死在索引程序里，始终生效，无法在设置里取消。')).toBeInTheDocument();
    expect(screen.getByText(/内置固定规则由应用固定跳过，不能在设置里取消/)).toBeInTheDocument();
    expect(screen.getByText('图例：以上规则只影响搜索，不会删除或移动文件。')).toBeInTheDocument();

    // 固定的 .tmp / .ldb 只以只读标签存在，不是可点击按钮
    expect(screen.getByText('.tmp')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '.tmp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '.ldb' })).not.toBeInTheDocument();
    // 旧 #blk: 里的固定类型被过滤掉，只留下自定义的 bak
    expect(screen.getByText('已额外排除 1 项')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除额外类型 .bak' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除额外类型 .tmp' })).not.toBeInTheDocument();

    // 固定的类型不能作为「额外」重复添加
    fireEvent.change(screen.getByLabelText('额外不索引的后缀'), { target: { value: 'tmp' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    expect(screen.getByText('该类型已由应用固定跳过，无需重复添加。')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除额外类型 .tmp' })).not.toBeInTheDocument();

    // 自定义可删
    fireEvent.click(screen.getByRole('button', { name: '移除额外类型 .bak' }));
    expect(screen.queryByRole('button', { name: '移除额外类型 .bak' })).not.toBeInTheDocument();
    expect(screen.getByText('还没有额外添加的类型。')).toBeInTheDocument();

    // 自定义可加
    fireEvent.change(screen.getByLabelText('额外不索引的后缀'), { target: { value: 'bak2' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    expect(screen.getByRole('button', { name: '移除额外类型 .bak2' })).toBeInTheDocument();
    expect(screen.getByText('已额外排除 1 项')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const passed = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { ignorePaths: string[] };
    expect(passed.ignorePaths).toContain('#blk:bak2');
    expect(passed.ignorePaths).toContain('#chat:off');
    expect(passed.ignorePaths).toContain('~/Library');
  });

  it('「返回」关闭设置', () => {
    const onClose = vi.fn();
    render(<PreferencesOverlay {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('主目录的绝对路径（系统选择器返回的形式）也能识别为主目录场景', async () => {
    render(
      <PreferencesOverlay
        {...baseProps}
        watchRoot="/Users/me"
        ignorePaths={['~/Library', '/Users/me/Documents/tmp']}
      />,
    );
    openIndexSection();
    // homeDir() 通过 Tauri 的 plugin:path|resolve_directory 拿到 /Users/me
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /我的主目录/ })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
    expect(screen.getByRole('radio', { name: /仍索引聊天文件.*：开启/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // 清单里 ~/Library 与绝对路径写法都落在范围内，都不是「不影响结果」
    const list = screen.getByRole('list', { name: '已排除的文件夹' });
    expect(within(list).queryByText('不影响结果')).not.toBeInTheDocument();
    // 用绝对路径形式的 /Users/me/Library 也能移除「跳过 ~/Library」这一项
    fireEvent.change(screen.getByLabelText('忽略路径'), {
      target: { value: '/Users/me/Library\n/Users/me/Documents/tmp' },
    });
    expect(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：开启' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(screen.getByRole('radio', { name: '跳过 ~/Library 应用数据：关闭' }));
    expect(within(list).queryByText('/Users/me/Library')).not.toBeInTheDocument();
    expect(within(list).getByText('/Users/me/Documents/tmp')).toBeInTheDocument();
    expect(within(list).queryByText('不影响结果')).not.toBeInTheDocument();
  });

  it('saves watch root updates via onWatchConfigChange', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);

    openIndexSection();
    const watchRootInput = screen.getByLabelText('当前路径');
    fireEvent.change(watchRootInput, { target: { value: '/new/root' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onWatchConfigChange).toHaveBeenCalledWith({
      watchRoot: '/new/root',
      ignorePaths: baseProps.ignorePaths,
    });
  });

  it('saves ignore path updates via manual edit textarea', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);

    openIndexSection();
    // 原手动文本框保留在折叠的「高级：手动编辑路径清单」里
    expect(screen.getByText('高级：手动编辑路径清单')).toBeInTheDocument();
    const ignorePathsInput = screen.getByLabelText('忽略路径');
    fireEvent.change(ignorePathsInput, { target: { value: '/tmp/one\n/tmp/two' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onWatchConfigChange).toHaveBeenCalledWith({
      watchRoot: baseProps.watchRoot,
      ignorePaths: ['/tmp/one', '/tmp/two'],
    });
  });

  it('resets inputs to defaults before invoking onReset', () => {
    const onReset = vi.fn();
    const onWatchConfigChange = vi.fn();
    const onSortThresholdChange = vi.fn();
    render(
      <PreferencesOverlay
        {...baseProps}
        onReset={onReset}
        onWatchConfigChange={onWatchConfigChange}
        onSortThresholdChange={onSortThresholdChange}
      />,
    );

    openIndexSection();
    fireEvent.click(screen.getByRole('button', { name: '恢复默认设置' }));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onSortThresholdChange).not.toHaveBeenCalled();
    expect(onWatchConfigChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('当前路径')).toHaveValue(baseProps.defaultWatchRoot);

    // 排序上限在「常规」里，恢复后也回到默认值
    fireEvent.click(screen.getByRole('button', { name: '常规' }));
    expect(screen.getByLabelText('排序上限')).toHaveValue(
      String(baseProps.defaultSortThreshold),
    );
    // 回到索引区块：路径清单也恢复成默认清单
    openIndexSection();
    expect(screen.getByLabelText('忽略路径')).toHaveValue(
      baseProps.defaultIgnorePaths.join('\n'),
    );
  });

  it('检查更新只调用 check_update，展示版本/日期/更新说明，下载链接带 c=cihai', async () => {
    const openUrlMock = vi.mocked(openUrl);
    openUrlMock.mockReset();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ version: '0.2.0', notes: '修复若干问题', date: '2026-12-20' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '关于' }));
    fireEvent.click(screen.getByRole('button', { name: '检查更新' }));
    await waitFor(() => expect(screen.getByText(/有新版本 0\.2\.0/)).toBeInTheDocument());
    // 组件挂载时还会读取一次 Rust 侧的统计开关（usage_get_enabled）与主目录（plugin:path|resolve_directory），
    // 检查更新本身只应调用一次 check_update。
    const nonUsageCalls = invokeMock.mock.calls.filter(([cmd]) => {
      const name = String(cmd);
      return !name.startsWith('usage_') && !name.startsWith('plugin:path');
    });
    expect(nonUsageCalls).toEqual([['check_update']]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText('修复若干问题')).toBeInTheDocument();
    expect(screen.getByText('2026-12-20 发布')).toBeInTheDocument();
    fireEvent.click(screen.getByText('去下载'));
    await waitFor(() => expect(openUrlMock).toHaveBeenCalledWith('https://www.jianqingteng.com/qingtengfang/app/cihai/download?c=cihai'));
    fetchSpy.mockRestore();
  });

  it('关于页提供带渠道号的青藤坊官网链接', async () => {
    const openUrlMock = vi.mocked(openUrl);
    openUrlMock.mockReset();
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '关于' }));
    const link = screen.getByRole('link', { name: '青藤坊官网' });
    expect(link).toHaveAttribute('href', 'https://www.jianqingteng.com/qingtengfang/?c=cihai');
    fireEvent.click(link);
    await waitFor(() => expect(openUrlMock).toHaveBeenCalledWith('https://www.jianqingteng.com/qingtengfang/?c=cihai'));
  });

  it('检查更新已是最新时显示当前版本，网络失败显示可读提示', async () => {
    const { unmount } = render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '关于' }));
    fireEvent.click(screen.getByRole('button', { name: '检查更新' }));
    await waitFor(() => expect(screen.getByText(`已是最新版本（${APP_VERSION}）`)).toBeInTheDocument());
    unmount();

    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'usage_get_enabled') return true;
      if (command === 'check_update') throw new Error('request timeout while reaching server');
      return undefined;
    });
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '关于' }));
    fireEvent.click(screen.getByRole('button', { name: '检查更新' }));
    await waitFor(() => expect(screen.getByText('检查失败：网络连接失败，请检查网络后重试。')).toBeInTheDocument());
  });

  it('设置页内容区任意位置滚轮都能滚动（不依赖指针落在滚动条上）', () => {
    const { container } = render(<PreferencesOverlay {...baseProps} />);
    const content = container.querySelector('.preferences-page__content') as HTMLDivElement;
    expect(content).not.toBeNull();
    let top = 0;
    Object.defineProperty(content, 'scrollHeight', { configurable: true, value: 1200 });
    Object.defineProperty(content, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(content, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      },
    });
    const wheel = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    content.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(top).toBe(120);
  });
});
