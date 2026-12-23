# Smart Open (`agy-powertools-mods-smart-open`)

Antigravity 2.0 独立伴生扩展（与 `agy-powertools` 平级共存，不修改 `app.asar` 或 Powertools 文件）：

- **文档、纯文本、图片、音视频与本地文件夹**：左键单击直接调用操作系统默认应用打开；Markdown（`.md`、`.markdown`）默认保持在 Antigravity 内置页面打开，可在侧栏面板按需勾选外跳。
- **可执行、脚本、快捷方式与安装包**（`.exe`、`.bat`、`.cmd`、`.msi`、`.ps1`、`.vbs`、`.lnk`、`.jar`、`.dmg`、`.pkg` 等）：左键单击改为**打开所在文件夹并定位该文件**，绝不直接运行。
- **未列出后缀首次点击弹窗选择（默认）**：首次单击未在规则列表中的后缀（如 `.fy` 等）时，页面内弹出选择窗口，可一键选择「仅添加该后缀为默认应用打开」、「仅将该后缀设为打开所在文件夹」、「全部文件改为默认应用打开（高危可执行/脚本/安装包仍仅定位文件夹）」、「始终在内置页面打开」或直接展开「到设置自定义」。
- **临时内置打开**：按住 `Alt` / `Ctrl` / `Shift` 任意修饰键单击即可跳过拦截，走原生内置页面，同时完全兼容 Powertools 右键菜单、Office 预览及快捷键。
- **可视化设置面板**：在 Antigravity 左侧导航栏或右侧辅助栏打开 `Smart Open` 面板，即可通过实时规则模拟测试器、可视化后缀标签池、分类开关和最近操作日志进行配置（热生效免重启）。

## 安全与运行时范围披露

- **零外网请求**：仅连接本机 `127.0.0.1` 的 Antigravity 本地调试端口（通过 `DevToolsActivePort`）及本地 Sidecar Web UI 端口（`127.0.0.1` + `x-sidecar-token` 头鉴权）。
- **零侵入与平级隔离**：绝不修改 `app.asar` 或 `agy-powertools/`，数据仅存放在 `~/.gemini/antigravity/plugin_data/agy-powertools-mods-smart-open/`。
- **上下文隔离与防绕过**：通过独立命名隔离世界绑定点击处理，自动跳过 SSH 远程窗口、网络驱动器/UNC/WSL 路径、NTFS ADS、符号链接伪装与 macOS 应用包目录，危险后缀在服务端强制锁定为定位所在文件夹。
- **安全边界说明**：本扩展保证自身不直接执行危险可执行文件；Office 宏、外部阅读器或用户自行修改的操作系统文件关联后续行为由操作系统和目标应用控制。

## 安装与卸载

- 安装：`node scripts/install.mjs`（或在 Windows 上运行 `.\install.ps1`），安装到 `~/.gemini/config/plugins/agy-powertools-mods-smart-open/`，随后在 Antigravity 插件管理中启用即可。
- 卸载：`node scripts/uninstall.mjs`（如需同时删除配置文件加 `--purge-data`，或在 Windows 上运行 `.\uninstall.ps1 -PurgeData`）。
