import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type ContextMenuEntry = {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
  action?: () => void;
};

export type ContextMenuState = {
  x: number;
  y: number;
  items: ContextMenuEntry[];
};

type ContextMenuProps = {
  menu: ContextMenuState | null;
  onClose: () => void;
};

// 自绘右键菜单：原生菜单改不了样式，这里按 macOS 的视觉自己做一层。
export function ContextMenu({ menu, onClose }: ContextMenuProps): React.JSX.Element | null {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null);
      return;
    }
    const node = menuRef.current;
    const width = node?.offsetWidth ?? 220;
    const height = node?.offsetHeight ?? 260;
    const gap = 8;
    const left = Math.min(menu.x, window.innerWidth - width - gap);
    const top = Math.min(menu.y, window.innerHeight - height - gap);
    setPosition({ left: Math.max(gap, left), top: Math.max(gap, top) });
  }, [menu]);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const handleMouseDown = (event: MouseEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const handleScroll = (): void => onClose();
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [menu, onClose]);

  if (!menu) {
    return null;
  }

  return (
    <div
      ref={menuRef}
      className="ctx-menu"
      role="menu"
      style={{
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
        visibility: position ? 'visible' : 'hidden',
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.items.map((item) =>
        item.separator ? (
          <div key={item.id} className="ctx-menu__sep" role="separator" />
        ) : (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="ctx-menu__item"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.action?.();
            }}
          >
            <span className="ctx-menu__label">{item.label}</span>
            {item.shortcut ? <span className="ctx-menu__shortcut">{item.shortcut}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}
