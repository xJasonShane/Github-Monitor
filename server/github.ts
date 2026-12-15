export interface RepoInput {
  fullName: string;
  owner: string;
  name: string;
}

export interface GhRepo {
  full_name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  html_url: string;
  avatar_url: string | null;
}

export interface GhRelease {
  tag: string;
  name: string | null;
  body: string | null;
  html_url: string;
  prerelease: boolean;
  author: string | null;
  published_at: string;
}

export type GitHubFailure = 'not_found' | 'rate_limited' | 'network';

export class GitHubError extends Error {
  readonly kind: GitHubFailure;
  constructor(kind: GitHubFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

const API = 'https://api.github.com';
const SEGMENT = /^[A-Za-z0-9._-]+$/;

/** Accepts owner/repo, https URLs, `.git` suffixes and `git@github.com:owner/repo`. */
export function parseRepoInput(raw: string): RepoInput {
  let value = raw.trim();
  if (!value) throw new GitHubError('not_found', '请输入仓库名称或链接');

  value = value.replace(/^git@github\.com:/i, '').replace(/^github\.com\//i, '');
  value = value.replace(/^https?:\/\/(www\.)?github\.com\//i, '');
  value = value.replace(/[?#].*$/, '');
  value = value.replace(/\.git$/i, '');
  value = value.replace(/\/+$/, '');

  const parts = value.split('/').filter(Boolean);
  if (parts.length < 2) throw new GitHubError('not_found', '格式应为 owner/repo，例如 vercel/next.js');
  const [owner, name] = parts;
  if (!SEGMENT.test(owner) || !SEGMENT.test(name)) {
    throw new GitHubError('not_found', '仓库名只能包含字母、数字、点、下划线和连字符');
  }
  return { owner, name, fullName: `${owner}/${name}` };
}

async function callGitHub<T>(
  path: string,
  etag?: string | null,
): Promise<{ notModified: true } | { notModified: false; data: T; etag: string | null }> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Github-Monitor',
  };
  if (etag) headers['If-None-Match'] = etag;

  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { headers });
  } catch {
    throw new GitHubError('network', '无法连接 GitHub API');
  }
  if (response.status === 304) return { notModified: true };
  if (response.status === 404) throw new GitHubError('not_found', '仓库不存在或已私有');
  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || response.status === 429) {
      throw new GitHubError('rate_limited', 'GitHub API 请求过于频繁');
    }
  }
  if (!response.ok) throw new GitHubError('network', `GitHub API 返回 ${response.status}`);
  const data = (await response.json()) as T;
  return { notModified: false, data, etag: response.headers.get('etag') };
}

export async function fetchRepo(input: RepoInput): Promise<GhRepo> {
  const result = await callGitHub<{
    full_name: string;
    description: string | null;
    language: string | null;
    stargazers_count: number;
    html_url: string;
    owner?: { avatar_url?: string };
  }>(`/repos/${input.owner}/${input.name}`);
  if (result.notModified) throw new GitHubError('network', 'GitHub API 无响应内容');
  const data = result.data;
  return {
    full_name: data.full_name,
    description: data.description,
    language: data.language,
    stargazers_count: data.stargazers_count ?? 0,
    html_url: data.html_url,
    avatar_url: data.owner?.avatar_url ?? null,
  };
}

export async function fetchReleases(
  fullName: string,
  etag?: string | null,
): Promise<{ notModified: true } | { notModified: false; releases: GhRelease[]; etag: string | null }> {
  const result = await callGitHub<
    Array<{
      tag_name: string;
      name: string | null;
      body: string | null;
      html_url: string;
      prerelease: boolean;
      published_at: string | null;
      created_at: string | null;
      author?: { login?: string } | null;
    }>
  >(`/repos/${fullName}/releases?per_page=10`, etag);
  if (result.notModified) return { notModified: true };
  const releases = result.data
    .filter((item) => Boolean(item.tag_name))
    .map<GhRelease>((item) => ({
      tag: item.tag_name,
      name: item.name,
      body: item.body,
      html_url: item.html_url,
      prerelease: Boolean(item.prerelease),
      author: item.author?.login ?? null,
      published_at: item.published_at ?? item.created_at ?? new Date().toISOString(),
    }));
  return { notModified: false, releases, etag: result.etag };
}
