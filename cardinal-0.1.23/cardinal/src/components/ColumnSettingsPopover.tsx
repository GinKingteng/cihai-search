import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DEFAULT_COLUMN_CONFIG } from '../hooks/useColumnPreferences';
import type { ColumnConfig } from '../hooks/useColumnPreferences';
import type { ColumnKey } from '../constants';

type ColumnSettingsPopoverProps = {
  columnConfig: ColumnConfig;
  onChange: (next: ColumnConfig) => void;
};

// 列表表头旁的「字段」入口：多选显隐 + 拖拽调整左右顺序。
export function ColumnSettingsPopover({
  columnConfig,
  onChange,
}: ColumnSettingsPopoverProps): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // 常驻式弹层：点击弹层内部、滚动列表都不关闭；只有再点「字段」按钮或按 Esc 才收起。
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const reorder = useCallback(
    (from: number, to: number): void => {
      if (from === to || from < 0 || to < 0) {
        return;
      }
      if (from >= columnConfig.order.length || to >= columnConfig.order.length) {
        return;
      }
      const order = [...columnConfig.order];
      const [moved] = order.splice(from, 1);
      order.splice(to, 0, moved);
      onChange({ ...columnConfig, order });
    },
    [columnConfig, onChange],
  );

  // 拖拽：按住把手开始，移到目标行，松开后落位。
  useEffect(() => {
    if (dragIndex === null) {
      return;
    }
    const handleUp = (): void => {
      if (overIndex !== null) {
        reorder(dragIndex, overIndex);
      }
      setDragIndex(null);
      setOverIndex(null);
    };
    window.addEventListener('mouseup', handleUp);
    return () => window.removeEventListener('mouseup', handleUp);
  }, [dragIndex, overIndex, reorder]);

  const toggleVisible = (key: ColumnKey, checked: boolean): void => {
    if (key === 'filename') {
      return;
    }
    const rest = columnConfig.hidden.filter((item) => item !== key);
    const hidden = checked ? rest : [...rest, key];
    onChange({ ...columnConfig, hidden });
  };

  return (
    <div className="column-settings">
      <button
        type="button"
        className={`column-settings-trigger${open ? ' is-on' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('columnSettings.title')}
        onClick={(event) => {
          if (open) {
            setOpen(false);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor({
            top: Math.round(rect.bottom + 8),
            right: Math.max(8, Math.round(window.innerWidth - rect.right)),
          });
          setOpen(true);
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            fill="currentColor"
            d="M2 2.5h12a.75.75 0 0 1 0 1.5H2a.75.75 0 0 1 0-1.5Zm0 4.5h12a.75.75 0 0 1 0 1.5H2a.75.75 0 0 1 0-1.5Zm0 4.5h7.5a.75.75 0 0 1 0 1.5H2a.75.75 0 0 1 0-1.5Z"
          />
        </svg>
        <span>{t('columnSettings.trigger')}</span>
      </button>
      {open
        ? createPortal(
        <div
          ref={popoverRef}
          className="column-settings-popover"
          role="dialog"
          aria-label={t('columnSettings.title')}
          style={anchor ? { top: anchor.top, right: anchor.right } : undefined}
        >
          <div className="column-settings-head">
            <div className="column-settings-title">{t('columnSettings.title')}</div>
            <div className="column-settings-hint">{t('columnSettings.hint')}</div>
          </div>
          <div className="column-settings-list">
            {columnConfig.order.map((key, index) => {
              const visible = key === 'filename' || !columnConfig.hidden.includes(key);
              const isDragging = dragIndex === index;
              const isOver = dragIndex !== null && overIndex === index && dragIndex !== index;
              const name = t(`columns.${key}`);
              return (
                <div
                  key={key}
                  className={`column-settings-row${isDragging ? ' is-dragging' : ''}${
                    isOver ? ' is-over' : ''
                  }`}
                  data-column={key}
                  onMouseEnter={() => {
                    if (dragIndex !== null) {
                      setOverIndex(index);
                    }
                  }}
                >
                  <span
                    className="column-settings-grip"
                    role="button"
                    tabIndex={0}
                    aria-label={`${t('columnSettings.dragLabel')}：${name}`}
                    title={t('columnSettings.dragLabel')}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      setDragIndex(index);
                      setOverIndex(index);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        reorder(index, index - 1);
                      } else if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        reorder(index, index + 1);
                      }
                    }}
                  >
                    <svg viewBox="0 0 10 16" width="8" height="14" aria-hidden="true">
                      <circle cx="2.5" cy="3" r="1.3" fill="currentColor" />
                      <circle cx="7.5" cy="3" r="1.3" fill="currentColor" />
                      <circle cx="2.5" cy="8" r="1.3" fill="currentColor" />
                      <circle cx="7.5" cy="8" r="1.3" fill="currentColor" />
                      <circle cx="2.5" cy="13" r="1.3" fill="currentColor" />
                      <circle cx="7.5" cy="13" r="1.3" fill="currentColor" />
                    </svg>
                  </span>
                  <label className="column-settings-row__label">
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={key === 'filename'}
                      aria-label={name}
                      onChange={(event) => toggleVisible(key, event.target.checked)}
                    />
                    <span>{name}</span>
                    {key === 'filename' ? (
                      <span className="column-settings-always">{t('columnSettings.always')}</span>
                    ) : null}
                  </label>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="column-settings-reset"
            onClick={() => onChange(DEFAULT_COLUMN_CONFIG)}
          >
            {t('columnSettings.reset')}
          </button>
        </div>,
          document.body,
        )
        : null}
    </div>
  );
}
