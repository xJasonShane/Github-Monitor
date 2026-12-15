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
const SITE = 'https://github.com';
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const PRE_RELEASE = /-(alpha|beta|rc|canary|next|pre|preview|dev|snapshot|nightly|experimental|insiders?)([.-]?\d+)?/i;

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

async function mapStatus(status: number, what: string): Promise<never> {
  if (status === 404) throw new GitHubError('not_found', `${what}不存在或已私有`);
  if (status === 403 || status === 429) {
    throw new GitHubError('rate_limited', 'GitHub 暂时限制了请求频率');
  }
  throw new GitHubError('network', `GitHub 返回 ${status}`);
}

/* ------------------------------------------------------------ repo metadata */

/**
 * Repository metadata is requested at most once per repository: the row is
 * cached in the database afterwards. When the REST quota is exhausted this
 * degrades to the public repository page instead of failing the action.
 */
export async function fetchRepo(input: RepoInput): Promise<GhRepo> {
  const response = await safeFetch(`${API}/repos/${input.owner}/${input.name}`, {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  });
  if (response && response.ok) {
    const data = (await response.json()) as {
      full_name: string;
      description: string | null;
      language: string | null;
      stargazers_count: number;
      html_url: string;
      owner?: { avatar_url?: string };
    };
    return {
      full_name: data.full_name,
      description: data.description,
      language: data.language,
      stargazers_count: data.stargazers_count ?? 0,
      html_url: data.html_url,
      avatar_url: data.owner?.avatar_url ?? null,
    };
  }
  if (response?.status === 404) throw new GitHubError('not_found', '仓库不存在或已私有');
  return scrapeRepo(input);
}

async function safeFetch(url: string, headers: Record<string, string>): Promise<Response | null> {
  try {
    return await fetch(url, { headers: { 'User-Agent': 'Github-Monitor', ...headers } });
  } catch {
    return null;
  }
}

function metaContent(html: string, property: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']*)["']`,
    'i',
  );
  const reverse = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${property}["']`,
    'i',
  );
  const match = pattern.exec(html) ?? reverse.exec(html);
  return match ? decodeEntities(match[1]).trim() : null;
}

function cleanDescription(raw: string | null, fullName: string): string | null {
  if (!raw) return null;
  let text = raw;
  const prefix = new RegExp(`^GitHub\\s*-\\s*${fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i');
  text = text.replace(prefix, '');
  text = text.replace(/\s*Contribute to [\s\S]*?development by creating an account on GitHub\.?$/i, '');
  text = text.trim();
  if (!text || /^Contribute to /i.test(text)) return null;
  return text.slice(0, 260);
}

async function scrapeRepo(input: RepoInput): Promise<GhRepo> {
  const response = await safeFetch(`${SITE}/${input.owner}/${input.name}`, {
    Accept: 'text/html',
    'User-Agent': 'Mozilla/5.0 (compatible; Github-Monitor)',
  });
  if (!response) throw new GitHubError('network', '无法连接 GitHub');
  if (response.status === 404) throw new GitHubError('not_found', '仓库不存在或已私有');
  if (!response.ok) throw new GitHubError('network', `GitHub 返回 ${response.status}`);

  const html = await response.text();
  const canonical = metaContent(html, 'og:url')?.replace(/^https?:\/\/github\.com\//i, '') ?? null;
  const fullName = canonical && /^[^/]+\/[^/]+$/.test(canonical) ? canonical : input.fullName;
  const stars = Number(/"stargazerCount":(\d+)/.exec(html)?.[1] ?? 0);
  const language =
    /itemprop="programmingLanguage"[^>]*>([^<]{1,40})</i.exec(html)?.[1]?.trim() ??
    /"primaryLanguage":\{"name":"([^"]{1,40})"/i.exec(html)?.[1]?.trim() ??
    null;
  const owner = fullName.split('/')[0];

  return {
    full_name: fullName,
    description: cleanDescription(metaContent(html, 'description') ?? metaContent(html, 'og:description'), fullName),
    language,
    stargazers_count: Number.isFinite(stars) ? stars : 0,
    html_url: `${SITE}/${fullName}`,
    avatar_url: `${SITE}/${owner}.png?size=80`,
  };
}

/* ----------------------------------------------------------------- releases */

/**
 * Releases come from the public Atom feed of the repository. That endpoint is
 * served by github.com itself, so it does not consume the REST API quota that
 * is shared by every anonymous caller on the same egress IP.
 */
export async function fetchReleases(
  fullName: string,
  etag?: string | null,
): Promise<{ notModified: true } | { notModified: false; releases: GhRelease[]; etag: string | null }> {
  const headers: Record<string, string> = {
    Accept: 'application/atom+xml',
    'User-Agent': 'Mozilla/5.0 (compatible; Github-Monitor)',
  };
  if (etag) headers['If-None-Match'] = etag;

  const response = await safeFetch(`${SITE}/${fullName}/releases.atom`, headers);
  if (!response) throw new GitHubError('network', '无法连接 GitHub');
  if (response.status === 304) return { notModified: true };
  if (response.status === 404) throw new GitHubError('not_found', '仓库不存在或已私有');
  if (!response.ok) await mapStatus(response.status, '仓库');

  const xml = await response.text();
  return {
    notModified: false,
    releases: parseAtom(xml, fullName).slice(0, 10),
    etag: response.headers.get('etag'),
  };
}

export function parseAtom(xml: string, fullName: string): GhRelease[] {
  const releases: GhRelease[] = [];
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  for (const entry of entries) {
    const link = /<link[^>]+rel="alternate"[^>]+href="([^"]+)"/i.exec(entry)?.[1] ?? '';
    const id = /<id>([^<]+)<\/id>/i.exec(entry)?.[1] ?? '';
    const rawTitle = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(entry)?.[1] ?? '').trim();
    const updated = /<updated>([^<]+)<\/updated>/i.exec(entry)?.[1] ?? '';
    const content = /<content[^>]*>([\s\S]*?)<\/content>/i.exec(entry)?.[1] ?? '';

    let tag = link.split('/releases/tag/')[1] ?? '';
    tag = decodeURIComponent(tag);
    if (!tag) {
      const idTag = id.split('/').pop() ?? '';
      tag = idTag;
    }
    if (!tag) continue;

    const html = decodeEntities(content).trim();
    const name = rawTitle && rawTitle !== tag ? stripDecorations(rawTitle) : null;
    releases.push({
      tag,
      name,
      body: htmlToNotes(html),
      html_url: link || `${SITE}/${fullName}/releases/tag/${encodeURIComponent(tag)}`,
      prerelease: PRE_RELEASE.test(tag),
      author: null,
      published_at: updated || new Date().toISOString(),
    });
  }
  return releases;
}

function stripDecorations(value: string): string {
  return value.replace(/\s*[·|-]\s*Release$/i, '').trim();
}

/** Release notes arrive as HTML; convert them to the light markdown the UI renders. */
function htmlToNotes(html: string): string {
  if (!html) return '';
  const converted = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '\n## ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|tr|table|blockquote)>/gi, '\n')
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_all, href: string, label: string) =>
      `${label.trim()} ${href}`,
    )
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '$1')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(converted)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .slice(0, 12000);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_all, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
