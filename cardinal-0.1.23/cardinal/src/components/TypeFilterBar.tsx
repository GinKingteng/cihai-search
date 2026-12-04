import React from 'react';
import type { ActiveCondition } from '../hooks/useTypeFilters';
import './typeFilter.css';

export type TypeFilterBarProps = {
  // 当前生效的所有条件（类型、自建筛选、位置、大小、时间、范围）
  conditions: ActiveCondition[];
  sidebarCollapsed: boolean;
  restored: boolean;
  onDismissRestored: () => void;
  onClearAll: () => void;
  onShowSidebar: () => void;
};

// 顶部只回答「现在筛了什么」，最多列 4 个，其余收进「更多」。
const MAX_CHIPS = 4;

export function TypeFilterBar({
  conditions,
  sidebarCollapsed,
  restored,
  onDismissRestored,
  onClearAll,
  onShowSidebar,
}: TypeFilterBarProps): React.JSX.Element {
  const visible = conditions.slice(0, MAX_CHIPS);
  const restCount = conditions.length - visible.length;
  const hasFilters = conditions.length > 0;

  return (
    <div className="type-filter-bar">
      {sidebarCollapsed ? (
        <button type="button" className="tf-pill" onClick={onShowSidebar}>
          <span className="tf-label">筛选</span>
        </button>
      ) : null}

      <div className="tf-chips">
        {restored ? (
          <button
            type="button"
            className="tf-restored"
            title="只是提示：关闭后筛选条件不变"
            onClick={onDismissRestored}
          >
            已沿用上次筛选
          </button>
        ) : null}
        {visible.map((condition) => (
          <button
            key={condition.key}
            type="button"
            className="mini-chip"
            title={`移除 ${condition.label}`}
            onClick={condition.remove}
          >
            {condition.label}
            <span aria-hidden="true"> ×</span>
          </button>
        ))}
        {restCount > 0 ? (
          sidebarCollapsed ? (
            <button type="button" className="mini-chip" onClick={onShowSidebar}>
              更多
            </button>
          ) : (
            <span className="tf-more">等 {restCount} 项</span>
          )
        ) : null}
        {hasFilters ? (
          <button type="button" className="tf-clear" onClick={onClearAll}>
            清除
          </button>
        ) : (
          <span className="tf-more">未加筛选条件</span>
        )}
      </div>
    </div>
  );
}
