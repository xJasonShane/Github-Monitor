import {
  type AddWatchResult,
  type CheckResult,
  type Dashboard,
  type ListUpdatesResult,
  type Release,
  type RemoveWatchResult,
  type RepoLookup,
  type UpdateItem,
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

/** Stores unseen releases and returns how many rows were actually inserted. */
async function storeReleases(repoId: number, releases: GhRelease[]): Promise<number> {
  if (releases.length === 0) return 0;
  const rows = await insert<ReleaseRow[]>(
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
    'resolution=ignore-duplicates,return=representation',
  );
  return Array.isArray(rows) ? rows.length : 0;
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

export async function lookupRepo(input: string, uid?: string): Promise<RepoLookup> {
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
    watching: uid ? await isWatching(uid, gh.full_name) : false,
  };
}

async function isWatching(uid: string, fullName: string): Promise<boolean> {
  const rows = await select<Array<{ repo: { full_name: string } | null }>>(
    `gm_watches?uid=eq.${encode(uid)}&select=repo:gm_repos(full_name)`,
  );
  return rows.some((row) => row.repo?.full_name === fullName);
}

export async function removeWatch(uid: string, fullName: string): Promise<RemoveWatchResult> {
  const parsed = parseRepoInput(fullName);
  const repos = await select<Array<{ id: number }>>(
    `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=id`,
  );
  const repo = repos[0];
  if (!repo) return { repo: parsed.fullName, removed: false };
  const existing = await select<Array<{ repo_id: number }>>(
    `gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}&select=repo_id`,
  );
  if (existing.length === 0) return { repo: parsed.fullName, removed: false };
  await remove(`gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}`);
  return { repo: parsed.fullName, removed: true };
}

export async function setPaused(uid: string, fullName: string, paused: boolean): Promise<string> {
  const parsed = parseRepoInput(fullName);
  const repos = await select<Array<{ id: number; full_name: string }>>(
    `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=id,full_name`,
  );
  const repo = repos[0];
  if (!repo) throw new GitHubError('not_found', '该仓库不在监控列表中');
  const existing = await select<Array<{ repo_id: number }>>(
    `gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}&select=repo_id`,
  );
  if (existing.length === 0) throw new GitHubError('not_found', '该仓库不在监控列表中');
  await patch(`gm_watches?uid=eq.${encode(uid)}&repo_id=eq.${repo.id}`, { paused });
  return repo.full_name;
}

/** Marks specific releases as read; only releases of the account's watched repos count. */
export async function markRead(uid: string, releaseIds: number[]): Promise<number> {
  if (releaseIds.length === 0) return 0;
  const repoIds = await listRepoIds(uid);
  if (repoIds.length === 0) return 0;
  const owned = await select<Array<{ id: number }>>(
    `gm_releases?id=in.(${releaseIds.join(',')})&repo_id=in.(${repoIds.join(',')})&select=id`,
  );
  if (owned.length === 0) return 0;
  const read = await readIds(uid);
  const fresh = owned.map((row) => row.id).filter((id) => !read.has(id));
  await markReleasesRead(uid, fresh);
  return fresh.length;
}

export async function markAllRead(uid: string, repo?: string): Promise<number> {
  let repoIds = await listRepoIds(uid);
  if (repo !== undefined) {
    const parsed = parseRepoInput(repo);
    const repos = await select<Array<{ id: number }>>(
      `gm_repos?full_name=eq.${encode(parsed.fullName)}&select=id&limit=1`,
    );
    const target = repos[0];
    if (!target || !repoIds.includes(target.id)) {
      throw new GitHubError('not_found', `仓库 ${parsed.fullName} 不在监控列表中`);
    }
    repoIds = [target.id];
  }
  const [releases, read] = await Promise.all([releaseRows(repoIds, 200), readIds(uid)]);
  const unread = releases.filter((row) => !read.has(row.id)).map((row) => row.id);
  await markReleasesRead(uid, unread);
  return unread.length;
}

const NOTES_LIMIT = 400;

function summarizeNotes(body: string | null): string {
  if (!body) return '';
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > NOTES_LIMIT ? `${text.slice(0, NOTES_LIMIT)}…` : text;
}

function watchedRepoMap(watches: WatchRow[]): Map<number, RepoRow> {
  const map = new Map<number, RepoRow>();
  for (const watch of watches) {
    if (watch.repo) map.set(watch.repo_id, watch.repo);
  }
  return map;
}

export interface UpdateFilter {
  repo?: string;
  unread_only?: boolean;
  limit?: number;
}

export async function listUpdates(uid: string, filter: UpdateFilter): Promise<ListUpdatesResult> {
  const watches = await watchRows(uid);
  const repoMap = watchedRepoMap(watches);

  let repoIds = [...repoMap.keys()];
  if (filter.repo) {
    const parsed = parseRepoInput(filter.repo);
    repoIds = repoIds.filter((id) => repoMap.get(id)?.full_name === parsed.fullName);
  }

  const [rows, read] = await Promise.all([releaseRows(repoIds, 200), readIds(uid)]);
  const mapped: UpdateItem[] = rows.map((row) => {
    const repo = repoMap.get(row.repo_id);
    const release = toRelease(row, repo?.full_name ?? 'unknown', repo?.avatar_url ?? null, read);
    return {
      id: release.id,
      repo: release.repo,
      tag: release.tag,
      name: release.name,
      notes: summarizeNotes(release.body),
      html_url: release.html_url,
      prerelease: release.prerelease,
      published_at: release.published_at,
      unread: release.unread,
    };
  });
  const filtered = filter.unread_only ? mapped.filter((item) => item.unread) : mapped;
  return {
    total: filtered.length,
    unread: filtered.filter((item) => item.unread).length,
    items: filtered.slice(0, filter.limit ?? 10),
  };
}

export interface ReleaseQuery {
  id?: number;
  repo?: string;
  tag?: string;
}

export async function getRelease(uid: string, query: ReleaseQuery): Promise<Release> {
  const watches = await watchRows(uid);
  const repoMap = watchedRepoMap(watches);

  let rows: ReleaseRow[] = [];
  if (query.id !== undefined) {
    rows = await select<ReleaseRow[]>(
      `gm_releases?id=eq.${query.id}&select=${RELEASE_COLUMNS}&limit=1`,
    );
  } else if (query.repo && query.tag) {
    const parsed = parseRepoInput(query.repo);
    const target = [...repoMap.values()].find((repo) => repo.full_name === parsed.fullName);
    if (target) {
      rows = await select<ReleaseRow[]>(
        `gm_releases?repo_id=eq.${target.id}&tag=eq.${encode(query.tag)}&select=${RELEASE_COLUMNS}&limit=1`,
      );
    }
  }

  const row = rows[0];
  const repo = row ? repoMap.get(row.repo_id) : undefined;
  if (!row || !repo) {
    throw new GitHubError(
      'not_found',
      '未找到对应的 Release 记录，请确认仓库在监控列表中且已同步该版本',
    );
  }
  const read = await readIds(uid);
  return toRelease(row, repo.full_name, repo.avatar_url, read);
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

export async function pollRepo(
  repo: ActiveRepo,
): Promise<{ status: 'fresh' | 'unchanged'; new_releases: number }> {
  const now = new Date().toISOString();
  try {
    const listing = await fetchReleases(repo.full_name, repo.etag);
    if (listing.notModified) {
      await patch(`gm_repos?id=eq.${repo.id}`, { last_checked_at: now, last_error: null });
      return { status: 'unchanged', new_releases: 0 };
    }
    const added = await storeReleases(repo.id, listing.releases);
    await patch(`gm_repos?id=eq.${repo.id}`, {
      etag: listing.etag,
      last_checked_at: now,
      last_error: null,
      updated_at: now,
    });
    return { status: 'fresh', new_releases: added };
  } catch (error) {
    const message = error instanceof GitHubError ? error.message : '巡检失败';
    await patch(`gm_repos?id=eq.${repo.id}`, { last_checked_at: now, last_error: message });
    throw error;
  }
}

export async function checkUserRepos(uid: string): Promise<CheckResult> {
  const watches = await watchRows(uid);
  const targets = watches
    .filter((watch) => !watch.paused && watch.repo)
    .map((watch) => ({ id: watch.repo.id, full_name: watch.repo.full_name, etag: watch.repo.etag }));
  let checked = 0;
  let newReleases = 0;
  let failed = 0;
  let error: string | null = null;
  for (const repo of targets) {
    try {
      const result = await pollRepo(repo);
      checked += 1;
      newReleases += result.new_releases;
    } catch (failure) {
      failed += 1;
      error = failure instanceof GitHubError ? failure.message : '巡检失败';
    }
  }
  return { checked, new_releases: newReleases, failed, error };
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
