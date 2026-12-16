import type { MountedApp } from '@byted-trae/trae-app-kit/web';
import type {
  AddWatchResult,
  CheckResult,
  Dashboard,
  ReadResult,
  RemoveWatchResult,
  RepoLookup,
  Trending,
  TrendingKind,
  TrendingSince,
  WatchStateResult,
} from '../shared/schema.js';

export type { CheckResult, RemoveWatchResult, RepoLookup } from '../shared/schema.js';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const FRIENDLY: Record<string, string> = {
  UNAUTHORIZED: '登录状态已失效，请重新登录',
  DATABASE_UNAVAILABLE: '数据服务尚未就绪，请稍后重试',
  DATABASE_REQUEST_FAILED: '数据读写失败，请稍后重试',
};

function friendly(message: string, status: number): string {
  return FRIENDLY[message] ?? message;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

export function createApi(client: MountedApp) {
  const host = client.mode === 'host';

  async function read<T>(path: string, tool: string, args: Record<string, unknown> = {}): Promise<T> {
    try {
      return await client.read<T>({ path, tool, arguments: args });
    } catch (error) {
      const status = typeof (error as { status?: unknown }).status === 'number'
        ? Number((error as { status: number }).status)
        : 0;
      throw new ApiError(status === 401 ? 'UNAUTHORIZED' : '读取失败，请重试', status);
    }
  }

  async function tool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) {
      const content = Array.isArray(result.content) ? result.content : [];
      const first = content.find((item) => item.type === 'text') as { text?: string } | undefined;
      throw new ApiError(friendly(first?.text ?? '操作失败', 500), 500);
    }
    return (result.structuredContent ?? {}) as T;
  }

  async function write<T>(
    path: string,
    method: 'POST' | 'DELETE',
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    if (host) return tool<T>(toolName, args);
    let response: Response;
    try {
      response = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
    } catch {
      throw new ApiError('网络连接失败，请重试', 0);
    }
    if (!response.ok) {
      const message = await readError(response);
      throw new ApiError(friendly(message, response.status), response.status);
    }
    return (await response.json()) as T;
  }

  async function readJson<T>(path: string, toolName: string, args: Record<string, unknown>): Promise<T> {
    if (host) return tool<T>(toolName, args);
    let response: Response;
    try {
      response = await fetch(path, { credentials: 'same-origin' });
    } catch {
      throw new ApiError('网络连接失败，请重试', 0);
    }
    if (!response.ok) {
      const message = await readError(response);
      throw new ApiError(friendly(message, response.status), response.status);
    }
    return (await response.json()) as T;
  }

  return {
    me: () => read<{ uid: string; nickname?: string; avatar?: string }>('/api/me', 'current_user'),
    dashboard: () => read<Dashboard>('/api/dashboard', 'dashboard'),
    lookup: (repo: string) =>
      readJson<RepoLookup>(`/api/lookup?repo=${encodeURIComponent(repo)}`, 'lookup_repo', { repo }),
    addWatch: (repo: string) => write<AddWatchResult>('/api/watches', 'POST', 'add_watch', { repo }),
    removeWatch: (repo: string) =>
      write<RemoveWatchResult>('/api/watches', 'DELETE', 'remove_watch', { repo }),
    setPaused: (repo: string, paused: boolean) =>
      write<WatchStateResult>('/api/watches/state', 'POST', 'set_watch_state', { repo, paused }),
    check: () => write<CheckResult>('/api/check', 'POST', 'check_updates', {}),
    markRead: (releaseIds: number[]) =>
      write<ReadResult>('/api/read', 'POST', 'mark_read', { release_ids: releaseIds }),
    markAllRead: () => write<ReadResult>('/api/read', 'POST', 'mark_read', { all: true }),
    trending: (params: { kind: TrendingKind; since: TrendingSince; language: string }) => {
      const query = new URLSearchParams(params).toString();
      return readJson<Trending>(`/api/trending?${query}`, 'github_trending', params);
    },
  };
}

export type Api = ReturnType<typeof createApi>;
