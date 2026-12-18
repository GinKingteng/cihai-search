import React from 'react';
import type { AppLifecycleStatus } from '../types/ipc';
import { useTranslation } from 'react-i18next';

// 兼容旧引用：标签类型现在由顶栏组件定义
export type { ViewTabKey as StatusTabKey } from './ToolbarActions';

type StatusBarProps = {
  scannedFiles: number;
  lifecycleState: AppLifecycleStatus;
  searchDurationMs: number | null;
  resultCount: number | null;
  selectedCount: number;
  searching: boolean;
  onPreview: () => void;
  onCopyPaths: () => void;
  // 未开完全磁盘访问时的提示（用户选择“先看看”后显示在这里）
  permissionWarning?: { label: string; actionLabel: string; onAction: () => void } | null;
};

function formatCount(value: number, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (value >= 100000000) {
    const yi = Math.floor(value / 100000000);
    return t('statusBar.count.yi', { value: yi, millions: yi * 100 });
  }
  if (value >= 1000000) {
    const wan = Math.round(value / 10000);
    return t('statusBar.count.wan', { value: wan, millions: Number((wan / 100).toFixed(2)) });
  }
  return value.toLocaleString();
}

const LIFECYCLE_META: Record<AppLifecycleStatus, { icon: string; tone: string }> = {
  Initializing: { icon: '○', tone: 'initializing' },
  Updating: { icon: '◑', tone: 'updating' },
  Ready: { icon: '●', tone: 'ready' },
};

const StatusBar = ({
  scannedFiles,
  lifecycleState,
  searchDurationMs,
  resultCount,
  selectedCount,
  searching,
  onPreview,
  onCopyPaths,
  permissionWarning,
}: StatusBarProps): React.JSX.Element => {
  const { t } = useTranslation();
  const resultsText =
    typeof resultCount === 'number'
      ? t('statusBar.resultsCount', {
          count: resultCount,
          formatted: resultCount.toLocaleString(),
        })
      : t('statusBar.resultsUnavailable');
  const formattedDuration =
    typeof searchDurationMs === 'number' ? Math.round(searchDurationMs).toLocaleString() : null;
  const durationText =
    formattedDuration != null ? t('statusBar.duration', { value: formattedDuration }) : null;
  const searchDisplay = durationText
    ? t('statusBar.resultsWithDuration', { results: resultsText, duration: durationText })
    : resultsText;
  const lifecycleMeta = LIFECYCLE_META[lifecycleState];
  const lifecycleLabel = t(`statusBar.lifecycle.${lifecycleState}`);

  return (
    <div className="status-bar">
      <div className="status-left">
        <span
          className={`readiness-indicator ${lifecycleMeta.tone}`}
          aria-label={t('statusBar.aria.status', { status: lifecycleLabel })}
          title={t('statusBar.aria.status', { status: lifecycleLabel })}
        >
          {lifecycleMeta.icon}
        </span>
        <span
          className="status-text"
          title={t('statusBar.scannedTitle', { formatted: scannedFiles.toLocaleString() })}
        >
          {lifecycleLabel}
        </span>
        <span className="status-divider" aria-hidden="true" />
        <span className="status-text status-text--muted">
          {t('statusBar.indexed', { formatted: formatCount(scannedFiles, t) })}
        </span>
        {durationText ? (
          <>
            <span className="status-divider" aria-hidden="true" />
            <span className="status-text status-text--muted" title={t('statusBar.durationTitle')}>
              {t('statusBar.durationLabel', { value: formattedDuration })}
            </span>
          </>
        ) : null}
        {permissionWarning ? (
          <span className="status-warning">
            <span className="status-warning__dot" aria-hidden="true" />
            {permissionWarning.label}
            <button type="button" className="status-warning__action" onClick={permissionWarning.onAction}>
              {permissionWarning.actionLabel}
            </button>
          </span>
        ) : null}
      </div>
      <div className="status-right">
        <span className="status-value">
          {typeof resultCount === 'number'
            ? t('statusBar.total', { formatted: formatCount(resultCount, t) })
            : t('statusBar.totalNone')}
          {selectedCount > 0
            ? t('statusBar.selected', { formatted: formatCount(selectedCount, t) })
            : ''}
          {searching
            ? t('statusBar.searching')
            : lifecycleState !== 'Ready'
              ? t('statusBar.indexing')
              : ''}
        </span>
        <span className="status-divider" aria-hidden="true" />
        <button
          type="button"
          className="status-action"
          disabled={selectedCount !== 1}
          onClick={onPreview}
        >
          {t('statusBar.preview')}
        </button>
        <button
          type="button"
          className="status-action"
          disabled={selectedCount === 0}
          onClick={onCopyPaths}
        >
          {t('statusBar.copyPaths')}
        </button>
      </div>
    </div>
  );
};

export default StatusBar;
