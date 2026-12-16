import { z } from 'zod';

/** Minimal state kept by the Kit runtime; business data is read through tools. */
export const stateSchema = z.object({
  message: z.string().max(256),
});
export type AppState = z.infer<typeof stateSchema>;

export const initial: AppState = {
  message: 'Github-Monitor',
};

export const userSchema = z.object({
  uid: z.string(),
  nickname: z.string().optional(),
  avatar: z.string().optional(),
});
export type AppUser = z.infer<typeof userSchema>;

export const releaseSchema = z.object({
  id: z.number(),
  repo_id: z.number(),
  repo: z.string(),
  avatar_url: z.string().nullable(),
  tag: z.string(),
  name: z.string().nullable(),
  body: z.string().nullable(),
  html_url: z.string(),
  prerelease: z.boolean(),
  author: z.string().nullable(),
  published_at: z.string(),
  unread: z.boolean(),
});
export type Release = z.infer<typeof releaseSchema>;

export const repoLatestSchema = z.object({
  tag: z.string(),
  published_at: z.string(),
  prerelease: z.boolean(),
});

export const watchedRepoSchema = z.object({
  id: z.number(),
  full_name: z.string(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  stars: z.number(),
  avatar_url: z.string().nullable(),
  html_url: z.string(),
  paused: z.boolean(),
  last_checked_at: z.string().nullable(),
  last_error: z.string().nullable(),
  latest: repoLatestSchema.nullable(),
});
export type WatchedRepo = z.infer<typeof watchedRepoSchema>;

export const engineSchema = z.object({
  status: z.enum(['live', 'paused']),
  interval_seconds: z.number(),
  next_check_at: z.string().nullable(),
  last_check_at: z.string().nullable(),
});
export type Engine = z.infer<typeof engineSchema>;

export const dashboardSchema = z.object({
  user: userSchema,
  engine: engineSchema,
  stats: z.object({
    repo_count: z.number(),
    unread_count: z.number(),
    week_count: z.number(),
    prev_week_count: z.number(),
    paused_count: z.number(),
  }),
  repos: z.array(watchedRepoSchema),
  releases: z.array(releaseSchema),
  daily: z.array(z.object({ day: z.string(), count: z.number() })),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const addWatchResultSchema = z.object({
  repo: watchedRepoSchema,
  releases: z.number(),
  already: z.boolean(),
});
export type AddWatchResult = z.infer<typeof addWatchResultSchema>;

export const repoLookupSchema = z.object({
  repo: z.object({
    full_name: z.string().describe('仓库全名，例如 vercel/next.js'),
    description: z.string().nullable().describe('仓库描述，可能为 null'),
    language: z.string().nullable().describe('主要编程语言，可能为 null'),
    stars: z.number().describe('Star 数量'),
    avatar_url: z.string().nullable().describe('仓库所有者头像链接'),
    html_url: z.string().describe('GitHub 仓库主页链接'),
  }),
  latest: z
    .object({
      tag: z.string().describe('最新 Release 的标签名，例如 v15.1.0'),
      name: z.string().nullable().describe('最新 Release 的标题，可能为 null'),
      published_at: z.string().describe('发布时间（ISO 8601）'),
      prerelease: z.boolean().describe('是否为预发布版本'),
      html_url: z.string().describe('最新 Release 的 GitHub 原文链接'),
    })
    .nullable()
    .describe('最新一条 Release；仓库尚未发布 Release 时为 null'),
  watching: z.boolean().describe('当前账号是否已将该仓库加入监控'),
});
export type RepoLookup = z.infer<typeof repoLookupSchema>;

export const checkResultSchema = z.object({
  checked: z.number().describe('本轮成功巡检的仓库数量'),
  new_releases: z.number().describe('本轮新发现并入库的 Release 数量'),
  failed: z.number().describe('本轮巡检失败的仓库数量'),
  error: z.string().nullable().describe('最近一条失败原因；没有失败时为 null'),
});
export type CheckResult = z.infer<typeof checkResultSchema>;

export const readResultSchema = z.object({
  marked: z.number().describe('本次新标记为已读的更新数量'),
});
export type ReadResult = z.infer<typeof readResultSchema>;

export const watchStateSchema = z.object({
  repo: z.string().describe('规范化后的仓库全名（owner/repo）'),
  paused: z.boolean().describe('true 表示已暂停巡检，false 表示正在巡检'),
});
export type WatchStateResult = z.infer<typeof watchStateSchema>;

export const removeWatchResultSchema = z.object({
  repo: z.string().describe('规范化后的仓库全名（owner/repo）'),
  removed: z.boolean().describe('是否从监控列表移除了该仓库；false 表示此前并未监控'),
});
export type RemoveWatchResult = z.infer<typeof removeWatchResultSchema>;

export const updateItemSchema = z.object({
  id: z.number().describe('更新记录 ID，可用于 mark_read 的 release_ids 或 get_release 的 id'),
  repo: z.string().describe('仓库全名（owner/repo）'),
  tag: z.string().describe('版本标签'),
  name: z.string().nullable().describe('Release 标题，可能为 null'),
  notes: z.string().describe('更新日志摘要（过长时截断，完整内容用 get_release 查看）'),
  html_url: z.string().describe('GitHub Release 原文链接'),
  prerelease: z.boolean().describe('是否为预发布版本'),
  published_at: z.string().describe('发布时间（ISO 8601）'),
  unread: z.boolean().describe('当前账号是否未读'),
});
export type UpdateItem = z.infer<typeof updateItemSchema>;

export const listUpdatesResultSchema = z.object({
  total: z.number().describe('符合筛选条件的更新总数（截断前）'),
  unread: z.number().describe('符合筛选条件的未读更新数量'),
  items: z.array(updateItemSchema).describe('按发布时间倒序排列的更新列表'),
});
export type ListUpdatesResult = z.infer<typeof listUpdatesResultSchema>;

export const trendingKinds = ['repos', 'developers'] as const;
export type TrendingKind = (typeof trendingKinds)[number];

export const trendingSinces = ['daily', 'weekly', 'monthly'] as const;
export type TrendingSince = (typeof trendingSinces)[number];

export const trendingLanguages = [
  { value: 'all', label: '全部语言' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'java', label: 'Java' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'swift', label: 'Swift' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'dart', label: 'Dart' },
  { value: 'php', label: 'PHP' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'shell', label: 'Shell' },
  { value: 'vue', label: 'Vue' },
  { value: 'jupyter-notebook', label: 'Jupyter Notebook' },
] as const;

export const trendingRepoSchema = z.object({
  rank: z.number(),
  full_name: z.string(),
  owner: z.string(),
  avatar_url: z.string().nullable(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  language_color: z.string().nullable(),
  stars: z.number(),
  forks: z.number(),
  period_stars: z.number(),
  html_url: z.string(),
  built_by: z.array(z.object({ login: z.string(), avatar_url: z.string().nullable() })),
});
export type TrendingRepo = z.infer<typeof trendingRepoSchema>;

export const trendingDeveloperSchema = z.object({
  rank: z.number(),
  login: z.string(),
  name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  profile_url: z.string(),
  popular_repo: z
    .object({
      full_name: z.string(),
      description: z.string().nullable(),
      html_url: z.string(),
    })
    .nullable(),
});
export type TrendingDeveloper = z.infer<typeof trendingDeveloperSchema>;

export const trendingSchema = z.object({
  kind: z.enum(trendingKinds),
  since: z.enum(trendingSinces),
  language: z.string(),
  fetched_at: z.string(),
  stale: z.boolean(),
  repos: z.array(trendingRepoSchema),
  developers: z.array(trendingDeveloperSchema),
});
export type Trending = z.infer<typeof trendingSchema>;
