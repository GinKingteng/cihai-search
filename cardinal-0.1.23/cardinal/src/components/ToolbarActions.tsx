import React, { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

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
    </div>
  );
}
