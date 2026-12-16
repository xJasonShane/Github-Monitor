# Github-Monitor

持续监控 GitHub 仓库发版，把每次 Release 的版本号、发布时间、更新日志与 GitHub 原文链接整理成更新记录；同时提供 GitHub 热门仓库与热门开发者榜单。应用以 TRAE 托管（hosted）TRAE App 的形式交付，同时提供端内 Global 主界面、端外 Web 页面、面向 Agent 的 MCP 工具与配套 Skill。

## 功能

- **发版监控**：添加监控仓库（支持 `owner/repo`、GitHub 仓库链接、`.git` 后缀与 `git@github.com:` 地址）；后台每 5 分钟巡检一次未暂停仓库的 Releases Atom feed，发现新版本即入库并标记未读；支持暂停/恢复单个仓库、立即巡检、移除仓库（保留历史记录）。
- **更新与未读管理**：监控面板置顶新版本并展示未读标记；「版本动态」按时间线汇总全部发版记录；支持按仓库与稳定版/预发布筛选；更新详情包含摘要、重点变更、完整日志与 GitHub 原文链接；支持将单条或全部更新标记为已读。
- **趋势热榜**：热门仓库与热门开发者，支持今日/本周/本月与 17 种编程语言筛选，结果内存缓存 5 分钟；热榜中的仓库可直接加入监控。
- **账号与隔离**：基于 TRAE 一键登录；监控清单、已读状态与巡检结果按账号隔离。
- **Agent 能力**：通过 MCP 工具与配套 Skill，用户可以直接在对话中查看未读更新、读取完整更新日志、添加/暂停/移除仓库、立即巡检、标记已读与查看热榜。

## 架构概览

```text
TRAE 宿主 ── 能力包 (.mcp.json) ──► HTTP MCP Server（/__trae_mcp）
                                     ├─ 业务 MCP Tools（模型与端内页面共用）
                                     ├─ ui:// 资源（Global 主界面，与 Web 共用同一页面）
                                     └─ 后台巡检调度（定时巡检 + 启动自检）

独立浏览器 ── web_url ──► Express 同端口服务（/api/* + 页面资源）
                                     └─ 托管数据库（PostgREST 风格 REST 接口）
```

- 服务端由 `@byted-trae/trae-app-kit` 的 `defineApp` 装配：业务 MCP 工具、HTTP 路由、CSP 与巡检启动都在 `server/main.ts` 注册。
- 页面由 `mountApp` 装配：Web 模式经同源 HTTP `/api/*` 读写，端内模式经宿主桥接调用同名 MCP 工具，复用同一套服务端逻辑与页面代码。
- 身份来自当前已验证请求；HTTP 路由与 MCP 工具共享同一账号，不在应用内保存任何凭据。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `server/main.ts` | `defineApp` 入口：MCP 工具定义、HTTP 路由、CSP、巡检与启动自检 |
| `server/store.ts` | 监控关系、Release、已读状态、巡检引擎与查询逻辑 |
| `server/github.ts` | GitHub 仓库元信息抓取、Atom feed 解析、仓库输入规范化与错误映射 |
| `server/trending.ts` | GitHub 趋势热榜抓取、解析与 5 分钟缓存 |
| `server/db.ts` | 托管数据库访问封装 |
| `shared/schema.ts` | 前后端共享的 Zod 数据模型与工具输入输出 schema |
| `web/` | 端内 Global 与端外 Web 共用的页面（`main.ts`、`views.ts`、`ui.ts`、`api.ts`、`index.html`） |
| `skills/github-monitor/SKILL.md` | 配套 Skill：Agent 工具路由、典型流程与回答约定 |
| `package/` | 手写的能力包描述文件（`.mcp.json`、`capabilities.json`、`plugin.json`），其余内容由构建生成 |
| `scripts/build.mjs` | 构建入口，委托给 `trae-app` CLI |
| `trae-app.json` / `trae-app.release.json` | 本地与发布用应用清单、资料与使用指南 |
| `trae-app.structure.json` | 工程结构映射（schema_version 1） |

## MCP 工具

业务工具默认对模型与端内页面均可见（`visibility: ['model', 'app']`）并返回结构化 `structuredContent` 与面向模型的中文摘要文本。内置入口工具由 Kit 提供：`show_app`（模型可见，打开右侧面板）、`open_app`（Global 主入口，仅页面可见）、`read_state`（仅页面可见）。

| 工具 | 类型 | 说明 |
| --- | --- | --- |
| `current_user` | 只读 | 读取当前登录的 TRAE 账号信息（uid、昵称、头像） |
| `dashboard` | 只读 | 读取监控总览：统计、仓库列表、更新记录（含完整日志）、30 日发版节奏与巡检状态 |
| `list_updates` | 只读 | 按仓库、未读状态与条数查询更新记录，返回日志摘要 `notes` 与 `unread` |
| `get_release` | 只读 | 按 `id` 或 `repo` + `tag` 读取单条更新的完整更新日志 |
| `lookup_repo` | 只读 | 预览仓库信息、最新 Release 与 `watching`（是否已监控） |
| `github_trending` | 只读 | 读取热门仓库 / 热门开发者榜单，支持时间范围、编程语言与返回条数 |
| `add_watch` | 写入 | 添加监控仓库并同步最近 Release；重复添加返回 `already: true` |
| `remove_watch` | 写入 | 移除监控仓库，历史记录保留；返回 `removed` 表示是否实际移除 |
| `set_watch_state` | 写入 | 暂停或恢复某仓库自动巡检，返回规范化仓库全名 |
| `check_updates` | 写入 | 立即巡检未暂停仓库，返回 `checked`、`new_releases`、`failed`、`error` |
| `mark_read` | 写入 | 按 `release_ids` / `repo` / `all` 标记已读，返回实际新标记数量 `marked` |

输入参数、输出 schema 与字段说明以 [shared/schema.ts](shared/schema.ts) 和 [server/main.ts](server/main.ts) 为准。预期业务失败（仓库不存在、格式错误、未在监控列表、GitHub 限流等）会以 `isError` 和可读原因返回。

## 配套 Skill

[skills/github-monitor/SKILL.md](skills/github-monitor/SKILL.md) 面向 Agent 提供场景路由、参数速查、典型流程与回答约定：

- `name` 与 `mcp-servers` 使用 `github-monitor`，与 `package/.mcp.json` 中的服务 key 一致。
- 只引导模型可见工具，不暴露仅供页面调用的 `open_app` / `read_state`。
- 强调写入边界（不擅自标记已读或移除仓库）、限流如实说明、不编造版本与日志。
- Skill 由构建自动同步到 `package/skills/` 与 `plugin/skills/`，只需修改源文件 `skills/github-monitor/SKILL.md`。

## 开发与构建

环境要求：Node.js >= 20，使用 npm 并保留仓库根目录的 `package-lock.json`。

| 命令 | 说明 |
| --- | --- |
| `npm install` | 安装依赖并维护锁文件 |
| `npm run lint` | ESLint 检查 JS/TS 源码与配置 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run check` | lint + typecheck + 结构检查 |
| `npm run build` | lint + typecheck + 构建，生成 `dist/`、`package/` 与 `plugin/` |
| `npm run prepare:release -- NEW_OUTPUT --app-id APP_ID` | 准备 FunctionWeb 发布源码与上传 ZIP（不自动上传或发布） |
| `npm start` | 云端托管启动命令（监听 `0.0.0.0`，读取 `PORT`，默认 8000；不要在本地启动） |

开发约束：

- 不要在本机启动业务服务（`trae-app dev`、`npm run dev`、本地 `npm start` 等）；开发验证与交付统一走云端 Preview，平台登记、上传、部署、发布与上架使用 TRAE App Developer Kit。
- 保持 `trae-app.structure.json` v1、稳定的工具名与 `ui://` 资源 URI；`web/index.html` 保留 `<!-- TRAE_PAGE_ENTRY -->`。
- `package/` 下仅 `.mcp.json`、`capabilities.json`、`plugin.json` 为手写配置，其余文件与 `dist/`、`plugin/` 均由构建生成，不要手动编辑。
- 构建会生成 `dist/package/index.json` 与 `dist/package/<sha256>.zip` 静态能力包，由服务端原样提供。

## 配置与能力包

- `package/.mcp.json`：声明 `github-monitor` MCP 服务，地址为 `https://${traeapp.hostname}/__trae_mcp`（宿主侧注入域名），`auth: "trae"` 启用 TRAE 一键登录。
- `package/capabilities.json`：声明 `skills` 与 `mcpServers` 路径。
- `package/plugin.json`：应用名称、版本、多语言展示名与描述。
- `trae-app.release.json`：发布资料（名称、简介、描述、标签、分类、图标引用与 `usage_guide`）。
- 登录由托管环境自动读取平台配置，无需在应用代码中设置环境变量或读取凭据；未登录访问受保护接口返回 401。

## 数据模型

数据存储在 TRAE 托管数据库中（服务端通过环境变量 `TRAE_MANAGED_DATABASES` 解析连接信息）：

| 表 | 用途 | 关键字段 |
| --- | --- | --- |
| `gm_users` | 账号资料 | `uid`、`nickname`、`avatar`、`updated_at` |
| `gm_repos` | 仓库元信息与巡检状态 | `id`、`full_name`、`description`、`language`、`stars`、`etag`、`last_checked_at`、`last_error` |
| `gm_watches` | 账号与仓库的监控关系 | `uid`、`repo_id`、`paused`、`created_at` |
| `gm_releases` | 已同步的 Release | `id`、`repo_id`、`tag`、`name`、`body`、`html_url`、`prerelease`、`published_at` |
| `gm_reads` | 账号已读记录 | `uid`、`release_id` |

## 行为说明与限制

- **巡检节拍**：后台每 300 秒巡检一次未暂停仓库，服务启动约 8 秒后执行首轮；请求携带 ETag，内容未变化时返回 304，不重复写入。
- **GitHub 数据源**：Release 来自公开的 `releases.atom` 订阅源（不消耗 REST API 配额）；仓库元信息优先走 REST API，配额受限时降级抓取仓库页面；预发布版本按标签名启发式识别（alpha/beta/rc/next/canary 等）。
- **热榜缓存**：`github_trending` 内存缓存 5 分钟；拉取失败且存在旧缓存时返回旧数据并标记 `stale: true`。
- **限流与失败**：巡检失败会记录到仓库的 `last_error` 并在界面与 `check_updates` 结果中呈现；GitHub 403/429 统一提示请求频率受限。
- **添加与已读**：`add_watch` 对已监控仓库不重复写入并返回 `already: true`；首次添加时把除最新一条外的历史 Release 自动标记为已读；`mark_read` 只统计并标记当前账号监控仓库范围内、此前未读的更新。

## 发布

应用通过 TRAE App Developer Kit 走托管（hosted）发布流程：`npm run prepare:release` 打包后上传源码并部署，得到云端 Preview 或正式版本。正式发布与上架应用星球需用户明确授权后通过 Developer Kit 执行。
