import { defineApp, getAppContext, getTraeContext } from '@byted-trae/trae-app-kit';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  addWatchResultSchema,
  dashboardSchema,
  initial,
  stateSchema,
  userSchema,
} from '../shared/schema.js';
import { GitHubError } from './github.js';
import {
  addWatch,
  checkUserRepos,
  getDashboard,
  lookupRepo,
  markAllRead,
  markRead,
  removeWatch,
  selfCheck,
  setPaused,
  startPoller,
} from './store.js';

const currentUser = () => userSchema.parse(getTraeContext().user);

function subjectOf(subject?: string): string {
  const value = subject ?? getAppContext().subject;
  if (!value) throw new Error('UNAUTHORIZED');
  return value;
}

function account(): { uid: string; nickname?: string; avatar?: string } {
  const user = currentUser();
  return { uid: subjectOf(user.uid), nickname: user.nickname, avatar: user.avatar };
}

const repoInput = z.object({
  repo: z.string().min(3).max(200).describe('仓库名称、完整链接或 git 地址，例如 vercel/next.js'),
});

const checkResultSchema = z.object({
  checked: z.number(),
  error: z.string().nullable(),
});

const readResultSchema = z.object({
  marked: z.number(),
});

const watchStateSchema = z.object({
  repo: z.string(),
  paused: z.boolean(),
});

const lookupSchema = z.object({
  repo: z.object({
    full_name: z.string(),
    description: z.string().nullable(),
    language: z.string().nullable(),
    stars: z.number(),
    avatar_url: z.string().nullable(),
    html_url: z.string(),
  }),
  latest: z
    .object({
      tag: z.string(),
      name: z.string().nullable(),
      published_at: z.string(),
      prerelease: z.boolean(),
      html_url: z.string(),
    })
    .nullable(),
});

export default defineApp({
  name: 'github-monitor',
  state: stateSchema,
  initial,
  message: state => state.message,
  tools: {
    current_user: {
      description: '读取当前登录的 TRAE 账号。',
      output: userSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      run: currentUser,
    },
    dashboard: {
      description: '读取当前账号的监控总览：监控中的仓库、最新版本与更新日志、未读数量、后台巡检状态。',
      output: dashboardSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async run() {
        return getDashboard(account());
      },
    },
    lookup_repo: {
      description: '查询一个 GitHub 仓库的基本信息与最新版本，用于在添加监控前预览。',
      input: repoInput,
      output: lookupSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async run(input) {
        const { repo } = repoInput.parse(input);
        return lookupRepo(repo);
      },
    },
    add_watch: {
      description: '添加一个要持续监控的 GitHub 仓库，支持 owner/repo、仓库链接或 git 地址。',
      input: repoInput,
      output: addWatchResultSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
      async run(input) {
        const { repo } = repoInput.parse(input);
        return addWatch(account(), repo);
      },
    },
    remove_watch: {
      description: '从监控列表移除一个仓库，同时不再巡检它。',
      input: repoInput,
      output: z.object({ removed: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: true },
      async run(input) {
        const { repo } = repoInput.parse(input);
        await removeWatch(account().uid, repo);
        return { removed: repo };
      },
    },
    set_watch_state: {
      description: '暂停或恢复某个仓库的监控。',
      input: watchStateSchema,
      output: watchStateSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
      async run(input) {
        const { repo, paused } = watchStateSchema.parse(input);
        await setPaused(account().uid, repo, paused);
        return { repo, paused };
      },
    },
    check_updates: {
      description: '立即巡检当前账号监控的所有仓库，检查是否有新版本发布。',
      output: checkResultSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
      async run() {
        return checkUserRepos(account().uid);
      },
    },
    mark_read: {
      description: '把指定更新标记为已读，或把全部未读更新标记为已读。',
      input: z.object({
        release_ids: z.array(z.number()).optional(),
        all: z.boolean().optional(),
      }),
      output: readResultSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
      async run(input) {
        const parsed = z
          .object({ release_ids: z.array(z.number()).optional(), all: z.boolean().optional() })
          .parse(input);
        const uid = account().uid;
        if (parsed.all) return { marked: await markAllRead(uid) };
        if (!parsed.release_ids || parsed.release_ids.length === 0) return { marked: 0 };
        await markRead(uid, parsed.release_ids);
        return { marked: parsed.release_ids.length };
      },
    },
  },
  ui: {
    meta: {
      ui: {
        csp: {
          resourceDomains: ['https://avatars.githubusercontent.com', 'https://github.com'],
        },
      },
    },
  },
  setup() {
    startPoller();
    setTimeout(() => {
      void selfCheck();
    }, 3000).unref?.();
  },
  routes(app) {
    const respond = (handler: (uid: string) => Promise<unknown>) => async (
      _request: Request,
      response: Response,
    ): Promise<void> => {
      try {
        response.json(await handler(account().uid));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'UNKNOWN';
        const status = error instanceof GitHubError
          ? error.kind === 'not_found'
            ? 404
            : error.kind === 'rate_limited'
              ? 429
              : 502
          : 500;
        response.status(status).json({ error: message });
      }
    };

    const bodyOf = (request: Request): Record<string, unknown> =>
      (request.body ?? {}) as Record<string, unknown>;

    app.get('/api/me', (_request, response) => response.json(account()));

    app.get('/api/dashboard', respond(async () => getDashboard(account())));

    app.get(
      '/api/lookup',
      respond(async () => {
        const repo = getAppContext().request.query.repo;
        if (typeof repo !== 'string' || repo.length === 0) {
          throw new GitHubError('not_found', '请输入仓库名称或链接');
        }
        return lookupRepo(repo);
      }),
    );

    app.post(
      '/api/watches',
      respond(async (uid) => {
        const repo = bodyOf(getAppContext().request).repo;
        if (typeof repo !== 'string' || repo.length === 0) {
          throw new GitHubError('not_found', '请输入仓库名称或链接');
        }
        return addWatch({ ...account(), uid }, repo);
      }),
    );

    app.delete(
      '/api/watches',
      respond(async (uid) => {
        const repo = bodyOf(getAppContext().request).repo;
        if (typeof repo !== 'string' || repo.length === 0) {
          throw new GitHubError('not_found', '缺少仓库名称');
        }
        await removeWatch(uid, repo);
        return { removed: repo };
      }),
    );

    app.post(
      '/api/watches/state',
      respond(async (uid) => {
        const body = bodyOf(getAppContext().request);
        const repo = typeof body.repo === 'string' ? body.repo : '';
        const paused = Boolean(body.paused);
        await setPaused(uid, repo, paused);
        return { repo, paused };
      }),
    );

    app.post('/api/check', respond(async (uid) => checkUserRepos(uid)));

    app.post(
      '/api/read',
      respond(async (uid) => {
        const body = bodyOf(getAppContext().request);
        if (body.all) return { marked: await markAllRead(uid) };
        const ids = Array.isArray(body.release_ids)
          ? body.release_ids.filter((item): item is number => typeof item === 'number')
          : [];
        await markRead(uid, ids);
        return { marked: ids.length };
      }),
    );
  },
});
