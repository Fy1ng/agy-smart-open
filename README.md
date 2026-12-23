# Smart Open (`agy-powertools-mods-smart-open`)

[中文](#中文) | [English](#english)

Antigravity 2.0 独立插件（同时兼容 Agy Powertools 伴生插件规范）：让文档、图片、音视频与本地文件夹支持**单击直开电脑默认应用**，可执行文件与安装包**安全定位到所在文件夹**，并提供**首次点击未列出后缀弹窗**与**交互式可视化设置面板**。

A standalone plugin for Antigravity 2.0 (also following the Agy Powertools Companion Mod convention): single-click documents, images, audio/video, and local folders to open in OS default apps; safely reveal executables and installers in their containing folder without running them; plus a first-click prompt for unlisted extensions and an interactive visual settings workbench.

---

## 中文

### 核心特性

- **常用文件与文件夹单击直开默认应用**：办公/便携文档（`.pdf`、`.docx`、`.xlsx`、`.pptx` 等）、纯文本（`.txt`）、图片、音视频（已排除 `.ts` / `.mts` 代码文件）以及对话中的本地文件夹，左键单击直接调用系统默认应用打开。
- **Markdown 默认内置打开**：`.md` 与 `.markdown` 默认保持在 Antigravity 内置页面渲染（保留标题与行号锚点跳转），可在可视化面板的「Markdown 文档」开关按需改为系统默认应用打开。
- **可执行、脚本与安装包安全定位**：`.exe`、`.bat`、`.cmd`、`.msi`、`.msixbundle`、`.ps1`、`.vbs`、`.lnk`、`.jar`、`.dmg`、`.pkg`、`.mpkg`、`.app` 等文件单击改为**打开所在文件夹并选中该文件**，绝不直接执行。
- **未列出后缀首次点击弹窗（默认开启）**：首次单击未归类后缀（如 `.fy`、`.sketch`、`.zip` 等）时，页面内弹出快捷选择框，支持：
  1. **仅添加 `.xxx` 为默认应用打开**（自动记住并立即打开）
  2. **仅将 `.xxx` 设为打开所在文件夹**（自动记住并立即定位目录）
  3. **全部文件改为默认应用打开**（未列出普通格式均外跳，高危可执行/脚本仍强制定位文件夹）
  4. **始终在内置页面打开 `.xxx`**（加入最高优先级内置保留名单）
  5. **到设置自定义…**（弹窗内直接展开快捷配置区）
- **交互式可视化设置面板**：同时接入 Antigravity **左侧主导航栏（全页工作台）**与**右侧辅助栏（紧凑分栏）**，支持深浅主题自适应、**实时规则模拟与快捷改派**、四态策略卡片、三列可视化后缀标签池、可搜索内置分类开关、最近操作日志流及二次确认恢复默认，修改热生效免重启。
- **临时内置打开与无冲突共存**：按住 `Alt` / `Ctrl` / `Shift` 任意修饰键单击即可临时跳过拦截走原生内置页；零外部运行时依赖，不依赖 Powertools 即可独立运行，同时完全兼容 Powertools 右键菜单、Office 预览与快捷键。

### 安全与运行时范围披露

- **零外网请求**：仅连接本机 `127.0.0.1` 的 Antigravity 本地调试端口（通过 `DevToolsActivePort`）及仅绑定 `127.0.0.1` 的本地 Sidecar 面板服务（数据与写接口强制校验 `x-sidecar-token` 请求头与 JSON 格式）。
- **零侵入与数据隔离**：绝不修改 `app.asar` 或 `agy-powertools/`，不读取任何账户凭据或密钥；配置仅保存在 `~/.gemini/antigravity/plugin_data/agy-powertools-mods-smart-open/`。
- **上下文隔离与路径防护**：使用独立命名隔离世界处理点击，服务端逐级无跟随检查路径，自动跳过 SSH 远程窗口、网络驱动器、POSIX 网络挂载、UNC/WSL 路径、NTFS ADS、符号链接伪装与 macOS 应用包目录；高危可执行/脚本后缀在服务端锁定为仅定位文件夹。
- **安全边界说明**：本插件保证自身不直接执行高危可执行文件；Office 宏、外部阅读器或用户自行修改的系统文件关联后续行为由操作系统和目标应用控制。

### 安装与卸载

> **运行前提**：需 Node.js `>= 22.13`，且 Antigravity 开启本地调试端口（与 Powertools 共用同一条件）。

1. **获取代码**：
   - 从 [GitHub Releases](https://github.com/Fy1ng/agy-smart-open/releases) 下载压缩包并解压，或克隆仓库：
     ```bash
     git clone https://github.com/Fy1ng/agy-smart-open.git
     cd agy-smart-open
     ```
2. **安装到本机 Antigravity 插件目录**：
   - Windows（PowerShell）：
     ```powershell
     .\install.ps1
     ```
   - 跨平台（Node.js）：
     ```bash
     node scripts/install.mjs
     ```
   插件将安装至 `~/.gemini/config/plugins/agy-powertools-mods-smart-open/`，随后在 Antigravity 插件管理中启用 **Smart Open**（首次安装或更新后建议开关一次插件或重启 Antigravity）。
3. **卸载**：
   - 保留配置文件：`node scripts/uninstall.mjs`（Windows：`.\uninstall.ps1`）
   - 同时清除配置文件：`node scripts/uninstall.mjs --purge-data`（Windows：`.\uninstall.ps1 -PurgeData`）

### 测试

```bash
npm test
```

---

## English

### Highlights

- **Single-Click OS Default App Opening**: Office & portable documents (`.pdf`, `.docx`, `.xlsx`, `.pptx`, etc.), plain text (`.txt`), images, audio/video (excluding `.ts` / `.mts` source files), and local folders in chat open directly with your OS default app on a single left-click.
- **Markdown Built-In by Default**: `.md` and `.markdown` remain in Antigravity's built-in viewer by default (preserving rendered previews and heading/line anchor jumps), with an opt-in switch in the settings panel if you prefer an external editor.
- **Safe Reveal-in-Folder for Executables & Installers**: `.exe`, `.bat`, `.cmd`, `.msi`, `.msixbundle`, `.ps1`, `.vbs`, `.lnk`, `.jar`, `.dmg`, `.pkg`, `.mpkg`, `.app`, and similar runnable/installer formats always reveal their containing folder instead of executing.
- **First-Click Modal for Unlisted Extensions (Enabled by Default)**: Clicking an unlisted extension (e.g. `.fy`, `.sketch`, `.zip`) opens an in-page choice modal:
  1. **Open only `.xxx` with default app** (persisted and opened immediately)
  2. **Reveal only `.xxx` in folder** (persisted and revealed immediately)
  3. **Open all unlisted files with default app** (runnable scripts/binaries remain hard-locked to reveal-in-folder)
  4. **Always open `.xxx` in Antigravity built-in view** (highest priority)
  5. **Customize in settings…** (expands an inline quick-edit drawer)
- **Interactive Visual Settings Workbench**: Mounted in both Antigravity's **left sidebar (full-page workbench)** and **right auxiliary pane (compact tabbed view)** with automatic Light/Dark theme adaptation, a **live rule simulator with one-click re-routing**, visual 4-mode unknown-extension selector, 3-lane extension chip pools, searchable built-in category toggles, recent activity log feed, and two-step safe reset — all hot-reloaded without restarting.
- **Built-In Escape Hatch & Zero-Conflict Coexistence**: Hold `Alt`, `Ctrl`, or `Shift` while clicking any link to fall back to Antigravity's native viewer. Runs completely standalone with zero external npm dependencies, and coexists cleanly with Agy Powertools (context menus, Office preview, shortcuts, and companion mod discovery).

### Security & Runtime Scope Disclosure

- **Zero Outbound Network Requests**: Connects strictly to local loopback `127.0.0.1` for Antigravity's local debug port (`DevToolsActivePort`) and the local Sidecar Web UI (bound to `127.0.0.1` only; all data and mutation endpoints require the `x-sidecar-token` header and JSON content type).
- **Non-Invasive & Isolated Storage**: Never patches `app.asar` or `agy-powertools/`, never reads account tokens or keyring credentials, and stores its own settings strictly under `~/.gemini/antigravity/plugin_data/agy-powertools-mods-smart-open/`.
- **Context Isolation & Path Hardening**: Runs click handling in a dedicated isolated world; performs component-wise no-follow path checks server-side; automatically skips SSH remote windows, mapped network drives, POSIX network mounts, UNC/WSL paths, NTFS ADS, symlink disguises, and macOS app bundles; enforces a server-side runnable ceiling so executables and OS-runnable scripts are never directly launched.
- **Boundary Note**: This plugin guarantees it never directly executes high-risk runnable files; behavior inside external apps (such as Office macros or custom OS file associations) remains governed by the operating system and target application.

### Install & Uninstall

> **Requirements**: Node.js `>= 22.13` and Antigravity launched with its local debugging port enabled (same prerequisite as Agy Powertools).

1. **Download or Clone**:
   - Download and extract the latest archive from [GitHub Releases](https://github.com/Fy1ng/agy-smart-open/releases), or clone the repository:
     ```bash
     git clone https://github.com/Fy1ng/agy-smart-open.git
     cd agy-smart-open
     ```
2. **Install Locally**:
   - Windows (PowerShell):
     ```powershell
     .\install.ps1
     ```
   - Cross-platform (Node.js):
     ```bash
     node scripts/install.mjs
     ```
   This installs into `~/.gemini/config/plugins/agy-powertools-mods-smart-open/`. Enable **Smart Open** in Antigravity's Plugins Manager (toggle off/on or restart Antigravity after installing or updating).
3. **Uninstall**:
   - Keep settings: `node scripts/uninstall.mjs` (Windows: `.\uninstall.ps1`)
   - Remove settings too: `node scripts/uninstall.mjs --purge-data` (Windows: `.\uninstall.ps1 -PurgeData`)

### Tests

```bash
npm test
```

## License

[MIT](./LICENSE) © 2026 Fy1ng
