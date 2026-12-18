import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FILE_TYPE_GROUPS,
  getGroupExts,
  getSubType,
  normalizeExts,
  parseExtInput,
  type GroupSelectionState,
} from '../constants/fileTypes';

// 勾选的最小单位是「后缀」：一个类型（如 Word）勾上 = 它的全部后缀都勾上；
// 也可以只勾其中几个（docx），结果就是 ext:docx。这样「按什么筛的」永远可查。
export type Scope = 'files' | 'all' | 'folders';
export type SizePreset = 'any' | 'gt10mb' | 'gt100mb' | 'gt1gb' | 'lt1mb';
export type DatePreset = 'any' | 'today' | 'thisweek' | 'thismonth' | 'pastmonth' | 'thisyear';

export type CustomFilter = {
  id: string;
  name: string;
  exts: string[];
  // 可选：文件名里要包含的词
  keyword: string;
};

export type ExcludeMode = 'any' | 'all';

export type AdvancedFilters = {
  inPath: string;
  size: SizePreset;
  date: DatePreset;
  // 排除：文件名包含这些词的不显示（空格/逗号分隔）
  excludeKeywords: string;
  // any = 命中任意一个就排除；all = 全部命中才排除
  excludeMode: ExcludeMode;
  // 排除：这些后缀不显示
  excludeExts: string;
};

export type FilterState = {
  selectedExts: ReadonlySet<string>;
  selectedCustom: ReadonlySet<string>;
  scope: Scope;
  advanced: AdvancedFilters;
  // 启动时是否沿用上次筛选（用户自己在界面上决定）
  remember: boolean;
};

export type FilterConfig = {
  groupOrder: string[];
  custom: CustomFilter[];
};

export type ActiveCondition = { key: string; label: string; remove: () => void };
export type SizeOption = { value: SizePreset; labelKey: string; query: string };
export type DateOption = { value: DatePreset; labelKey: string; query: string };
export type SubSelection = { state: GroupSelectionState; chosen: string[] };

export const SIZE_OPTIONS: SizeOption[] = [
  { value: 'any', labelKey: 'filters.size.any', query: '' },
  { value: 'lt1mb', labelKey: 'filters.size.lt1mb', query: 'size:<1mb' },
  { value: 'gt10mb', labelKey: 'filters.size.gt10mb', query: 'size:>10mb' },
  { value: 'gt100mb', labelKey: 'filters.size.gt100mb', query: 'size:>100mb' },
  { value: 'gt1gb', labelKey: 'filters.size.gt1gb', query: 'size:>1gb' },
];

export const DATE_OPTIONS: DateOption[] = [
  { value: 'any', labelKey: 'filters.date.any', query: '' },
  { value: 'today', labelKey: 'filters.date.today', query: 'dm:today' },
  { value: 'thisweek', labelKey: 'filters.date.thisweek', query: 'dm:thisweek' },
  { value: 'thismonth', labelKey: 'filters.date.thismonth', query: 'dm:thismonth' },
  { value: 'pastmonth', labelKey: 'filters.date.pastmonth', query: 'dm:pastmonth' },
  { value: 'thisyear', labelKey: 'filters.date.thisyear', query: 'dm:thisyear' },
];

export const SCOPE_OPTIONS: { value: Scope; labelKey: string }[] = [
  { value: 'files', labelKey: 'filters.scope.files' },
  { value: 'all', labelKey: 'filters.scope.all' },
  { value: 'folders', labelKey: 'filters.scope.folders' },
];

const CONFIG_STORAGE_KEY = 'fs.filterConfig.v2';
const SNAPSHOT_STORAGE_KEY = 'fs.filterState.v2';

export function createDefaultAdvanced(): AdvancedFilters {
  return {
    inPath: '',
    size: 'any',
    date: 'any',
    excludeKeywords: '',
    excludeMode: 'any',
    excludeExts: '',
  };
}

export function createDefaultState(): FilterState {
  return {
    selectedExts: new Set<string>(),
    selectedCustom: new Set<string>(),
    scope: 'files',
    advanced: createDefaultAdvanced(),
    remember: false,
  };
}

export function isAdvancedEmpty(advanced: AdvancedFilters): boolean {
  return (
    !advanced.inPath.trim() &&
    advanced.size === 'any' &&
    advanced.date === 'any' &&
    !advanced.excludeKeywords.trim() &&
    !advanced.excludeExts.trim()
  );
}

export function makeCustomId(): string {
  return `my.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function sanitizeCustom(value: unknown): CustomFilter | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = typeof record.id === 'string' && record.id.startsWith('my.') ? record.id : makeCustomId();
  const name = typeof record.name === 'string' ? record.name.trim().slice(0, 24) : '';
  const exts = Array.isArray(record.exts)
    ? normalizeExts(record.exts.filter((item): item is string => typeof item === 'string'))
    : [];
  const keyword = typeof record.keyword === 'string' ? record.keyword.trim().slice(0, 60) : '';
  if (!name && exts.length === 0 && !keyword) {
    return null;
  }
  return { id, name: name || exts.map((ext) => `.${ext}`).join(' '), exts, keyword };
}

function readConfig(): FilterConfig {
  if (typeof window === 'undefined') {
    return { groupOrder: [], custom: [] };
  }
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      return { groupOrder: [], custom: [] };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const groupOrder = Array.isArray(parsed.groupOrder)
      ? parsed.groupOrder.filter((item): item is string => typeof item === 'string')
      : [];
    const custom = Array.isArray(parsed.custom)
      ? parsed.custom.map(sanitizeCustom).filter((item): item is CustomFilter => item !== null)
      : [];
    return { groupOrder, custom };
  } catch (error) {
    console.warn('读取筛选配置失败，已回退默认', error);
    return { groupOrder: [], custom: [] };
  }
}

function writeConfig(config: FilterConfig): void {
  try {
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch (error) {
    console.warn('保存筛选配置失败', error);
  }
}

type Snapshot = {
  selectedExts: string[];
  selectedCustom: string[];
  scope: Scope;
  advanced: AdvancedFilters;
  remember: boolean;
};

function readSnapshot(): { state: FilterState; restored: boolean } {
  const base = { state: createDefaultState(), restored: false };
  if (typeof window === 'undefined') {
    return base;
  }
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) {
      return base;
    }
    const parsed = JSON.parse(raw) as Partial<Snapshot>;
    if (parsed.remember !== true) {
      return base;
    }
    const allowedExts = new Set(FILE_TYPE_GROUPS.flatMap((group) => getGroupExts(group.id)));
    const selectedExts = new Set<string>(
      Array.isArray(parsed.selectedExts)
        ? parsed.selectedExts.filter(
            (ext): ext is string => typeof ext === 'string' && allowedExts.has(ext),
          )
        : [],
    );
    const selectedCustom = new Set<string>(
      Array.isArray(parsed.selectedCustom)
        ? parsed.selectedCustom.filter((id): id is string => typeof id === 'string' && id.startsWith('my.'))
        : [],
    );
    const advanced = { ...createDefaultAdvanced(), ...(parsed.advanced ?? {}) } as AdvancedFilters;
    const scope: Scope =
      parsed.scope === 'all' || parsed.scope === 'folders' || parsed.scope === 'files'
        ? parsed.scope
        : 'files';
    return {
      state: { selectedExts, selectedCustom, scope, advanced, remember: true },
      restored:
        selectedExts.size > 0 ||
        selectedCustom.size > 0 ||
        scope !== 'files' ||
        !isAdvancedEmpty(advanced),
    };
  } catch (error) {
    console.warn('读取上次筛选失败，已回退默认', error);
    return base;
  }
}

function writeSnapshot(state: FilterState): void {
  try {
    if (!state.remember) {
      window.localStorage.removeItem(SNAPSHOT_STORAGE_KEY);
      return;
    }
    const snapshot: Snapshot = {
      selectedExts: [...state.selectedExts],
      selectedCustom: [...state.selectedCustom],
      scope: state.scope,
      advanced: state.advanced,
      remember: true,
    };
    window.localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch (error) {
    console.warn('保存上次筛选失败', error);
  }
}

export type TypeFiltersApi = {
  state: FilterState;
  config: FilterConfig;
  restored: boolean;
  dismissRestored: () => void;
  toggleExt: (ext: string) => void;
  toggleSub: (subId: string) => void;
  toggleGroup: (groupId: string) => void;
  toggleCustom: (id: string) => void;
  getSubSelection: (subId: string) => SubSelection;
  getGroupState: (groupId: string) => GroupSelectionState;
  setScope: (scope: Scope) => void;
  setAdvanced: (patch: Partial<AdvancedFilters>) => void;
  setRemember: (value: boolean) => void;
  addCustom: (draft: { name: string; exts: string; keyword: string }) => void;
  updateCustom: (id: string, draft: { name: string; exts: string; keyword: string }) => void;
  removeCustom: (id: string) => void;
  moveGroup: (groupId: string, direction: -1 | 1) => void;
  moveCustom: (id: string, direction: -1 | 1) => void;
  // 拖拽排序：把 fromId 移到 toId 的位置
  reorderGroup: (fromId: string, toId: string) => void;
  reorderCustom: (fromId: string, toId: string) => void;
  /** 拖拽落点用：把某一项移动到可见列表的第 index 位（0 起） */
  moveGroupTo: (id: string, index: number) => void;
  moveCustomTo: (id: string, index: number) => void;
  clearAll: () => void;
  exts: string[];
  excludeExts: string[];
  keywords: string[];
  excludeKeywords: string[];
  activeConditions: ActiveCondition[];
};

export function useTypeFilters(): TypeFiltersApi {
  const { t, i18n } = useTranslation();
  const initialRef = useState(() => readSnapshot())[0];
  const [state, setState] = useState<FilterState>(initialRef.state);
  const [config, setConfig] = useState<FilterConfig>(readConfig);
  const [restored, setRestored] = useState<boolean>(initialRef.restored);

  useEffect(() => {
    writeConfig(config);
  }, [config]);

  useEffect(() => {
    writeSnapshot(state);
  }, [state]);

  const dismissRestored = useCallback(() => setRestored(false), []);

  const toggleExt = useCallback((ext: string) => {
    const normalized = ext.trim().toLowerCase();
    if (!normalized) {
      return;
    }
    setState((prev) => {
      const next = new Set(prev.selectedExts);
      if (next.has(normalized)) {
        next.delete(normalized);
      } else {
        next.add(normalized);
      }
      return { ...prev, selectedExts: next };
    });
  }, []);

  // 一个类型：全勾 = 取消整类；否则 = 勾满整类。别的类型不动。
  const toggleSub = useCallback((subId: string) => {
    const entry = getSubType(subId);
    if (!entry) {
      return;
    }
    const subExts = entry.sub.exts;
    setState((prev) => {
      const allOn = subExts.every((ext) => prev.selectedExts.has(ext));
      const next = new Set(prev.selectedExts);
      for (const ext of subExts) {
        if (allOn) {
          next.delete(ext);
        } else {
          next.add(ext);
        }
      }
      return { ...prev, selectedExts: next };
    });
  }, []);

  const toggleGroup = useCallback((groupId: string) => {
    const exts = getGroupExts(groupId);
    if (exts.length === 0) {
      return;
    }
    setState((prev) => {
      const allOn = exts.every((ext) => prev.selectedExts.has(ext));
      const next = new Set(prev.selectedExts);
      for (const ext of exts) {
        if (allOn) {
          next.delete(ext);
        } else {
          next.add(ext);
        }
      }
      return { ...prev, selectedExts: next };
    });
  }, []);

  const toggleCustom = useCallback((id: string) => {
    setState((prev) => {
      const next = new Set(prev.selectedCustom);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { ...prev, selectedCustom: next };
    });
  }, []);

  const setScope = useCallback((scope: Scope) => {
    setState((prev) => (prev.scope === scope ? prev : { ...prev, scope }));
  }, []);

  const setAdvanced = useCallback((patch: Partial<AdvancedFilters>) => {
    setState((prev) => ({ ...prev, advanced: { ...prev.advanced, ...patch } }));
  }, []);

  const setRemember = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, remember: value }));
  }, []);

  const addCustom = useCallback((draft: { name: string; exts: string; keyword: string }) => {
    const exts = parseExtInput(draft.exts);
    const name = draft.name.trim();
    const keyword = draft.keyword.trim();
    if (exts.length === 0 && !keyword) {
      return;
    }
    const item: CustomFilter = {
      id: makeCustomId(),
      name: name || exts.map((ext) => `.${ext}`).join(' '),
      exts,
      keyword,
    };
    setConfig((prev) => ({ ...prev, custom: [...prev.custom, item] }));
    setState((prev) => ({ ...prev, selectedCustom: new Set([...prev.selectedCustom, item.id]) }));
  }, []);

  const updateCustom = useCallback(
    (id: string, draft: { name: string; exts: string; keyword: string }) => {
      const exts = parseExtInput(draft.exts);
      setConfig((prev) => ({
        ...prev,
        custom: prev.custom.map((item) =>
          item.id === id
            ? {
                ...item,
                name: draft.name.trim() || exts.map((ext) => `.${ext}`).join(' ') || item.name,
                exts,
                keyword: draft.keyword.trim(),
              }
            : item,
        ),
      }));
    },
    [],
  );

  const removeCustom = useCallback((id: string) => {
    setConfig((prev) => ({ ...prev, custom: prev.custom.filter((item) => item.id !== id) }));
    setState((prev) => {
      if (!prev.selectedCustom.has(id)) {
        return prev;
      }
      const next = new Set(prev.selectedCustom);
      next.delete(id);
      return { ...prev, selectedCustom: next };
    });
  }, []);

  const moveGroup = useCallback((groupId: string, direction: -1 | 1) => {
    setConfig((prev) => {
      const defaults = FILE_TYPE_GROUPS.map((group) => group.id);
      const base = prev.groupOrder.length > 0 ? prev.groupOrder : defaults;
      const order = [...base, ...defaults.filter((id) => !base.includes(id))];
      const index = order.indexOf(groupId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= order.length) {
        return prev;
      }
      [order[index], order[target]] = [order[target], order[index]];
      return { ...prev, groupOrder: order };
    });
  }, []);

  const moveCustom = useCallback((id: string, direction: -1 | 1) => {
    setConfig((prev) => {
      const index = prev.custom.findIndex((item) => item.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.custom.length) {
        return prev;
      }
      const custom = [...prev.custom];
      [custom[index], custom[target]] = [custom[target], custom[index]];
      return { ...prev, custom };
    });
  }, []);

  const reorderGroup = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) {
      return;
    }
    setConfig((prev) => {
      const defaults = FILE_TYPE_GROUPS.map((group) => group.id);
      const base = prev.groupOrder.length > 0 ? prev.groupOrder : defaults;
      const order = [...base, ...defaults.filter((id) => !base.includes(id))];
      const from = order.indexOf(fromId);
      const to = order.indexOf(toId);
      if (from < 0 || to < 0) {
        return prev;
      }
      order.splice(from, 1);
      order.splice(to, 0, fromId);
      return { ...prev, groupOrder: order };
    });
  }, []);

  const reorderCustom = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) {
      return;
    }
    setConfig((prev) => {
      const from = prev.custom.findIndex((item) => item.id === fromId);
      const to = prev.custom.findIndex((item) => item.id === toId);
      if (from < 0 || to < 0) {
        return prev;
      }
      const custom = [...prev.custom];
      const [moved] = custom.splice(from, 1);
      custom.splice(to, 0, moved);
      return { ...prev, custom };
    });
  }, []);

  const moveGroupTo = useCallback((id: string, index: number) => {
    setConfig((prev) => {
      const defaults = FILE_TYPE_GROUPS.map((group) => group.id);
      const base = prev.groupOrder.length > 0 ? prev.groupOrder : defaults;
      const order = [...base, ...defaults.filter((item) => !base.includes(item))];
      const isVisible = (gid: string): boolean =>
        !FILE_TYPE_GROUPS.find((group) => group.id === gid)?.hiddenByDefault;
      const visible = order.filter(isVisible);
      if (!visible.includes(id)) {
        return prev;
      }
      const rest = visible.filter((item) => item !== id);
      const target = Math.max(0, Math.min(index, rest.length));
      const nextVisible = [...rest.slice(0, target), id, ...rest.slice(target)];
      let cursor = 0;
      const nextOrder = order.map((gid) => (isVisible(gid) ? nextVisible[cursor++] : gid));
      if (nextOrder.join('|') === order.join('|')) {
        return prev;
      }
      return { ...prev, groupOrder: nextOrder };
    });
  }, []);

  const moveCustomTo = useCallback((id: string, index: number) => {
    setConfig((prev) => {
      const from = prev.custom.findIndex((item) => item.id === id);
      if (from < 0) {
        return prev;
      }
      const custom = [...prev.custom];
      const [moved] = custom.splice(from, 1);
      const target = Math.max(0, Math.min(index, custom.length));
      custom.splice(target, 0, moved);
      return { ...prev, custom };
    });
  }, []);

  const clearAll = useCallback(() => {
    setState((prev) => {
      const empty =
        prev.selectedExts.size === 0 &&
        prev.selectedCustom.size === 0 &&
        prev.scope === 'files' &&
        isAdvancedEmpty(prev.advanced);
      if (empty) {
        return prev;
      }
      return { ...createDefaultState(), remember: prev.remember };
    });
    setRestored(false);
  }, []);

  const getSubSelection = useCallback(
    (subId: string): SubSelection => {
      const entry = getSubType(subId);
      if (!entry) {
        return { state: 'none', chosen: [] };
      }
      const chosen = entry.sub.exts.filter((ext) => state.selectedExts.has(ext));
      const selectionState: GroupSelectionState =
        chosen.length === 0 ? 'none' : chosen.length === entry.sub.exts.length ? 'all' : 'some';
      return { state: selectionState, chosen };
    },
    [state.selectedExts],
  );

  const getGroupStateOf = useCallback(
    (groupId: string): GroupSelectionState => {
      const exts = getGroupExts(groupId);
      if (exts.length === 0) {
        return 'none';
      }
      const chosen = exts.filter((ext) => state.selectedExts.has(ext));
      if (chosen.length === 0) {
        return 'none';
      }
      return chosen.length === exts.length ? 'all' : 'some';
    },
    [state.selectedExts],
  );

  const customExts = useMemo(
    () =>
      normalizeExts(
        config.custom.filter((item) => state.selectedCustom.has(item.id)).flatMap((item) => item.exts),
      ),
    [config.custom, state.selectedCustom],
  );

  const exts = useMemo(
    () => normalizeExts([...state.selectedExts, ...customExts]),
    [state.selectedExts, customExts],
  );

  const keywords = useMemo(
    () =>
      config.custom
        .filter((item) => state.selectedCustom.has(item.id) && item.keyword)
        .map((item) => item.keyword),
    [config.custom, state.selectedCustom],
  );

  const excludeExts = useMemo(
    () => parseExtInput(state.advanced.excludeExts),
    [state.advanced.excludeExts],
  );

  const excludeKeywords = useMemo(
    () =>
      state.advanced.excludeKeywords
        .split(/[,，、;；\s]+/)
        .map((word) => word.trim())
        .filter((word) => word.length > 0),
    [state.advanced.excludeKeywords],
  );

  const activeConditions = useMemo(() => {
    const conditions: ActiveCondition[] = [];

    for (const group of FILE_TYPE_GROUPS) {
      for (const sub of group.subs) {
        const chosen = sub.exts.filter((ext) => state.selectedExts.has(ext));
        if (chosen.length === 0) {
          continue;
        }
        const complete = chosen.length === sub.exts.length;
        conditions.push({
          key: `sub:${sub.id}`,
          label: complete
            ? t('filters.conditionSub', { group: t(group.labelKey), sub: t(sub.labelKey) })
            : t('filters.conditionSubChosen', {
                group: t(group.labelKey),
                sub: t(sub.labelKey),
                chosen: chosen.join(' '),
              }),
          remove: () =>
            setState((prev) => {
              const next = new Set(prev.selectedExts);
              for (const ext of chosen) {
                next.delete(ext);
              }
              return { ...prev, selectedExts: next };
            }),
        });
      }
    }

    for (const item of config.custom) {
      if (!state.selectedCustom.has(item.id)) {
        continue;
      }
      conditions.push({
        key: `custom:${item.id}`,
        label: item.name,
        remove: () =>
          setState((prev) => {
            const next = new Set(prev.selectedCustom);
            next.delete(item.id);
            return { ...prev, selectedCustom: next };
          }),
      });
    }

    if (state.scope !== 'files') {
      conditions.push({
        key: 'scope',
        label: t(state.scope === 'folders' ? 'filters.scopeFolders' : 'filters.scopeIncludeFolders'),
        remove: () => setState((prev) => ({ ...prev, scope: 'files' })),
      });
    }
    if (state.advanced.inPath.trim()) {
      conditions.push({
        key: 'in',
        label: t('filters.location', { path: state.advanced.inPath.trim() }),
        remove: () => setState((prev) => ({ ...prev, advanced: { ...prev.advanced, inPath: '' } })),
      });
    }
    if (state.advanced.size !== 'any') {
      const option = SIZE_OPTIONS.find((item) => item.value === state.advanced.size);
      conditions.push({
        key: 'size',
        label: option ? t(option.labelKey) : t('filters.sizeFallback'),
        remove: () => setState((prev) => ({ ...prev, advanced: { ...prev.advanced, size: 'any' } })),
      });
    }
    if (state.advanced.date !== 'any') {
      const option = DATE_OPTIONS.find((item) => item.value === state.advanced.date);
      conditions.push({
        key: 'date',
        label: option ? t(option.labelKey) : t('filters.dateFallback'),
        remove: () => setState((prev) => ({ ...prev, advanced: { ...prev.advanced, date: 'any' } })),
      });
    }
    if (state.advanced.excludeMode === 'all' && excludeKeywords.length > 1) {
      conditions.push({
        key: '!kw-all',
        label: t('filters.excludeAll', { terms: excludeKeywords.join(t('filters.excludeAnd')) }),
        remove: () =>
          setState((prev) => ({ ...prev, advanced: { ...prev.advanced, excludeKeywords: '' } })),
      });
    } else {
      for (const word of excludeKeywords) {
      conditions.push({
        key: `!kw:${word}`,
        label: t('filters.excludeWord', { word }),
        remove: () =>
          setState((prev) => ({
            ...prev,
            advanced: {
              ...prev.advanced,
              excludeKeywords: prev.advanced.excludeKeywords
                .split(/[,，、;；\s]+/)
                .filter((item) => item && item !== word)
                .join(' '),
            },
          })),
      });
      }
    }
    if (excludeExts.length > 0) {
      conditions.push({
        key: '!ext',
        label: t('filters.excludeSuffixes', { exts: excludeExts.map((ext) => `.${ext}`).join(' ') }),
        remove: () =>
          setState((prev) => ({ ...prev, advanced: { ...prev.advanced, excludeExts: '' } })),
      });
    }
    return conditions;
  }, [state, config.custom, excludeExts, excludeKeywords, t, i18n.language]);

  return {
    state,
    config,
    restored,
    dismissRestored,
    toggleExt,
    toggleSub,
    toggleGroup,
    toggleCustom,
    getSubSelection,
    getGroupState: getGroupStateOf,
    setScope,
    setAdvanced,
    setRemember,
    addCustom,
    updateCustom,
    removeCustom,
    moveGroup,
    moveCustom,
    reorderGroup,
    reorderCustom,
    moveGroupTo,
    moveCustomTo,
    clearAll,
    exts,
    excludeExts,
    keywords,
    excludeKeywords,
    activeConditions,
  };
}
