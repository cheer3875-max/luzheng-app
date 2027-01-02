# DESIGN.md — 路政工作台视觉规范（方案 H：原厂清透液态玻璃）

## 1. 核心定位与分层铁律
- **设计范式**：对标 iOS 原生效率工具的 **Liquid Glass（液态玻璃）** 克制分层体系；100% 纯本地 CSS 实现，严禁外链 CDN、Google Fonts、Tailwind 或 WebGL 滤镜。
- **玻璃只归控制层，内容永远实底（严禁玻璃叠玻璃）**：
  - **液态玻璃层（Floating Chrome）**：顶部吸顶操作胶囊、二级分段滑块、底部离底悬浮 5-Tab 胶囊岛、右下角悬浮 `+` 按钮、挂载于 `document.body` 的 `更多 ▾` 顶层下拉浮层与底部操作栏。
  - **实底内容层（Content Surface）**：班次状态卡、站点时间轴卡、当前打卡卡、施工/事件/设置列表卡，统一使用高不透明纯白（浅色）或哑光炭灰（深色）+ 同心圆角与清晰 `1px` 边框，保障户外强光与夜班瞬间可读。
- **去 AI 味硬禁令**：严禁顶部蓝色渐变横幅、严禁 Tailwind 默认色（`#2563EB` / `#38BDF8` / `#0F172A` / `#1E293B` / `#6366F1`）、严禁卡片套卡片双层厚阴影、严禁彩色方块底块图标。
- **Safari 性能与无障碍降级**：
  - 同屏可见实时 `backdrop-filter` 元素严格控制在 `≤ 4` 个，必须同时声明 `-webkit-backdrop-filter` 与 `backdrop-filter`；
  - 必须内置 `@media (prefers-reduced-transparency: reduce)`，开启「降低透明度」时所有玻璃层自动回退为高对比不透明实底。

## 2. 色彩变量（全部通过 WCAG AA ≥ 4.5:1）

### 2.1 基础表面、玻璃材质与主色
| Token | 浅色模式（日间清透） | 深色模式（夜班烟熏） | 用途与对比度说明 |
| :--- | :--- | :--- | :--- |
| `--lz-bg` | `#F2F4F7` | `#0B0C0E` | 页面画布底色 |
| `--lz-surface` | `#FFFFFF` | `#16181D` | 主内容卡片实底 |
| `--lz-surface-subtle` | `#F7F8FA` | `#1E2128` | 次级分组/输入框/时间槽底色 |
| `--lz-glass-bg` | `rgba(255, 255, 255, 0.72)` | `rgba(28, 30, 36, 0.74)` | 控制层液态玻璃底色 |
| `--lz-glass-bg-solid` | `#FFFFFF` | `#1C1E24` | `prefers-reduced-transparency` 回退实底 |
| `--lz-glass-border` | `rgba(17, 20, 24, 0.08)` | `rgba(255, 255, 255, 0.14)` | 玻璃外轮廓描边 |
| `--lz-glass-highlight` | `rgba(255, 255, 255, 0.85)` | `rgba(255, 255, 255, 0.22)` | 玻璃顶部 `1px` 镜面内高光（`inset 0 1px 0`） |
| `--lz-border` | `#DCE1E8` | `#2A2E37` | 内容卡片 `1px` 实线边框 |
| `--lz-border-strong` | `#C2CBD6` | `#3B414E` | 聚焦态/输入框清晰边框 |
| `--lz-text` | `#111418` | `#F3F5F8` | 主文本（≥ 16:1） |
| `--lz-text-secondary` | `#4E5663` | `#B4BCC8` | 次级说明文本（≥ 7:1） |
| `--lz-text-muted` | `#5E6773` | `#8E97A6` | 弱辅助文字与占位符（≥ 5.2:1） |
| `--lz-primary` | `#0055D4` | `#5CA8FF` | 实心主按钮、当前激活项强调色 |
| `--lz-on-primary` | `#FFFFFF` | `#08111F` | 主按钮文字（浅色 6.4:1 / 深色 **7.7:1**，深色严禁白字） |
| `--lz-primary-soft` | `rgba(0, 85, 212, 0.10)` | `rgba(92, 168, 255, 0.16)` | 激活胶囊/分段滑块浅底 |

### 2.2 语义色、风险等级（P1–P4）与状态胶囊
所有状态胶囊统一使用「浅语义底 + `1px` 语义描边 + 高对比文字」（必要时配 `6px` 实心圆点），严禁无边马卡龙色块：
- **Danger / P1（高危/驳回/告警）**：浅色文 `#B91C1C` / 底 `#FEF2F2` / 边 `#FECACA`；深色文 `#FCA5A5` / 底 `rgba(239, 68, 68, 0.16)` / 边 `rgba(248, 113, 113, 0.38)`
- **Warning / P2（待整改/提醒/施工中）**：浅色文 `#B45309` / 底 `#FFFBEB` / 边 `#FDE68A`；深色文 `#FCD34D` / 底 `rgba(245, 158, 11, 0.16)` / 边 `rgba(251, 191, 36, 0.38)`
- **Info / P3（待查/待进场/常规中）**：浅色文 `#0055D4` / 底 `#EFF6FF` / 边 `#BFDBFE`；深色文 `#93C5FD` / 底 `rgba(92, 168, 255, 0.16)` / 边 `rgba(147, 197, 253, 0.36)`
- **Success / Call（已查/已完成/拨号）**：浅色文 `#15803D` / 底 `#F0FDF4` / 边 `#BBF7D0`；深色文 `#86EFAC` / 底 `rgba(34, 197, 94, 0.16)` / 边 `rgba(74, 222, 128, 0.36)`
- **Neutral / P4（已撤场/未进场/禁用态）**：浅色文 `#5E6773` / 底 `#F2F4F7` / 边 `#DCE1E8`；深色文 `#9BA4B2` / 底 `#1E2128` / 边 `#2A2E37`

## 3. 液态玻璃材质、同心圆角与阴影规范
- **标准玻璃混入规则**：
  - `-webkit-backdrop-filter: blur(20px) saturate(180%);`
  - `backdrop-filter: blur(20px) saturate(180%);`
  - `background: var(--lz-glass-bg);`
  - `border: 1px solid var(--lz-glass-border);`
  - `box-shadow: inset 0 1px 0 var(--lz-glass-highlight), var(--lz-shadow-glass);`
- **同心圆角阶梯（Concentric Radii）**：
  - `--lz-radius-card: 20px`（外层内容卡片）
  - `--lz-radius-inner: 12px`（卡内时间块、输入框、子块，`20px - 8px` 同心嵌套）
  - `--lz-radius-btn: 12px`（主按钮与常规操作按钮）
  - `--lz-radius-pill: 999px`（悬浮底栏胶囊岛、分段滑块、状态胶囊、悬浮 `+`）
- **投影**：内容卡片仅用极轻边界影（`0 1px 2px rgba(17, 20, 24, 0.04)`），浮岛与弹窗玻璃用柔和环境影（浅色 `0 8px 24px rgba(17, 20, 24, 0.08)` / 深色 `0 10px 28px rgba(0, 0, 0, 0.45)`）。

## 4. 字体、缩放、安全区与层级栈
- **纯本地系统字体**：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`；所有时间、桩号、里程、赔补偿小数与计数强制 `font-variant-numeric: tabular-nums`。
- **移动端窄屏与缩放（`390×844` + `luzheng_ui_scale_v1`）**：
  - 所有关键按钮与列表项使用 `min-height: 44px`（严禁写死固定 `height` 导致放大裁切）；
  - 底部悬浮 5-Tab 胶囊岛距底 `max(10px, env(safe-area-inset-bottom))`，页面底部预留充足 `padding-bottom` 避免遮挡末张卡片与右下角 `+`；非全屏弹窗 `.modal-footer` 统一 `padding-bottom: max(16px, env(safe-area-inset-bottom))`。
- **全站统一 `z-index` 栈**：
  - `--lz-z-base: 1` / `--lz-z-sticky: 20` / `--lz-z-fab: 40` / `--lz-z-modal: 1000` / `--lz-z-portal: 1200`（`document.body` 顶层下拉浮层如 `更多 ▾`） / `--lz-z-toast: 1400`。