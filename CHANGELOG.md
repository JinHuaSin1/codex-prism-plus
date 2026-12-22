# 更新日志 · Changelog

## Codex Prism Plus v0.4.0 · Linux 桌面支持 · 顶部菜单配色修复 · CSS 缩放光标与统计对齐

### 中文说明

本版完整合入上游 [`XiGuaOhh/codex-prism`](https://github.com/XiGuaOhh/codex-prism) `v0.4.0` 至 `v0.4.2`（`98d1c95`）全部更新，并将 `v0.4.1` 的 CSS 缩放对齐修复适配到 Plus 分支专属的底栏 Token 统计与首页用量热力图弹窗。**因包含后台与跨平台启动器升级，本版继续仅发布 Windows 完整安装包，不附带 `codex-prism-ui.json`。**

#### 更新内容

- **Linux 桌面端支持（PR #16 by [@Coooood147](https://github.com/Coooood147)）**：
  - 新增 `src/platform/linux-codex.mjs`、`src/platform/linux-launcher.mjs` 与隔离测试 `test/linux.test.mjs`，支持原生 Linux 桌面客户端（自动识别 `/usr/lib/chatgpt`、`/usr/lib/codex` 或环境变量 `PRISM_CODEX_DIR`）、XDG 应用菜单入口与登录自启动（重装保留已关闭自启动的设置），并通过 `/proc` 校验会话锁、可执行文件与监听套接字归属。
  - 若客户端已在裸启状态运行，Prism 保留当前会话并在通知失败后依次回退 Zenity、KDialog、xmessage 与终端提示重开（不再盲目卡死）；在非 Windows 环境自动隐藏仅限 Windows 的「开始菜单图标修复」卡片；新增 Linux 菜单栏、侧栏与对话上下边缘壁纸羽化（`conversation.js` `syncThreadFade` + `theme-styles.css`）。（Wallpaper Engine 集成仍仅支持 Windows。）
- **顶部菜单明暗对比度修复（来自上游 `v0.4.2`）**：
  - 在 `src/runtime/theme-styles.css` 补充 `--app-color-background-application-menu` 与 `--color-codex-application-menu`，解决 Prism 与客户端使用不同深浅主题时顶部菜单文字与背景接近、看起来像空白的问题。
- **CSS 缩放与字号调整下的光标及统计对齐（上游 `v0.4.1`–`v0.4.2` + Plus 专属适配）**：
  - 合入 `src/runtime/optics/caret.js` 的 `currentCSSZoom` 几何修正，在调整界面缩放、字号、中文输入法组词及多行滚动时平滑光标仍精准对齐插入点。
  - 保留 Plus 自有底栏 Token 条、3D 实体试管弹窗与首页用量热力图，并将同等的 `currentCSSZoom` 坐标/视口换算同步应用到 `src/runtime/token-stats.js`（`updateCompactClass()` 与 `positionPopover()`）及 `src/runtime/home-heatmap.js`（`showTip()`），避免页面缩放后紧凑折叠阈值误判或弹窗偏移、溢出视口。
- **回归测试与源码发布**：
  - 在 `test/codex-prism.test.mjs` 新增测试，覆盖 `v0.4.0` 运行时融合标记与 `currentCSSZoom = 1.25` 下底栏测宽、3D 试管弹窗定位。

#### 下载与安装

- **Windows（推荐直接运行完整安装包）**：
  - `CodexPrism-v0.4.0-Setup-Standalone.exe`（内置 Node.js，推荐）
  - `CodexPrism-v0.4.0-Setup-Lite.exe`（依赖系统 Node.js 22+）
  - `SHA256SUMS.txt`
- **Linux（源码运行，Node.js >= 22，无需 sudo）**：
  - 解压源码到固定目录并在含 `package.json` 的目录依次执行 `node bin/codex-prism.mjs install`、`node bin/codex-prism.mjs launch`、`node bin/codex-prism.mjs status`。

---

### English

Codex Prism Plus v0.4.0 merges upstream [`XiGuaOhh/codex-prism`](https://github.com/XiGuaOhh/codex-prism) `v0.4.0` through `v0.4.2` (`98d1c95`) and ports the CSS zoom alignment fixes to Plus's custom token telemetry and heatmap popups. Because this release updates the daemon and cross-platform launchers, it ships as full installers only (no `codex-prism-ui.json`).

#### What's New

- **Linux Desktop Support (PR #16 by @Coooood147)**:
  - Adds native Linux packaging & `/proc` port ownership checks (`src/platform/linux-codex.mjs`), XDG launcher/autostart management preserving disabled preferences on reinstall, and notification fallback dialogs (`notify-send → zenity → kdialog → xmessage → stderr`) in `src/platform/linux-launcher.mjs`.
  - Adds Linux sidebar/menu/transcript wallpaper feathering (`syncThreadFade` in `conversation.js` and `theme-styles.css`) and hides Windows-only shortcut icon repair in `dock-views.js`. Wallpaper Engine integration remains Windows-only.
- **Application Menu Color Pairing (from upstream `v0.4.2`)**:
  - Sets `--app-color-background-application-menu` and `--color-codex-application-menu` in `src/runtime/theme-styles.css` so application menu text stays legible when Prism and the host app use contrasting light/dark themes.
- **CSS Zoom Alignment for Caret, Token Pill & Popovers (upstream `v0.4.1`–`v0.4.2` + Plus adaptation)**:
  - Integrates `src/runtime/optics/caret.js` zoom-aware metrics across editor scaling, IME composition, and multiline scrolling.
  - Adapts `src/runtime/token-stats.js` (`updateCompactClass()`, `positionPopover()`) and `src/runtime/home-heatmap.js` (`showTip()`) using `currentCSSZoom` so compact thresholds, 3D test-tube popovers, and heatmap tooltips align cleanly at any CSS zoom level.
- **Tests**: Added regression test in `test/codex-prism.test.mjs` verifying merged runtime symbols and `currentCSSZoom = 1.25` geometry calculations.

#### Assets & Install

- **Windows Full Installers**: `CodexPrism-v0.4.0-Setup-Standalone.exe`, `CodexPrism-v0.4.0-Setup-Lite.exe`, `SHA256SUMS.txt`.
- **Linux Source Setup (Node.js 22+)**: Extract source to a permanent folder and run `node bin/codex-prism.mjs install`, `node bin/codex-prism.mjs launch`, and `node bin/codex-prism.mjs status`.

#### 完整对比与许可证 / Diff & Attribution

- 版本对比 / Compare: [v0.3.1...v0.4.0](https://github.com/JinHuaSin1/codex-prism-plus/compare/v0.3.1...v0.4.0)
- 许可证 / License: [GPL-3.0](./LICENSE) · 感谢上游 [@XiGuaOhh](https://github.com/XiGuaOhh/codex-prism)、[@Coooood147](https://github.com/Coooood147) 与原作者 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism)，维护分支 [JinHuaSin1/codex-prism-plus](https://github.com/JinHuaSin1/codex-prism-plus)。

## Codex Prism Plus v0.3.1 · 修复新会话 Token 统计识别与底栏宽度自适应

### 中文说明

本版聚焦修复新版 Codex Desktop 新建会话中的上下文统计失准问题（延续 `v0.3.0` 的完整安装包发布策略，暂不附带 `codex-prism-ui.json`，从 `v0.2.4` 及更早版本升级请直接安装完整安装包）。

#### 修复与改进

- **修复新会话 Token 统计误判 `0% / 未检测到活跃会话`**：当新建对话切换到真实 thread UUID、但侧栏选中项仍暂时保留 `local:client-new-thread:<uuid>` 占位 ID 时，旧逻辑会优先读取侧栏占位 ID 并截取出无效 UUID，导致后台 rollout telemetry 查询不到对应记录。`src/runtime/token-stats.js` 与 `src/runtime/conversation.js` 现改为：
  - 优先读取主页面权威会话属性（`[data-above-composer-conversation-id]`、`[data-response-update-thread]`、`[data-response-annotation-conversation]`），再回退到侧栏或消息体线索。
  - 新增占位符过滤逻辑，显式忽略 `client-new-thread:` 临时会话 ID；同时将 `[data-above-composer-conversation-id]` 纳入 MutationObserver 属性监听与快速通知链路。
- **兼容底栏 `display: contents` 测宽**：当 `[data-composer-trailing-controls]` 使用 `display: contents`（自身 `getBoundingClientRect()` 返回 `0×0`）时，改为测量内部可见子控件包围盒，修复底栏可用宽度与紧凑折叠阈值误判。
- **补充 VM 回归测试**：在 `test/codex-prism.test.mjs` 新增测试，覆盖 `client-new-thread:` 占位符过滤、活跃页会话标记优先级与 `display: contents` 控件测宽逻辑。

#### 发布产物（仅完整安装包）

- `CodexPrism-v0.3.1-Setup-Standalone.exe`（独立版，内置 Node.js，推荐）
- `CodexPrism-v0.3.1-Setup-Lite.exe`（轻量版，依赖系统 Node.js 22+）
- `SHA256SUMS.txt`

---

### English

This release fixes a live context-telemetry detection bug in new Codex Desktop conversations and retains the full-installer-only policy from `v0.3.0` (omitting `codex-prism-ui.json` so `v0.2.4` and earlier users cleanly update the background daemon and schema).

#### Bug Fixes

- **Fixed New-Conversation `0%` Token Telemetry Bug**: When a newly created conversation resolved to a real thread UUID while its sidebar selection row still held a `local:client-new-thread:<uuid>` placeholder, `readActiveContext()` previously parsed the sidebar row first and sliced the placeholder UUID. `src/runtime/token-stats.js` and `src/runtime/conversation.js` now:
  - Prioritize authoritative active-page attributes (`[data-above-composer-conversation-id]`, `[data-response-update-thread]`, `[data-response-annotation-conversation]`) ahead of sidebar rows.
  - Reject `client-new-thread:` placeholder IDs across DOM lookups, observers, and message fast-paths, and observe `[data-above-composer-conversation-id]` attribute changes.
- **Fixed `display: contents` Composer Width Measurement**: When `[data-composer-trailing-controls]` uses `display: contents` (`0x0` bounding rect), `updateCompactClass()` and `syncLayoutObservers()` now measure visible child control bounds so compact-pill thresholds stay accurate.
- **Regression Coverage**: Added a VM test in `test/codex-prism.test.mjs` covering placeholder filtering, active-page priority, and `display: contents` width measurement.

#### Release Assets (Full Installers Only)

- `CodexPrism-v0.3.1-Setup-Standalone.exe` (recommended, bundled Node.js)
- `CodexPrism-v0.3.1-Setup-Lite.exe` (uses system Node.js 22+)
- `SHA256SUMS.txt`

#### 完整对比与许可证 / Diff & Attribution

- 版本对比 / Compare: [v0.3.0...v0.3.1](https://github.com/JinHuaSin1/codex-prism-plus/compare/v0.3.0...v0.3.1)
- 许可证 / License: [GPL-3.0](./LICENSE) · 基于上游 [XiGuaOhh/codex-prism](https://github.com/XiGuaOhh/codex-prism) 维护分支 [JinHuaSin1/codex-prism-plus](https://github.com/JinHuaSin1/codex-prism-plus)

## Codex Prism Plus v0.3.0 · Wallpaper Engine 壁纸 · 更新恢复 · 跨盘修复 · 渲染与任务追踪升级

**本版基于上游 [`XiGuaOhh/codex-prism`](https://github.com/XiGuaOhh/codex-prism) `v0.3.4` 至 `v0.3.11` 全量能力融合升级，保留 Plus 分支全部特有功能，并需通过 Windows 安装包完整升级。** 因涉及 Wallpaper Engine 后台服务、更新恢复守护与跨盘原生校验，本版不提供 `codex-prism-ui.json` 热更新包。

### 下载与升级

| 文件 | 适用场景 |
| --- | --- |
| `CodexPrism-v0.3.0-Setup-Standalone.exe` | **推荐**。内置 Node.js，无需单独安装运行环境。 |
| `CodexPrism-v0.3.0-Setup-Lite.exe` | 已安装 Node.js 22 或更高版本。功能与独立版相同。 |
| `SHA256SUMS.txt` | 两个安装包的 SHA-256 校验值。 |

运行安装包，选择原安装目录，点击 **一键安装 / 更新 Prism**。如果 Codex 正在运行，保存当前工作后从托盘退出，再用 **Codex (Prism)** 打开。已有设置、壁纸图库与热力图缓存全部保留。

### 本次更新

- **Wallpaper Engine 壁纸支持（Windows）**　按 **Alt + Shift + P → 壁纸**，先开启图库壁纸，即可在新增的 Wallpaper Engine 区域选择兼容的场景、视频或本地项目，支持省电循环（24 秒内存采集循环）、实时播放、竖屏视频自适应与独立音频开关，重启自动恢复。大视频按需读取，兼容高码率 WebM 使用小段循环缓冲；网页项目仅读取兼容预设视频或预览图，不执行网页脚本；开启自适应帧率且关闭打字/滚动暂停时，场景采集在输入或滚动期间自动降至最高 16 fps，并跳过损坏帧、缓和突然增亮。未安装时自动隐藏，无需 Python 或 FFmpeg。
- **Windows 更新恢复与跨盘商店版修复**　支持识别安装在其他磁盘的 Windows 商店版 Codex 联接点（感谢 [@kanalia7355 PR #9](https://github.com/XiGuaOhh/codex-prism/pull/9)）；从 **Codex (Prism)** 启动若检测到无端口实例，提供置顶「重试 / 取消」弹窗（感谢 [@walker95478 PR #6](https://github.com/XiGuaOhh/codex-prism/pull/6)）；商店更新重启 Codex 后若连续两次无法连接，弹出可选一次性恢复询问（默认「否」，90 秒超时跳过，不强制杀进程；感谢 [@Ghost1827 PR #14](https://github.com/XiGuaOhh/codex-prism/pull/14)）。
- **隐藏原生上下文圆环与底栏长模型名适配**　在 **Alt + Shift + P → 动效 → 任务反馈** 新增「隐藏原生上下文圆环」开关（默认关闭，感谢 [@LHN-xiao-hai-tun PR #10](https://github.com/XiGuaOhh/codex-prism/pull/10) 思路），开启后仅展示 Plus 底栏 Token 条与 3D 实体试管；底栏 Token 条新增对模型按钮宽度与剩余空间的实时感知，模型名变长时自动紧凑排版，不遮挡或挤压模型按钮点击区域。
- **灵动岛跨窗口计时与草稿追踪**　使用本机 `BroadcastChannel` 在主窗口与独立对话窗口间安全同步任务开始时间（不修改 Plus 轮次/步数展示与本地日志计时校准）；输入草稿时「停止」按钮变为「引导 / 排队（Steer / Queue）」仍继续跟踪运行中的任务（感谢 [@wmy5555 PR #4](https://github.com/XiGuaOhh/codex-prism/pull/4)）；修复滚动与失焦时状态丢失或残留问题。
- **单行平滑光标、桌宠休眠与渲染降耗**　修复首页与会话底部单行输入框平滑光标偏长、偏下问题（Issue #5）；切换虚拟桌面或休眠恢复后保留桌宠堆叠和摆件，无需重新聚焦即可补画（感谢 [@jjj-n PR #2](https://github.com/XiGuaOhh/codex-prism/pull/2)）；壁纸模糊为 `0` 时跳过 `blur` 滤镜、按需跳过冗余任务扫描与重复边缘几何测量（感谢 [@wmy5555 PR #13](https://github.com/XiGuaOhh/codex-prism/pull/13)）；自适应帧率下输入及中文组词期间推迟装饰计算，关闭打字暂停后动态壁纸保持播放。
- **保留 Plus 全套增强特性**　继续完整保留基于本机 JSONL 日志与 SQLite 的首页用量热力图（支持项目/模型/时间范围筛选）、底栏 Token 统计与 3D 玻璃实体试管（双源遥测）、侧栏与输入框可自定义流光边框与运行光环、GitHub 自动检查更新与标题栏新版本提醒，以及单文件 Windows 安装器/管理器。

### English

**Codex Prism Plus v0.3.0 merges upstream [`XiGuaOhh/codex-prism`](https://github.com/XiGuaOhh/codex-prism) `v0.3.4` through `v0.3.11` while retaining all Plus additions.** Because this release updates the background service, native Windows helpers, and config schema, it ships with full Windows x64 installers only (no `codex-prism-ui.json`).

- **Wallpaper Engine support (Windows)**: Under **Alt + Shift + P → Wallpaper**, enable the gallery to pick compatible scenes, videos, or local projects with Eco loop (24s memory loop) or Live mode, independent audio control, adaptive 16 fps cap while typing/scrolling, corrupt-frame skipping, and zero Python/FFmpeg dependencies. Scenes require 64-bit Steam Wallpaper Engine. Web projects only use supported local presets/previews without running web scripts.
- **Windows cross-drive & update recovery**: Resolves WindowsApps directory junctions for cross-drive Store installations (PR #9), adds a topmost Retry/Cancel prompt on bare launches (PR #6), and offers opt-in one-time tray-exit recovery after Codex Store updates (PR #14, default No, never force-kills Codex).
- **Hide native context ring & adaptive composer pill**: Adds **Alt + Shift + P → Motion → Task feedback → Hide native context ring** while preserving the Plus composer token bar and 3D test-tube popover; the pill dynamically adapts its compact layout when long model names narrow the footer.
- **Cross-window task clock & draft tracking**: Synchronizes task start timestamps across main and detached windows via `BroadcastChannel`, tracks turns while drafting with Steer/Queue controls (PR #4), and keeps Plus turn/step counters and rollout clock calibration intact.
- **Caret, mascot & rendering optimizations**: Aligns single-line empty composer carets (Issue #5), retains mascot stacks and ornaments across virtual-desktop switches (PR #2), skips zero-blur wallpaper filters and redundant rim/task scans (PR #13), and defers decorative work during typing/IME composition while keeping wallpapers playing when typing pause is off.
- **Plus features preserved**: Local JSONL + SQLite Home usage heatmap, dual-source 3D test-tube telemetry, customizable luminous sidebar/composer glow borders, automatic GitHub release checks, and standalone/lite Windows desktop installers.

[查看自 v0.2.4 以来的代码变化](https://github.com/JinHuaSin1/codex-prism-plus/compare/v0.2.4...v0.3.0) · [中文说明](https://github.com/JinHuaSin1/codex-prism-plus/blob/v0.3.0/README.zh-CN.md) · [English guide](https://github.com/JinHuaSin1/codex-prism-plus/blob/v0.3.0/README.md)

本项目基于 [XiGuaOhh/codex-prism](https://github.com/XiGuaOhh/codex-prism) 和 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 独立修改，遵循 GPL-3.0-only 协议，非官方版本。

## Codex Prism Plus v0.2.4 · 自动检查更新与新版本提醒

**从 v0.2.3 或更早版本升级，请下载下方任一 Windows x64 安装包。** 自动检查由新版 Prism 后台执行，本次需要手动升级一次。安装后，面板收起时也能看到后续新版本的提醒。

### 下载与升级

| 文件 | 适用场景 |
| --- | --- |
| `CodexPrism-v0.2.4-Setup-Standalone.exe` | **推荐**。内置 Node.js，无需单独安装运行环境。 |
| `CodexPrism-v0.2.4-Setup-Lite.exe` | 已安装 Node.js 22 或更高版本。功能与独立版相同。 |
| `SHA256SUMS.txt` | 两个安装包的 SHA-256 校验值。 |

运行安装包，选择原安装目录，点击 **一键安装 / 更新 Prism**。如果 Codex 正在运行，保存当前工作后从托盘退出，再用 **Codex (Prism)** 打开。按 **Alt + Shift + P → 系统 → 界面热更新**，可查看版本号和「自动检查更新」开关。

### 本次更新

- **自动检查**　默认开启。后台首次连接启用了 Prism 的窗口时查询 GitHub 最新正式版，之后每 6 小时检查一次。主窗口和独立对话窗口共用一次查询。
- **新版本提醒**　标题栏棱镜和「系统」页签显示红点。前台窗口会短暂显示提示，点击即可打开更新卡片。提示可以关闭，不抢输入焦点。同一版本只提醒一次，关闭提示后仍能看到红点。
- **检查状态和开关**　当前已是最新版时，卡片会显示上次检查时间。关闭自动检查后仍可手动检查，重置外观设置会保留这个选择。
- **网络异常处理**　普通网络错误会在 30 分钟后自动重试，保留已发现的新版信息。GitHub API 限流时，后台会尝试从本仓库发布页读取版本号，并提供「查看发布页」入口。
- **下载前确认**　自动检查只读取公开发布信息。兼容的界面包仍需确认后才下载、验签。若自动发现的更新信息已过期，确认时会重新核对，版本或附件发生变化时需再次确认。需要完整安装包的版本会显示发布页入口。

本版不提供 `codex-prism-ui.json`。后续兼容的界面更新仍支持热更新。检查请求不包含对话、壁纸、个人配置或账户凭据。Prism 在本机记录上次提醒的版本号，用于避免重复提示。

### English

**Run one Windows x64 installer to upgrade from v0.2.3 or earlier.** Choose Standalone for a bundled runtime or Lite if Node.js 22 or newer is already installed. Automatic checks require the updated service, so this release ships without a UI-only package.

Prism checks stable releases on the first connection and every six hours while active. All windows share a single check. A red dot and a dismissible reminder lead to the update card without interrupting typing. Under **Alt + Shift + P → System → Live UI updates**, you can disable automatic checks or check manually. A failed check retries in the background. If GitHub limits API requests, Prism can still read the release tag from the project page. Downloads require confirmation, and compatible UI packages are verified before use.

[查看自 v0.2.3 以来的代码变化](https://github.com/JinHuaSin1/codex-prism-plus/compare/v0.2.3...v0.2.4) · [中文说明](https://github.com/JinHuaSin1/codex-prism-plus/blob/v0.2.4/README.zh-CN.md) · [English guide](https://github.com/JinHuaSin1/codex-prism-plus/blob/v0.2.4/README.md)

本项目基于 [XiGuaOhh/codex-prism](https://github.com/XiGuaOhh/codex-prism) 和 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 独立修改，遵循 GPL-3.0-only 协议，非官方版本。

## Codex Prism Plus v0.2.3（流光边框 · 灵动岛轮次统计 · 实时用量修复）

**推荐使用 Windows 安装包升级。** 界面热更新只更新界面，后台统计、快捷方式和卸载修复随安装包提供。

### 本次更新

- **外观**　侧栏选中会话和输入框新增流光边框，可自定义双色、转速和粗细。任务运行时可显示光环。
- **灵动岛与 3D 试管**　分别显示实际对话轮次和工具执行步数，方便区分一次提问和多次工具调用。
- **实时用量**　结合两种数据源更新 Token 统计。修复续写时未切换日志导致的统计滞后、灵动岛计时不同步和跨轮次数据回跳。
- **性能与兼容性**　移植上游 v0.2.3 至 v0.3.3 的部分改进，优化侧栏、桌宠和界面调度，修复 Windows 快捷方式图标并增强兼容性检测。
- **热更新**　改善更新检查与下载。遇到部分临时网关错误时，在原超时范围内自动重试一次。
- **卸载**　修复卸载后后台进程、计划任务和安装目录残留的问题。

### 下载与升级

- 大多数 Windows 用户请选择 `CodexPrism-v0.2.3-Setup-Standalone.exe`，已包含 Node.js。
- 已安装 Node.js 22 或更高版本可选 `CodexPrism-v0.2.3-Setup-Lite.exe`。两种安装包任选其一。
- Plus v0.2.2 用户如只需更新界面，可按 **Alt + Shift + P → 系统 → 界面热更新 → 检查更新**。`codex-prism-ui.json` 由更新器自动下载并验签。
- `SHA256SUMS.txt` 包含两个安装包和界面包的 SHA-256 校验值。

[查看自 v0.2.2 以来的代码变化](https://github.com/JinHuaSin1/codex-prism-plus/compare/v0.2.2...v0.2.3)

本项目基于 [XiGuaOhh/codex-prism](https://github.com/XiGuaOhh/codex-prism) 和 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 独立修改，遵循 GPL-3.0-only 协议，非官方版本。

## [v0.2.2](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.2.2) · 2026-12-15

**v0.2.0 和 v0.2.1 均可直接热更新。** 按 **Alt + Shift + P → 系统 → 界面热更新 → 检查更新**，选择 **更新到 v0.2.2** 并确认。已经从 v0.2.0 热更新到 v0.2.1 的用户也可继续升级，无需重装或手动下载 JSON。

### 这次更新了什么

- **左侧栏**　适配 Codex Desktop 26.1212 的新布局。启用壁纸时，侧栏恢复设定的面板透明度和磨砂效果。轻量模式仍会关闭模糊，旧版布局不会重复叠加背景。
- **对话高亮**　鼠标移入左栏的普通对话时整行微亮。选中对话在两种标记下都保留渐变和左侧光条，悬停时不重复叠色。
- **固定面板**　切换对话时跟随可见标题栏，避免右侧按钮被 Prism 面板遮挡。窄窗口仍使用浮层。
- **兼容性检查（完整包）**　`npm run probe` 现在会报告展开的侧栏缺少磨砂、侧栏结构无法识别或固定面板与标题栏重叠。

### 热更新与回退

先完成正在进行的壁纸导入。确认更新后，Prism 会下载 `codex-prism-ui.json`，验证维护者签名、版本和文件清单，再切换主窗口与独立对话窗口。看到界面版本 **v0.2.2** 即完成。原有设置、壁纸和后台版本保持不变。

同一面板支持一次离线回退，可恢复到更新前的界面。若面板无法打开，在原安装目录运行 `npm.cmd run update:reset` 可备份更新缓存并恢复该安装包自带的界面。

### 首次安装、v0.1.x 及更早版本

下载 [Windows 完整包](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.2/Codex-Prism-v0.2.2-Windows.zip)（[SHA-256 校验值](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.2/SHA256SUMS.txt)），解压到长期保留的新目录。适用于 Windows 版 Codex Desktop（MSIX），需要 Node.js 22 或更高版本。在包含 `package.json` 的目录打开 PowerShell，依次运行以下命令，无需先卸载。

```powershell
npm.cmd run install:codex
npm.cmd run status
```

**使用 Git 升级**　仅在原仓库的 `main` 分支且 `git status --short` 没有输出时执行以下命令。若有本地改动，请保留原目录并使用完整包。若某一步失败，请停止后续步骤。

```powershell
git fetch origin tag v0.2.2
npm.cmd run stop
git merge --ff-only v0.2.2
npm.cmd run install:codex
npm.cmd run status
```

从开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P → 系统** 确认版本。请保留新安装目录，不要从旧目录再次卸载。

### English

Restores the sidebar tint and blur on Codex Desktop 26.1212. Hovering a chat highlights the row. Selected chats keep their gradient and accent stripe with either selection marker. Pinned panels now leave room for the visible header when switching chats.

On v0.2.0 or v0.2.1, press **Alt + Shift + P → System → Live UI updates → Check for updates**, choose **Install v0.2.2** and confirm. You can restore the previous UI once offline. New installations, earlier versions and the updated read-only compatibility probe require the full Windows ZIP.

[中文使用说明](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.2/README.zh-CN.md) · [English guide](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.2/README.md) · [对比 v0.2.1](https://github.com/XiGuaOhh/codex-prism/compare/v0.2.1...v0.2.2)

## [v0.2.1](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.2.1) · 2026-12-14

**正在用 v0.2.0？** 按 **Alt + Shift + P → 系统 → 界面热更新 → 检查更新**，选择 **更新到 v0.2.1** 并确认。看到界面版本 **v0.2.1** 就完成了。无需重装、退出 Codex 或手动下载 JSON。

首次安装、v0.1.x 及更早版本，或面板没有「界面热更新」时，请下载 [Windows 完整包](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/Codex-Prism-v0.2.1-Windows.zip)。适用于 Windows 版 Codex Desktop（MSIX），完整安装需要 Node.js 22 或更高版本。

### 这次更新了什么

- **Dot 背景适配**　修复深浅色主题下聊天区盖住壁纸、头像下方出现黑色渐变、输入框底部出现实色横条的问题。保留底部 16 像素间距，头像名牌改用半透明主题色。Dot 与主聊天区共用壁纸，不会多开一路视频。
- **沉浸式标题栏**　在「外观」中选择通透、磨砂或沉浸。沉浸模式下菜单常驻，鼠标移入或键盘聚焦时提亮。磨砂只处理菜单区域，开启轻量模式时停用这层模糊。开启「失焦自动节能」后，切到其他窗口时也会暂停模糊。
- **桌宠自由编队**　在「伙伴」里点头像任选 1～4 只。拖动名字或用左右方向键调整出场顺序，点名字设为领队。领队负责任务动作，互动图鉴显示它的经验。可以只选紫猫和小龙，也可以让蓝鲸单独出场。关闭后恢复原来的单只、双宠或全员预设。
- **全员冬装**　紫猫有粉色耳罩，小龙有金色风镜和绿色围巾，蓝鲸有针织帽，Clawd 保留红色套装。可逐只选择冬装。「打字落雪」独立开关，关掉落雪也能穿冬装。

「外观」里的 Dot 背景适配和沉浸式标题栏默认开启，均可单独关闭。不会自动打开壁纸或更换原有阵容。自由编队默认关闭。旧版已开启「冬装与打字落雪」的用户会保留两项效果。

### v0.2.0 如何热更新与回退

1. 先完成正在进行的壁纸导入。只有手动点击「检查更新」才会访问 GitHub。确认后，Prism 会下载签名界面包，核对版本、文件清单和维护者签名，再切换已连接的主窗口和独立对话窗口。壁纸可能短暂重新加载。
2. 在「系统 → 界面热更新」查看 **v0.2.1**。热更新只替换界面，安装目录和后台仍显示 **v0.2.0** 属于正常现象。原有主题、壁纸和常规设置保留。新增外观、编队和冬装选项由 Prism 在本机窗口存储中保存，回退后不影响旧版的冬装开关。以后改用 v0.2.1 完整包，在面板首次保存设置时会一并迁入本机配置。
3. 想恢复旧界面，可在同一位置点 **回退到 v0.2.0** 并确认，支持一次离线回退。面板无法打开时，在原安装目录运行 `npm.cmd run update:reset`，将更新缓存移到备份，恢复该安装包自带的界面。完整安装 v0.2.1 后，这条命令恢复的是 v0.2.1。
4. 如果 GitHub 暂时限流或下载失败，稍后再检查，或使用下方完整包。校验失败时请保留原版，勿手动替换缓存。

### 新装或从更早版本升级

**使用 ZIP**　将完整包解压到一个新的、长期保留的目录。在解压后的 `codex-prism` 文件夹中确认能看到 `package.json`，打开 PowerShell，依次运行以下命令。无需先卸载，也无需运行 `npm install`。

```powershell
npm.cmd run install:codex
npm.cmd run status
```

**使用 Git**　仅在原仓库的 `main` 分支且 `git status --short` 没有输出时使用以下方式。如有本地改动，保留原目录并使用 ZIP。若某一步失败，请停止后续步骤。

```powershell
git fetch origin tag v0.2.1
npm.cmd run stop
git merge --ff-only v0.2.1
npm.cmd run install:codex
npm.cmd run status
```

从开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P → 系统** 确认版本。若仍看不到面板，先保存工作，从系统托盘完全退出 Codex，再用此入口启动。仍有问题可在新安装目录运行 `npm.cmd run doctor`。

请保留新安装目录。升级前可备份 `%USERPROFILE%\.codex-prism\config.json` 和同目录下的 `wallpapers`。不要运行 `--purge` 或从旧目录再次卸载，以免清除数据或移除新的启动入口。

### 附件怎么选

| 文件 | 用途 |
| --- | --- |
| [Codex-Prism-v0.2.1-Windows.zip](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/Codex-Prism-v0.2.1-Windows.zip) | 完整安装，包含界面、后台和内置资源 |
| `codex-prism-ui.json` | 供面板自动下载并验签，普通用户无需手动打开或导入 |
| [SHA256SUMS.txt](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.1/SHA256SUMS.txt) | 完整包和签名界面包的 SHA-256 校验值 |

[中文使用说明](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.1/README.zh-CN.md) · [English guide](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.1/README.md) · [对比 v0.2.0](https://github.com/XiGuaOhh/codex-prism/compare/v0.2.0...v0.2.1)

### English

**On v0.2.0**, open **Alt + Shift + P → System → Live UI updates → Check for updates**. Choose **Install v0.2.1** and confirm. The UI version changes to v0.2.1 while the installed service stays at v0.2.0. Use **Restore v0.2.0** for one offline rollback. If the Dock fails to open, run `npm.cmd run update:reset` in your installation folder to restore the bundled UI.

This release fixes wallpaper coverage at the top and bottom of Dot, adds three title bar styles, lets you choose and reorder one to four pets, and adds individual winter outfits and a separate typing snow switch. Dot background and Immersive title bar start enabled. Your current lineup and winter preference are preserved. The v0.2.0 service keeps its existing configuration. New UI preferences stay in local window storage until your first settings save after a full v0.2.1 installation.

**New installations and v0.1.x or earlier** need the Windows ZIP and Node.js 22+. Extract it into a permanent folder, open PowerShell next to `package.json`, and run `npm.cmd run install:codex` followed by `npm.cmd run status`. Launch **Codex (Prism)** from Start. Keep the new folder. No uninstall or purge is needed.

## [v0.2.0](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.2.0) · 2026-12-14

**从 v0.1.x 或更早的源码版升级，请先完整安装一次。** 旧版没有新版更新器，无法从面板直接升级。已用 Git 安装的用户可以更新原目录。两种方式都保留原有配置和壁纸图库。

[下载 Windows 完整包](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip) · [中文说明](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.0/README.zh-CN.md) · [English guide](https://github.com/XiGuaOhh/codex-prism/blob/v0.2.0/README.md)

适用于 Windows 版 Codex Desktop（MSIX），需要 Node.js 22 或更高版本。安装无需额外执行 `npm install`。

### 本版更新

- **手动热更新与离线回退**。在「系统」里检查 GitHub 正式版，确认后下载。Prism 会核对发布签名、版本和文件清单，待各窗口通过检查后再保存。启动和空闲时不自动检查。
- **减少菜单开合时的停顿**。修复模型、完全访问和额度等菜单展开时，输入框、玻璃光效和桌宠可能被误判为已移除并反复重建的问题。鼠标移入菜单时，暂停背后的跟随绘制。
- **五项智能节能开关**。「动效 → 智能节能」新增按需渲染、智能视频降帧、滚动冻结壁纸、失焦自动节能和输入优先。默认开启，可分别关闭。内置「极光流光」静读时可切到 30 帧，交互后恢复 60 帧，播放速度不变。
- **原生主题导出**。在「外观 → 原生主题导出」复制配色。只想用配色也可以直接打开完整包中的 `native-themes.html`，离线选择主题，无需安装 Prism。
- **安装和恢复更稳妥**。改进中文路径兼容性，停止守护进程超时时中止操作，避免误关其他程序。加强本机连接校验，并跳过宠物和扩展子窗口。

### 旧用户怎么升级

先完成正在进行的壁纸导入。无需卸载旧版，也不用清空配置。建议先备份 `%USERPROFILE%\.codex-prism\config.json` 和同目录下的 `wallpapers` 文件夹。**请勿使用 `--purge`，它会清除本地数据。**

#### 方式一 · 之前下载了 ZIP，或不确定自己怎么安装的

1. 下载 [Codex-Prism-v0.2.0-Windows.zip](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip)，完整解压到一个新的长期保留目录。首次安装也使用这套步骤。
2. 打开解压后的 `codex-prism` 文件夹，确认能看到 `package.json`，在这里打开 PowerShell。
3. 运行下方两条命令。第一条会停止旧版 Prism 后台并把启动入口指向新目录，第二条查看状态。

```powershell
npm.cmd run install:codex
npm.cmd run status
```

**请保留新目录。** 确认新版正常后再整理旧目录。此时无需从旧目录运行卸载命令，以免移除新版使用的启动入口。

#### 方式二 · 之前通过 Git 克隆了仓库

在原仓库打开 PowerShell，先确认 `git branch --show-current` 输出 `main`，且 `git status --short` 没有输出。若有本地改动、分支不同或下面的命令报错，请停止后续步骤，改用方式一并保留原目录。

```powershell
git fetch origin tag v0.2.0
git merge --ff-only v0.2.0
npm.cmd run install:codex
npm.cmd run status
```

### 怎么确认升级成功

- 从开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P → 系统**。看到「界面热更新」和 **v0.2.0** 即表示新版已加载。
- 如果状态是 `waiting-for-codex`，请从上述入口启动。如果状态是 `bare-codex-running` 或面板没有出现，请先保存工作，从系统托盘彻底退出 Codex，再从 **Codex (Prism)** 重开。仍有问题可在新目录运行 `npm.cmd run doctor`。

### 以后如何更新和回退

后续兼容的界面版本可在 **系统 → 界面热更新 → 检查更新** 中手动确认安装。首次成功热更新后才会出现回退按钮，可离线恢复上一版。涉及后台程序、配置格式或资源变更的版本仍需完整安装。

若后续热更新导致面板打不开，在安装目录运行 `npm.cmd run update:reset` 可恢复当前安装包自带的界面，并保留设置与壁纸。此命令不会将 v0.2.0 降级到 v0.1.x。

Codex Prism 是非官方扩展，完整版使用本机调试接口。手动检查和下载会访问 GitHub，更新请求不包含聊天内容、个人配置、壁纸文件或账户凭证。

<details>
<summary>English · What changed and how to upgrade</summary>

#### One full installation is required

This release introduces the updater. Existing installations need the complete v0.2.0 package once. It supports Codex Desktop for Windows (MSIX) and Node.js 22 or newer.

Download the [Windows ZIP](https://github.com/XiGuaOhh/codex-prism/releases/download/v0.2.0/Codex-Prism-v0.2.0-Windows.zip), extract it into a new permanent folder, and open PowerShell in the `codex-prism` folder containing `package.json`. Run the following commands.

```powershell
npm.cmd run install:codex
npm.cmd run status
```

If you installed with Git, start in a clean `main` checkout. Run `git fetch origin tag v0.2.0` and `git merge --ff-only v0.2.0` before the two commands above. If your checkout has local changes or cannot fast-forward, keep it intact and use the ZIP in a separate folder.

Keep the new folder in place. The installer reuses your settings and wallpapers. Back up `config.json` and `wallpapers` under `%USERPROFILE%\.codex-prism` first. Skip the old uninstaller and avoid `--purge`.

Launch **Codex (Prism)** from Start and check **Alt + Shift + P → System → Live UI updates** for **v0.2.0**. If the dock is missing, save your work, quit Codex from the system tray and reopen it from that shortcut.

#### Highlights

- Manual GitHub checks, publisher signatures, multi-window health checks and one offline rollback after a successful live update.
- Fewer redraws when opening and closing model, permission and usage menus.
- Five independent power controls and a 30 fps reading mode for Prism Spectrum.
- Native theme export and an offline palette picker in `native-themes.html`.
- Safer service shutdown, stricter local endpoint checks and improved support for Chinese installation paths.

Future compatible UI releases can be installed from the dock. Changes to the daemon, assets or configuration format still require a full installation. If a live update breaks the dock, run `npm.cmd run update:reset` from the installation folder to restore its bundled interface. This does not downgrade the installation.

</details>
