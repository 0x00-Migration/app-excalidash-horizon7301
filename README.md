# ExcaliDash for Dopame OS

将开源自托管 Excalidraw 白板工作区 **ExcaliDash** 完整迁移并打包为 **Dopame OS (`acde`)** 原生桌面应用：开箱即用、零外部数据库与 Nginx 依赖、数据自动持久化、支持多窗口实时协同绘制。

---

## 1. 原项目信息与许可证

- **上游项目**：[ZimengXiong/ExcaliDash](https://github.com/ZimengXiong/ExcaliDash)
- **迁移基于版本**：`0.7.0`（见根目录 [`VERSION`](./VERSION)）
- **开源许可证**：**LGPL-3.0**（GNU Lesser General Public License v3.0，完整原文保留于根目录 [`LICENSE`](./LICENSE)）

---

## 2. 改了什么与为什么

为了满足 Dopame OS「完整打包、干净环境独立运行、功能完整」的要求并遵循官方迁移要点（**Prisma SQLite 用 Prisma 自带引擎、`bcrypt` 换 `bcryptjs`、协作走后端 Socket.IO**），本次做了如下最小化且可维护的改造：

1. **工程结构整合为单仓 Bun Workspaces**（[`package.json`](./package.json)、[`bunfig.toml`](./bunfig.toml)、[`acde.config.jsonc`](./acde.config.jsonc)）
   - 原因：CI 与干净环境只在根目录执行 `bun install --frozen-lockfile`、`acdev check` 和 `acdev build`，不会拉取 git submodule。
   - 改动：将上游 `frontend/`、`backend/`、`VERSION`、`LICENSE` 直接整合进主仓库（剔除 `docs/`、`e2e/`、Docker Compose 等与运行无关的目录）；使用根目录 Bun workspaces 统一锁定依赖；通过 `scripts/prisma-generate.ts`（`postinstall`）与 `scripts/build-app.ts`（`"framework": "script"` 自动调用）实现一键构建；开启 `"multiple": true` 与默认窗口尺寸 `[1280, 800]` 以支持双窗口实时协同。
2. **移除原生编译依赖**（[`backend/package.json`](./backend/package.json)、`backend/src/auth/*.ts`）
   - 原因：Node/C++ 原生插件跨平台（Windows/Linux）易编译失败或 ABI 冲突。
   - 改动：移除运行时未使用的 `better-sqlite3`；将 6 个认证路由中的 `bcrypt` 替换为纯 JavaScript 实现的 `bcryptjs`（与原异步签名完全一致）。
3. **Prisma 自带 SQLite 引擎随包携带 + 冷启动自动建表**（[`backend/prisma/schema.prisma`](./backend/prisma/schema.prisma)、[`backend/src/db/ensureSqliteMigrations.ts`](./backend/src/db/ensureSqliteMigrations.ts)、[`backend/src/db/sqliteMigrations.generated.ts`](./backend/src/db/sqliteMigrations.generated.ts)）
   - 原因：干净 Dopame OS 环境没有预先初始化好的数据库，也不应要求用户手动执行 `prisma migrate deploy`。
   - 改动：在 `schema.prisma` 补齐 `native`、`debian-openssl-3.0.x`、`linux-arm64-openssl-3.0.x`、`linux-musl-openssl-3.0.x`、`linux-musl-arm64-openssl-3.0.x` 引擎目标；构建时将生成的 `*query_engine*.node` 复制到 `dist/_prisma/` 随包进入 `.acde/web/_prisma/`，启动前由 `server.ts` 按平台设置 `PRISMA_QUERY_ENGINE_LIBRARY`；将 29 个 SQLite 迁移内联进 TS 模块，首次冷启动自动按 `_prisma_migrations` 幂等建表，重启跳过且保留数据。
4. **单进程后端整合与 Dopame 运行时适配**（[`server.ts`](./server.ts)、[`backend/src/index.ts`](./backend/src/index.ts)）
   - 原因：原项目由 Nginx 剥离 `/api` 前缀并反代到独立后端容器，同时在 `NODE_ENV=production` 下强制校验 `JWT_SECRET`（≥32 字符），且 Dopame 后端走 Unix Socket 导致 `req.ip` 为 `undefined`。
   - 改动：
     - 入口置于项目根目录 `server.ts`，在动态导入后端前将 `DATABASE_URL`、`uploads/`、`secrets.json`（自动生成并持久化 64 位十六进制 `JWT_SECRET`、`CSRF_SECRET`、`API_KEY_HASH_PEPPER`）统一落盘至 `ACDE_APP_DATA`；
     - 设置默认 `FRONTEND_URL=http://acde.local`、`TRUST_PROXY=false`、`ENFORCE_HTTPS_REDIRECT=false`，确保同源 Cookie 与 CORS 正常；
     - 在 Express 顶层接管 `/api/*` 前缀剥离并保持 `/socket.io/*` 实时协同通道原样直达 Socket.IO；为 Unix Socket 下缺失的 `req.ip` 补 `127.0.0.1` 兜底，消除 `express-rate-limit` 校验报错；
     - 在本地 Dopame 桌面模式（`EXCALIDASH_LOCAL_DESKTOP=true`，后端不暴露宿主机 TCP 端口）下，首次启用认证创建管理员时免去从 Docker 日志复制 `One-time setup code` 的阻塞，同时在注册页 [Register.tsx](./frontend/src/pages/Register.tsx) 接入原项目自带的 `PasswordInput` 密码显隐眼睛按钮，改善 `libacde` 密码框掩码输入体验。
5. **前端资源本地化与单文件打包补丁**（[`frontend/scripts/copy-excalidraw-assets.mjs`](./frontend/scripts/copy-excalidraw-assets.mjs)、[`patches/jsdom@29.1.1.patch`](./patches/jsdom@29.1.1.patch)、[`patches/css-tree@3.2.1.patch`](./patches/css-tree@3.2.1.patch)）
   - 原因：Dopame 运行时禁止从 CDN 加载 ES 模块；后端单文件打包后 `jsdom` 与 `css-tree` 动态读取相对路径 `.css`/`.json` 会报错。
   - 改动：修复 workspaces hoisting 下的 Excalidraw 字体拷贝路径，将所有字体本地打包至 `dist/fonts/`；通过 Bun `patchedDependencies` 内联 `jsdom` 默认样式表与 `css-tree` 语法 JSON 数据。

---

## 3. 随包服务、现场安装依赖与通信方式

- **随包内置内容（`.acde/`）**：
  - `.acde/web/`：Vite 构建的前端 SPA 静态资源、Excalidraw 本地字体（`fonts/`）、多平台 Prisma SQLite Query Engine（`_prisma/*query_engine*.node`）及应用图标（`icon.svg`）。
  - `.acde/backend/`：单文件打包后的 Express + Socket.IO 后端（`server.js`）及 `acde-listen.js` 预加载脚本。
- **现场是否需要额外安装服务**：**不需要**。无需安装 Docker、Nginx、PostgreSQL、Redis 或独立的 `excalidraw-room` 服务；应用首次打开即在 `ACDE_APP_DATA` 目录自动创建 `excalidash.db`、`uploads/` 和 `secrets.json`。
- **前后端通信方式**：
  - 前端页面运行在 Dopame 同源地址 `http://acde.local`；
  - 业务数据与认证通过同源 HTTP 请求 `/api/*`（携带 `HttpOnly` Cookie）到达应用后端；
  - 多窗口实时协同绘制与在线状态通过同源 Socket.IO（`/socket.io/*`，支持 WebSocket 升级）到达应用后端；
  - 后端不向宿主机暴露 TCP 端口，由 `acde-listen.js` 透明绑定至应用私有 Unix Socket（`ACDE_APP_SOCKETS`）。

---

## 4. 构建与核心功能验证步骤

### 安装、检查与运行
```bash
bun install --frozen-lockfile
acdev check --platform linux
acdev build
acdev dev
```

### 核心功能清单逐项验证步骤
1. **登录**：
   - 首次打开 ExcaliDash 进入「Choose Authentication Mode」引导页，点击 **Enable Authentication**，设置管理员邮箱、姓名与密码（需满足至少 12 位含大小写字母、数字和符号）完成注册并自动登录；
   - 点击头像退出登录，再使用刚创建的账号密码重新登录，应顺利回到工作区。
2. **新建、重命名白板并放进文件夹**：
   - 在左侧栏新建一个文件夹（Collection，例如 `Project A`）；
   - 点击新建白板，修改白板标题（重命名），并将其移入/归类到 `Project A` 文件夹；
   - 切换回对应文件夹查看，白板名称与所属文件夹关系应正确展示。
3. **画图后自动保存，重开还在**：
   - 打开白板，在画布中绘制若干图形与文字，等待顶部保存状态变为已保存；
   - **彻底关闭应用窗口**（停止会话），再次启动 `acdev dev` 打开应用；
   - 登录后重新进入刚才的白板，之前绘制的全部图形、文字与文件夹归属应完整保留。
4. **两个窗口打开同一张白板协同绘制**：
   - 应用已配置 `"multiple": true`；在 Dopame 桌面中同时打开两个 ExcaliDash 窗口（如 `acdev dev . --desktop dopame`）；
   - 在两个窗口中打开同一张白板，在窗口 A 绘制图形或移动元素，窗口 B 应实时同步显示笔触与协作者光标；在窗口 B 绘制，窗口 A 同样实时同步。

---

## 5. 新增功能与总管可操作性（加分项与验证方法）

在完整迁移原项目核心能力的基础上，面向 Dopame OS 桌面场景与 AI 总管操作新增以下实用功能（均为原项目不存在的能力）：

### 新功能 #1：快捷插入图形 & Mermaid 离线生图模板器（`Quick Insert`）
- **用途**：无需在画布上逐个手动画框或依赖外部 AI Key，直接在白板内通过结构化表单一键插入带文字的手绘矢量图形（矩形、椭圆、菱形、便利贴、纯文字 + 5 套配色），或基于内置的流程图、系统架构图、时序图、ER 图模板将 Mermaid 文本离线转为可继续拖拽编辑的 Excalidraw 矢量图；自动触发 SQLite 持久化与 Socket.IO 协同广播。同时让不依赖像素坐标的 Dopame 总管 AI 也能完成画图与协同。
- **验证方法**：
  1. 进入任意白板，点击顶部工具栏 **`Quick Insert`** 按钮（或按快捷键 `Alt+I`）；
  2. 在 **Insert Element** 标签选择形状、输入文字并点击 **`Insert onto Canvas`**，确认画布居中出现带文字矢量元素并自动保存（双窗口打开时同步显示）；
  3. 切换到 **Mermaid Diagram** 标签，点击任意模板（如 `Flowchart` / `Architecture`）并点击 **`Generate Diagram`**，确认离线直接生成完整可编辑手绘图。

### 新功能 #2：全局 `Ctrl+K` 快捷命令面板（`Command Palette`）
- **用途**：在工作区首页和白板编辑页随时按 `Ctrl+K`（或点击顶部 `Ctrl+K` 按钮）呼出居中命令面板，支持键盘 `↑↓ / Enter / Esc` 全流程操控：实时模糊检索全部白板与文件夹并一键跳转、一键新建空白白板、面板内直接新建文件夹、切换深浅色主题、直达设置页。
- **验证方法**：
  1. 在首页或白板编辑页按 **`Ctrl+K`**（或点击搜索栏右侧/白板顶栏的 `Ctrl+K` 按钮）；
  2. 输入关键词检索已有白板或文件夹并按回车直接跳转；
  3. 选择 **`New Folder (Collection)`** 输入名称直接新建文件夹，或选择 **`New Drawing`** / **`Switch to Dark Mode`** 验证快捷执行。

### 新功能 #3：白板内容大纲与节点搜索定位面板（`Canvas Outline`）
- **用途**：在大型流程图、架构图或头脑风暴白板中快速检索与定位内容。点击编辑器顶栏 **`Outline`** 按钮（或按 `Alt+O`）展开右侧抽屉，实时统计画布的节点总数、图形数、文本标签数和连线数；自动将绑定在图形内的文本与容器合并为结构化目录，支持按关键词实时搜索与按类型筛选（`All` / `Labeled` / `Shapes` / `Text` / `Lines`），点击任意目录条目即可让画布平滑滚动居中并高亮选中该元素，同时支持一键 `Fit all` 适配全局视图。
- **验证方法**：
  1. 打开包含若干图形或 Mermaid 流程图的白板，点击顶部 **`Outline`** 按钮（或按 **`Alt+O`**）；
  2. 查看顶部统计卡片与目录列表，输入关键词搜索节点文字或切换筛选标签；
  3. 点击目录中任意节点，确认画布自动平滑滚动定位并高亮选中对应图形；点击面板右上角适配图标确认缩放至全图可见。

### 新功能 #4：本地工作区一键全量备份与恢复（`Workspace Backup & Restore`）
- **用途**：针对 Dopame OS 单机桌面场景解决「整库备份防丢与跨设备迁移」痛点（原项目仅支持单张导出 `.excalidraw`）。点击首页工具栏 **`Backup`** 按钮，一键将当前账号下全部文件夹、白板画布数据与内嵌图片（自动内联还原为离线可用数据）打包导出为 `.excalidash-backup.json` 快照文件；导入恢复时自动解析预览快照内容，支持「复用同名文件夹」与「跳过同名白板」策略，一键批量重建文件夹并把所有白板完整恢复回原文件夹。
- **验证方法**：
  1. 在首页点击工具栏 **`Backup`** 按钮，切换到 **Export Snapshot**，点击 **`Export Workspace Backup`**，确认导出下载 `.excalidash-backup.json` 并提示导出的文件夹与白板数量（也可点击 **`Copy Backup JSON`** 复制内容）；
  2. 切换到 **Restore Snapshot**，点击 **`Choose Backup File`** 选择刚导出的备份文件（或点 **`Or paste backup JSON`** 粘贴快照内容加载），核对预览统计后点击 **`Restore Workspace`**；
  3. 恢复完成后回到首页，确认文件夹与白板及画布内容全部完整恢复。

### 总管能操作（全链路语义化与无坐标操作支持）
- **改造内容**：
  - 为登录/注册（含密码显隐按钮）、侧边栏新建文件夹（`New Collection`）、白板卡片 1-click 重命名按钮（`Rename <名称>`）、文件夹归属选择器（`Move <名称> to folder`）、工作区备份/恢复弹窗、白板顶栏重命名/返回/大纲/历史/分享/导出/快捷生图/命令面板按钮及所有弹窗补齐清晰的 `aria-label`、`role`（`dialog`、`complementary`、`tablist`、`tab`、`listbox`、`option`、`list`）；
  - 结合 **`Quick Insert`** 的纯表单插入图形能力，总管 AI 仅依靠语义树（`acdev inspect` / `acdev act`）不按像素坐标即可完整走通「登录 → 建文件夹/新建重命名并移入白板 → 画图自动保存重开还在 → 双窗口协同绘制」全部 4 条核心功能清单（已通过 `acdev dev --headless` + `acdev inspect` / `acdev act` 实测验证）。

### 总管能调用（`acde:actions` 结构化工具接入）
- **改造内容**：
  - 在 [acde.config.jsonc](acde.config.jsonc) 中声明了 5 个结构化 `actions`，并在前端通过 [workspaceActions.ts](frontend/src/actions/workspaceActions.ts)（纯业务层）与 [registerAcdeActions.tsx](frontend/src/actions/registerAcdeActions.tsx)（`acde:actions` 轻量桥接层，在 `vite.config.ts` 中将 `/^acde:/` 设为 `external`）完成注册，覆盖全部核心白板与文件夹操作：
    1. `list_workspace`（只读）：列出全部文件夹与白板（支持按关键词或文件夹过滤）；
    2. `create_collection`：新建文件夹（支持 `reuseIfExists` 避免重名重复创建）；
    3. `create_drawing`：新建白板（支持直接指定标题、目标文件夹 ID/名称，以及 `openInEditor` 自动打开）；
    4. `organize_drawing`：重命名已有白板并移动到目标文件夹（或传 `collectionId: null` 移回未整理）；
    5. `insert_diagram`：往指定白板插入图形/文字节点或离线将 Mermaid 语法转换为 Excalidraw 矢量图，自动持久化到 SQLite 并实时同步当前已打开的画布。
- **验证方法**（`acdev 1.2.3`，应用登录状态下）：
  ```bash
  acdev action excalidash list_workspace '{}'
  acdev action excalidash create_collection '{"name":"AI Demo Folder","reuseIfExists":true}'
  acdev action excalidash create_drawing '{"name":"AI Architecture","collectionName":"AI Demo Folder","openInEditor":true}'
  acdev action excalidash organize_drawing '{"drawingId":"<上一步返回的id>","name":"AI Architecture v2"}'
  acdev action excalidash insert_diagram '{"drawingId":"<id>","mode":"mermaid","mermaid":"flowchart LR\n  A[Agent] --> B[ExcaliDash]"}'
  ```

---

## 6. 与原项目的差异及已知问题（如实说明）

- **与原项目差异**：
  - 移除 Docker Compose / Nginx 部署配置、营销文档站（`docs/`）与端到端测试套（`e2e/`）；
  - 默认以本地 SQLite + 本地数据库图片存储 + 自动持久化本地密钥运行（不再需要手工配置 `.env`）；外部 S3、OIDC SSO 与 SMTP 邮件服务未预置凭据（若需使用仍可在配置中自行接入）。
- **已知问题与版本兼容说明**：
  - 已按赛方公告统一以 **`acdev 1.2.3`** 稳定版为基准验证通过（`check --platform linux` / `build` / `dev` / `inspect` / `act` 全通，且同时通过 GitHub Actions `0.1.3` Linux CI），运行时零控制台错误、零失败请求；
  - 处于 beta 阶段的 `acdev 2.0.x` 暂未作为评测基准，后续将随官方迁移通知跟进适配。

---

## 7. 使用的 AI 工具

- **Antigravity (Google Deepmind)**：项目架构拆解、Dopame OS / `acdev` 多版本兼容性核验、逐阶段 Code Review、依赖打包补丁（`css-tree`）、Unix Socket `req.ip` 适配、真机烟测与文档撰写。
- **Codex**：上游子模块剥离整合、`bcrypt` → `bcryptjs` 替换、Prisma SQLite 内联自动迁移脚本、根目录 `server.ts` 初始实现与前端构建编排脚本编写。
