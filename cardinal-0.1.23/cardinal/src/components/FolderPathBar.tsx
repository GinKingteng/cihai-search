import React from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbOf, parentOf } from '../utils/folderTree';

type FolderPathBarProps = {
  scopedPath: string;
  onChange: (path: string) => void;
  onExit: () => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
};

const FolderGlyph = (): React.JSX.Element => (
  <svg className="fpb__glyph" viewBox="0 0 16 14" width="14" height="12" aria-hidden="true">
    <path
      d="M1.5 3.2c0-.7.6-1.2 1.2-1.2h3l1.3 1.4h5.8c.7 0 1.2.6 1.2 1.2v6.2c0 .7-.6 1.2-1.2 1.2H2.7c-.6 0-1.2-.6-1.2-1.2V3.2Z"
      fill="currentColor"
    />
  </svg>
);

const DriveGlyph = (): React.JSX.Element => (
  <svg className="fpb__glyph" viewBox="0 0 16 14" width="14" height="12" aria-hidden="true">
    <rect x="1.6" y="2.4" width="12.8" height="9.2" rx="1.6" fill="currentColor" />
    <circle cx="11.6" cy="7" r="1" fill="#fff" opacity="0.85" />
  </svg>
);

// 访达式路径栏：图标 + › 分隔，点任一级就跳到那一级
export function FolderPathBar({
  scopedPath,
  onChange,
  onExit,
  isFavorite,
  onToggleFavorite,
}: FolderPathBarProps): React.JSX.Element {
  const { t } = useTranslation();
  const current = scopedPath.trim() || '/';
  const crumbs = breadcrumbOf(current);

  return (
    <div className="fpb" aria-label={t('folderPath.ariaLabel')}>
      <div className="fpb__crumbs" role="navigation" aria-label={t('folderPath.current')}>
        {crumbs.map((crumb, index) => (
          <span className="fpb__item" key={crumb.path}>
            {index > 0 ? (
              <span className="fpb__sep" aria-hidden="true">
                ›
              </span>
            ) : null}
            <button
              type="button"
              className={`fpb__crumb${current === crumb.path ? ' is-current' : ''}`}
              onClick={() => onChange(crumb.path)}
              title={crumb.path}
            >
              {crumb.path === '/' || /^[A-Za-z]:\/$/.test(crumb.path) ? <DriveGlyph /> : <FolderGlyph />}
              <span className="fpb__name">{crumb.label}</span>
            </button>
          </span>
        ))}
      </div>

      <div className="fpb__actions">
        {current !== '/' ? (
          <button
            type="button"
            className="fpb__btn"
            onClick={() => onChange(parentOf(current))}
            title={t('folderPath.parent')}
          >
            {t('folderPath.parent')}
          </button>
        ) : null}
        {current !== '/' ? (
          <button
            type="button"
            className={`fpb__btn${isFavorite ? ' is-on' : ''}`}
            aria-pressed={isFavorite}
            onClick={onToggleFavorite}
            title={isFavorite ? t('folderPath.removeFavoriteHint') : t('folderPath.addFavoriteHint')}
          >
            {isFavorite ? t('folderPath.favorited') : t('folderPath.setFavorite')}
          </button>
        ) : null}
        <button type="button" className="fpb__btn" onClick={onExit} title={t('folderPath.exitTitle')}>
          {t('folderPath.allDisk')}
        </button>
      </div>
    </div>
  );
}
