import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FILE_TYPE_GROUPS, type GroupSelectionState, type TypeGroup } from '../constants/fileTypes';
import type {
  AdvancedFilters,
  CustomFilter,
  DatePreset,
  FilterConfig,
  FilterState,
  Scope,
  SizePreset,
  SubSelection,
} from '../hooks/useTypeFilters';
import { DATE_OPTIONS, SCOPE_OPTIONS, SIZE_OPTIONS } from '../hooks/useTypeFilters';
import './typeFilter.css';

type SidebarProps = {
  state: FilterState;
  config: FilterConfig;
  getGroupState: (groupId: string) => GroupSelectionState;
  getSubSelection: (subId: string) => SubSelection;
  onToggleExt: (ext: string) => void;
  onToggleSub: (subId: string) => void;
  onToggleGroup: (groupId: string) => void;
  onToggleCustom: (id: string) => void;
  onSetScope: (scope: Scope) => void;
  onSetAdvanced: (patch: Partial<AdvancedFilters>) => void;
  onSetRemember: (value: boolean) => void;
  onAddCustom: (draft: { name: string; exts: string; keyword: string }) => void;
  onUpdateCustom: (id: string, draft: { name: string; exts: string; keyword: string }) => void;
  onRemoveCustom: (id: string) => void;
  onReorderGroup: (fromId: string, toId: string) => void;
  onReorderCustom: (fromId: string, toId: string) => void;
  onMoveGroup: (id: string, index: number) => void;
  onMoveCustom: (id: string, index: number) => void;
  onOpenPreferences: () => void;
  onCollapse: () => void;
};

const IGNORE_HELP =
  '默认不搜：/Volumes、/private/var、/private/tmp、系统与用户缓存等 10 个目录。点这里打开设置修改。';

const CheckMark = (): React.JSX.Element => (
  <svg className="sb-check" viewBox="0 0 14 14" width="13" height="13" aria-hidden="true">
    <rect
      className="sb-check__box"
      x="1"
      y="1"
      width="12"
      height="12"
      rx="3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
    />
    <path
      className="sb-check__mark"
      d="M3.8 7.2l2.3 2.3 4.3-4.6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// 拖动图标：六点，提示这一行能拖；真正的拖拽命中整行
const DragHandle = ({ label }: { label: string }): React.JSX.Element => (
  <span className="sb-drag" aria-hidden="true" title={`按住任意位置拖动排序（${label}）`}>
    <svg viewBox="0 0 10 16" width="9" height="14">
      {[3, 8, 13].map((y) => (
        <g key={y}>
          <circle cx="3" cy={y} r="1.1" fill="currentColor" />
          <circle cx="7" cy={y} r="1.1" fill="currentColor" />
        </g>
      ))}
    </svg>
  </span>
);

function GroupBox({ state }: { state: GroupSelectionState }): React.JSX.Element {
  return (
    <span className={`sb-box${state === 'all' ? ' is-on' : ''}${state === 'some' ? ' is-some' : ''}`}>
      {state === 'all' ? (
        <svg viewBox="0 0 12 10" width="9" height="8" aria-hidden="true">
          <path
            d="M1 5.2l3.1 3.1L11 1.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
      {state === 'some' ? <span className="sb-box__dash" /> : null}
    </span>
  );
}

function groupOrdered(groups: readonly TypeGroup[], order: string[]): TypeGroup[] {
  if (order.length === 0) {
    return [...groups];
  }
  const ranked = order
    .map((id) => groups.find((group) => group.id === id))
    .filter((group): group is TypeGroup => group !== undefined);
  return [...ranked, ...groups.filter((group) => !order.includes(group.id))];
}

type CustomDraft = { name: string; exts: string; keyword: string };

const EMPTY_DRAFT: CustomDraft = { name: '', exts: '', keyword: '' };

export function Sidebar({
  state,
  config,
  getGroupState,
  getSubSelection,
  onToggleExt,
  onToggleSub,
  onToggleGroup,
  onToggleCustom,
  onSetScope,
  onSetAdvanced,
  onSetRemember,
  onAddCustom,
  onUpdateCustom,
  onRemoveCustom,
  onReorderGroup,
  onReorderCustom,
  onMoveGroup,
  onMoveCustom,
  onOpenPreferences,
  onCollapse,
}: SidebarProps): React.JSX.Element {
  const [draft, setDraft] = useState<CustomDraft>(EMPTY_DRAFT);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CustomDraft>(EMPTY_DRAFT);
  const [notice, setNotice] = useState<string | null>(null);
  // 更多条件默认收起：一进来先看类型，不要一堆表单
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // 问号有自己的说明，不跳去设置
  const [helpOpen, setHelpOpen] = useState(false);
  // 气泡用 fixed 定位：侧栏是滚动容器，absolute 会被裁掉
  const [helpPos, setHelpPos] = useState<{ left: number; top: number } | null>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const helpBtnRef = useRef<HTMLButtonElement>(null);

  const groups = useMemo(
    () =>
      groupOrdered(FILE_TYPE_GROUPS, config.groupOrder).filter((group) => !group.hiddenByDefault),
    [config.groupOrder],
  );

  useEffect(() => {
    if (!helpOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (!helpRef.current?.contains(event.target as Node)) {
        setHelpOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setHelpOpen(false);
      }
    };
    const onScroll = (): void => setHelpOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [helpOpen]);

  const advancedCount = [
    state.advanced.inPath.trim(),
    state.advanced.size !== 'any' ? 'size' : '',
    state.advanced.date !== 'any' ? 'date' : '',
    state.advanced.excludeExts.trim(),
  ].filter((item) => item.length > 0).length;

  const submitCreate = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!draft.name.trim() && !draft.exts.trim() && !draft.keyword.trim()) {
      setNotice('填名称、后缀或关键词，至少填一项');
      return;
    }
    onAddCustom(draft);
    setDraft(EMPTY_DRAFT);
    setCreating(false);
    setNotice(null);
  };

  const submitEdit = (event: React.FormEvent<HTMLFormElement>, id: string): void => {
    event.preventDefault();
    onUpdateCustom(id, editDraft);
    setEditingId(null);
    setNotice(null);
  };

  const startEdit = (item: CustomFilter): void => {
    setEditingId(item.id);
    setEditDraft({
      name: item.name,
      exts: item.exts.map((ext) => `.${ext}`).join(' '),
      keyword: item.keyword,
    });
  };

  // ---- 拖拽排序 ----
  // 参照通用做法（Notion / Linear / Finder 那一套）：
  //   · 整行都能按住拖，左上的抓手上手更明显；
  //   · 拖起来以后整行跟着指针走（浮起 + 投影），原位留一条虚线空位表示落点；
  //   · 松手才真正换位，中途 Esc 取消；
  //   · 拖到列表上下边缘自动滚动，不用先滚再拖。
  const [dragGhost, setDragGhost] = useState<{
    kind: 'group' | 'custom';
    id: string;
    top: number;
    left: number;
    width: number;
    height: number;
    index: number;
  } | null>(null);
  const dragRef = useRef<{
    kind: 'group' | 'custom';
    id: string;
    rowEl: HTMLElement;
    startX: number;
    startY: number;
    offsetY: number;
    pointerY: number;
    index: number;
    active: boolean;
    raf: number | null;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const scrollRef = useRef<HTMLElement | null>(null);

  const rowsOf = (kind: 'group' | 'custom'): HTMLElement[] => {
    const container = scrollRef.current;
    if (!container) {
      return [];
    }
    const selector = kind === 'group' ? '[data-sort-group]' : '[data-sort-custom]';
    return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => el !== dragRef.current?.rowEl,
    );
  };

  // 落点是第几位：数一数有多少行的中线在指针上方
  const computeIndex = (kind: 'group' | 'custom', pointerY: number): number => {
    let index = 0;
    for (const row of rowsOf(kind)) {
      const rect = row.getBoundingClientRect();
      if (pointerY > rect.top + rect.height / 2) {
        index += 1;
      }
    }
    return index;
  };

  const updateDropTarget = (): void => {
    const state = dragRef.current;
    if (!state?.active) {
      return;
    }
    const index = computeIndex(state.kind, state.pointerY);
    // 落点同时记在 ref 上：松手时用的是 ref（state 只负责画）
    state.index = index;
    const rect = state.rowEl.getBoundingClientRect();
    const top = state.pointerY - state.offsetY;
    setDragGhost((prev) => {
      if (
        prev &&
        prev.index === index &&
        Math.abs(prev.top - top) < 0.5 &&
        prev.id === state.id
      ) {
        return prev;
      }
      return {
        kind: state.kind,
        id: state.id,
        top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        index,
      };
    });
  };

  const stopDrag = (commit: boolean): void => {
    const state = dragRef.current;
    if (!state) {
      return;
    }
    if (state.raf) {
      cancelAnimationFrame(state.raf);
    }
    if (commit && state.active) {
      suppressClickRef.current = true;
      if (state.kind === 'group') {
        onMoveGroup(state.id, state.index);
      } else {
        onMoveCustom(state.id, state.index);
      }
    }
    dragRef.current = null;
    document.body.style.cursor = '';
    window.removeEventListener('pointermove', handleDragMove);
    window.removeEventListener('pointerup', handleDragEnd);
    window.removeEventListener('keydown', handleDragKey);
    setDragGhost(null);
  };

  const handleDragEnd = (): void => stopDrag(true);
  const handleDragKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      stopDrag(false);
    }
  };

  // 边缘自动滚动：拖到上下 56px 内，每帧滚 12px（比一次滚一大截更好定位）
  const autoScrollTick = (): void => {
    const state = dragRef.current;
    if (!state?.active) {
      return;
    }
    const container = scrollRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const EDGE = 56;
      if (state.pointerY < rect.top + EDGE) {
        container.scrollTop -= 12;
      } else if (state.pointerY > rect.bottom - EDGE) {
        container.scrollTop += 12;
      }
    }
    updateDropTarget();
    state.raf = requestAnimationFrame(autoScrollTick);
  };

  const handleDragMove = (event: PointerEvent): void => {
    const state = dragRef.current;
    if (!state) {
      return;
    }
    state.pointerY = event.clientY;
    if (!state.active) {
      // 4px 以内当点击，避免想勾选却把行拖走
      if (Math.abs(event.clientY - state.startY) + Math.abs(event.clientX - state.startX) < 4) {
        return;
      }
      state.active = true;
      state.offsetY = state.startY - state.rowEl.getBoundingClientRect().top;
      document.body.style.cursor = 'grabbing';
      state.raf = requestAnimationFrame(autoScrollTick);
    }
    event.preventDefault();
    updateDropTarget();
  };

  const beginDrag =
    (kind: 'group' | 'custom', id: string) =>
    (event: React.PointerEvent<HTMLElement>): void => {
      // 只认左键；有些环境拿不到 button（合成事件），按左键处理
      if (event.button !== undefined && event.button !== 0) {
        return;
      }
      const target = event.target as HTMLElement;
      // 行内的按钮、输入框照常工作，别把点击变成拖拽
      if (target.closest('input, select, textarea, button') && !target.closest('.sb-drag')) {
        return;
      }
      const rowEl =
        kind === 'group'
          ? (target.closest<HTMLElement>('[data-sort-group]') ?? (event.currentTarget as HTMLElement))
          : (event.currentTarget as HTMLElement);
      dragRef.current = {
        kind,
        id,
        rowEl,
        startX: event.clientX,
        startY: event.clientY,
        offsetY: 0,
        pointerY: event.clientY,
        index: 0,
        active: false,
        raf: null,
      };
      window.addEventListener('pointermove', handleDragMove);
      window.addEventListener('pointerup', handleDragEnd);
      window.addEventListener('keydown', handleDragKey);
    };

  const suppressAfterDrag = (event: React.MouseEvent): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };

  // 拖拽中的行：脱离文档流跟着指针走，原位用占位条提示落点
  const ghostStyleFor = (kind: 'group' | 'custom', id: string): React.CSSProperties | undefined => {
    if (!dragGhost || dragGhost.kind !== kind || dragGhost.id !== id) {
      return undefined;
    }
    return {
      position: 'fixed',
      top: dragGhost.top,
      left: dragGhost.left,
      width: dragGhost.width,
      height: dragGhost.height,
      zIndex: 80,
      pointerEvents: 'none',
    };
  };

  // 在第 index 个「非拖拽项」之前画一条落点提示
  const dropGap = (kind: 'group' | 'custom', before: number): React.JSX.Element | null => {
    if (!dragGhost || dragGhost.kind !== kind || dragGhost.index !== before) {
      return null;
    }
    return <div className="sb-drop-gap" aria-hidden="true" />;
  };

  // 拖拽中的项不占位：算出其余每一项在「非拖拽序列」里的序号，用来插落点提示
  const customSlot = useMemo(() => {
    const map = new Map<string, number>();
    let index = 0;
    for (const item of config.custom) {
      if (dragGhost?.kind === 'custom' && dragGhost.id === item.id) {
        continue;
      }
      map.set(item.id, index++);
    }
    return map;
  }, [config.custom, dragGhost]);

  const groupSlot = useMemo(() => {
    const map = new Map<string, number>();
    let index = 0;
    for (const group of groups) {
      if (dragGhost?.kind === 'group' && dragGhost.id === group.id) {
        continue;
      }
      map.set(group.id, index++);
    }
    return map;
  }, [groups, dragGhost]);

  return (
    <aside className="sidebar" aria-label="筛选" ref={scrollRef}>
      <div className="sidebar__head">
        <span className="sidebar__head-title">筛选</span>
        <button
          type="button"
          className="sb-head-btn"
          aria-label="收起筛选栏"
          title="收起筛选栏"
          onClick={onCollapse}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M10 3L5 8l5 5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      <div className="sb-scope" role="group" aria-label="搜索范围">
        {SCOPE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`sb-scope__btn${state.scope === option.value ? ' is-on' : ''}`}
            aria-pressed={state.scope === option.value}
            onClick={() => onSetScope(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="sb-toggle-row">
        <button
          type="button"
          className="sb-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((value) => !value)}
        >
          <svg
            className={`sb-toggle__caret${advancedOpen ? ' is-open' : ''}`}
            viewBox="0 0 10 6"
            width="9"
            height="6"
            aria-hidden="true"
          >
            <path
              d="M1 1l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          更多条件
          {advancedCount > 0 ? <span className="sb-toggle__badge">{advancedCount} 项已启用</span> : null}
        </button>
        <div className="sb-help-wrap" ref={helpRef}>
          <button
            ref={helpBtnRef}
            type="button"
            className="sb-help"
            aria-label="索引范围说明"
            aria-expanded={helpOpen}
            title={IGNORE_HELP}
            onClick={() => {
              const next = !helpOpen;
              if (next) {
                const rect = helpBtnRef.current?.getBoundingClientRect();
                if (rect) {
                  const width = 320;
                  const height = 280;
                  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 16));
                  const top =
                    rect.bottom + 8 + height > window.innerHeight
                      ? Math.max(12, rect.top - height - 8)
                      : rect.bottom + 8;
                  setHelpPos({ left, top });
                }
              }
              setHelpOpen(next);
            }}
          >
            ?
          </button>
          {helpOpen && helpPos
            ? createPortal(
            <div
              className="sb-help-pop"
              role="dialog"
              aria-label="索引范围"
              style={{ position: 'fixed', left: helpPos.left, top: helpPos.top }}
            >
              <p className="sb-help-pop__title">索引范围</p>
              <p className="sb-help-pop__text">下面这些默认不进索引，所以搜不到（可在设置里改）：</p>
              <ul className="sb-help-pop__list">
                <li><code>/System</code>、<code>/usr</code>、<code>/bin</code>、<code>/sbin</code> 系统本体</li>
                <li><code>.app</code> / <code>.framework</code> 等包内部：应用能搜到，应用里的资源不索引</li>
                <li><code>~/Library/Caches</code>、<code>Logs</code>、<code>/Library/Developer</code> 缓存与日志</li>
                <li><code>node_modules</code>、<code>.git</code>、<code>DerivedData</code> 等生成物</li>
                <li><code>/Volumes</code>、<code>/private/var</code>、<code>~/.Trash</code></li>
              </ul>
              <div className="sb-help-pop__actions">
                <button
                  type="button"
                  className="sb-primary"
                  onClick={() => {
                    setHelpOpen(false);
                    onOpenPreferences();
                  }}
                >
                  去设置里修改
                </button>
                <button type="button" className="sb-link" onClick={() => setHelpOpen(false)}>
                  知道了
                </button>
              </div>
            </div>,
            document.body,
          )
            : null}
        </div>
      </div>

      {advancedOpen ? (
        <div className="sb-advanced">
          <label className="sb-field">
            <span>位置</span>
            <input
              className="sb-input"
              aria-label="位置"
              value={state.advanced.inPath}
              onChange={(event) => onSetAdvanced({ inPath: event.target.value })}
              placeholder="/Users/我/工作"
              title="只在这个目录里找，留空 = 全盘"
              spellCheck={false}
            />
          </label>
          <div className="sb-two">
            <label className="sb-field">
              <span>大小</span>
              <select
                className="sb-input"
                aria-label="大小"
                value={state.advanced.size}
                onChange={(event) => onSetAdvanced({ size: event.target.value as SizePreset })}
              >
                {SIZE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="sb-field">
              <span>时间</span>
              <select
                className="sb-input"
                aria-label="修改时间"
                value={state.advanced.date}
                onChange={(event) => onSetAdvanced({ date: event.target.value as DatePreset })}
              >
                {DATE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="sb-field">
            <span>排除后缀</span>
            <input
              className="sb-input"
              aria-label="排除后缀"
              value={state.advanced.excludeExts}
              onChange={(event) => onSetAdvanced({ excludeExts: event.target.value })}
              placeholder="bak, tmp, dmg"
              title="这些后缀不显示；多个用逗号、顿号或空格隔开"
              spellCheck={false}
            />
          </label>
          <label className="sb-checkline">
            <input
              type="checkbox"
              checked={state.remember}
              onChange={(event) => onSetRemember(event.target.checked)}
            />
            下次打开沿用这次筛选
          </label>
        </div>
      ) : null}

      <div className="sidebar__title">
        我的筛选
        <button
          type="button"
          className="sb-link"
          onClick={() => {
            setCreating((value) => !value);
            setNotice(null);
          }}
        >
          {creating ? '取消' : '新建'}
        </button>
      </div>

      {config.custom.length === 0 && !creating ? (
        <p className="sb-hint">常用的组合存下来就常驻在这里；按住左侧图标可排序。</p>
      ) : null}

      {config.custom.map((item) => {
        const on = state.selectedCustom.has(item.id);
        const draggingThis = dragGhost?.kind === 'custom' && dragGhost.id === item.id;
        const gap = dropGap('custom', customSlot.get(item.id) ?? -1);
        if (editingId === item.id) {
          return (
            <Fragment key={item.id}>
              {gap}
              <form className="sb-form" onSubmit={(event) => submitEdit(event, item.id)}>
              <input
                className="sb-input"
                aria-label="筛选名称"
                value={editDraft.name}
                onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })}
                placeholder="名称，例如 Axure 原型"
              />
              <input
                className="sb-input"
                aria-label="筛选后缀"
                value={editDraft.exts}
                onChange={(event) => setEditDraft({ ...editDraft, exts: event.target.value })}
                placeholder="后缀，逗号或空格隔开：rp, rplib"
                title="多个后缀用逗号、顿号或空格隔开"
              />
              <input
                className="sb-input"
                aria-label="筛选关键词"
                value={editDraft.keyword}
                onChange={(event) => setEditDraft({ ...editDraft, keyword: event.target.value })}
                placeholder="文件名包含（可不填）"
              />
              <div className="sb-form__actions">
                <button type="submit" className="sb-primary">
                  保存
                </button>
                <button type="button" className="sb-link" onClick={() => setEditingId(null)}>
                  取消
                </button>
              </div>
              </form>
            </Fragment>
          );
        }
        return (
          <Fragment key={item.id}>
            {gap}
          <div
            className={`sb-custom-row${draggingThis ? ' is-dragging' : ''}`}
            data-sort-custom={item.id}
            style={ghostStyleFor('custom', item.id)}
            onPointerDown={beginDrag('custom', item.id)}
            onClickCapture={suppressAfterDrag}
          >
            <DragHandle label={item.name} />
            <button
              type="button"
              role="checkbox"
              aria-checked={on ? 'true' : 'false'}
              aria-label={item.name}
              className={`sb-custom-main${on ? ' is-on' : ''}`}
              onClick={() => onToggleCustom(item.id)}
            >
              <CheckMark />
              <span className="sb-item__body">
                <span className="sb-item__name">{item.name}</span>
                <span className="sb-item__exts">
                  {item.exts.length > 0 ? item.exts.map((ext) => `.${ext}`).join(' ') : '不限后缀'}
                  {item.keyword ? `　文件名含「${item.keyword}」` : ''}
                </span>
              </span>
            </button>
            <span className="sb-row-actions">
              <button type="button" aria-label={`编辑 ${item.name}`} title="编辑" onClick={() => startEdit(item)}>
                编辑
              </button>
              <button
                type="button"
                aria-label={`删除 ${item.name}`}
                title="删除"
                onClick={() => onRemoveCustom(item.id)}
              >
                删除
              </button>
            </span>
          </div>
          </Fragment>
        );
      })}
      {dropGap('custom', customSlot.size)}

      {creating ? (
        <form className="sb-form" onSubmit={submitCreate}>
          <input
            className="sb-input"
            aria-label="筛选名称"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            placeholder="名称，例如 Axure 原型"
          />
          <input
            className="sb-input"
            aria-label="筛选后缀"
            value={draft.exts}
            onChange={(event) => setDraft({ ...draft, exts: event.target.value })}
            placeholder="后缀，逗号或空格隔开：rp, rplib"
            title="多个后缀用逗号、顿号或空格隔开"
          />
          <input
            className="sb-input"
            aria-label="筛选关键词"
            value={draft.keyword}
            onChange={(event) => setDraft({ ...draft, keyword: event.target.value })}
            placeholder="文件名包含（可不填）"
          />
          <div className="sb-form__actions">
            <button type="submit" className="sb-primary">
              添加
            </button>
            <button type="button" className="sb-link" onClick={() => setCreating(false)}>
              取消
            </button>
          </div>
        </form>
      ) : null}

      {notice ? (
        <p className="sb-hint" role="status">
          {notice}
        </p>
      ) : null}

      <div className="sidebar__title">
        全部类型
        <span className="sidebar__title-hint">拖动可排序</span>
      </div>
      {groups.map((group) => {
        const groupState = getGroupState(group.id);
        const draggingThis = dragGhost?.kind === 'group' && dragGhost.id === group.id;
        return (
          <Fragment key={group.id}>
            {dropGap('group', groupSlot.get(group.id) ?? -1)}
          <section
            className={`sb-group${draggingThis ? ' is-dragging' : ''}`}
            aria-label={group.label}
            data-sort-group={group.id}
            style={ghostStyleFor('group', group.id)}
          >
            <div
              className="sb-group__head"
              onPointerDown={beginDrag('group', group.id)}
              onClickCapture={suppressAfterDrag}
            >
              <DragHandle label={group.label} />
              <button
                type="button"
                role="checkbox"
                aria-checked={groupState === 'all' ? 'true' : groupState === 'some' ? 'mixed' : 'false'}
                aria-label={group.label}
                className={`sb-group__check${groupState !== 'none' ? ' is-on' : ''}`}
                onClick={() => onToggleGroup(group.id)}
              >
                <GroupBox state={groupState} />
                <span className="sb-group__name">{group.label}</span>
              </button>
            </div>
            <div className="sb-group__items">
              {group.subs.map((sub) => {
                const selection = getSubSelection(sub.id);
                return (
                  <div
                    className={`sb-item${selection.state === 'all' ? ' is-on' : ''}${
                      selection.state === 'some' ? ' is-some' : ''
                    }`}
                    key={sub.id}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={
                        selection.state === 'all' ? 'true' : selection.state === 'some' ? 'mixed' : 'false'
                      }
                      aria-label={sub.label}
                      className="sb-item__head"
                      onClick={() => onToggleSub(sub.id)}
                    >
                      <CheckMark />
                      <span className="sb-item__name">{sub.label}</span>
                    </button>
                    <div className="sb-item__exts">
                      {sub.exts.map((ext) => (
                        <button
                          type="button"
                          key={ext}
                          className={`sb-ext${selection.chosen.includes(ext) ? ' is-on' : ''}`}
                          aria-pressed={selection.chosen.includes(ext)}
                          aria-label={`${sub.label} .${ext}`}
                          onClick={() => onToggleExt(ext)}
                        >
                          {ext}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          </Fragment>
        );
      })}
      {dropGap('group', groupSlot.size)}
    </aside>
  );
}
