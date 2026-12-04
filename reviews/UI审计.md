# UI 审计（读码时点未固定：审计期间源码多次变动，行号仅作辅助；基线以 `reviews/BASELINE.sha256` 为准）

骨架仍达标：48（10+28+10）/34/28/28/24。上轮 15 条已修 10 条（`.filename-text`/`.scroll-area` 改 token、面板 `left:20px`+token、tab 阴影清零、8px 圆角外泄、`.tf-pill--files` 占位、行 `line-height:28`、badge 11px、hint 12px、空态 CTA 接通）。下表第 1 条为已修复留档（供回归），其余为仍存在项。

## 一、问题清单（排序按视觉面积与频次，阻断级另标 P0/P1）

已关闭、不入表（留档避免复报）：事件页自锁（禁用已收窄作用域）、整组被覆盖（`toggleSub` 已支持同组收窄/跨组并集）、侧栏半选缺失（`is-partial` 已实现）、二次点击不取消（`Sidebar:66` 本就有 active 三元，属误报）。

| # | 问题 | 选择器:位置 | 现在值 | 改成 |
|---|---|---|---|---|
| 1 | ~~P0~~ **已修复**（qa 复核 + 我复看一致）：禁用已收窄到子元素，ViewTabs 是兄弟节点不受影响 | `.filter-bar--disabled .type-filter-bar` App:2434 | `opacity:.45;pointer-events:none` 仅作用于 `.type-filter-bar` | 无需改；留守卫断言：App.css 禁止出现容器级 `.filter-bar--disabled{…pointer-events:none}` |
| 2 | 深色元信息灰脱管（不随主题） | `.path-text` App:789、`.mtime/.ctime/.size-text` App:833 | `#8b95a7` | `var(--color-muted)` |
| 3 | 深色 chip 无底无边界（块面消失） | `.mini-chip` App:2321、`.tfp-chip` tf:178 | `rgba(0,0,0,.07)` / `.06` | 深色覆盖为 `rgba(255,255,255,.08)` |
| 4 | 按钮按下闪浅灰，深色下与字撞 | `button:active` App:305 | `background:#e9ecef` | `var(--search-toggle-hover-bg)` |
| 5 | 选中态绕过 token，失焦变灰失效 | `.row-selected` App:2360 | `rgba(accent,.12)` 硬写 | `var(--row-selected-bg)`，token 改 12% 派生 |
| 6 | 触发器两套高度，实际 28px 挤 34px 条 | `.tf-pill` tf:16=28 vs App:2155=24 | 生效 `28px` | `24px`、`padding:0 8px` |
| 7 | 徽标圆角 8，比胶囊（6）更圆 | `.tf-badge` tf:61、App:2310 | `border-radius:8px` | `6px` |
| 8 | 浮层圆角越界 | `.custom-input` tf:254、`.custom-add` tf:271、`.preferences-card` App:1576、`.permission-card` App:1511 | `9/9/16/18px` | `10px` |
| 9 | 面板 chip hover 亮底，深色下突兀 | `.tfp-chip:hover` tf:192 | `#f7f9ff` | `rgba(var(--color-accent-rgb),.06)` |
| 10 | P2 面板顶边压表头 20px（已对齐：**不改定位**，靠「单选即关」消解） | `.type-filter-panel` tf:99 | `top:calc(100%+8px)` | 保持 +8px；+36px 会把遮挡等量转移到列表首行，收窄 `contains` 会在拖滚动条时误关，均否决 |
| 11 | 侧栏两个「图片」同名同款 | Sidebar.tsx:14 `image.raster` 与分组「图片」 | 30px 行、13px、同缩进 | 常用项加「仅位图」副标或删除 |
| 12 | 空态按钮尺寸（已与交互侧达成一致，不再改） | `.state-action` App:2416 | `28px/6px/12px` | 保留，与 28px 行同档，圆角已是 6 |
| 13 | 斑马纹常量相等，`row-odd` 无效果 | `--row-even/--row-odd` App:22–23 | 均 `#ffffff` | 删 `row-odd` 或改 `#fbfcfe` |
| 14 | 死代码 | `.toolbar-actions` App:1951–2015、`.filter-bar__chips` App:2094、`.empty-state` App:666、`.row` radius 8 App:1944、`.status-tab[data-tone]` App:1228 | 4 套无 DOM 样式 | 删除 |
| 15 | 侧栏/筛选面板文案未走 i18n，15 套语言下仍显示中文 | Sidebar.tsx:37/40/21、TypeFilterBar.tsx:118、TypeFilterPanel.tsx:72、constants/fileTypes.ts（55 个 label） | 硬编码「全部文件 / 常用 / 只看文件 / 筛选文件类型」+ 分组与子类名 | 分组数据换 `labelKey`，补 `sidebar.*`、`typeFilter.*`、`fileTypes.*` 键；若不修，发布说明须明示「仅中文完整」，不可沉默 |
| 16 | 常用「图片」与「全部类型·图片」双亮（已修待验） | `Sidebar:43` 与 `:79` 同取 `activeGroupId`；样式 App.css:2408 | 已加 `is-quick`：`:not(:hover)` 时无底、只留 accent 文字 | 源码已按此落地（:2408），剩运行时验证：未悬停=无底，悬停时回到底色（回的是 `is-active` 的 12%，非 hover 的 `#eef2fb`） |
| 17 | **P1 主体已修**（`src/focus.css` 覆盖 70+ 控件）；残留 **P2** 两处 | focus.css:5-32；App.css:2402 与 :149-154 | ① `.tf-pill` 环仍 1.78:1：focus.css (0,2,0) 被 App.css:2402 (0,3,0) 的 45% 压住（只删 2402 会被 :2397 清成 none）② `#search-input` 无自身环，仅 `.search-bar:focus-within` 42% 边框 ≈**1.74:1**、10% 光晕更低 | ① 把 :2402 的 `rgba(...,.45)` 改为 `var(--color-accent)`（保留 shorthand，2397 继续管鼠标态）；或在 focus.css 追加同特异性 `outline-color` ② 把 focus-within 边框提到实色 accent（4.28），或给 input 补 `:focus-visible` 环。判据区分「无环＝失败」与「有环不达 3:1＝P2 记数值」 |

## 二、状态覆盖

| 组件 | 已有 | 缺失 |
|---|---|---|
| TypeFilterBar | 无选中、有选中、hover、面板开；`focus-visible` 仅 `.tf-pill` 有（App:2402-2405），且 45% 透明、对比 ≈1.8:1 未达 3:1 | `disabled` 由父级 opacity 实现并误伤键盘（见禁用态行）；`is-open` 与 `is-active` 仅差 caret 旋转与徽标 |
| chips | 删除 ×、溢出 +N、整组清除 | 无焦点环（App:282 全局 `outline:none` 清掉 UA 环），见第 17 条；整组 chip 与单值 chip 同款 `.mini-chip`；面板内「整组态」与「逐项勾满」像素完全相同（Panel:85 `groupFilter===group.id \|\| selected.has`），但再点子类一个收窄、一个取消，视觉无法预警 |
| Sidebar | 分组选中、子类选中（`activeSubId`）、半选（`is-partial` 竖条，App.css:2486-2500）、hover | 收起态（220→0 硬切）、focus |
| 空状态 | loading/error/empty/筛选致空 + `state-action` | 按钮尺寸不统一；无「加载中」骨架 |
| 禁用态 | 工具栏、状态栏、排序 | 透明度三套：`.4 / .5 / .45`，建议统一 `.5`；事件页筛选仅靠 `pointer-events:none` 变暗，键盘 Tab+Enter 仍可改筛选，应加 `inert` 或按钮级 `disabled` |

## 三、最影响"高级感"的三处

1. 筛选条 34px 内混排 28px 胶囊、24px 分段、16px 徽标；两枚胶囊 `min-width` 72/76 不等，徽标圆角 8 又比胶囊 6 更圆——一条 34px 里出现 3 种高度、3 种圆角。
2. 表格三档字号：13px 文件名 / 0.93em×13.5=12.55px 路径与时间 / 12px 表头；半像素字号在 28px 行里视觉偏上，且时间列已用 tabular-nums，路径未对齐基线。
3. 深色下仍有"缺失块"：`#8b95a7` 元信息在 `#212529` 上只有 4.6:1，`rgba(0,0,0,.07)` chip 几乎无形；按下按钮闪 `#e9ecef`。

## 四、侧栏常用项：混合映射（唯一口径，与交互侧一致）

两组同 padding/字号/缩进（30px 行、13px/400），仅靠 12px 标题区分；且名实不符：常用「图片」只筛 `image.raster`（位图，不含 svg/psd/ai），「视频」只筛 `video.common`（不含专业素材/流媒体/字幕）。

- **混合映射已落地**（读码确认）：`Sidebar:13-20` 用 `group?: true` 标记图片/视频，`:49-59` 分流到 `onSelect(group.id)` 与 `onToggleSub`，`active` 也按 kind 分开取（`:43`）；`selectSubOnly` 已删、prop 已改名 `onToggleSub`、App:468-474 把 `null` 接到 `clearAll`（连带清自定义后缀）。**唯一遗留**：点常用「图片」后，常用项与「全部类型·图片」同时 `is-active`（`activeGroupId` 两处都命中）。
- 语义定则（建议作为验收依据，六支）：侧栏大类=替换（null→`clearAll`，再点=清空）；侧栏常用·子类（PDF/Word/Excel/PPT）=`toggleSub`，与面板同语义；侧栏常用·整组（图片/视频 `group:true`）=替换整组，**与子类项不同**，不能合并描述；面板子类=整组态同组收窄/跨组并集、非整组态加减；面板全选=只增删本组；chips ×=删一项。**风险**：已选中的组被再点取消时走 `clearAll`，会连自定义后缀一起清（且已持久化，属静默丢失）；取消组宜改调 `selectGroupOnly(null)`。
- 半选态**已实现且已改为竖条**（App.css:2486-2500，勿再改）：`position:relative` + `::before{left:0;top:5px;bottom:5px;width:2px;border-radius:0;background:accent}`，文字 accent（建议保留：深色下竖条是唯一线索）。**不要补 `background:transparent`**：它与 `.sidebar__item:hover` 同为 (0,2,0)，写在后面会永久压掉 hover。
- 已否决：砍项（伤高频）、行话（用户不认）、副标（比主文案长）。
- **通则**：凡用 `background` 表达「弱化/无底」的态（`is-partial`、`is-quick`、`is-muted`…），都必须写成 `:not(:hover)`；否则与 `.sidebar__item:hover` 同为 (0,2,0)，排在后面就会永久吃掉 hover（本文件已两犯）。
- 标题仍 12px，`margin:12px 8px 4px → 20px 8px 6px` + `letter-spacing:.4px`，用留白而非字号分组。




