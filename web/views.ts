import {
  trendingLanguages,
  type Dashboard,
  type Release,
  type Trending,
  type TrendingDeveloper,
  type TrendingKind,
  type TrendingRepo,
  type TrendingSince,
  type WatchedRepo,
} from '../shared/schema.js';
import {
  countdown,
  dayKey,
  dayLabel,
  escapeHtml,
  formatClock,
  formatCount,
  formatFull,
  greeting,
  icon,
  initials,
  preTag,
  relativeTime,
  renderChanges,
  renderHighlights,
  renderMarkdown,
  repoAvatar,
  stars,
  summaryOf,
  tagVersion,
  todayLabel,
} from './ui.js';
import type { RepoLookup } from './api.js';

export type Route = 'dashboard' | 'activity' | 'watchlist' | 'trending';
export type FeedFilter = 'all' | 'unread' | 'stable' | 'pre';
export type RepoFilter = 'all' | 'live' | 'paused';

export interface TrendingViewState {
  data: Trending | null;
  loading: boolean;
  error: string | null;
}

export interface PreviewState {
  key: string;
  loading: boolean;
  error: string | null;
  data: RepoLookup | null;
}

export type RhythmRange = 7 | 30;

export interface UiState {
  route: Route;
  feed: FeedFilter;
  repo: RepoFilter;
  rhythm: RhythmRange;
  search: string;
  drawerId: number | null;
  addOpen: boolean;
  addInput: string;
  addBusy: boolean;
  addError: string | null;
  preview: PreviewState | null;
  confirmRepo: string | null;
  paletteOpen: boolean;
  paletteQuery: string;
  notifyOpen: boolean;
  repoMenuOpen: boolean;
  navOpen: boolean;
  trendingKind: TrendingKind;
  trendingSince: TrendingSince;
  trendingLanguage: string;
  trendingLangOpen: boolean;
  monitorBusy: string | null;
}

export function createState(): UiState {
  return {
    route: 'dashboard',
    feed: 'all',
    repo: 'all',
    rhythm: 7,
    search: '',
    drawerId: null,
    addOpen: false,
    addInput: '',
    addBusy: false,
    addError: null,
    preview: null,
    confirmRepo: null,
    paletteOpen: false,
    paletteQuery: '',
    notifyOpen: false,
    repoMenuOpen: false,
    navOpen: false,
    trendingKind: 'repos',
    trendingSince: 'daily',
    trendingLanguage: 'all',
    trendingLangOpen: false,
    monitorBusy: null,
  };
}

/* ------------------------------------------------------------------ shell */

export function renderShell(data: Dashboard, state: UiState, trending: TrendingViewState): string {
  const unread = data.stats.unread_count;
  const nav = (route: Route, label: string, glyph: string, count?: number, hot = false) => `
    <button class="nav-item ${state.route === route ? 'on' : ''}" data-action="go" data-route="${route}">
      ${icon(glyph)}<span>${label}</span>
      ${typeof count === 'number' ? `<span class="count ${hot && count > 0 ? 'unread' : ''}">${count}</span>` : ''}
    </button>`;

  const paused = data.engine.status === 'paused';
  return `
  <div class="shell ${state.navOpen ? 'nav-open' : ''}">
    <div class="side-scrim" data-action="nav-close"></div>
    <aside class="sidebar">
      <div class="side-brand">
        <span class="brand-mark">${icon('pulse')}</span>
        <b>Github-Monitor</b>
      </div>
      <div class="side-label">工作区</div>
      ${nav('dashboard', '监控面板', 'grid')}
      ${nav('activity', '版本动态', 'pulse', unread, true)}
      ${nav('watchlist', '我的仓库', 'repo', data.stats.repo_count)}
      <div class="side-label">发现</div>
      ${nav('trending', '趋势热榜', 'flame')}
      <div class="side-user">
        <span class="avatar">${escapeHtml(initials(data.user.nickname ?? data.user.uid))}</span>
        <span>
          <b>${escapeHtml(data.user.nickname ?? 'TRAE 用户')}</b>
          <small>${escapeHtml(data.user.uid)}</small>
        </span>
        <button data-action="logout" title="退出登录" aria-label="退出登录">${icon('logout')}</button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="menu-btn" data-action="nav-open" aria-label="打开导航">${icon('menu')}</button>
        <button class="search" data-action="palette" aria-label="搜索">
          ${icon('search')}
          <input type="text" placeholder="搜索仓库、版本或更新日志…" readonly tabindex="-1" aria-hidden="true">
          <kbd>⌘K</kbd>
        </button>
        <div class="topbar-right">
          <span class="status-pill ${paused ? 'paused' : ''}"><i></i>${paused ? '监控已暂停' : '实时监控中'}</span>
          <button class="icon-btn" data-action="notify" aria-label="通知中心">
            ${icon('bell')}${unread > 0 ? '<i class="dot"></i>' : ''}
          </button>
          <button class="btn primary" data-action="open-add">${icon('plus')}添加仓库</button>
          ${state.notifyOpen ? renderNotify(data) : ''}
        </div>
      </header>
      <div class="content">${routeContent(data, state, trending)}</div>
    </div>
  </div>`;
}

function countdownElement(data: Dashboard): string {
  if (data.engine.status === 'paused') return '--:-- <small>恢复仓库后继续</small>';
  return `<span data-countdown="${escapeHtml(data.engine.next_check_at ?? '')}">${countdown(data.engine.next_check_at)}</span><small>后开始下一次巡检</small>`;
}

function routeContent(data: Dashboard, state: UiState, trending: TrendingViewState): string {
  if (state.route === 'activity') return activityPage(data, state);
  if (state.route === 'watchlist') return watchlistPage(data, state);
  if (state.route === 'trending') return trendingPage(data, state, trending);
  return dashboardPage(data, state);
}

/* -------------------------------------------------------------- dashboard */

function dashboardPage(data: Dashboard, state: UiState): string {
  const name = escapeHtml(data.user.nickname ?? '开发者');
  const unreadRepos = new Set(data.releases.filter((item) => item.unread).map((item) => item.repo)).size;
  const delta = data.stats.week_count - data.stats.prev_week_count;
  const spark = data.daily.map((day) => `<i class="${day.count > 0 ? 'on' : ''}" style="height:${Math.max(4, Math.min(22, day.count * 8))}px"></i>`).join('');
  const avatars = data.repos.slice(0, 4).map((repo) => repoAvatar(repo.avatar_url, repo.full_name.split('/')[1] ?? repo.full_name)).join('');

  return `
    <div class="page-head">
      <div>
        <div class="page-meta"><i class="dot-i"></i>${todayLabel()} <span>—</span> OVERVIEW</div>
        <h1 class="page-title">${greeting()}，${name}<span class="orange">.</span></h1>
        <p class="page-sub">${data.stats.repo_count > 0
          ? `${data.stats.repo_count} 个仓库正在被持续关注，${data.stats.unread_count} 条未读更新等待你的查阅。`
          : '还没有监控中的仓库，添加第一个仓库后会自动巡检它的每一次发版。'}</p>
      </div>
      <div class="page-aside">
        <span class="sync-pill">${icon('clock')}上次同步 <span data-relative="${escapeHtml(data.engine.last_check_at ?? '')}">${relativeTime(data.engine.last_check_at)}</span></span>
      </div>
    </div>

    <div class="metrics">
      <div class="metric">
        <div class="metric-top">监控仓库<span class="ico">${icon('repo')}</span></div>
        <div class="metric-value">${data.stats.repo_count}<small>个</small></div>
        <div class="metric-foot">
          <span class="avatars">${avatars || `<span class="more">${icon('plus')}</span>`}</span>
          <button data-action="go" data-route="watchlist">管理仓库 ${icon('arrow')}</button>
        </div>
      </div>
      <div class="metric unread">
        <div class="metric-top">未读更新<span class="ico">${icon('bell')}</span></div>
        <div class="metric-value">${data.stats.unread_count}<small>条待查阅</small></div>
        <div class="metric-foot">
          <span>来自 ${unreadRepos} 个仓库</span>
          <button data-action="see-unread">查看全部 ${icon('arrow')}</button>
        </div>
      </div>
      <div class="metric">
        <div class="metric-top">近 7 天发版<span class="ico">${icon('trend')}</span></div>
        <div class="metric-value">${data.stats.week_count}<small>次本周发布</small></div>
        <div class="metric-foot">
          <span>较前 7 天 ${delta >= 0 ? '+' : ''}${delta} 次</span>
          <span class="spark">${spark}</span>
        </div>
      </div>
      <div class="metric dark engine">
        <div class="metric-top">
          <i class="engine-dot"></i>后台巡检
          <span class="live-tag ${data.engine.status === 'paused' ? 'paused' : ''}">${data.engine.status === 'paused' ? 'PAUSED' : 'LIVE'}</span>
        </div>
        <div class="engine-timer">${countdownElement(data)}</div>
        <div class="metric-foot">
          <span>上次检查 <span data-relative="${escapeHtml(data.engine.last_check_at ?? '')}">${relativeTime(data.engine.last_check_at)}</span></span>
          <button data-action="check" title="立即巡检" aria-label="立即巡检">${icon('refresh')}</button>
        </div>
      </div>
    </div>

    <div class="dashboard-feed">
      ${feedSection(data, state)}
    </div>`;
}

function filteredReleases(data: Dashboard, state: UiState): Release[] {
  return data.releases.filter((item) => {
    if (state.feed === 'unread' && !item.unread) return false;
    if (state.feed === 'stable' && item.prerelease) return false;
    if (state.feed === 'pre' && !item.prerelease) return false;
    return true;
  });
}

function feedSection(data: Dashboard, state: UiState): string {
  const unread = data.releases.filter((item) => item.unread).length;
  const stable = data.releases.filter((item) => !item.prerelease).length;
  const pre = data.releases.filter((item) => item.prerelease).length;
  const items = filteredReleases(data, state);
  const segmented = (current: FeedFilter, counts: Record<FeedFilter, number>) => `
    <div class="segmented">
      ${(['all', 'unread', 'stable', 'pre'] as FeedFilter[])
        .map((key) => {
          const label = { all: '全部', unread: '未读', stable: '稳定版', pre: '预发布' }[key];
          return `<button class="${current === key ? 'on' : ''}" data-action="feed" data-value="${key}">${label}<em>${counts[key]}</em></button>`;
        })
        .join('')}
    </div>`;

  let body: string;
  if (data.repos.length === 0) {
    body = `<div class="empty">
      <h3>还没有监控任何仓库</h3>
      <p>添加你关心的开源仓库，新版本发布时会在这里置顶出现，并附上版本号、更新日志与原文链接。</p>
      <button class="btn primary" data-action="open-add">${icon('plus')}添加监控仓库</button>
    </div>`;
  } else if (items.length === 0) {
    body = `<div class="empty"><h3>这个筛选下没有更新</h3><p>切换到「全部」看看其他版本的发布记录。</p></div>`;
  } else {
    body = `<div class="feed">${items.slice(0, 8).map((release) => releaseCard(release)).join('')}</div>`;
  }

  return `
    <div class="section-head">
      <h2>最新更新</h2><span class="count">${data.releases.length}</span>
      ${segmented(state.feed, { all: data.releases.length, unread, stable, pre })}
    </div>
    ${body}`;
}

interface RhythmDay {
  key: string;
  count: number;
  weekday: string;
  date: string;
  today: boolean;
}

function rhythmSeries(data: Dashboard, range: RhythmRange): {
  days: RhythmDay[];
  peak: number;
  total: number;
  peakLabel: string;
  delta: number | null;
} {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = dayKey(new Date().toISOString());
  const window = data.daily.slice(-range);
  const previous = data.daily.slice(-range * 2, -range);
  const days = window.map<RhythmDay>((item) => {
    const date = new Date(`${item.day}T00:00:00`);
    return {
      key: item.day,
      count: item.count,
      weekday: weekdays[date.getDay()],
      date: `${date.getMonth() + 1}/${date.getDate()}`,
      today: item.day === today,
    };
  });
  const peak = Math.max(1, ...days.map((day) => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const peakItem = days.find((day) => day.count === peak && peak > 0);
  const delta = previous.length === range
    ? total - previous.reduce((sum, day) => sum + day.count, 0)
    : null;
  return { days, peak, total, peakLabel: peakItem ? (range === 7 ? peakItem.weekday : peakItem.date) : '—', delta };
}

function rhythmBars(data: Dashboard, state: UiState, scale: number): string {
  const range = state.rhythm;
  const { days, peak } = rhythmSeries(data, range);
  const dense = range > 7;
  return `<div class="rhythm-chart ${dense ? 'dense' : ''}">
    <div class="rhythm-grid">
      ${days
        .map(
          (day) => `<div class="rhythm-col ${day.count > 0 ? 'has' : ''} ${day.today ? 'today' : ''}" title="${day.date} · 发布 ${day.count} 次">
            ${dense ? '' : `<span class="rhythm-value">${day.count > 0 ? day.count : ''}</span>`}
            <span class="rhythm-bar" style="height:${Math.max(6, Math.round((day.count / peak) * scale))}px"></span>
            ${dense ? '' : `<span class="rhythm-day">${day.weekday}</span><span class="rhythm-date">${day.date}</span>`}
          </div>`,
        )
        .join('')}
    </div>
    ${dense ? `<div class="rhythm-axis"><span>${days[0]?.date ?? ''}</span><span>${days[Math.floor(days.length / 2)]?.date ?? ''}</span><span>${days[days.length - 1]?.date ?? ''}</span></div>` : ''}
  </div>`;
}

function rhythmPanel(data: Dashboard, state: UiState): string {
  const { total, peak, peakLabel, delta } = rhythmSeries(data, state.rhythm);
  const average = (total / state.rhythm).toFixed(1);
  return `
  <div class="aside-card rhythm-panel">
    <div class="aside-head">
      <h3>发版节奏</h3><span class="count">${total} 次</span>
      <div class="segmented rhythm-range">
        <button class="${state.rhythm === 7 ? 'on' : ''}" data-action="rhythm" data-value="7">7 日</button>
        <button class="${state.rhythm === 30 ? 'on' : ''}" data-action="rhythm" data-value="30">30 日</button>
      </div>
    </div>
    ${rhythmBars(data, state, 92)}
    <div class="rhythm-stats">
      <span>合计 <b>${total}</b> 次</span>
      <span>日均 <b>${average}</b> 次</span>
      <span>峰值 <b>${peak}</b> 次${peak > 0 ? ` · ${peakLabel}` : ''}</span>
      ${delta === null ? '' : `<span>较前 ${state.rhythm} 天 <b class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${delta}</b> 次</span>`}
    </div>
  </div>`;
}

/* --------------------------------------------------------------- activity */

function activityPage(data: Dashboard, state: UiState): string {
  const query = state.search.trim().toLowerCase();
  const items = data.releases.filter((item) => {
    if (state.feed === 'unread' && !item.unread) return false;
    if (state.feed === 'stable' && item.prerelease) return false;
    if (state.feed === 'pre' && !item.prerelease) return false;
    if (query && !`${item.repo} ${item.tag} ${item.name ?? ''}`.toLowerCase().includes(query)) return false;
    return true;
  });

  const groups = new Map<string, Release[]>();
  for (const item of items) {
    const key = dayKey(item.published_at);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  const unread = data.releases.filter((item) => item.unread).length;
  const stable = data.releases.filter((item) => !item.prerelease).length;
  const pre = data.releases.filter((item) => item.prerelease).length;

  const timeline = [...groups.entries()]
    .map(
      ([key, list]) => `
      <div class="day-group">
        <div class="day-head"><b>${dayLabel(key)}</b><span>${String(list.length).padStart(2, '0')} RELEASES</span><i class="line"></i></div>
        <div class="timeline">
          ${list
            .map(
              (release) => `<div class="tl-item ${release.unread ? 'unread' : ''}">
                <div class="tl-time">${formatClock(release.published_at)}</div>
                ${releaseCard(release, true)}
              </div>`,
            )
            .join('')}
        </div>
      </div>`,
    )
    .join('');

  return `
    <div class="page-head">
      <div>
        <div class="page-meta"><i class="dot-i"></i>ACTIVITY <span>—</span> 版本时间线</div>
        <h1 class="page-title">版本动态<span class="orange">.</span></h1>
        <p class="page-sub">共 ${data.releases.length} 条发布记录，来自 ${data.stats.repo_count} 个监控仓库，按发布时间倒序排列。</p>
      </div>
      <div class="page-aside">
        <button class="btn secondary" data-action="mark-all" ${unread === 0 ? 'disabled' : ''}>${icon('check')}全部标为已读（${unread}）</button>
      </div>
    </div>

    <div class="filters">
      <span class="search">${icon('search')}<input type="text" data-role="search" placeholder="搜索版本、标题或仓库…" value="${escapeHtml(state.search)}"></span>
      ${repoSelect(data, state)}
      <div class="segmented">
        ${(['all', 'unread', 'stable', 'pre'] as FeedFilter[])
          .map((key) => {
            const label = { all: '全部', unread: '未读', stable: '稳定版', pre: '预发布' }[key];
            const counts = { all: data.releases.length, unread, stable, pre };
            return `<button class="${state.feed === key ? 'on' : ''}" data-action="feed" data-value="${key}">${label}<em>${counts[key]}</em></button>`;
          })
          .join('')}
      </div>
    </div>

    ${items.length === 0
      ? `<div class="empty" style="margin-top:18px"><h3>没有匹配的发布记录</h3><p>尝试调整搜索关键词或筛选条件。</p></div>`
      : timeline}`;
}

function repoSelect(data: Dashboard, state: UiState): string {
  const selected = data.repos.find((repo) => repo.full_name === state.search.trim());
  return `
  <div class="select-wrap ${state.repoMenuOpen ? 'open' : ''}">
    <button type="button" class="select" data-action="toggle-repo-menu" aria-haspopup="listbox" aria-expanded="${state.repoMenuOpen}">
      ${icon('repo')}
      <span class="select-label">${selected ? escapeHtml(selected.full_name) : '全部仓库'}</span>
      <span class="chev">${icon('chevron')}</span>
    </button>
    ${state.repoMenuOpen
      ? `<div class="select-menu" role="listbox">
          <button type="button" class="select-option ${selected ? '' : 'on'}" data-action="pick-repo" data-value="all">全部仓库</button>
          ${data.repos
            .map(
              (repo) => `<button type="button" class="select-option ${selected?.full_name === repo.full_name ? 'on' : ''}" data-action="pick-repo" data-value="${escapeHtml(repo.full_name)}">${escapeHtml(repo.full_name)}</button>`,
            )
            .join('')}
        </div>`
      : ''}
  </div>`;
}

/* -------------------------------------------------------------- watchlist */
function watchlistPage(data: Dashboard, state: UiState): string {
  const query = state.search.trim().toLowerCase();
  const repos = data.repos.filter((repo) => {
    if (state.repo === 'live' && repo.paused) return false;
    if (state.repo === 'paused' && !repo.paused) return false;
    if (query && !`${repo.full_name} ${repo.description ?? ''}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const live = data.repos.filter((repo) => !repo.paused).length;

  const cards = repos.map((repo) => watchCard(repo)).join('');
  return `
    <div class="page-head">
      <div>
        <div class="page-meta"><i class="dot-i"></i>WATCHLIST <span>—</span> 仓库管理</div>
        <h1 class="page-title">我的仓库<span class="orange">.</span></h1>
        <p class="page-sub">共 ${data.stats.repo_count} 个仓库，${live} 个正在监控${data.stats.paused_count > 0 ? `，${data.stats.paused_count} 个已暂停` : ''}。</p>
      </div>
      <div class="page-tools">
        <span class="search">${icon('search')}<input type="text" data-role="search" placeholder="搜索仓库名称、语言或描述…" value="${escapeHtml(state.search)}"></span>
        <div class="segmented">
          <button class="${state.repo === 'all' ? 'on' : ''}" data-action="repo-filter" data-value="all">全部</button>
          <button class="${state.repo === 'live' ? 'on' : ''}" data-action="repo-filter" data-value="live">监控中<em>${live}</em></button>
          <button class="${state.repo === 'paused' ? 'on' : ''}" data-action="repo-filter" data-value="paused">已暂停<em>${data.stats.paused_count}</em></button>
        </div>
      </div>
    </div>

    ${rhythmPanel(data, state)}
    ${repoCards(repos.length, cards)}`;
}

function repoCards(count: number, cards: string): string {
  if (count === 0) {
    return `<div class="empty" style="margin-top:18px"><h3>没有匹配的仓库</h3><p>换个关键词，或从右上角「添加仓库」接入新的监控仓库。</p></div>`;
  }
  return `<div class="watch-grid">${cards}</div>`;
}

function watchCard(repo: WatchedRepo): string {
  return `
    <article class="watch-card">
      <div class="watch-top">
        ${repoAvatar(repo.avatar_url, repo.full_name.split('/')[1] ?? repo.full_name)}
        <div class="watch-title">
          <b>${escapeHtml(repo.full_name)}</b>
          <small>${escapeHtml(repo.description ?? '暂无仓库描述')}</small>
        </div>
        <span class="watch-state tag ${repo.paused ? 'pause' : 'ok'}">● ${repo.paused ? '已暂停' : '监控中'}</span>
      </div>
      <div class="watch-meta">
        ${repo.language ? `<span><i></i>${escapeHtml(repo.language)}</span>` : ''}
        <span>${icon('star')}${stars(repo.stars)}</span>
        <span>${icon('clock')}检查于 ${relativeTime(repo.last_checked_at)}</span>
      </div>
      <div class="watch-latest">
        <span class="ico">${icon('tag')}</span>
        <div>
          <em>最新版本</em>
          <span>${repo.latest ? escapeHtml(repo.latest.tag) : '暂无 Release'}</span>
        </div>
        ${repo.latest ? `${repo.latest.prerelease ? '<span class="tag pre">预发布</span>' : ''}<span class="when">${relativeTime(repo.latest.published_at)}</span>` : ''}
      </div>
      <div class="watch-actions">
        <button class="btn secondary sm" data-action="check-repo" data-repo="${escapeHtml(repo.full_name)}">${icon('refresh')}立即检查</button>
        <button class="btn ghost sm" data-action="toggle-pause" data-repo="${escapeHtml(repo.full_name)}" data-paused="${repo.paused}">${repo.paused ? icon('play') + '恢复监控' : icon('pause') + '暂停监控'}</button>
        <a class="btn ghost sm" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer noopener">GitHub ${icon('external')}</a>
        <button class="more" data-action="confirm-remove" data-repo="${escapeHtml(repo.full_name)}" aria-label="移除仓库">${icon('trash')}</button>
      </div>
      ${repo.last_error ? `<p class="err" style="color:var(--red-ink);font-size:10.5px;margin-top:6px">巡检异常：${escapeHtml(repo.last_error)}</p>` : ''}
    </article>`;
}

/* --------------------------------------------------------------- trending */

const TRENDING_SINCE_LABEL: Record<TrendingSince, string> = {
  daily: '今日',
  weekly: '本周',
  monthly: '本月',
};

function trendingPage(dashboard: Dashboard, state: UiState, view: TrendingViewState): string {
  const watched = new Set(dashboard.repos.map((repo) => repo.full_name));
  const languageLabel =
    trendingLanguages.find((item) => item.value === state.trendingLanguage)?.label ?? '全部语言';
  const sinceText = TRENDING_SINCE_LABEL[state.trendingSince];
  const kindText = state.trendingKind === 'repos' ? '热门仓库' : '热门开发者';
  const data = view.data;
  const fetched = data
    ? `更新于 <span data-relative="${escapeHtml(data.fetched_at)}">${relativeTime(data.fetched_at)}</span>${data.stale ? ' · 缓存' : ''}`
    : '正在读取热榜…';

  return `
    <div class="page-head">
      <div>
        <div class="page-meta"><i class="dot-i"></i>TRENDING <span>—</span> GITHUB 热榜</div>
        <h1 class="page-title">开源热榜<span class="orange">.</span></h1>
        <p class="page-sub">GitHub 当前最受关注的${kindText}，${languageLabel === '全部语言' ? '覆盖全部编程语言' : `聚焦 ${escapeHtml(languageLabel)}`}，按${sinceText}热度排序。</p>
      </div>
      <div class="page-aside">
        <span class="sync-pill">${icon('clock')}${fetched}</span>
        <button class="btn secondary sm" data-action="trending-refresh" ${view.loading ? 'disabled' : ''}>${icon('refresh')}${view.loading ? '加载中' : '刷新'}</button>
      </div>
    </div>

    <div class="trend-bar">
      <div class="trend-tabs" role="tablist" aria-label="热榜类型">
        <button class="trend-tab ${state.trendingKind === 'repos' ? 'on' : ''}" data-action="trending-kind" data-value="repos">${icon('repo')}仓库热榜</button>
        <button class="trend-tab ${state.trendingKind === 'developers' ? 'on' : ''}" data-action="trending-kind" data-value="developers">${icon('users')}开发者热榜</button>
      </div>
      <div class="segmented" role="tablist" aria-label="统计周期">
        ${(['daily', 'weekly', 'monthly'] as TrendingSince[])
          .map(
            (key) =>
              `<button class="${state.trendingSince === key ? 'on' : ''}" data-action="trending-since" data-value="${key}">${TRENDING_SINCE_LABEL[key]}</button>`,
          )
          .join('')}
      </div>
      ${trendingLanguageSelect(state, languageLabel)}
    </div>

    ${data?.stale
      ? `<div class="trend-note">${icon('clock')}GitHub 暂时无法访问，当前展示的是上一次成功获取的缓存数据。</div>`
      : ''}
    ${trendingBody(view, watched, state.monitorBusy)}`;
}

function trendingLanguageSelect(state: UiState, label: string): string {
  return `
  <div class="select-wrap trend-lang ${state.trendingLangOpen ? 'open' : ''}">
    <button type="button" class="select" data-action="toggle-trending-lang" aria-haspopup="listbox" aria-expanded="${state.trendingLangOpen}">
      <span class="select-label">${escapeHtml(label)}</span>
      <span class="chev">${icon('chevron')}</span>
    </button>
    ${state.trendingLangOpen
      ? `<div class="select-menu" role="listbox">
          ${trendingLanguages
            .map(
              (item) =>
                `<button type="button" class="select-option ${state.trendingLanguage === item.value ? 'on' : ''}" data-action="pick-trending-lang" data-value="${item.value}">${escapeHtml(item.label)}</button>`,
            )
            .join('')}
        </div>`
      : ''}
  </div>`;
}

function trendingBody(
  view: TrendingViewState,
  watched: Set<string>,
  monitorBusy: string | null,
): string {
  if (view.loading) {
    return `<div class="trend-list" aria-busy="true">${Array.from({ length: 5 })
      .map(() => '<div class="skeleton trend-skeleton"></div>')
      .join('')}</div>`;
  }
  if (view.error) {
    return `<div class="empty trend-empty">
      <h3>热榜暂时不可用</h3>
      <p>${escapeHtml(view.error)}</p>
      <button class="btn secondary" data-action="trending-refresh">${icon('refresh')}重新加载</button>
    </div>`;
  }
  const data = view.data;
  if (!data) return '';
  if (data.kind === 'repos') {
    if (data.repos.length === 0) {
      return `<div class="empty trend-empty"><h3>这个筛选下暂无热门仓库</h3><p>换一个时间范围或编程语言看看。</p></div>`;
    }
    return `<div class="trend-list">${data.repos
      .map((repo) =>
        trendingRepoCard(repo, data.since, watched.has(repo.full_name), monitorBusy === repo.full_name),
      )
      .join('')}</div>`;
  }
  if (data.developers.length === 0) {
    return `<div class="empty trend-empty"><h3>这个筛选下暂无热门开发者</h3><p>换一个时间范围或编程语言看看。</p></div>`;
  }
  return `<div class="trend-list">${data.developers.map((dev) => trendingDevCard(dev)).join('')}</div>`;
}

function trendingRankClass(rank: number): string {
  if (rank === 1) return 'top first';
  if (rank <= 3) return 'top';
  return '';
}

function trendingRepoCard(
  repo: TrendingRepo,
  since: TrendingSince,
  watching: boolean,
  busy: boolean,
): string {
  const color =
    repo.language_color && /^#[0-9a-fA-F]{3,8}$/.test(repo.language_color)
      ? repo.language_color
      : 'var(--line-strong)';
  const builtBy = repo.built_by
    .map((dev) => repoAvatar(dev.avatar_url, dev.login))
    .join('');
  return `
  <article class="trend-card">
    <span class="trend-rank ${trendingRankClass(repo.rank)}">${String(repo.rank).padStart(2, '0')}</span>
    <div class="trend-main">
      <div class="trend-head">
        ${repoAvatar(repo.avatar_url, repo.full_name.split('/')[1] ?? repo.full_name)}
        <a class="trend-name" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(repo.full_name)}</a>
        ${repo.language ? `<span class="tag lang-tag"><i class="lang-dot" style="background:${escapeHtml(color)}"></i>${escapeHtml(repo.language)}</span>` : ''}
      </div>
      <p class="trend-desc">${escapeHtml(repo.description ?? '暂无仓库描述')}</p>
      <div class="trend-meta">
        <span>${icon('star')}${stars(repo.stars)} stars</span>
        <span>${icon('fork')}${stars(repo.forks)} forks</span>
        ${builtBy ? `<span class="trend-built">Built by ${builtBy}</span>` : ''}
      </div>
    </div>
    <div class="trend-growth">
      <b>+${formatCount(repo.period_stars)}</b>
      <small>${TRENDING_SINCE_LABEL[since]} star 增长</small>
    </div>
    ${watching
      ? `<button class="btn sm trend-monitor done" data-action="go" data-route="watchlist" title="查看监控清单">${icon('check')}已监控</button>`
      : `<button class="btn secondary sm trend-monitor" data-action="monitor-trending" data-repo="${escapeHtml(repo.full_name)}" ${busy ? 'disabled' : ''}>${icon('plus')}${busy ? '添加中…' : '监控'}</button>`}
    <a class="trend-open" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer noopener" aria-label="在 GitHub 查看 ${escapeHtml(repo.full_name)}">${icon('external')}</a>
  </article>`;
}

function trendingDevCard(dev: TrendingDeveloper): string {
  const display = dev.name ?? dev.login;
  const repo = dev.popular_repo;
  return `
  <article class="trend-card dev">
    <span class="trend-rank ${trendingRankClass(dev.rank)}">${String(dev.rank).padStart(2, '0')}</span>
    <div class="trend-main">
      <div class="trend-head">
        ${repoAvatar(dev.avatar_url, display)}
        <div class="dev-name">
          <a class="trend-name" href="${escapeHtml(dev.profile_url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(display)}</a>
          <small>@${escapeHtml(dev.login)}</small>
        </div>
        <a class="dev-link" href="${escapeHtml(dev.profile_url)}" target="_blank" rel="noreferrer noopener">GitHub 主页 ${icon('external')}</a>
      </div>
      ${repo
        ? `<a class="dev-repo" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer noopener">
            <span class="ico">${icon('repo')}</span>
            <span class="dev-repo-body">
              <b>${escapeHtml(repo.full_name)}</b>
              <small>${escapeHtml(repo.description ?? '暂无仓库描述')}</small>
            </span>
            ${icon('arrow')}
          </a>`
        : '<p class="dev-empty">本周期暂无热门仓库</p>'}
    </div>
  </article>`;
}

/* ------------------------------------------------------------ release card */

function releaseCard(release: Release, compact = false): string {
  const title = escapeHtml(release.name ?? release.tag);
  const summary = escapeHtml(summaryOf(release.body)).slice(0, 180);
  return `
    <article class="rel-card ${release.unread ? 'unread' : ''}" data-action="open-release" data-id="${release.id}">
      <div class="rel-top">
        ${repoAvatar(release.avatar_url, release.repo.split('/')[1] ?? release.repo)}
        <span class="rel-repo">${escapeHtml(release.repo)}</span>
        <span style="font-family:var(--font-mono);font-size:9.5px;color:var(--faint)">${relativeTime(release.published_at)}</span>
        ${tagVersion(release.tag)}
        ${preTag(release.prerelease)}
        ${release.unread ? '<span class="tag new">NEW</span>' : ''}
      </div>
      <h3 class="rel-title">${title}</h3>
      ${compact ? '' : `<p class="rel-summary">${summary}</p>`}
      ${renderHighlights(release.body, compact ? 2 : 3)}
      <div class="rel-foot">
        <span class="who"><i>${icon('github')}</i><span>${release.author ? `由 ${escapeHtml(release.author)} 发布` : 'GitHub 公开发布'}</span></span>
        <span class="rel-actions">
          <a href="${escapeHtml(release.html_url)}" target="_blank" rel="noreferrer noopener" data-stop="1">Release ${icon('external')}</a>
          <a class="repo-link" href="https://github.com/${escapeHtml(release.repo)}" target="_blank" rel="noreferrer noopener" data-stop="1">仓库 ${icon('external')}</a>
          <button class="open" data-action="open-release" data-id="${release.id}">查看详情 ${icon('arrow')}</button>
        </span>
      </div>
    </article>`;
}

/* --------------------------------------------------------------- overlays */

function findRelease(data: Dashboard, id: number | null): Release | null {
  if (id === null) return null;
  return data.releases.find((item) => item.id === id) ?? null;
}

export function renderOverlay(data: Dashboard, state: UiState): string {
  if (state.drawerId !== null) {
    const release = findRelease(data, state.drawerId);
    if (release) return releaseDrawer(release);
  }
  if (state.confirmRepo) return confirmDialog(state.confirmRepo);
  if (state.addOpen) return addDialog(state);
  if (state.paletteOpen) return palette(data, state);
  return '';
}

function releaseDrawer(release: Release): string {
  return `
  <div class="drawer-scrim" data-action="close-overlay"></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label="更新详情">
    <header class="drawer-head">
      <span class="label">更新详情</span>
      <span class="grow"></span>
      <button class="icon-btn" data-action="copy-link" data-url="${escapeHtml(release.html_url)}" aria-label="复制链接">${icon('copy')}</button>
      <button class="icon-btn" data-action="close-overlay" aria-label="关闭">${icon('close')}</button>
    </header>
    <div class="drawer-body">
      <div class="drawer-repo">
        ${repoAvatar(release.avatar_url, release.repo.split('/')[1] ?? release.repo)}
        <span class="rel-repo">${escapeHtml(release.repo)}</span>
        ${tagVersion(release.tag)}
        ${preTag(release.prerelease)}
      </div>
      <h1>${escapeHtml(release.name ?? release.tag)}</h1>
      <div class="drawer-meta">
        <span>${icon('calendar')}${formatFull(release.published_at)}</span>
        <span>${icon('github')}${release.author ? `由 ${escapeHtml(release.author)} 发布` : 'GitHub 公开发布'}</span>
      </div>
      <div class="drawer-actions">
        <a class="btn primary" href="${escapeHtml(release.html_url)}" target="_blank" rel="noreferrer noopener">在 GitHub 查看 Release ${icon('external')}</a>
        <a class="btn secondary" href="https://github.com/${escapeHtml(release.repo)}" target="_blank" rel="noreferrer noopener">仓库主页 ${icon('external')}</a>
        <button class="btn ghost" data-action="copy-link" data-url="${escapeHtml(release.html_url)}">${icon('copy')}复制链接</button>
      </div>
      <section class="block">
        <span class="label">更新摘要</span>
        <p class="summary-text">${escapeHtml(summaryOf(release.body)).slice(0, 320)}</p>
      </section>
      <section class="block">
        <span class="label">重点变更</span>
        ${renderChanges(release.body, 5)}
      </section>
      <section class="block">
        <span class="label">完整更新日志</span>
        <div class="md-body">${renderMarkdown(release.body)}</div>
      </section>
    </div>
  </aside>`;
}

export function renderAddStatus(state: UiState): string {
  const hint = state.addError
    ? `<p class="hint err">${icon('alert')}${escapeHtml(state.addError)}</p>`
    : '<p class="hint">支持 owner/repo、完整链接、.git 后缀与 git@github.com 地址；填好后点右侧「检测」预览仓库与最新版本。</p>';

  const preview = state.preview;
  let previewHtml = '';
  if (preview?.loading) {
    previewHtml = `<div class="preview"><div class="preview-loading"><span class="spinner"></span>正在读取 GitHub 仓库信息…</div></div>`;
  } else if (preview?.error) {
    previewHtml = `<div class="preview"><div class="preview-loading err">${icon('alert')}<span>${escapeHtml(preview.error)}</span></div></div>`;
  } else if (preview?.data) {
    const repo = preview.data.repo;
    const latest = preview.data.latest;
    previewHtml = `
      <div class="preview">
        <div class="preview-head">
          ${repoAvatar(repo.avatar_url, repo.full_name.split('/')[1] ?? repo.full_name)}
          <div>
            <b>${escapeHtml(repo.full_name)}</b>
            <small>${escapeHtml(repo.description ?? '暂无仓库描述')}${repo.language ? ' · ' + escapeHtml(repo.language) : ''} · ${stars(repo.stars)} stars</small>
          </div>
        </div>
        <div class="preview-rel">
          <span class="ico">${icon('tag')}</span>
          ${latest ? `<span class="ver">${escapeHtml(latest.tag)}</span>${preTag(latest.prerelease)}<span class="when">${relativeTime(latest.published_at)}</span>` : '<span class="ver" style="color:var(--muted)">该仓库暂未发布 Release</span>'}
        </div>
      </div>`;
  }
  return hint + previewHtml;
}

function addDialog(state: UiState): string {
  const loading = Boolean(state.preview?.loading);
  return `
  <div class="modal-scrim" data-action="close-overlay" data-dismiss="self">
    <div class="modal" role="dialog" aria-modal="true" aria-label="添加监控仓库">
      <header class="modal-head">
        <h2>添加监控仓库</h2>
        <button class="close" data-action="close-overlay" aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="modal-body">
        <div class="field ${state.addError ? 'error' : ''}">
          ${icon('github')}
          <input type="text" data-role="add-input" placeholder="owner/repo 或 GitHub 仓库链接" value="${escapeHtml(state.addInput)}" autocomplete="off" spellcheck="false">
          <button type="button" class="detect" data-action="lookup" ${loading ? 'disabled' : ''}>${loading ? '检测中…' : '检测'}</button>
        </div>
        <div data-role="add-status">${renderAddStatus(state)}</div>
        <div class="examples">
          ${['vercel/next.js', 'vitejs/vite', 'withastro/astro', 'tailwindlabs/tailwindcss'].map((sample) => `<button data-action="suggest" data-value="${sample}">${sample}</button>`).join('')}
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn ghost" data-action="close-overlay">取消</button>
        <button class="btn orange" data-action="submit-add" ${state.addBusy || !state.preview?.data ? 'disabled' : ''}>
          ${state.addBusy ? '正在添加…' : '开始监控'}
        </button>
      </footer>
    </div>
  </div>`;
}

function confirmDialog(repo: string): string {
  return `
  <div class="modal-scrim" data-action="close-overlay" data-dismiss="self">
    <div class="modal" role="dialog" aria-modal="true" aria-label="移除仓库">
      <header class="modal-head">
        <h2>移除监控仓库</h2>
        <button class="close" data-action="close-overlay" aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="modal-body">
        <div class="danger-note">${icon('alert')}
          <span>移除后该仓库将停止巡检，已同步的版本记录仍会保留在数据库中。可以重新添加恢复监控。</span>
        </div>
        <div class="danger-repo">${icon('repo')}${escapeHtml(repo)}</div>
      </div>
      <footer class="modal-foot">
        <button class="btn ghost" data-action="close-overlay">取消</button>
        <button class="btn danger" data-action="remove-confirm" data-repo="${escapeHtml(repo)}">移除仓库</button>
      </footer>
    </div>
  </div>`;
}

function palette(data: Dashboard, state: UiState): string {
  const query = state.paletteQuery.trim().toLowerCase();
  const repos = data.repos.filter((repo) => repo.full_name.toLowerCase().includes(query)).slice(0, 5);
  const releases = data.releases
    .filter((item) => `${item.repo} ${item.tag} ${item.name ?? ''}`.toLowerCase().includes(query))
    .slice(0, 6);
  return `
  <div class="palette-scrim" data-action="close-overlay" data-dismiss="self">
    <div class="palette" role="dialog" aria-modal="true" aria-label="全局搜索">
      <div class="palette-input">
        ${icon('search')}
        <input type="text" data-role="palette-input" placeholder="搜索仓库、版本或更新日志…" value="${escapeHtml(state.paletteQuery)}" autofocus>
        <kbd style="font-family:var(--font-mono);font-size:9px;color:var(--faint)">ESC</kbd>
      </div>
      <div class="palette-list">
        ${repos.length > 0 ? `<div class="label" style="padding:8px 10px 4px">仓库</div>` : ''}
        ${repos.map((repo) => `<button class="palette-item" data-action="palette-repo" data-repo="${escapeHtml(repo.full_name)}">${icon('repo')}<span>${escapeHtml(repo.full_name)}</span><small>${repo.paused ? '已暂停' : '监控中'}</small></button>`).join('')}
        ${releases.length > 0 ? `<div class="label" style="padding:8px 10px 4px">版本</div>` : ''}
        ${releases.map((release) => `<button class="palette-item" data-action="open-release" data-id="${release.id}">${icon('tag')}<span>${escapeHtml(release.name ?? release.tag)}</span><small>${escapeHtml(release.repo)} · ${escapeHtml(release.tag)}</small></button>`).join('')}
        ${repos.length === 0 && releases.length === 0 ? `<div class="notify-empty">没有匹配结果，试试仓库名或版本号。</div>` : ''}
      </div>
    </div>
  </div>`;
}

function renderNotify(data: Dashboard): string {
  const unread = data.releases.filter((item) => item.unread);
  return `
  <div class="notify" role="dialog" aria-label="通知中心">
    <div class="notify-head">
      未读更新（${unread.length}）
      <button data-action="mark-all">全部标为已读</button>
    </div>
    <div class="notify-list">
      ${unread.length === 0
        ? '<div class="notify-empty">所有更新都已查阅。</div>'
        : unread
            .slice(0, 6)
            .map((release) => `<button class="notify-item" data-action="open-release" data-id="${release.id}">
              <b>${escapeHtml(release.repo)} · ${escapeHtml(release.tag)}</b>
              <span>${escapeHtml(release.name ?? '新版本发布')}</span>
            </button>`)
            .join('')}
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ login */

export function renderLogin(loading = false): string {
  return `
  <div class="login">
    <section class="login-brand">
      <div class="login-head">
        <span class="brand-mark">${icon('pulse')}</span>
        <b>Github-Monitor</b><span>RELEASE RADAR</span>
      </div>
      <div class="login-eyebrow">— GITHUB RELEASE INTELLIGENCE</div>
      <p class="login-script">Never miss a ship.</p>
      <h1>每一次发版，<br>都清晰可见<span class="dot-i">。</span></h1>
      <p class="login-lede">持续跟踪你关心的开源仓库。新版本发布的那一刻，版本号、更新日志与相关链接都会出现在同一个安静、清晰的面板里。</p>
      <div class="login-live">
        <div class="login-live-top"><span>● 实时更新</span><span>刚刚</span></div>
        <div class="login-live-repo">
          <img alt="" src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHJlY3Qgd2lkdGg9IjI0IiBoZWlnaHQ9IjI0IiByeD0iNyIgZmlsbD0iIzI2MkEyMiIvPjxjaXJjbGUgY3g9IjEyIiBjeT0iMTIiIHI9IjQiIGZpbGw9IiNGRjVCMjIiLz48L3N2Zz4=">
          <span>vitejs/vite</span>
          <span class="login-live-ver">v8.4.3</span>
        </div>
        <h4>Rollupdown 构建增强与 bundled-dev 修复</h4>
        <ul>
          <li><i></i>支持 Rollupdown chunkImportMap include 配置</li>
          <li><i></i>bundled-dev 保留产物 URL 的 query 与 hash</li>
        </ul>
        <div class="login-live-foot"><span>2 项重点变更</span><span>查看更新日志 →</span></div>
      </div>
      <div class="login-feats">
        <span>${icon('check')}自动巡检</span>
        <span>${icon('check')}稳定版 / 预发布分流</span>
        <span>${icon('check')}更新日志归档</span>
      </div>
    </section>
    <section class="login-side">
      <div class="login-card">
        <span class="label">WELCOME TO GITHUB-MONITOR</span>
        <h2>登录 <span>Github-Monitor</span></h2>
        <p class="sub">使用 TRAE 账号，一步进入你的 GitHub 发版监控台。</p>
        <div class="auth-card">
          <div class="auth-head">
            <span class="auth-logo">T</span>
            <span>
              <strong>TRAE</strong>
              <small>账号授权</small>
            </span>
            <span class="auth-state"><i></i>${loading ? '授权中' : '已就绪'}</span>
          </div>
          <button class="trae-btn" data-action="login" ${loading ? 'disabled' : ''}>
            <span>
              <b>${loading ? '正在唤起 TRAE 授权…' : 'TRAE 一键登录'}</b>
              <small>${loading ? '请在 TRAE 窗口中确认授权' : '无需密码，授权后进入工作台'}</small>
            </span>
            <span class="orb ${loading ? 'loading' : ''}">${icon('arrow')}</span>
          </button>
          <div class="auth-foot">${icon('shield')}授权仅用于登录，不会读取你的 GitHub 凭据</div>
        </div>
        <div class="login-benefits">
          <div class="login-benefit">
            <span class="lb-icon">${icon('bolt')}</span>
            <span><strong>自动巡检</strong><small>后台按固定节拍检查 Release，只有真正的新版本才会提醒你。</small></span>
          </div>
          <div class="login-benefit">
            <span class="lb-icon">${icon('check')}</span>
            <span><strong>更新日志归档</strong><small>版本号、发布时间、更新摘要与 GitHub 原文链接都留在同一条记录里。</small></span>
          </div>
          <div class="login-benefit">
            <span class="lb-icon">${icon('key')}</span>
            <span><strong>只读公开数据</strong><small>仅读取 GitHub 公开 Release 信息，不申请仓库写权限。</small></span>
          </div>
        </div>
        <p class="login-legal">登录即表示同意 <a href="https://www.trae.ai/terms" target="_blank" rel="noreferrer noopener">服务条款</a> 与 <a href="https://www.trae.ai/privacy" target="_blank" rel="noreferrer noopener">隐私政策</a></p>
        <p class="login-copy">© 2026 Github-Monitor · 为开源维护者与开发者打造</p>
      </div>
    </section>
  </div>`;
}

export function renderBooting(): string {
  return '<div class="boot"><span class="spinner"></span>正在连接 Github-Monitor…</div>';
}

export function renderError(message: string): string {
  return `<div class="boot" style="flex-direction:column;gap:14px;text-align:center;padding:40px">
    <div style="color:var(--red-ink)">${icon('alert')}</div>
    <p style="font-size:13px;color:var(--muted);max-width:320px">${escapeHtml(message)}</p>
    <button class="btn secondary" data-action="reload">重试</button>
  </div>`;
}
