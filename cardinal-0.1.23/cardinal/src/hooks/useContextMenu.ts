import { useCallback, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { ContextMenuState } from '../components/ContextMenu';
import { invoke } from '@tauri-apps/api/core';
import { Menu } from '@tauri-apps/api/menu';
import type { MenuItemOptions } from '@tauri-apps/api/menu';
import { useTranslation } from 'react-i18next';
import { notify } from '../lib/toast';
import { reportUsageAction } from '../lib/usage';
import { openResultPath } from '../utils/openResultPath';
import { splitPath } from '../utils/path';
import { isWindowsPlatform } from '../utils/platform';

type UseContextMenuResult = {
  showContextMenu: (event: ReactMouseEvent<HTMLElement>, targetPaths: string[]) => void;
  showHeaderContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  // 自绘的行右键菜单
  menu: ContextMenuState | null;
  closeMenu: () => void;
};

export function useContextMenu(
  autoFitColumns: (() => void) | null = null,
  onQuickLookRequest?: () => void | Promise<void>,
): UseContextMenuResult {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const writeClipboard = useCallback(
    (text: string) => {
      if (!navigator?.clipboard?.writeText) {
        notify(t('toast.copyFailed'), 'err');
        return;
      }
      void navigator.clipboard
        .writeText(text)
        .then(() => notify(t('toast.copied')))
        .catch(() => notify(t('toast.copyFailed'), 'err'));
    },
    [t],
  );

  const buildFileMenuItems = useCallback(
    (targetPathsInput: string[]): ContextMenuState['items'] => {
      const targetPaths = targetPathsInput.filter(Boolean);
      if (targetPaths.length === 0) {
        return [];
      }
      const copyLabel =
        targetPaths.length > 1 ? t('contextMenu.copyFiles') : t('contextMenu.copyFile');
      const copyFilenameLabel =
        targetPaths.length > 1 ? t('contextMenu.copyFilenames') : t('contextMenu.copyFilename');
      const copyPathLabel =
        targetPaths.length > 1 ? t('contextMenu.copyPaths') : t('contextMenu.copyPath');
      const items: ContextMenuState['items'] = [
        {
          id: 'context_menu.open_item',
          label: t('contextMenu.openItem'),
          shortcut: '⌘O',
          action: () => {
            targetPaths.forEach((itemPath) => openResultPath(itemPath));
          },
        },
        {
          id: 'context_menu.open_in_finder',
          label: t(isWindowsPlatform() ? 'contextMenu.revealInFinderWin' : 'contextMenu.revealInFinder'),
          shortcut: isWindowsPlatform() ? 'Ctrl+R' : '⌘R',
          action: () => {
            reportUsageAction('reveal', { source: 'context_menu' });
            targetPaths.forEach((itemPath) => {
              void invoke('open_in_finder', { path: itemPath });
            });
            notify(t(isWindowsPlatform() ? 'toast.openedWin' : 'toast.opened'));
          },
        },
        { id: 'sep-copy', label: '', separator: true },
        {
          id: 'context_menu.copy_filename',
          label: copyFilenameLabel,
          action: () => {
            const filenames = targetPaths
              .map((itemPath) => splitPath(itemPath).name || itemPath)
              .join(' ');
            writeClipboard(filenames);
          },
        },
        {
          id: 'context_menu.copy_paths',
          label: copyPathLabel,
          shortcut: '⇧⌘C',
          action: () => {
            reportUsageAction('copy_path', { count: targetPaths.length });
            writeClipboard(targetPaths.join('\n'));
          },
        },
        {
          id: 'context_menu.copy_files',
          label: copyLabel,
          shortcut: '⌘C',
          action: () => {
            void invoke('copy_files_to_clipboard', { paths: targetPaths })
              .then(() => notify(t('toast.copied')))
              .catch((error) => {
                console.error('Failed to copy files to clipboard', error);
                notify(t('toast.copyFailed'), 'err');
              });
          },
        },
      ];

      if (onQuickLookRequest) {
        items.push({ id: 'sep-quicklook', label: '', separator: true });
        items.push({
          id: 'context_menu.quicklook',
          label: t('contextMenu.quickLook'),
          shortcut: 'Space',
          action: () => {
            reportUsageAction('quicklook', { source: 'context_menu' });
            void onQuickLookRequest();
          },
        });
      }

      return items;
    },
    [onQuickLookRequest, t, writeClipboard],
  );

  const buildHeaderMenuItems = useCallback((): MenuItemOptions[] => {
    if (!autoFitColumns) {
      return [];
    }

    return [
      {
        id: 'context_menu.reset_column_widths',
        text: t('contextMenu.resetColumnWidths'),
        action: () => {
          autoFitColumns();
        },
      },
    ];
  }, [autoFitColumns, t]);

  const showMenu = useCallback(async (items: MenuItemOptions[]) => {
    if (!items.length) {
      return;
    }

    try {
      const menu = await Menu.new({ items });
      await menu.popup();
    } catch (error) {
      console.error('Failed to show context menu', error);
    }
  }, []);

  const showContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>, targetPaths: string[]) => {
      event.preventDefault();
      event.stopPropagation();
      const items = buildFileMenuItems(targetPaths);
      if (items.length === 0) {
        return;
      }
      setMenu({ x: event.clientX, y: event.clientY, items });
    },
    [buildFileMenuItems],
  );

  const showHeaderContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      void showMenu(buildHeaderMenuItems());
    },
    [buildHeaderMenuItems, showMenu],
  );

  return {
    showContextMenu,
    showHeaderContextMenu,
    menu,
    closeMenu,
  };
}
