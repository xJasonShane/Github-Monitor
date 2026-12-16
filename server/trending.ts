import {
  trendingLanguages,
  type Trending,
  type TrendingDeveloper,
  type TrendingKind,
  type TrendingRepo,
  type TrendingSince,
} from '../shared/schema.js';
import { GitHubError } from './github.js';

const SITE = 'https://github.com';
const CACHE_TTL_MS = 5 * 60 * 1000;
const LANGUAGE_SLUGS: Record<string, string> = {
  cpp: 'c++',
  csharp: 'c%23',
};

interface TrendingQuery {
  kind: TrendingKind;
  since: TrendingSince;
  language: string;
}

interface CacheEntry {
  data: Trending;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export interface TrendingInput {
  kind?: string;
  since?: string;
  language?: string;
}

export function resolveTrendingKind(raw?: string): TrendingKind {
  return raw === 'developers' ? 'developers' : 'repos';
}

export function resolveTrendingSince(raw?: string): TrendingSince {
  return raw === 'weekly' || raw === 'monthly' ? raw : 'daily';
}

export function resolveTrendingLanguage(raw?: string): string {
  const input = (raw ?? 'all').trim().toLowerCase();
  if (!input || input === 'all') return 'all';
  const match = trendingLanguages.find(
    (item) => item.value === input || item.label.toLowerCase() === input,
  );
  if (!match) {
    const options = trendingLanguages
      .filter((item) => item.value !== 'all')
      .map((item) => item.value)
      .join('、');
    throw new GitHubError('not_found', `暂不支持语言「${raw}」，可选：${options}`);
  }
  return match.value;
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    hellip: '…',
    mdash: '—',
    ndash: '–',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    middot: '·',
    copy: '©',
    reg: '®',
    trade: '™',
  };
  return value
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_all, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (all, name: string) => named[name.toLowerCase()] ?? all);
}

function cleanText(html: string): string {
  return decodeEntities(html.replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCount(text: string): number {
  const match = /\d[\d,]*/.exec(text);
  if (!match) return 0;
  const value = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(value) ? value : 0;
}

export function parseTrendingRepos(html: string): TrendingRepo[] {
  const chunks = html.split('<article class="Box-row"').slice(1);
  const repos: TrendingRepo[] = [];
  for (const chunk of chunks) {
    const end = chunk.indexOf('</article>');
    const block = end >= 0 ? chunk.slice(0, end) : chunk;

    const nameMatch = /<h2[^>]*>[\s\S]*?href="\/([^"/]+)\/([^"/]+)"/.exec(block);
    if (!nameMatch) continue;
    const owner = nameMatch[1];
    const name = nameMatch[2];
    const fullName = `${owner}/${name}`;

    const descMatch = /<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(block);
    const langMatch = /itemprop="programmingLanguage"[^>]*>([^<]+)</.exec(block);
    const colorMatch = /repo-language-color[^>]*style="background-color:\s*([^";]+)/.exec(block);
    const starsMatch = /href="\/[^"]+\/stargazers"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    const forksMatch = /href="\/[^"]+\/forks"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    const periodMatch = /float-sm-right">([\s\S]*?)<\/span>/.exec(block);

    const builtBy: Array<{ login: string; avatar_url: string | null }> = [];
    const builtPattern = /href="\/([^"/]+)"[^>]*><img[^>]*src="([^"]+)"/g;
    let builtMatch = builtPattern.exec(block);
    while (builtMatch && builtBy.length < 5) {
      builtBy.push({ login: builtMatch[1], avatar_url: decodeEntities(builtMatch[2]) });
      builtMatch = builtPattern.exec(block);
    }

    const color = colorMatch ? colorMatch[1].trim() : null;
    repos.push({
      rank: repos.length + 1,
      full_name: fullName,
      owner,
      avatar_url: `${SITE}/${owner}.png?size=80`,
      description: descMatch ? cleanText(descMatch[1]) || null : null,
      language: langMatch ? cleanText(langMatch[1]) || null : null,
      language_color: color && /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : null,
      stars: parseCount(starsMatch ? cleanText(starsMatch[1]) : ''),
      forks: parseCount(forksMatch ? cleanText(forksMatch[1]) : ''),
      period_stars: parseCount(periodMatch ? cleanText(periodMatch[1]) : ''),
      html_url: `${SITE}/${fullName}`,
      built_by: builtBy,
    });
  }
  return repos;
}

export function parseTrendingDevelopers(html: string): TrendingDeveloper[] {
  const chunks = html.split('<article class="Box-row d-flex"').slice(1);
  const developers: TrendingDeveloper[] = [];
  for (const chunk of chunks) {
    const idMatch = /id="pa-([^"]+)"/.exec(chunk);
    if (!idMatch) continue;
    const login = idMatch[1];
    const nameMatch = /<h1[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/.exec(chunk);
    const avatarMatch = /<img[^>]+src="([^"]+)"/.exec(chunk);
    const popularMatch =
      /Popular repo[\s\S]*?<h1[^>]*>[\s\S]*?href="\/([^"/]+)\/([^"/]+)"[\s\S]*?<div class="f6 color-fg-muted mt-1">([\s\S]*?)<\/div>/.exec(
        chunk,
      );

    developers.push({
      rank: developers.length + 1,
      login,
      name: nameMatch ? cleanText(nameMatch[1]) || null : null,
      avatar_url: avatarMatch
        ? decodeEntities(avatarMatch[1])
        : `${SITE}/${encodeURIComponent(login)}.png?size=160`,
      profile_url: `${SITE}/${login}`,
      popular_repo: popularMatch
        ? {
            full_name: `${popularMatch[1]}/${popularMatch[2]}`,
            description: cleanText(popularMatch[3]) || null,
            html_url: `${SITE}/${popularMatch[1]}/${popularMatch[2]}`,
          }
        : null,
    });
  }
  return developers;
}

function buildUrl(query: TrendingQuery): string {
  const slug = query.language === 'all' ? '' : (LANGUAGE_SLUGS[query.language] ?? query.language);
  const base =
    query.kind === 'developers'
      ? slug
        ? `/trending/developers/${slug}`
        : '/trending/developers'
      : slug
        ? `/trending/${slug}`
        : '/trending';
  return `${SITE}${base}?since=${query.since}`;
}

async function loadHtml(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Github-Monitor)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
  } catch {
    throw new GitHubError('network', '无法连接 GitHub，请稍后重试');
  }
  if (response.status === 403 || response.status === 429) {
    throw new GitHubError('rate_limited', 'GitHub 暂时限制了请求频率，请稍后再试');
  }
  if (!response.ok) {
    throw new GitHubError('network', `GitHub 返回 ${response.status}`);
  }
  return response.text();
}

export async function fetchTrending(input: TrendingInput): Promise<Trending> {
  const kind = resolveTrendingKind(input.kind);
  const since = resolveTrendingSince(input.since);
  const language = resolveTrendingLanguage(input.language);
  const key = `${kind}:${since}:${language}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  try {
    const html = await loadHtml(buildUrl({ kind, since, language }));
    const repos = kind === 'repos' ? parseTrendingRepos(html) : [];
    const developers = kind === 'developers' ? parseTrendingDevelopers(html) : [];
    const data: Trending = {
      kind,
      since,
      language,
      fetched_at: new Date().toISOString(),
      stale: false,
      repos,
      developers,
    };
    cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  } catch (error) {
    if (cached) return { ...cached.data, stale: true };
    throw error;
  }
}
