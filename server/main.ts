import { defineApp, getAppContext, getTraeContext } from '@byted-trae/trae-app-kit';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  addWatchResultSchema,
  checkResultSchema,
  dashboardSchema,
  initial,
  listUpdatesResultSchema,
  readResultSchema,
  releaseSchema,
  removeWatchResultSchema,
  repoLookupSchema,
  stateSchema,
  trendingSchema,
  userSchema,
  watchStateSchema,
  type AddWatchResult,
  type AppUser,
  type CheckResult,
  type Dashboard,
  type ListUpdatesResult,
  type ReadResult,
  type Release,
  type RemoveWatchResult,
  type RepoLookup,
  type Trending,
  type WatchStateResult,
} from '../shared/schema.js';
import { GitHubError } from './github.js';
import { fetchTrending } from './trending.js';
import {
  addWatch,
  checkUserRepos,
  getDashboard,
  getRelease,
  listUpdates,
  lookupRepo,
  markAllRead,
  markRead,
  removeWatch,
  selfCheck,
  setPaused,
  startPoller,
} from './store.js';

const currentUser = (): AppUser => userSchema.parse(getTraeContext().user);

function subjectOf(subject?: string): string {
  const value = subject ?? getAppContext().subject;
  if (!value) throw new Error('UNAUTHORIZED');
  return value;
}

function account(): { uid: string; nickname?: string; avatar?: string } {
  const user = currentUser();
  return { uid: subjectOf(user.uid), nickname: user.nickname, avatar: user.avatar };
}

function hints(
  title: string,
  options: { readOnly?: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean } = {},
) {
  return {
    title,
    readOnlyHint: options.readOnly ?? false,
    destructiveHint: options.destructive ?? false,
    idempotentHint: options.idempotent ?? false,
    openWorldHint: options.openWorld ?? false,
  };
}

const repoField = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .describe('仓库标识，支持 owner/repo、GitHub 仓库链接、.git 后缀或 git@github.com:owner/repo，例如 vercel/next.js');

const repoInput = z.object({ repo: repoField });

const watchStateInput = z.object({
  repo: repoField,
  paused: z.boolean().describe('true 暂停自动巡检，false 恢复自动巡检'),
});

const listUpdatesInput = z.object({
  repo: repoField.optional().describe('只看某个仓库的更新；不传表示全部监控中的仓库'),
  unread_only: z.boolean().optional().describe('是否只看未读更新，默认 false'),
  limit: z.number().int().min(1).max(50).optional().describe('最多返回多少条更新，默认 10'),
});

const getReleaseInput = z.object({
  id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('更新记录 ID，来自 dashboard 的 releases 或 list_updates 的 items'),
  repo: repoField.optional().describe('仓库标识；与 tag 一起使用定位指定版本'),
  tag: z.string().trim().min(1).max(120).optional().describe('版本标签，例如 v15.1.0；与 repo 一起使用'),
});

const markReadInput = z.object({
  release_ids: z
    .array(z.number().int().positive())
    .optional()
    .describe('要标记为已读的更新记录 ID 列表（优先级最高）'),
  repo: repoField.optional().describe('把该仓库在当前账号下的全部未读更新标为已读'),
  all: z.boolean().optional().describe('true 表示把当前账号的全部未读更新标为已读'),
});

const trendingInput = z.object({
  kind: z
    .enum(['repos', 'developers'])
    .optional()
    .describe('榜单类型：repos 为热门仓库，developers 为热门开发者，默认 repos'),
  since: z
    .enum(['daily', 'weekly', 'monthly'])
    .optional()
    .describe('时间范围：daily 今日、weekly 本周、monthly 本月，默认 daily'),
  language: z
    .string()
    .trim()
    .max(40)
    .optional()
    .describe('编程语言筛选，例如 typescript、python、go、rust、cpp；不传或 all 表示全部语言'),
  limit: z.number().int().min(1).max(25).optional().describe('最多返回的条目数，1-25，默认 25'),
});

/* ------------------------------------------------------------- tool messages */

function shortDate(iso: string): string {
  return iso.slice(0, 10);
}

function userMessage(user: AppUser): string {
  return `当前登录账号：${user.nickname ?? user.uid}（uid: ${user.uid}）`;
}

function dashboardMessage(data: Dashboard): string {
  const engine = data.engine.status === 'paused' ? '已暂停' : '运行中';
  const lines = [
    `账号 ${data.user.nickname ?? data.user.uid} 共监控 ${data.stats.repo_count} 个仓库（暂停 ${data.stats.paused_count} 个），未读更新 ${data.stats.unread_count} 条，近 7 天新增 ${data.stats.week_count} 条；后台巡检${engine}，间隔 ${data.engine.interval_seconds} 秒。`,
  ];
  const unread = data.releases.filter((item) => item.unread).slice(0, 8);
  if (unread.length > 0) {
    lines.push('未读更新（最多展示 8 条，更多请用 list_updates）：');
    for (const item of unread) {
      lines.push(`- ${item.repo} ${item.tag}（${shortDate(item.published_at)}）${item.html_url}`);
    }
  }
  return lines.join('\n');
}

function listUpdatesMessage(data: ListUpdatesResult): string {
  if (data.items.length === 0) {
    return data.total === 0 ? '没有符合条件的 Release 更新。' : '没有可展示的 Release 更新。';
  }
  const lines = [`共 ${data.total} 条更新（未读 ${data.unread} 条），展示最新 ${data.items.length} 条：`];
  for (const item of data.items) {
    lines.push(
      `- [${item.id}] ${item.repo} ${item.tag}${item.prerelease ? '（预发布）' : ''} · ${shortDate(item.published_at)} · ${item.unread ? '未读' : '已读'} · ${item.html_url}`,
    );
  }
  return lines.join('\n');
}

function releaseMessage(item: Release): string {
  const title = item.name ? `${item.tag} ${item.name}` : item.tag;
  return [
    `${item.repo} ${title}（${item.prerelease ? '预发布' : '正式版'}，${shortDate(item.published_at)}）`,
    item.html_url,
    item.unread ? '当前未读' : '已读',
    item.body ? `更新日志：\n${item.body}` : '该版本没有填写更新日志。',
  ].join('\n');
}

function lookupMessage(data: RepoLookup): string {
  const repo = data.repo;
  const latest = data.latest
    ? `最新版本 ${data.latest.tag}${data.latest.prerelease ? '（预发布）' : ''}，发布于 ${shortDate(data.latest.published_at)}：${data.latest.html_url}`
    : '该仓库暂未发布 Release';
  return [
    `${repo.full_name} · ${repo.language ?? '未知语言'} · ${repo.stars} stars`,
    repo.description ?? '暂无仓库描述',
    latest,
    data.watching ? '已在当前账号的监控列表中。' : '当前账号尚未监控该仓库。',
  ].join('\n');
}

function addWatchMessage(data: AddWatchResult): string {
  const latest = data.repo.latest
    ? `最新版本 ${data.repo.latest.tag}（${shortDate(data.repo.latest.published_at)}）`
    : '暂无 Release';
  if (data.already) {
    return `${data.repo.full_name} 已在监控列表中，无需重复添加；${latest}。`;
  }
  return `已开始监控 ${data.repo.full_name}，同步 ${data.releases} 条历史 Release；${latest}。`;
}

function removeWatchMessage(data: RemoveWatchResult): string {
  return data.removed
    ? `已移除 ${data.repo}，不再巡检；历史更新记录仍保留。`
    : `${data.repo} 不在监控列表中，无需移除。`;
}

function watchStateMessage(data: WatchStateResult): string {
  return data.paused ? `已暂停 ${data.repo} 的自动巡检。` : `已恢复 ${data.repo} 的自动巡检。`;
}

function checkResultMessage(data: CheckResult): string {
  const parts = [`已检查 ${data.checked} 个仓库，新发现 ${data.new_releases} 条 Release`];
  if (data.failed > 0) {
    parts.push(`${data.failed} 个仓库巡检失败${data.error ? `：${data.error}` : ''}`);
  }
  return `${parts.join('，')}。`;
}

function readResultMessage(data: ReadResult): string {
  return data.marked > 0 ? `已将 ${data.marked} 条更新标记为已读。` : '没有需要标记为已读的未读更新。';
}

function trendingMessage(data: Trending): string {
  const kindLabel = data.kind === 'developers' ? '热门开发者' : '热门仓库';
  const sinceLabel = data.since === 'daily' ? '今日' : data.since === 'weekly' ? '本周' : '本月';
  const scope = data.language === 'all' ? '全部语言' : data.language;
  const lines = [`GitHub ${sinceLabel}${kindLabel}（${scope}）${data.stale ? '，数据可能不是最新' : ''}：`];
  if (data.kind === 'repos') {
    for (const item of data.repos) {
      lines.push(
        `${item.rank}. ${item.full_name}（+${item.period_stars} stars / 共 ${item.stars}，${item.language ?? '未知语言'}）${item.description ? ` — ${item.description}` : ''}`,
      );
    }
  } else {
    for (const item of data.developers) {
      lines.push(
        `${item.rank}. @${item.login}${item.name ? `（${item.name}）` : ''}${item.popular_repo ? ` — ${item.popular_repo.full_name}` : ''}`,
      );
    }
  }
  if (data.repos.length === 0 && data.developers.length === 0) lines.push('榜单暂无数据。');
  return lines.join('\n');
}

export default defineApp({
  name: 'github-monitor',
  state: stateSchema,
  initial,
  message: state => state.message,
  tools: {
    current_user: {
      description: '读取当前登录的 TRAE 账号信息（uid、昵称、头像）。',
      output: userSchema,
      annotations: hints('读取当前账号', { readOnly: true, idempotent: true }),
      message: result => userMessage(result as unknown as AppUser),
      run: currentUser,
    },
    dashboard: {
      description:
        '读取当前账号的监控总览：监控中的仓库、最新版本与完整更新日志、未读数量、近 30 天发版节奏与后台巡检状态。只需筛选更新记录时优先用 list_updates。',
      output: dashboardSchema,
      annotations: hints('读取监控总览', { readOnly: true, idempotent: true }),
      message: result => dashboardMessage(result as unknown as Dashboard),
      async run() {
        return getDashboard(account());
      },
    },
    list_updates: {
      description:
        '按条件查询监控仓库的 Release 更新记录（按发布时间倒序），支持只看未读、限定仓库与限制返回条数；每条包含更新日志摘要，完整日志用 get_release 查看。',
      input: listUpdatesInput,
      output: listUpdatesResultSchema,
      annotations: hints('查询更新记录', { readOnly: true, idempotent: true }),
      message: result => listUpdatesMessage(result as unknown as ListUpdatesResult),
      async run(input) {
        const parsed = listUpdatesInput.parse(input);
        return listUpdates(account().uid, parsed);
      },
    },
    get_release: {
      description:
        '读取某一条 Release 的完整信息与完整更新日志。可传更新记录 id，或同时传 repo 和 tag 定位；仅对当前账号监控中的仓库生效。',
      input: getReleaseInput,
      output: releaseSchema,
      annotations: hints('查看更新详情', { readOnly: true, idempotent: true }),
      message: result => releaseMessage(result as unknown as Release),
      async run(input) {
        const parsed = getReleaseInput.parse(input);
        if (parsed.id === undefined && !(parsed.repo && parsed.tag)) {
          throw new Error('请提供更新记录 id，或同时提供 repo 和 tag');
        }
        return getRelease(account().uid, parsed);
      },
    },
    lookup_repo: {
      description:
        '在添加监控前预览一个 GitHub 仓库：仓库描述、主要语言、Star 数、最新 Release，以及当前账号是否已监控。只读，不会写入监控列表。',
      input: repoInput,
      output: repoLookupSchema,
      annotations: hints('预览 GitHub 仓库', { readOnly: true, idempotent: true, openWorld: true }),
      message: result => lookupMessage(result as unknown as RepoLookup),
      async run(input) {
        const { repo } = repoInput.parse(input);
        return lookupRepo(repo, account().uid);
      },
    },
    add_watch: {
      description:
        '添加一个 GitHub 仓库到监控列表并立即同步最近 Release。支持 owner/repo、仓库链接、.git 后缀或 git@github.com 地址；已监控时不重复添加（already=true）。',
      input: repoInput,
      output: addWatchResultSchema,
      annotations: hints('添加监控仓库', { idempotent: true, openWorld: true }),
      message: result => addWatchMessage(result as unknown as AddWatchResult),
      async run(input) {
        const { repo } = repoInput.parse(input);
        return addWatch(account(), repo);
      },
    },
    remove_watch: {
      description:
        '从监控列表移除一个仓库并停止巡检，已同步的历史版本记录仍保留。返回规范化后的仓库全名与是否实际移除（removed）。',
      input: repoInput,
      output: removeWatchResultSchema,
      annotations: hints('移除监控仓库', { destructive: true, idempotent: true }),
      message: result => removeWatchMessage(result as unknown as RemoveWatchResult),
      async run(input) {
        const { repo } = repoInput.parse(input);
        return removeWatch(account().uid, repo);
      },
    },
    set_watch_state: {
      description: '暂停或恢复某个已监控仓库的自动巡检。仓库不在监控列表时会返回错误。',
      input: watchStateInput,
      output: watchStateSchema,
      annotations: hints('暂停或恢复巡检', { idempotent: true }),
      message: result => watchStateMessage(result as unknown as WatchStateResult),
      async run(input) {
        const parsed = watchStateInput.parse(input);
        const repo = await setPaused(account().uid, parsed.repo, parsed.paused);
        return { repo, paused: parsed.paused };
      },
    },
    check_updates: {
      description:
        '立即巡检当前账号监控中且未暂停的全部仓库，拉取新发布的 Release 并写入更新记录，返回检查数量、新发现版本数、失败数量与失败原因。',
      output: checkResultSchema,
      annotations: hints('立即巡检新版本', { openWorld: true }),
      message: result => checkResultMessage(result as unknown as CheckResult),
      async run() {
        return checkUserRepos(account().uid);
      },
    },
    mark_read: {
      description:
        '将更新标记为已读，三种方式选择一种使用（优先级 release_ids > repo > all）：指定 release_ids 列表；指定 repo 清除该仓库全部未读；all=true 清除当前账号全部未读。返回本次实际新标记的数量。',
      input: markReadInput,
      output: readResultSchema,
      annotations: hints('标记更新已读', { idempotent: true }),
      message: result => readResultMessage(result as unknown as ReadResult),
      async run(input) {
        const parsed = markReadInput.parse(input);
        const uid = account().uid;
        if (parsed.release_ids && parsed.release_ids.length > 0) {
          return { marked: await markRead(uid, parsed.release_ids) };
        }
        if (parsed.repo) {
          return { marked: await markAllRead(uid, parsed.repo) };
        }
        if (parsed.all) {
          return { marked: await markAllRead(uid) };
        }
        throw new Error('请至少指定 release_ids、repo 或 all: true 之一');
      },
    },
    github_trending: {
      description:
        '读取 GitHub 趋势热榜：当前最受关注的热门仓库或热门开发者，可按今日/本周/本月与编程语言筛选，最多返回 25 条。',
      input: trendingInput,
      output: trendingSchema,
      annotations: hints('读取 GitHub 热榜', { readOnly: true, idempotent: true, openWorld: true }),
      message: result => trendingMessage(result as unknown as Trending),
      async run(input) {
        const { limit, ...query } = trendingInput.parse(input);
        const data = await fetchTrending(query);
        if (limit === undefined) return data;
        return {
          ...data,
          repos: data.repos.slice(0, limit),
          developers: data.developers.slice(0, limit),
        };
      },
    },
  },
  ui: {
    title: 'Github-Monitor',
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
      '/api/trending',
      respond(async () => {
        const query = getAppContext().request.query;
        return fetchTrending({
          kind: typeof query.kind === 'string' ? query.kind : undefined,
          since: typeof query.since === 'string' ? query.since : undefined,
          language: typeof query.language === 'string' ? query.language : undefined,
        });
      }),
    );

    app.get(
      '/api/lookup',
      respond(async (uid) => {
        const repo = getAppContext().request.query.repo;
        if (typeof repo !== 'string' || repo.length === 0) {
          throw new GitHubError('not_found', '请输入仓库名称或链接');
        }
        return lookupRepo(repo, uid);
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
        return removeWatch(uid, repo);
      }),
    );

    app.post(
      '/api/watches/state',
      respond(async (uid) => {
        const body = bodyOf(getAppContext().request);
        const repo = typeof body.repo === 'string' ? body.repo : '';
        if (repo.length === 0) {
          throw new GitHubError('not_found', '缺少仓库名称');
        }
        const paused = Boolean(body.paused);
        const canonical = await setPaused(uid, repo, paused);
        return { repo: canonical, paused };
      }),
    );

    app.post('/api/check', respond(async (uid) => checkUserRepos(uid)));

    app.post(
      '/api/read',
      respond(async (uid) => {
        const body = bodyOf(getAppContext().request);
        if (Array.isArray(body.release_ids) && body.release_ids.length > 0) {
          const ids = body.release_ids.filter((item): item is number => typeof item === 'number');
          return { marked: await markRead(uid, ids) };
        }
        if (typeof body.repo === 'string' && body.repo.length > 0) {
          return { marked: await markAllRead(uid, body.repo) };
        }
        if (body.all) return { marked: await markAllRead(uid) };
        return { marked: 0 };
      }),
    );
  },
});
