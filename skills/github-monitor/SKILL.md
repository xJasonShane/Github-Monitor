---
name: github-monitor
description: 监控 GitHub 仓库发版，查看新版本、更新日志与未读更新。
mcp-servers: [github-monitor]
---

# Github-Monitor

Github-Monitor 持续巡检用户添加的 GitHub 仓库，把每一次 Release 连同版本号、更新日志与原文链接整理成一条更新记录。

## 场景与工具

- 用户想打开监控台、看面板或界面时，调用 `show_app`。
- 用户想查看“有哪些未读更新”“最近发了什么版本”时，调用 `dashboard`，从结果的 `releases` 中筛选 `unread=true` 的条目，并把 `repo`、`tag`、`name`、`html_url` 讲清楚。
- 用户要监控某个仓库时，调用 `add_watch`，`repo` 支持 `owner/repo`、仓库链接或 `git@github.com:owner/repo`。添加前若不确定仓库是否正确，可先用 `lookup_repo` 预览仓库信息与最新版本。
- 用户想暂停或恢复某个仓库的巡检时，调用 `set_watch_state`。
- 用户想移除仓库时，调用 `remove_watch`，并说明移除后停止巡检、历史记录仍保留。
- 用户要求“现在检查一下有没有新版本”时，调用 `check_updates`。
- 用户确认已经看过某些更新时，调用 `mark_read`；要清空未读可传 `all: true`。

## 回答约定

- 汇报更新时使用仓库全名 + 版本号，并附上 GitHub Release 链接。
- 巡检受 GitHub 公开 API 速率限制影响，遇到限流时如实说明，避免承诺立即出现新版本。
- 不要向用户索取 GitHub Token 或密码。
