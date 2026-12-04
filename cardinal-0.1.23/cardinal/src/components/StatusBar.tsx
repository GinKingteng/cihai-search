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

function formatCount(value: number): string {
  if (value >= 100000000) return `${Math.floor(value / 100000000)} 亿+`;
  if (value >= 1000000) return `${Math.round(value / 10000)} 万`;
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
          title={`已扫描 ${scannedFiles.toLocaleString()} 个文件`}
        >
          {lifecycleLabel}
        </span>
        <span className="status-divider" aria-hidden="true" />
        <span className="status-text status-text--muted">
          已索引 {formatCount(scannedFiles)} 个文件
        </span>
        {durationText ? (
          <>
            <span className="status-divider" aria-hidden="true" />
            <span className="status-text status-text--muted" title="上一次搜索耗时">
              用时 {formattedDuration} 毫秒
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
          {typeof resultCount === 'number' ? `共 ${formatCount(resultCount)} 项` : '共 0 项'}
          {selectedCount > 0 ? ` · 已选 ${formatCount(selectedCount)} 项` : ''}
          {searching ? ' · 搜索中' : lifecycleState !== 'Ready' ? ' · 索引中' : ''}
        </span>
        <span className="status-divider" aria-hidden="true" />
        <button
          type="button"
          className="status-action"
          disabled={selectedCount !== 1}
          onClick={onPreview}
        >
          预览
        </button>
        <button
          type="button"
          className="status-action"
          disabled={selectedCount === 0}
          onClick={onCopyPaths}
        >
          复制路径
        </button>
      </div>
    </div>
  );
};

export default StatusBar;
