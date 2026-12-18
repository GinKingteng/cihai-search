import React from 'react';
import { useTranslation } from 'react-i18next';

type StateProps = {
  icon: React.ReactNode;
  title: string;
  message?: React.ReactNode;
};

export type DisplayState = 'loading' | 'indexing' | 'error' | 'empty' | 'results';
type EmptyState = Exclude<DisplayState, 'results'>;

type StateDisplayProps = {
  state: EmptyState;
  message?: string | null;
  query?: string;
  hasTypeFilters?: boolean;
  onClearTypeFilters?: () => void;
  /** 索引进度说明，只在 indexing 状态用 */
  indexingHint?: string;
};

const State = ({ icon, title, message }: StateProps): React.JSX.Element => (
  <div className="state-display">
    <div className="state-content">
      <div className="state-icon">{icon}</div>
      <div className="state-title">{title}</div>
      <div className="state-message">{message}</div>
    </div>
  </div>
);

// Consistent empty/error/loading presentation inside the results pane.
export function StateDisplay({
  state,
  message,
  query,
  hasTypeFilters = false,
  onClearTypeFilters,
  indexingHint,
}: StateDisplayProps): React.JSX.Element {
  const { t } = useTranslation();
  if (state === 'loading') {
    return <State icon={<div className="spinner" />} title={t('stateDisplay.loading')} />;
  }

  // 索引还在建：这不是"没有"，说清楚原因，别让用户以为文件丢了
  if (state === 'indexing') {
    return (
      <State
        icon={<div className="spinner" />}
        title={t('stateDisplay.indexingTitle')}
        message={
          indexingHint ??
          t('stateDisplay.indexingMessage')
        }
      />
    );
  }

  if (state === 'error') {
    return (
      <State
        icon={<div className="error-icon">!</div>}
        title={t('stateDisplay.error')}
        message={message}
      />
    );
  }

  const icon = (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="13" y1="9" x2="9" y2="13" />
      <line x1="9" y1="9" x2="13" y2="13" />
    </svg>
  );
  // 没有关键词时不要显示成一对空引号。
  const hasQuery = Boolean(query && query.trim());
  const emptyTitle = hasQuery
    ? t('stateDisplay.emptyTitle', { query })
    : t('stateDisplay.emptyTitleAll');
  return (
    <div className="state-display">
      <div className="state-content">
        <div className="state-icon">{icon}</div>
        <div className="state-title">{emptyTitle}</div>
        <div className="state-message">{message ?? t('stateDisplay.emptyMessage')}</div>
        {hasTypeFilters && onClearTypeFilters ? (
          <button type="button" className="state-action" onClick={onClearTypeFilters}>
            {t('stateDisplay.clearFilters')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
