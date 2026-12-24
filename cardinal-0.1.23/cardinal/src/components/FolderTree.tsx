import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listSubdirectories, type SubdirEntry } from '../utils/folderTree';

type FolderTreeProps = {
  rootName: string;
  /** 目录树根的路径；macOS 是 `/`，Windows 是系统盘根（如 `C:/`）。 */
  rootPath?: string;
  scopedPath: string;
  onSelect: (path: string) => void;
  onCollapse: () => void;
  favorites: Array<{ path: string; name: string }>;
  onRemoveFavorite: (path: string) => void;
};

type TreeNodeProps = {
  name: string;
  path: string;
  depth: number;
  scopedPath: string;
  onSelect: (path: string) => void;
  autoExpandPath?: string;
  isRoot?: boolean;
};

// 一级一个节点：展开时才去读子目录（懒加载），层级和访达一致
function TreeNode({
  name,
  path,
  depth,
  scopedPath,
  onSelect,
  autoExpandPath,
  isRoot = false,
}: TreeNodeProps): React.JSX.Element {
  const { t } = useTranslation();
  const dirPrefix = path.endsWith('/') ? path : `${path}/`;
  const shouldAutoExpand =
    Boolean(autoExpandPath) && autoExpandPath!.startsWith(dirPrefix);
  const [expanded, setExpanded] = useState<boolean>(isRoot || shouldAutoExpand);
  const [children, setChildren] = useState<SubdirEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setChildren(await listSubdirectories(path));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setChildren([]);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (expanded && children === null && !loading) {
      void load();
    }
  }, [expanded, children, loading, load]);

  // 选中路径变化时，把祖先自动展开（比如从路径栏跳过来）
  useEffect(() => {
    if (shouldAutoExpand) {
      setExpanded(true);
    }
  }, [shouldAutoExpand]);

  const selected = scopedPath === path;

  // 选中项自动滚进可视区
  useEffect(() => {
    if (selected) {
      rowRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  return (
    <div className="ftree__node">
      <div
        ref={rowRef}
        className={`ftree__row${selected ? ' is-on' : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
      >
        <button
          type="button"
          className={`ftree__caret${expanded ? ' is-open' : ''}`}
          aria-label={t(expanded ? 'folderTree.collapseAria' : 'folderTree.expandAria', { name })}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          <svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">
            <path d="M2 1l4 3-4 3z" fill="currentColor" />
          </svg>
        </button>
        <button
          type="button"
          className="ftree__main"
          onClick={() => {
            onSelect(path);
            // 点一下就展开：避免「点了没反应、不知道里面还有东西」
            setExpanded(true);
          }}
          title={path}
          aria-pressed={selected}
        >
          <span className={`ftree__icon${isRoot ? ' ftree__icon--drive' : ''}`} aria-hidden="true">
            {isRoot ? (
              <svg viewBox="0 0 14 12" width="13" height="11">
                <rect x="1" y="1.6" width="12" height="8.8" rx="1.6" fill="currentColor" />
                <circle cx="10.6" cy="6" r="0.9" fill="#fff" opacity="0.9" />
              </svg>
            ) : (
              <svg viewBox="0 0 14 12" width="13" height="11">
                <path
                  d="M1 2.6c0-.6.5-1.1 1.1-1.1h2.7l1.2 1.3h5.9c.6 0 1.1.5 1.1 1.1v5.5c0 .6-.5 1.1-1.1 1.1H2.1C1.5 10.5 1 10 1 9.4V2.6Z"
                  fill="currentColor"
                />
              </svg>
            )}
          </span>
          <span className="ftree__name">{name}</span>
        </button>
      </div>

      {expanded ? (
        <div className="ftree__children">
          {loading ? (
            <p className="ftree__hint" style={{ paddingLeft: 24 + depth * 14 }}>
              {t('folderTree.loading')}
            </p>
          ) : null}
          {error ? (
            <p className="ftree__hint ftree__hint--error" style={{ paddingLeft: 24 + depth * 14 }}>
              {t('folderTree.unavailable')}
            </p>
          ) : null}
          {!loading && !error && children?.length === 0 ? (
            <p className="ftree__hint" style={{ paddingLeft: 24 + depth * 14 }}>
              {t('folderTree.empty')}
            </p>
          ) : null}
          {children?.map((child) => (
            <TreeNode
              key={child.path}
              name={child.name}
              path={child.path}
              depth={depth + 1}
              scopedPath={scopedPath}
              onSelect={onSelect}
              autoExpandPath={autoExpandPath}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

// 文件夹树面板：根是启动磁盘（访达里的 Macintosh HD），一层层展开
export function FolderTree({
  rootName,
  rootPath = '/',
  scopedPath,
  onSelect,
  onCollapse,
  favorites,
  onRemoveFavorite,
}: FolderTreeProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="ftree" role="tree" aria-label={t('folderTree.treeAria')}>
      <div className="ftree__head">
        <span className="ftree__title" title={t('folderTree.titleHint')}>
          {t('folderTree.title')}
        </span>
        <button
          type="button"
          className="ftree__collapse"
          onClick={onCollapse}
          title={t('folderTree.collapseTitle')}
        >
          «
        </button>
      </div>
      {favorites.length > 0 ? (
        <div className="ftree__favs">
          <p className="ftree__favs-title">{t('folderTree.favorites')}</p>
          {favorites.map((folder) => (
            <div
              className={`ftree__row ftree__fav-row${scopedPath === folder.path ? ' is-on' : ''}`}
              key={folder.path}
              style={{ paddingLeft: 6 }}
            >
              <button
                type="button"
                className="ftree__main"
                title={folder.path}
                onClick={() => onSelect(folder.path)}
              >
                <span className="ftree__icon" aria-hidden="true">
                  ★
                </span>
                <span className="ftree__name">{folder.name}</span>
              </button>
              <button
                type="button"
                className="ftree__fav-remove"
                aria-label={t('folderTree.removeFavoriteAria', { name: folder.name })}
                title={t('folderTree.removeFavorite')}
                onClick={() => onRemoveFavorite(folder.path)}
              >
                ×
              </button>
            </div>
          ))}
          <div className="ftree__favs-sep" />
        </div>
      ) : null}

      <TreeNode
        name={rootName}
        path={rootPath}
        depth={0}
        scopedPath={scopedPath}
        onSelect={onSelect}
        autoExpandPath={scopedPath || undefined}
        isRoot
      />
    </div>
  );
}
