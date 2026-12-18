import React from 'react';
import { useTranslation } from 'react-i18next';

type PermissionOverlayProps = {
  title: string;
  description: string;
  steps: string[];
  statusMessage: string | null;
  onRequestPermission: () => void;
  disabled: boolean;
  actionLabel: string;
  // 用户想先看看界面，稍后再授权
  onLater?: () => void;
  laterLabel?: string;
  onRecheck?: () => void;
  recheckLabel?: string;
  // 提示：授权后会自动继续
  autoHint?: string;
};

export function PermissionOverlay({
  title,
  description,
  steps,
  statusMessage,
  onRequestPermission,
  disabled,
  actionLabel,
  onLater,
  laterLabel,
  onRecheck,
  recheckLabel,
  autoHint,
}: PermissionOverlayProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="permission-overlay">
      <div className="permission-card" role="dialog" aria-modal="true">
        <h1>{title}</h1>
        <p>{description}</p>
        <ol>
          {steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
        <p className="permission-status" role="status" aria-live="polite">
          {statusMessage}
        </p>
        {autoHint ? <p className="permission-hint">{autoHint}</p> : null}
        <div className="permission-actions">
          <button type="button" onClick={onRequestPermission} disabled={disabled}>
            {actionLabel}
          </button>
          {onRecheck ? (
            <button type="button" className="permission-secondary" onClick={onRecheck}>
              {recheckLabel ?? t('permission.recheck')}
            </button>
          ) : null}
          {onLater ? (
            <button type="button" className="permission-secondary" onClick={onLater}>
              {laterLabel ?? t('permission.later')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
