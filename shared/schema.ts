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
