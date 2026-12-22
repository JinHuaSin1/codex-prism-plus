# Prism 界面包发布指南

## 适用范围

仅当本版界面能在已发行的 Prism 守护进程和原配置格式上独立运行时才提供界面包。签名附件只允许包含 `src/runtime/bundle-compiler.mjs` 中 `UI_PARTS` 列出的文件。先对比上一版完整安装包，检查文件清单、守护进程、依赖、桌面入口、图片视频资源和签名公钥。如果新版依赖这些部件的变化或必须改写旧版配置结构，请发布完整版本并省略界面附件。

**Plus v0.4.0 只发布完整安装包。** 本版合入上游 `v0.4.0`–`v0.4.2` 的 Linux 启动器、`linux-codex.mjs` `/proc` 端口校验、守护进程跨平台改造，并同步将 CSS 缩放定位适配至 Plus 专属 `token-stats.js` 与 `home-heatmap.js`，故继续省略 `codex-prism-ui.json`。Windows 用户请直接运行完整安装包（`npm.cmd run build:exe` 产出两个安装包与 `SHA256SUMS.txt`），Linux 用户请从源码目录执行 `node bin/codex-prism.mjs install`。

**Plus v0.3.1 只发布完整安装包。** 本版修复新会话 Token 统计识别及 `display: contents` 底栏测宽问题，仍延续 `v0.3.0` 升级后的后台服务、原生采集与配置格式，故省略 `codex-prism-ui.json`，避免 `v0.2.4` 及更早版本在缺少新版后台支持时触发纯界面热更新。请运行 `npm.cmd run build:exe`，发布两个版本化的 Windows 安装包与 `SHA256SUMS.txt`。

**Plus v0.3.0 只发布完整安装包。** 本版合入 Wallpaper Engine 后台服务与原生采集、Windows 更新后自动恢复、跨盘商店版联接点校验、`hideNativeRing` 新配置项及大量守护进程/平台层改动，无法通过旧版后台热更新独立运行。运行 `npm.cmd run build:exe`，发布两个版本化的 Windows 安装包与 `SHA256SUMS.txt`，省略 `codex-prism-ui.json`。

**Plus v0.2.4 只发布完整安装包。** 自动检查依赖新版守护进程和 `autoCheckUpdates` 配置。运行 `npm.cmd run build:exe`，发布两个版本化的 Windows 安装包与 `SHA256SUMS.txt`，省略 `codex-prism-ui.json`。这样旧版用户手动检查时会看到完整安装提示。下文的签名流程适用于支持界面热更新的版本。

v0.2.1 的完整包增加了可选配置字段。签名界面在 v0.2.0 上通过 `runtime-entry.js` 的 `viewPreferences` 补齐默认值，只把旧版支持的设置发给后台。新增选项与拆分后的冬装和落雪开关通过 `codex-prism:view-v1` 在本机同源窗口同步。此键仅允许布尔值、标题栏样式和预设伙伴列表。完整包首次保存设置时迁移，重置界面时清除。回退到旧版时保持原冬装开关。

发布前下载支持热更新的旧版 Windows 完整包，逐一校验 SHA-256 并解压。把 `PRISM_PREVIOUS_DIR` 设为旧版中包含 `package.json` 的目录，再运行 `npm.cmd run test:renderer`。这会使用原版编译器和配置模块验证启动、跨窗口同步、回退及完整包迁移。最后用原版更新器验签实际附件，检查重启后的缓存和离线回退。v0.2.2 需验证从 v0.2.0、v0.2.1 直接升级，以及 v0.2.0 已热更新到 v0.2.1 后继续升级。新增的 `probe` 检查仅随完整包提供。

## 签名及验证

1. 在专用 Windows 发布账号下检查 `npm run update:key` 的公钥指纹。该命令读取当前用户的 CNG 密钥。首次初始化在没有现有公钥的维护者工作区进行，创建不可导出的 P-256 密钥，只将公钥写到 `src/updates/publisher.pub`。其他用户无需执行。更换密钥需重新分发完整安装包并公布新指纹。
2. 确认 `package.json` 使用本次正式版本号，例如 `0.2.2`。运行 `npm test`、`npm run test:gates` 和 `npm run test:renderer`，核对签名范围、GPL 声明和两种语言的说明。
3. 运行 `npm run update:pack`。工具会读取清单中的源文件、检查隐私门禁、通过本机密钥签名并再次验签和解析，在 `dist/v0.2.2/codex-prism-ui.json` 输出本地附件。默认拒绝覆盖同名文件。工具不会上传、推送或创建 Release。
4. 经维护者批准后，在 [GitHub Releases](https://github.com/JinHuaSin1/codex-prism-plus/releases) 创建版本标签匹配的正式版本，例如 `v0.2.3`，将该文件原名附加到同一版本并提供对应源码。禁止用相同版本号替换已发出的包。仅推送分支不会触发用户更新。

## 验收与恢复

在旧版测试环境中手动检查、取消、确认、重启 Prism 和离线回退。验证主窗口、独立对话窗口、中文输入、壁纸和面板。旧安装仅接受严格递增的正式版本号、相同协议、完全匹配的文件清单和有效发布签名。传输限制为 3 MiB。缓存原子写入，保留上一代。若已发布版本出现问题，请暂停分发有问题的附件并发布更高版本的修复包，提醒用户使用面板回退或 `npm run update:reset`。

检查使用 [GitHub 最新正式版接口](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)，确认后通过 [GitHub 发布附件接口](https://docs.github.com/en/rest/releases/assets#get-a-release-asset) 获取签名文件。签名覆盖 UTF-8 编码的原始 payload 字符串，使用 SHA-256 与 ECDSA P-256，编码为 IEEE P1363。

自动检查由完整安装包内的后台执行。首次连接启用 Prism 的窗口后，所有窗口共用一次查询，之后每 6 小时检查一次，普通网络错误 30 分钟后重试。API 限流时，后台只读取仓库 `releases/latest` 的 HEAD 响应，只接受指向本仓库正式版标签的重定向，不跟随链接。这个结果只用于提醒，不能用于下载。发布前请同时验证仅含完整安装包和含签名界面附件的版本，确认旧后台仍可手动检查。
