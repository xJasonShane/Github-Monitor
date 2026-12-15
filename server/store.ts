import {
  type AddWatchResult,
  type Dashboard,
  type Release,
  type WatchedRepo,
} from '../shared/schema.js';
import { insert, patch, remove, select } from './db.js';
import {
  fetchReleases,
  fetchRepo,
  GitHubError,
  parseRepoInput,
  type GhRelease,
  type GhRepo,
  type RepoInput,
} from './github.js';

export interface RepoRow {
  id: number;
  full_name: string;
  owner: string;
  name: string;
  description: string | null;
  language: string | null;
  stars: number;
  avatar_url: string | null;
  html_url: string;
  etag: string | null;
  last_checked_at: string | null;
  last_error: string | null;
}

interface ReleaseRow {
  id: number;
  repo_id: number;
  tag: string;
  name: string | null;
  body: string | null;
  html_url: string;
  prerelease: boolean;
  author: string | null;
  published_at: string;
}

interface WatchRow {
  repo_id: number;
  paused: boolean;
  repo: RepoRow;
}

interface ReadRow {
  release_id: number;
}

const REPO_COLUMNS = 'id,full_name,owner,name,description,language,stars,avatar_url,html_url,etag,last_checked_at,last_error';
const RELEASE_COLUMNS = 'id,repo_id,tag,name,body,html_url,prerelease,author,published_at';

function encode(value: string): string {
  return encodeURIComponent(value);
}

export async function ensureUser(uid: string, nickname?: string, avatar?: string): Promise<void> {
  await insert(
    'gm_users?on_conflict=uid',
    [{ uid, nickname: nickname ?? null, avatar: avatar ?? null, updated_at: new Date().toISOString() }],
    'resolution=merge-duplicates,return=minimal',
  );
}

async function watchRows(uid: string): Promise<WatchRow[]> {
  return select<WatchRow[]>(
    `gm_watches?uid=eq.${encode(uid)}&select=repo_id,paused,repo:gm_repos(${REPO_COLUMNS})&order=created_at.desc`,
  );
}

export async function listRepoIds(uid: string): Promise<number[]> {
  const rows = await select<Array<{ repo_id: number }>>(`gm_watches?uid=eq.${encode(uid)}&select=repo_id`);
  return rows.map((row) => row.repo_id);
}

async function releaseRows(repoIds: number[], limit = 80): Promise<ReleaseRow[]> {
  if (repoIds.length === 0) return [];
  return select<ReleaseRow[]>(
    `gm_releases?repo_id=in.(${repoIds.join(',')})&select=${RELEASE_COLUMNS}&order=published_at.desc&limit=${limit}`,
  );
}

async function readIds(uid: string): Promise<Set<number>> {
  const rows = await select<ReadRow[]>(`gm_reads?uid=eq.${encode(uid)}&select=release_id`);
  return new Set(rows.map((row) => row.release_id));
}

function toRelease(row: ReleaseRow, fullName: string, avatar: string | null, read: Set<number>): Release {
  return {
    id: row.id,
    repo_id: row.repo_id,
    repo: fullName,
    avatar_url: avatar,
    tag: row.tag,
    name: row.name,
    body: row.body,
    html_url: row.html_url,
    prerelease: row.prerelease,
    author: row.author,
    published_at: row.published_at,
    unread: !read.has(row.id),
  };
}

export async function getDashboard(user: { uid: string; nickname?: string; avatar?: string }): Promise<Dashboard> {
  await ensureUser(user.uid, user.nickname, user.avatar);
  const watches = await watchRows(user.uid);
  const repoIds = watches.map((watch) => watch.repo_id);
  const [releases, read] = await Promise.all([releaseRows(repoIds), readIds(user.uid)]);

  const repoMap = new Map<number, WatchRow>();
  for (const watch of watches) repoMap.set(watch.repo_id, watch);

  const latestByRepo = new Map<number, ReleaseRow>();
  for (const row of releases) {
    if (!latestByRepo.has(row.repo_id)) latestByRepo.set(row.repo_id, row);
  }

  const repos: WatchedRepo[] = watches
    .filter((watch) => Boolean(watch.repo))
    .map((watch) => {
      const latest = latestByRepo.get(watch.repo_id);
      return {
        id: watch.repo.id,
        full_name: watch.repo.full_name,
        description: watch.repo.description,
        language: watch.repo.language,
        stars: watch.repo.stars ?? 0,
        avatar_url: watch.repo.avatar_url,
        html_url: watch.repo.html_url,
        paused: watch.paused,
        last_checked_at: watch.repo.last_checked_at,
        last_error: watch.repo.last_error,
        latest: latest
          ? { tag: latest.tag, published_at: latest.published_at, prerelease: latest.prerelease }
          : null,
      };
    });

  const items = releases.map((row) => {
    const watch = repoMap.get(row.repo_id);
    const repo = watch?.repo;
    return toRelease(row, repo?.full_name ?? 'unknown', repo?.avatar_url ?? null, read);
  });

  const now = Date.now();
  const week = 7 * 24 * 60 * 60 * 1000;
  const weekCount = items.filter((item) => now - Date.parse(item.published_at) <= week).length;
  const prevWeekCount = items.filter((item) => {
    const age = now - Date.parse(item.published_at);
    return age > week && age <= week * 2;
  }).length;
  const pausedCount = repos.filter((repo) => repo.paused).length;

  const daily: Array<{ day: string; count: number }> = [];
  for (let index = 29; index >= 0; index -= 1) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - index);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    daily.push({
      day: start.toISOString().slice(0, 10),
      count: items.filter((item) => {
        const time = Date.parse(item.published_at);
        return time >= start.getTime() && time < end.getTime();
      }).length,
    });
  }

  const engineState = pollerState();
  return {
    user,
    engine: {
      status: repos.length > 0 && pausedCount === repos.length ? 'paused' : 'live',
      interval_seconds: engineState.intervalSeconds,
      next_check_at: engineState.nextCheckAt,
      last_check_at: engineState.lastCheckAt,
    },
    stats: {
      repo_count: repos.length,
      unread_count: items.filter((item) => item.unread).length,
      week_count: weekCount,
      prev_week_count: prevWeekCount,
      paused_count: pausedCount,
    },
    repos,
    releases: items,
    daily,
  };
}

async function upsertRepo(gh: GhRepo, etag: string | null): Promise<RepoRow> {
  const now = new Date().toISOString();
  const [owner, name] = gh.full_name.split('/');
  const rows = await insert<RepoRow[]>(
    'gm_repos?on_conflict=full_name',
    [
      {
        full_name: gh.full_name,
        owner,
        name,
        description: gh.description,
        language: gh.language,
        stars: gh.stargazers_count,
        avatar_url: gh.avatar_url,
        html_url: gh.html_url,
        etag,
        last_checked_at: now,
        last_error: null,
        updated_at: now,
      },
    ],
    'resolution=merge-duplicates,return=representation',
  );
  return rows[0];
}

function ghFromRow(row: RepoRow): GhRepo {
  return {
    full_name: row.full_name,
    description: row.description,
    language: row.language,
    stargazers_count: row.stars ?? 0,
    html_url: row.html_url,
    avatar_url: row.avatar_url,
  };
}

/**
 * Repository metadata is cached in the database, so GitHub is asked at most
 * once per repository instead of on every add or preview.
 */
async function repoMeta(parsed: RepoInput): Promise<GhRepo> {
  const rows = await select<RepoRow[]>(
    `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=${REPO_COLUMNS}&limit=1`,
  );
  const cached = rows[0];
  if (cached) return ghFromRow(cached);
  return fetchRepo(parsed);
}

async function storeReleases(repoId: number, releases: GhRelease[]): Promise<void> {  if (releases.length === 0) return;
  await insert(
    'gm_releases?on_conflict=repo_id,tag',
    releases.map((item) => ({
      repo_id: repoId,
      tag: item.tag,
      name: item.name,
      body: item.body,
      html_url: item.html_url,
      prerelease: item.prerelease,
      author: item.author,
      published_at: item.published_at,
    })),
    'resolution=ignore-duplicates,return=minimal',
  );
}

async function markReleasesRead(uid: string, releaseIds: number[]): Promise<void> {
  if (releaseIds.length === 0) return;
  await insert(
    'gm_reads?on_conflict=uid,release_id',
    releaseIds.map((releaseId) => ({ uid, release_id: releaseId })),
    'resolution=merge-duplicates,return=minimal',
  );
}

async function reposOfReleases(repoId: number): Promise<ReleaseRow[]> {
  return select<ReleaseRow[]>(
    `gm_releases?repo_id=eq.${repoId}&select=${RELEASE_COLUMNS}&order=published_at.desc&limit=20`,
  );
}

export async function addWatch(
  user: { uid: string; nickname?: string; avatar?: string },
  repoInput: string,
): Promise<AddWatchResult> {
  const parsed = parseRepoInput(repoInput);
  const gh = await repoMeta(parsed);
  const listing = await fetchReleases(gh.full_name);
  const releases = listing.notModified ? [] : listing.releases;
  const etag = listing.notModified ? null : listing.etag;
  const repo = await upsertRepo(gh, etag);
  await storeReleases(repo.id, releases);

  await ensureUser(user.uid, user.nickname, user.avatar);

  const existing = await select<Array<{ repo_id: number }>>(
    `gm_watches?uid=eq.${encode(user.uid)}&repo_id=eq.${repo.id}&select=repo_id`,
  );
  const already = existing.length > 0;
  if (!already) {
    await insert('gm_watches', [{ uid: user.uid, repo_id: repo.id }], 'return=minimal');
    const stored = await reposOfReleases(repo.id);
    const older = stored.slice(1).map((row) => row.id);
    await markReleasesRead(user.uid, older);
  }

  const stored = await reposOfReleases(repo.id);
  const latest = stored[0];
  return {
    repo: {
      id: repo.id,
      full_name: repo.full_name,
      description: repo.description,
      language: repo.language,
      stars: repo.stars ?? 0,
      avatar_url: repo.avatar_url,
      html_url: repo.html_url,
      paused: false,
      last_checked_at: repo.last_checked_at,
      last_error: repo.last_error,
      latest: latest
        ? { tag: latest.tag, published_at: latest.published_at, prerelease: latest.prerelease }
        : null,
    },
    releases: stored.length,
    already,
  };
}

export type RepoLookup = {
  repo: {
    full_name: string;
    description: string | null;
    language: string | null;
    stars: number;
    avatar_url: string | null;
    html_url: string;
  };
  latest: {
    tag: string;
    name: string | null;
    published_at: string;
    prerelease: boolean;
    html_url: string;
  } | null;
};

export async function lookupRepo(input: string): Promise<RepoLookup> {
  const parsed = parseRepoInput(input);
  const gh = await repoMeta(parsed);
  const listing = await fetchReleases(gh.full_name);
  const releases = listing.notModified ? [] : listing.releases;
  const latest = releases[0];
  return {
    repo: {
      full_name: gh.full_name,
      description: gh.description,
      language: gh.language,
      stars: gh.stargazers_count,
      avatar_url: gh.avatar_url,
      html_url: gh.html_url,
    },
    latest: latest
      ? {
          tag: latest.tag,
          name: latest.name,
          published_at: latest.published_at,
          prerelease: latest.prerelease,
          html_url: latest.html_url,
        }
      : null,
  };
}

export async function removeWatch(uid: string, fullName: string): Promise<void> {  const parsed = parseRepoInput(fullName);
  const repos = await select<Array<{ id: number }>>(
    `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=id`,
  );
  const repo = repos[0];
  if (!repo) return;
  await remove(`gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}`);
}

export async function setPaused(uid: string, fullName: string, paused: boolean): Promise<void> {
  const parsed = parseRepoInput(fullName);
  const repos = await select<Array<{ id: number }>>(
    `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=id`,
  );
  const repo = repos[0];
  if (!repo) throw new GitHubError('not_found', '该仓库不在监控列表中');
  await patch(`gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}`, { paused });
}

export async function markRead(uid: string, releaseIds: number[]): Promise<void> {
  const owned = await select<Array<{ id: number }>>(
    `gm_releases?id=in.(${releaseIds.join(',')})&select=id`,
  );
  await markReleasesRead(uid, owned.map((row) => row.id));
}

export async function markAllRead(uid: string): Promise<number> {
  const repoIds = await listRepoIds(uid);
  const [releases, read] = await Promise.all([releaseRows(repoIds, 200), readIds(uid)]);
  const unread = releases.filter((row) => !read.has(row.id)).map((row) => row.id);
  await markReleasesRead(uid, unread);
  return unread.length;
}

export interface ActiveRepo {
  id: number;
  full_name: string;
  etag: string | null;
}

export async function activeRepos(): Promise<ActiveRepo[]> {
  const rows = await select<Array<{ repo_id: number; paused: boolean; repo: RepoRow }>>(
    'gm_watches?select=repo_id,paused,repo:gm_repos(id,full_name,etag)',
  );
  const seen = new Map<number, ActiveRepo>();
  for (const row of rows) {
    if (row.paused || !row.repo) continue;
    seen.set(row.repo_id, { id: row.repo.id, full_name: row.repo.full_name, etag: row.repo.etag });
  }
  return [...seen.values()];
}

export async function pollRepo(repo: ActiveRepo): Promise<'fresh' | 'unchanged'> {
  const now = new Date().toISOString();
  try {
    const listing = await fetchReleases(repo.full_name, repo.etag);
    if (listing.notModified) {
      await patch(`gm_repos?id=eq.${repo.id}`, { last_checked_at: now, last_error: null });
      return 'unchanged';
    }
    await storeReleases(repo.id, listing.releases);
    await patch(`gm_repos?id=eq.${repo.id}`, {
      etag: listing.etag,
      last_checked_at: now,
      last_error: null,
      updated_at: now,
    });
    return 'fresh';
  } catch (error) {
    const message = error instanceof GitHubError ? error.message : '巡检失败';
    await patch(`gm_repos?id=eq.${repo.id}`, { last_checked_at: now, last_error: message });
    throw error;
  }
}

export async function checkUserRepos(uid: string): Promise<{ checked: number; error: string | null }> {
  const watches = await watchRows(uid);
  const targets = watches
    .filter((watch) => !watch.paused && watch.repo)
    .map((watch) => ({ id: watch.repo.id, full_name: watch.repo.full_name, etag: watch.repo.etag }));
  let checked = 0;
  let error: string | null = null;
  for (const repo of targets) {
    try {
      await pollRepo(repo);
      checked += 1;
    } catch (failure) {
      error = failure instanceof GitHubError ? failure.message : '巡检失败';
    }
  }
  return { checked, error };
}

/* ------------------------------------------------------------------ poller */

interface PollerStatus {
  intervalSeconds: number;
  nextCheckAt: string | null;
  lastCheckAt: string | null;
}

const INTERVAL_SECONDS = 300;
let pollerTimer: ReturnType<typeof setInterval> | null = null;
let lastCheckAt: string | null = null;
let nextCheckAt: string | null = null;
let running = false;

export function pollerState(): PollerStatus {
  return { intervalSeconds: INTERVAL_SECONDS, nextCheckAt, lastCheckAt };
}

function schedule(): void {
  nextCheckAt = new Date(Date.now() + INTERVAL_SECONDS * 1000).toISOString();
}

export async function runPollCycle(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const repos = await activeRepos();
    let failed = 0;
    for (const repo of repos) {
      try {
        await pollRepo(repo);
      } catch {
        // The failure is recorded on the repository row and surfaced in the UI.
        failed += 1;
      }
    }
    if (failed > 0) console.error('[github-monitor] poll failures', failed);
    lastCheckAt = new Date().toISOString();
  } catch (error) {
    // Database not ready yet; the next cycle retries.
    console.error('[github-monitor] poll cycle failed', error instanceof Error ? error.message : 'unknown');
  } finally {
    running = false;
    schedule();
  }
}

export function startPoller(): void {
  if (pollerTimer) return;
  schedule();
  pollerTimer = setInterval(() => {
    void runPollCycle();
  }, INTERVAL_SECONDS * 1000);
  pollerTimer.unref?.();
  setTimeout(() => {
    void runPollCycle();
  }, 8000).unref?.();
}

/** Startup evidence for the runtime log: managed database and release feed reachability. */
export async function selfCheck(): Promise<void> {
  try {
    await select('gm_repos?select=id&limit=1');
    console.log('[github-monitor] database reachable');
  } catch (error) {
    console.error('[github-monitor] database unavailable', error instanceof Error ? error.message : 'unknown');
  }
  try {
    const response = await fetch('https://github.com/vercel/next.js/releases.atom', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Github-Monitor)' },
    });
    console.log('[github-monitor] release feed status', response.status);
  } catch {
    console.error('[github-monitor] release feed unreachable');
  }
}
