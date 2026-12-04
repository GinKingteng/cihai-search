import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesOverlay } from '../PreferencesOverlay';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../ThemeSwitcher', () => ({
  __esModule: true,
  default: () => <div data-testid="theme-switcher" />,
}));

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

describe('PreferencesOverlay', () => {
  it('默认停在「常规」，左侧导航有四组', () => {
    render(<PreferencesOverlay {...baseProps} />);
    for (const name of ['常规', '索引', '快捷键', '关于']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByTestId('theme-switcher')).toBeInTheDocument();
  });

  it('更新日志按时间倒序，历史条目保留', () => {
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '更新日志' }));

    const entries = screen.getAllByText('0.1.0-beta.1');
    expect(entries.length).toBeGreaterThan(5);
    expect(screen.getAllByText(/2026-12-03 17:40/).length).toBe(1);
    expect(screen.getAllByText(/2026-12-03 13:40/).length).toBe(1);
  });

  it('选「仅我的文件」：根改为 ~，忽略清单追加 ~/Library，保存后带出去', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);

    fireEvent.click(screen.getByRole('button', { name: '索引' }));
    fireEvent.click(screen.getByRole('button', { name: '仅我的文件' }));

    expect(screen.getByLabelText('watchRoot.label')).toHaveValue('~');
    const ignoreBox = screen.getByLabelText('ignorePaths.label') as HTMLTextAreaElement;
    expect(ignoreBox.value.split('\n')).toContain('~/Library');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onWatchConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ watchRoot: '~' }),
    );
    const passed = onWatchConfigChange.mock.calls[0][0] as { ignorePaths: string[] };
    expect(passed.ignorePaths).toContain('~/Library');
  });

  it('设置里显示当前索引条数，便于核对范围是否生效', () => {
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '索引' }));
    expect(screen.getByText(/当前已索引/)).toBeInTheDocument();
    expect(screen.getByText(/409,192|409192/)).toBeInTheDocument();
  });

  it('微信/QQ 聊天文件默认开启索引，可以关掉', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);
    fireEvent.click(screen.getByRole('button', { name: '索引' }));

    expect(screen.getByRole('radio', { name: '微信 / QQ 聊天文件：开启' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('radio', { name: '微信 / QQ 聊天文件：关闭' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const passed = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { ignorePaths: string[] };
    expect(passed.ignorePaths).toContain('#chat:off');
  });

  it('「其他应用数据」用二选一控件，点哪个就是哪个', () => {
    render(<PreferencesOverlay {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: '索引' }));

    expect(screen.getByRole('radio', { name: '其他应用数据：开启' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('radio', { name: '其他应用数据：关闭' }));
    expect(screen.getByRole('radio', { name: '其他应用数据：关闭' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('radio', { name: '其他应用数据：开启' }));
    expect(screen.getByRole('radio', { name: '其他应用数据：开启' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('屏蔽清单按类型分组可见，点标签就能取消屏蔽，补充后缀会写进清单', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);
    fireEvent.click(screen.getByRole('button', { name: '索引' }));

    // 分组标题与后缀标签都直接摆在页面上，不用悬停
    expect(screen.getByText('临时文件与下载中间态')).toBeInTheDocument();
    expect(screen.getByText('数据库内部文件')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '.tmp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '.ldb' })).toBeInTheDocument();

    // 取消屏蔽 .tmp：清单里就不该再有它
    fireEvent.click(screen.getByRole('button', { name: '.tmp' }));

    // 补一个后缀
    fireEvent.change(screen.getByLabelText('补充要屏蔽的后缀'), { target: { value: 'bak' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    expect(screen.getByRole('button', { name: '.bak' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const passed = onWatchConfigChange.mock.calls[onWatchConfigChange.mock.calls.length - 1]?.[0] as { ignorePaths: string[] };
    const blockedLine = passed.ignorePaths.find((line) => line.startsWith('#blk:')) ?? '';
    const items = blockedLine.replace('#blk:', '').split(',').map((item) => item.trim());
    expect(items).toContain('bak');
    expect(items).not.toContain('tmp');
  });

  it('「退出设置」关闭设置', () => {
    const onClose = vi.fn();
    render(<PreferencesOverlay {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '退出设置' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saves watch root updates via onWatchConfigChange', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);

    fireEvent.click(screen.getByRole('button', { name: '索引' }));
    const watchRootInput = screen.getByLabelText('watchRoot.label');
    fireEvent.change(watchRootInput, { target: { value: '/new/root' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onWatchConfigChange).toHaveBeenCalledWith({
      watchRoot: '/new/root',
      ignorePaths: baseProps.ignorePaths,
    });
  });

  it('saves ignore path updates via onWatchConfigChange', () => {
    const onWatchConfigChange = vi.fn();
    render(<PreferencesOverlay {...baseProps} onWatchConfigChange={onWatchConfigChange} />);

    fireEvent.click(screen.getByRole('button', { name: '索引' }));
    const ignorePathsInput = screen.getByLabelText('ignorePaths.label');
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

    fireEvent.click(screen.getByRole('button', { name: '索引' }));
    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));

    expect(screen.getByLabelText('preferences.sortingLimit.label')).toHaveValue(
      String(baseProps.defaultSortThreshold),
    );
    expect(screen.getByLabelText('watchRoot.label')).toHaveValue(baseProps.defaultWatchRoot);
    expect(screen.getByLabelText('ignorePaths.label')).toHaveValue(
      baseProps.defaultIgnorePaths.join('\n'),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onSortThresholdChange).not.toHaveBeenCalled();
    expect(onWatchConfigChange).not.toHaveBeenCalled();
  });
});
