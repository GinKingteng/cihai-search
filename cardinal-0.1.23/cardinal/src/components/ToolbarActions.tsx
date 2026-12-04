import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { openPreferences } from '../utils/openPreferences';

export type ViewTabKey = 'files' | 'events';

type ToolbarActionsProps = {
  activeTab: ViewTabKey;
  onTabChange: (tab: ViewTabKey) => void;
  onRequestRescan: () => void;
  rescanDisabled: boolean;
  rescanErrorCount: number;
};

const TABS: ViewTabKey[] = ['files', 'events'];

export function ToolbarActions({
  activeTab,
  onTabChange,
  onRequestRescan,
  rescanDisabled,
  rescanErrorCount,
}: ToolbarActionsProps): React.JSX.Element {
  const { t } = useTranslation();
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const filesTabRef = useRef<HTMLButtonElement | null>(null);
  const eventsTabRef = useRef<HTMLButtonElement | null>(null);
  const [sliderStyle, setSliderStyle] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    const updateSliderPosition = (): void => {
      const activeTabRef = activeTab === 'files' ? filesTabRef : eventsTabRef;
      if (activeTabRef.current && tabsRef.current) {
        const tabRect = activeTabRef.current.getBoundingClientRect();
        const containerRect = tabsRef.current.getBoundingClientRect();
        setSliderStyle({
          left: `${tabRect.left - containerRect.left}px`,
          width: `${tabRect.width}px`,
        });
      }
    };

    updateSliderPosition();
    window.addEventListener('resize', updateSliderPosition);
    return () => window.removeEventListener('resize', updateSliderPosition);
  }, [activeTab]);

  const rescanTitle = rescanDisabled
    ? t('statusBar.rescan.disabledHint')
    : t('statusBar.rescan.enabledHint');
  const rescanTooltip =
    rescanErrorCount > 0
      ? `${rescanTitle}\n${t('statusBar.rescan.errorCountSuffix', {
          count: rescanErrorCount,
          formatted: rescanErrorCount.toLocaleString(),
        })}`
      : rescanTitle;

  const handleOpenPreferences = useCallback(() => {
    openPreferences();
  }, []);

  return (
    <div className="toolbar-actions">
      <div
        ref={tabsRef}
        className="status-tabs"
        role="tablist"
        aria-label={t('statusBar.aria.tablist')}
      >
        <div className="status-tabs-slider" style={sliderStyle} />
        {TABS.map((key) => {
          const isActive = activeTab === key;
          const label = t(`statusBar.tabs.${key}`);
          const ref = key === 'files' ? filesTabRef : eventsTabRef;
          return (
            <button
              key={key}
              ref={ref}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`status-tab ${isActive ? 'is-active' : ''}`}
              data-tone={key}
              onClick={() => {
                if (key !== activeTab) {
                  onTabChange(key);
                }
              }}
            >
              <span className="status-tab__label">{label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="status-icon-button"
        onClick={onRequestRescan}
        disabled={rescanDisabled}
        title={rescanTooltip}
        aria-label={t('statusBar.aria.rescan')}
      >
        <span aria-hidden="true">↻</span>
      </button>
      <button
        type="button"
        className="status-icon-button"
        onClick={handleOpenPreferences}
        title={t('statusBar.aria.settings')}
        aria-label={t('statusBar.aria.settings')}
      >
        <svg className="status-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M19.14 12.936c.036-.304.06-.612.06-.936s-.024-.632-.07-.936l2.03-1.578a.5.5 0 0 0 .12-.642l-1.922-3.323a.5.5 0 0 0-.605-.216l-2.39.96a7.02 7.02 0 0 0-1.62-.936l-.36-2.54a.5.5 0 0 0-.496-.425h-3.844a.5.5 0 0 0-.497.425l-.36 2.54a7.02 7.02 0 0 0-1.62.936l-2.39-.96a.5.5 0 0 0-.605.216L2.74 8.844a.5.5 0 0 0 .12.642l2.03 1.578a7.994 7.994 0 0 0 0 1.872l-2.03 1.578a.5.5 0 0 0-.12.642l1.922 3.323a.5.5 0 0 0 .605.216l2.39-.96c.5.383 1.043.699 1.62.936l.36 2.54a.5.5 0 0 0 .497.425h3.844a.5.5 0 0 0 .496-.425l.36-2.54a7.02 7.02 0 0 0 1.62-.936l2.39.96a.5.5 0 0 0 .605-.216l1.922-3.323a.5.5 0 0 0-.12-.642l-2.03-1.578ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
          />
        </svg>
      </button>
    </div>
  );
}
