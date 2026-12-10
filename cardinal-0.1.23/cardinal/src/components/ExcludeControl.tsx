import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { ExcludeMode } from '../hooks/useTypeFilters';

type ExcludeControlProps = {
  // 空格 / 逗号 / 顿号 / 分号分隔
  value: string;
  mode: ExcludeMode;
  onChange: (value: string) => void;
  onModeChange: (mode: ExcludeMode) => void;
};

const POP_WIDTH = 340;
const POP_GAP = 8;
const VIEWPORT_MARGIN = 12;

// 关键字排除：和搜索框放在一起，排掉「命中这些词」的结果。
// 也可以直接在搜索框里写 !词，这里只是把它做成看得见的入口。
export function ExcludeControl({ value, mode, onChange, onModeChange }: ExcludeControlProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const words = value
    .split(/[,，、;；\s]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);

  // 弹层挂到 body：工具栏容器是 overflow:hidden，留在里面会被裁掉半截。
  const reposition = useCallback(() => {
    const btn = wrapRef.current?.getBoundingClientRect();
    if (!btn) {
      return;
    }
    const popHeight = popRef.current?.offsetHeight ?? 200;
    let left = btn.right - POP_WIDTH;
    if (left < VIEWPORT_MARGIN) {
      left = VIEWPORT_MARGIN;
    }
    if (left + POP_WIDTH > window.innerWidth - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, window.innerWidth - POP_WIDTH - VIEWPORT_MARGIN);
    }
    let top = btn.bottom + POP_GAP;
    // 下方放不下就翻到按钮上方
    if (top + popHeight > window.innerHeight - VIEWPORT_MARGIN && btn.top > popHeight + POP_GAP) {
      top = btn.top - popHeight - POP_GAP;
    }
    setPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleMouseDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || popRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const handleReflow = (): void => reposition();
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReflow);
    window.addEventListener('scroll', handleReflow, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReflow);
      window.removeEventListener('scroll', handleReflow, true);
    };
  }, [open, reposition]);

  return (
    <div className="exclude" ref={wrapRef}>
      <button
        type="button"
        className={`exclude__btn${words.length > 0 ? ' is-on' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="排除文件名里含这些词的结果；也可以在搜索框直接写 !词"
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M5.2 7h3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        排除
        {words.length > 0 ? <span className="exclude__count">{words.length}</span> : null}
      </button>

      {open && pos
        ? createPortal(
            <div
              className="exclude__pop"
              ref={popRef}
              role="dialog"
              aria-label="排除设置"
              style={{ left: pos.left, top: pos.top }}
            >
              <input
                className="exclude__input"
                aria-label="排除关键词"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder="备份, 副本（逗号或空格隔开）"
                title="命中这些词的文件不显示；多个用逗号、顿号或空格隔开"
                spellCheck={false}
                autoComplete="off"
              />
              <div className="exclude__modes" role="group" aria-label="排除方式">
                <button
                  type="button"
                  className={`exclude__mode${mode === 'any' ? ' is-on' : ''}`}
                  aria-pressed={mode === 'any'}
                  onClick={() => onModeChange('any')}
                >
                  命中任一就排除
                </button>
                <button
                  type="button"
                  className={`exclude__mode${mode === 'all' ? ' is-on' : ''}`}
                  aria-pressed={mode === 'all'}
                  title="只有同时命中所有词的文件才排除"
                  onClick={() => onModeChange('all')}
                >
                  全部命中才排除
                </button>
              </div>
              <p className="exclude__hint">
                {mode === 'all'
                  ? '例：填「备份 副本」，只有同时含这两个词的文件才排除。'
                  : '例：填「备份 副本」，含其中任意一个词的文件都会排除。'}
                也可以直接在搜索框里写 <code>!词</code>。
              </p>
              {words.length > 0 ? (
                <button type="button" className="exclude__clear" onClick={() => onChange('')}>
                  清空排除
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
