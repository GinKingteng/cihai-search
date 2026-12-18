import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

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
  const { t } = useTranslation();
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
        title={t('exclude.buttonTitle')}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M5.2 7h3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        {t('exclude.button')}
        {words.length > 0 ? <span className="exclude__count">{words.length}</span> : null}
      </button>

      {open && pos
        ? createPortal(
            <div
              className="exclude__pop"
              ref={popRef}
              role="dialog"
              aria-label={t('exclude.dialogLabel')}
              style={{ left: pos.left, top: pos.top }}
            >
              <input
                className="exclude__input"
                aria-label={t('exclude.inputLabel')}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={t('exclude.placeholder')}
                title={t('exclude.inputTitle')}
                spellCheck={false}
                autoComplete="off"
              />
              <div className="exclude__modes" role="group" aria-label={t('exclude.modeLabel')}>
                <button
                  type="button"
                  className={`exclude__mode${mode === 'any' ? ' is-on' : ''}`}
                  aria-pressed={mode === 'any'}
                  onClick={() => onModeChange('any')}
                >
                  {t('exclude.modeAny')}
                </button>
                <button
                  type="button"
                  className={`exclude__mode${mode === 'all' ? ' is-on' : ''}`}
                  aria-pressed={mode === 'all'}
                  title={t('exclude.modeAllTitle')}
                  onClick={() => onModeChange('all')}
                >
                  {t('exclude.modeAll')}
                </button>
              </div>
              <p className="exclude__hint">
                {mode === 'all'
                  ? t('exclude.exampleAll')
                  : t('exclude.exampleAny')}
                {t('exclude.searchHintPrefix')}
                <code>{t('exclude.searchHintCode')}</code>
                {t('exclude.searchHintSuffix')}
              </p>
              {words.length > 0 ? (
                <button type="button" className="exclude__clear" onClick={() => onChange('')}>
                  {t('exclude.clear')}
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
