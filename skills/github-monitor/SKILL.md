---
name: github-monitor
description: 监控 GitHub 仓库发版，查询新版本、更新日志与未读更新，管理监控清单与巡检，并查看 GitHub 热门仓库与开发者榜单。
mcp-servers: [github-monitor]
---

# Github-Monitor

Github-Monitor 持续巡检用户监控的 GitHub 仓库，把每次 Release 整理成包含版本号、发布时间、更新日志与 GitHub 原文链接的更新记录；同时提供 GitHub 热门仓库与热门开发者榜单。

## 前置条件与边界

- 所有读写都绑定当前登录的 TRAE 账号；未登录时先提示用户在应用中完成 TRAE 登录。
- 只使用下列工具，不要向用户索取 GitHub Token、密码或任何账号凭据。
- 巡检依赖 GitHub 公开接口与 Release Atom feed，可能受速率限制；遇到限流或暂时不可用如实说明，不要承诺马上出现新版本。
- `github_trending` 结果有约 5 分钟缓存（`stale=true` 表示回退到旧缓存），说明时避免夸大实时性。
- 写入类操作（`add_watch`、`remove_watch`、`set_watch_state`、`mark_read`）只在用户明确要求时执行；不要替用户自动清空未读或移除仓库。

## 工具与场景路由

| 用户意图 | 调用工具 | 关键参数与返回 |
| --- | --- | --- |
| 打开监控台 / 看界面 | `show_app` | 无参数，打开应用主界面 |
| 看监控总览（仓库数、未读数、巡检状态、完整动态） | `dashboard` | 无参数；返回 `stats`、`repos`、`releases`（含完整 `body`）、`daily`、`engine` |
| 看未读更新 / 最近发了什么版本 | `list_updates` | `unread_only: true` 只看未读；`repo` 限定仓库；`limit` 1–50，默认 10；每条含 `id`、`notes` 摘要、`unread` |
| 看某条更新的完整更新日志 | `get_release` | 传 `id`，或同时传 `repo` + `tag`；返回完整 `body`、`html_url` 与未读状态 |
| 添加前确认仓库信息 | `lookup_repo` | `repo`；返回仓库信息、最新 Release 与 `watching`（是否已监控），不写入监控列表 |
| 添加监控仓库 | `add_watch` | `repo` 支持 `owner/repo`、`https://github.com/owner/repo`、`.git` 后缀、`git@github.com:owner/repo`；`already=true` 表示已在监控列表 |
| 暂停 / 恢复某仓库巡检 | `set_watch_state` | `repo` + `paused`（`true` 暂停，`false` 恢复）；返回规范化仓库全名 |
| 移除监控仓库 | `remove_watch` | `repo`；返回 `removed` 表示是否实际移除，历史更新记录仍保留，可重新 `add_watch` 恢复 |
| 立即检查有无新版本 | `check_updates` | 无参数；返回 `checked`、`new_releases`、`failed`、`error` |
| 标记已读 | `mark_read` | 三选一：`release_ids`（ID 列表）、`repo`（该仓库全部未读）、`all: true`（全部未读）；返回实际新标记数量 `marked` |
| 查看 GitHub 热榜 | `github_trending` | `kind`: `repos`（默认）/`developers`；`since`: `daily`（默认）/`weekly`/`monthly`；`language`: 如 `typescript`、`python`、`go`、`rust`、`cpp`（或 `c++`）；`limit`: 1–25，默认 25 |

## 典型流程

### 查看未读更新
1. 调用 `list_updates({ unread_only: true })`，必要时附加 `repo` 或调整 `limit`。
2. 汇报时写明仓库全名、版本号、发布时间与 GitHub Release 链接；用户关心某条细节时，对相应 `id` 调用 `get_release`。
3. 用户确认看过后再调用 `mark_read`：具体条目传 `release_ids`，某个仓库传 `repo`，全部清空传 `all: true`。

### 添加监控
1. 不确定仓库是否正确或是否已监控时，先调用 `lookup_repo`；若 `watching=true` 则无需重复添加。
2. 调用 `add_watch`，用返回的 `repo.full_name`、`releases` 数量与最新版本确认结果。

### 管理监控
- 暂停或恢复巡检用 `set_watch_state`；移除用 `remove_watch`，并说明移除后停止巡检、历史记录仍保留。
- 用户想立刻确认新版本时调用 `check_updates`，汇报新发现条数与失败情况。

### 查看热榜
- 把“今天 / 本周 / 本月”分别映射为 `since` 的 `daily` / `weekly` / `monthly`，需要时传 `language`。
- 热榜中用户感兴趣的仓库，可直接用其仓库全名调用 `add_watch` 开始监控。

## 回答约定

- 汇报更新：使用仓库全名 + 版本号（预发布需注明），附 GitHub Release 链接；多条更新按发布时间倒序简洁列出。
- 汇报热榜：列出排名、名称（仓库全名或开发者 `@login`）、核心指标（周期新增 Star、主要语言，或代表仓库）与 GitHub 链接。
- 工具返回 `isError` 时，用日常语言转述原因（仓库不存在或已私有、格式不正确、未在监控列表、GitHub 限流等），并给出可执行建议，例如检查 `owner/repo` 写法或稍后重试。
- 标记已读、移除监控属于写入操作，执行前确认用户意图；不要把“看一下未读”当成标记已读。
- 不要编造工具结果中未出现的版本号、更新日志或榜单数据。
