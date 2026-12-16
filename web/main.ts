import { mountApp } from '@byted-trae/trae-app-kit/web';
import {
  stateSchema,
  trendingKinds,
  trendingLanguages,
  trendingSinces,
  type Dashboard,
  type Trending,
  type TrendingKind,
  type TrendingSince,
} from '../shared/schema.js';
import { ApiError, createApi, type Api } from './api.js';
import {
  createState,
  renderAddStatus,
  renderBooting,
  renderError,
  renderLogin,
  renderOverlay,
  renderShell,
  type FeedFilter,
  type RepoFilter,
  type Route,
  type TrendingViewState,
  type UiState,
} from './views.js';
import { escapeHtml, icon, initials, relativeTime } from './ui.js';

const root = document.querySelector<HTMLDivElement>('#app');
const overlay = document.querySelector<HTMLDivElement>('#overlay');
const toasts = document.querySelector<HTMLDivElement>('#toasts');

const app = mountApp({
  name: 'github-monitor',
  state: stateSchema,
  render() {
    /* The page owns its rendering; validated state is not used directly. */
  },
  onError() {
    /* Errors are surfaced through the page's own status region. */
  },
  onDispose() {
    if (refreshTimer) window.clearInterval(refreshTimer);
    if (countdownTimer) window.clearInterval(countdownTimer);
  },
});

const api: Api = createApi(app);
const state: UiState = createState();
let data: Dashboard | null = null;
let refreshTimer = 0;
let countdownTimer = 0;

let trending: Trending | null = null;
let trendingKey = '';
let trendingLoading = false;
let trendingError: string | null = null;
let trendingRequestId = 0;

/* --------------------------------------------------------------- rendering */

function paint(): void {
  if (!root) return;
  if (data) {
    syncEngineClock();
    const trendingView: TrendingViewState = {
      data: trending,
      loading: trendingLoading,
      error: trendingError,
    };
    root.innerHTML = renderShell(data, state, trendingView);
    if (overlay) overlay.innerHTML = renderOverlay(data, state);
    document.body.classList.toggle('locked', Boolean(overlay?.innerHTML.trim()));
  }
  tickCountdowns();
}

function showLogin(loading = false): void {
  if (!root) return;
  if (overlay) overlay.innerHTML = '';
  document.body.classList.remove('locked');
  root.innerHTML = renderLogin(loading);
}

function toast(message: string, kind: 'ok' | 'info' | 'err' = 'ok', action?: { label: string; run: () => void }): void {
  if (!toasts) return;
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.innerHTML = `<span class="ti">${icon(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'arrow')}</span><span>${escapeHtml(message)}</span>`;
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      action.run();
      node.remove();
    });
    node.append(button);
  }
  toasts.append(node);
  while (toasts.children.length > 3) toasts.firstElementChild?.remove();
  window.setTimeout(() => node.remove(), 6000);
}

let engineAnchor = 0;
let engineInterval = 300000;
let engineSyncing = false;
let lastEngineSync = 0;

/** Anchor the local clock to the value reported by the server. */
function syncEngineClock(): void {
  const next = data?.engine.next_check_at;
  engineAnchor = next ? Date.parse(next) : 0;
  if (Number.isNaN(engineAnchor)) engineAnchor = 0;
  engineInterval = Math.max(30, data?.engine.interval_seconds ?? 300) * 1000;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function tickCountdowns(): void {
  if (!data) return;
  const paused = data.engine.status === 'paused';
  const now = Date.now();

  // Roll the anchor forward locally so the timer keeps running instead of
  // freezing at 00:00 while waiting for the next data refresh.
  if (!paused && engineAnchor) {
    while (engineAnchor <= now) engineAnchor += engineInterval;
  }

  document.querySelectorAll<HTMLElement>('[data-countdown]').forEach((node) => {
    if (paused || !engineAnchor) {
      node.textContent = '--:--';
      return;
    }
    const total = Math.max(0, Math.floor((engineAnchor - now) / 1000));
    node.textContent = `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  });

  document.querySelectorAll<HTMLElement>('[data-relative]').forEach((node) => {
    const iso = node.getAttribute('data-relative');
    if (iso) node.textContent = relativeTime(iso);
  });

  // The server timestamp already passed: pull fresh engine state so both
  // "next check" and "last check" reflect the cycle that just ran.
  const serverTs = data.engine.next_check_at ? Date.parse(data.engine.next_check_at) : 0;
  if (
    !paused &&
    serverTs > 0 &&
    serverTs + 3000 < now &&
    !engineSyncing &&
    now - lastEngineSync > 15000
  ) {
    engineSyncing = true;
    lastEngineSync = now;
    void load(true).finally(() => {
      engineSyncing = false;
      syncEngineClock();
      tickCountdowns();
    });
  }
}

/* ------------------------------------------------------------------- data */

async function load(quiet = false): Promise<void> {
  try {
    data = await api.dashboard();
    reconcileRoute();
    paint();
    if (state.route === 'trending') void loadTrending();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      showLogin();
      return;
    }
    if (!quiet) {
      if (!data && root) root.innerHTML = renderError(error instanceof Error ? error.message : '加载失败，请重试');
      else toast(error instanceof Error ? error.message : '加载失败', 'err');
    }
  }
}

function reconcileRoute(): void {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'activity' || hash === 'watchlist' || hash === 'trending' || hash === 'dashboard') {
    state.route = hash;
  }
}

function navigate(route: Route): void {
  state.route = route;
  state.search = '';
  state.repoMenuOpen = false;
  state.trendingLangOpen = false;
  const target = `#/${route}`;
  if (window.location.hash !== target) window.location.hash = target;
  else paint();
  if (route === 'trending') void loadTrending();
}

/* --------------------------------------------------------------- trending */

function currentTrendingKey(): string {
  return `${state.trendingKind}:${state.trendingSince}:${state.trendingLanguage}`;
}

async function loadTrending(force = false): Promise<void> {
  const key = currentTrendingKey();
  if (!force && trendingKey === key && (trending !== null || trendingLoading)) return;
  const requestId = ++trendingRequestId;
  trendingKey = key;
  trendingLoading = true;
  trendingError = null;
  paint();
  try {
    const result = await api.trending({
      kind: state.trendingKind,
      since: state.trendingSince,
      language: state.trendingLanguage,
    });
    if (requestId !== trendingRequestId) return;
    trending = result;
    trendingLoading = false;
    paint();
  } catch (error) {
    if (requestId !== trendingRequestId) return;
    trending = null;
    trendingLoading = false;
    trendingError = error instanceof Error ? error.message : '热榜加载失败，请重试';
    paint();
  }
}

function switchTrending(kind: TrendingKind, since: TrendingSince, language: string): void {
  state.trendingKind = kind;
  state.trendingSince = since;
  state.trendingLanguage = language;
  state.trendingLangOpen = false;
  trending = null;
  trendingError = null;
  trendingKey = '';
  void loadTrending();
}

function scheduleRefresh(): void {
  if (refreshTimer) window.clearInterval(refreshTimer);
  refreshTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void load(true);
  }, 60000);
}

/* ---------------------------------------------------------------- actions */

function openAdd(): void {
  state.addOpen = true;
  state.confirmRepo = null;
  state.paletteOpen = false;
  state.notifyOpen = false;
  paint();
  window.setTimeout(() => {
    document.querySelector<HTMLInputElement>('[data-role="add-input"]')?.focus();
  }, 30);
}

function closeOverlay(): void {
  state.addOpen = false;
  state.drawerId = null;
  state.confirmRepo = null;
  state.paletteOpen = false;
  state.addError = null;
  paint();
}

async function openRelease(id: number): Promise<void> {
  state.drawerId = id;
  state.notifyOpen = false;
  state.paletteOpen = false;
  const release = data?.releases.find((item) => item.id === id);
  paint();
  if (release?.unread) {
    try {
      await api.markRead([id]);
      release.unread = false;
      if (data) data.stats.unread_count = Math.max(0, data.stats.unread_count - 1);
      paint();
    } catch {
      /* Read state will reconcile on the next refresh. */
    }
  }
}

async function runLookup(value: string): Promise<void> {
  const key = value.trim();
  if (key.length < 3) {
    state.preview = null;
    state.addError = '请先填写完整的仓库名称或链接，例如 vercel/next.js';
    patchAddStatus();
    return;
  }
  if (state.preview?.key === key && state.preview.loading) return;
  state.preview = { key, loading: true, error: null, data: null };
  state.addError = null;
  patchAddStatus();
  try {
    const result = await api.lookup(key);
    if (state.preview?.key !== key) return;
    state.preview = { key, loading: false, error: null, data: result };
  } catch (error) {
    if (state.preview?.key !== key) return;
    state.preview = { key, loading: false, error: null, data: null };
    state.addError = error instanceof Error ? error.message : '读取失败，请重试';
  }
  patchAddStatus();
}

/** Refresh only the add dialog status area so the input keeps focus while typing. */
function patchAddStatus(): void {
  const holder = document.querySelector<HTMLElement>('[data-role="add-status"]');
  if (holder) holder.innerHTML = renderAddStatus(state);
  const detect = document.querySelector<HTMLButtonElement>('[data-action="lookup"]');
  if (detect) {
    const loading = Boolean(state.preview?.loading);
    detect.disabled = loading;
    detect.textContent = loading ? '检测中…' : '检测';
  }
  const submit = document.querySelector<HTMLButtonElement>('[data-action="submit-add"]');
  if (submit) submit.disabled = state.addBusy || !state.preview?.data;
  const field = document.querySelector<HTMLElement>('.modal .field');
  if (field) field.classList.toggle('error', Boolean(state.addError));
}

async function submitAdd(): Promise<void> {
  const value = state.addInput.trim();
  if (!value || state.addBusy) return;
  state.addBusy = true;
  state.addError = null;
  paint();
  try {
    const result = await api.addWatch(value);
    state.addBusy = false;
    state.addOpen = false;
    state.addInput = '';
    state.preview = null;
    await load(true);
    toast(result.already ? `${result.repo.full_name} 已在监控列表中` : `已开始监控 ${result.repo.full_name}`, result.already ? 'info' : 'ok');
  } catch (error) {
    state.addBusy = false;
    state.addError = error instanceof Error ? error.message : '添加失败，请重试';
    paint();
    document.querySelector<HTMLInputElement>('[data-role="add-input"]')?.focus();
  }
}

async function togglePause(repo: string, paused: boolean): Promise<void> {
  try {
    await api.setPaused(repo, paused);
    await load(true);
    toast(paused ? `已暂停监控 ${repo}` : `已恢复监控 ${repo}`, 'info');
  } catch (error) {
    toast(error instanceof Error ? error.message : '操作失败', 'err');
  }
}

async function removeRepo(repo: string): Promise<void> {
  state.confirmRepo = null;
  try {
    await api.removeWatch(repo);
    await load(true);
    toast(`已移除监控 ${repo}`, 'info', {
      label: '撤销',
      run: () => {
        void api
          .addWatch(repo)
          .then(() => load(true))
          .then(() => toast(`已恢复监控 ${repo}`))
          .catch(() => toast('恢复失败，请重新添加', 'err'));
      },
    });
  } catch (error) {
    toast(error instanceof Error ? error.message : '移除失败', 'err');
  }
}

async function monitorTrending(repo: string): Promise<void> {
  const fullName = repo.trim();
  if (!fullName || state.monitorBusy) return;
  state.monitorBusy = fullName;
  paint();
  try {
    const result = await api.addWatch(fullName);
    state.monitorBusy = null;
    await load(true);
    if (result.already) {
      toast(`${result.repo.full_name} 已在监控清单中`, 'info');
    } else {
      toast(`已开始监控 ${result.repo.full_name}`, 'ok', {
        label: '查看监控清单',
        run: () => navigate('watchlist'),
      });
    }
  } catch (error) {
    state.monitorBusy = null;
    paint();
    toast(error instanceof Error ? error.message : '添加监控失败，请重试', 'err');
  }
}

async function checkNow(repo?: string): Promise<void> {
  toast(repo ? `正在检查 ${repo} 及相关仓库…` : '正在巡检全部监控仓库…', 'info');
  try {
    const result = await api.check();
    await load(true);
    if (result.error) toast(result.error, 'err');
    else toast(`巡检完成，已检查 ${result.checked} 个仓库`, 'ok');
  } catch (error) {
    toast(error instanceof Error ? error.message : '巡检失败', 'err');
  }
}

async function markAllRead(): Promise<void> {
  try {
    const result = await api.markAllRead();
    state.notifyOpen = false;
    await load(true);
    toast(result.marked > 0 ? `已将 ${result.marked} 条更新标为已读` : '没有未读更新', 'info');
  } catch (error) {
    toast(error instanceof Error ? error.message : '操作失败', 'err');
  }
}

async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    toast('链接已复制', 'ok');
  } catch {
    toast('复制失败，请手动复制', 'err');
  }
}

async function login(): Promise<void> {
  showLogin(true);
  if (app.mode === 'web') {
    window.location.href = '/__trae_app_oauth/login';
    return;
  }
  window.setTimeout(() => {
    void load();
  }, 1200);
}

async function logout(): Promise<void> {
  if (app.mode === 'web') {
    // The platform logout endpoint only accepts POST and validates the origin.
    try {
      const response = await fetch('/__trae_app_oauth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      toast('退出登录失败，请稍后重试', 'err');
      return;
    }
    window.location.replace('/');
    return;
  }
  try {
    const available = await app.connector.isAvailable();
    if (!available) {
      toast('当前环境不支持退出登录', 'info');
      return;
    }
    const result = await app.connector.revoke();
    if (!result.revoked) {
      toast('已取消退出', 'info');
      return;
    }
  } catch {
    toast('退出登录失败，请稍后重试', 'err');
    return;
  }
  location.reload();
}

/* ----------------------------------------------------------------- events */

function onDocumentClick(event: Event): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (target.closest('[data-stop]')) {
    event.stopPropagation();
    return;
  }
  const holder = target.closest<HTMLElement>('[data-action]');
  if (!holder) {
    let changed = false;
    if (state.notifyOpen && !target.closest('.notify')) {
      state.notifyOpen = false;
      changed = true;
    }
    if (state.repoMenuOpen && !target.closest('.select-wrap')) {
      state.repoMenuOpen = false;
      changed = true;
    }
    if (state.trendingLangOpen && !target.closest('.select-wrap')) {
      state.trendingLangOpen = false;
      changed = true;
    }
    if (changed) paint();
    return;
  }
  const action = holder.dataset.action ?? '';
  switch (action) {
    case 'go':
      navigate((holder.dataset.route as Route) ?? 'dashboard');
      return;
    case 'nav-open':
      state.navOpen = true;
      paint();
      return;
    case 'nav-close':
      state.navOpen = false;
      paint();
      return;
    case 'feed':
      state.feed = (holder.dataset.value as FeedFilter) ?? 'all';
      paint();
      return;
    case 'repo-filter':
      state.repo = (holder.dataset.value as RepoFilter) ?? 'all';
      paint();
      return;
    case 'rhythm':
      state.rhythm = holder.dataset.value === '30' ? 30 : 7;
      paint();
      return;
    case 'toggle-repo-menu':
      state.repoMenuOpen = !state.repoMenuOpen;
      paint();
      return;
    case 'pick-repo': {
      const value = holder.dataset.value ?? 'all';
      state.search = value === 'all' ? '' : value;
      state.repoMenuOpen = false;
      paint();
      return;
    }
    case 'trending-kind': {
      const kind = (trendingKinds as readonly string[]).includes(holder.dataset.value ?? '')
        ? (holder.dataset.value as TrendingKind)
        : 'repos';
      if (kind === state.trendingKind) return;
      switchTrending(kind, state.trendingSince, state.trendingLanguage);
      return;
    }
    case 'trending-since': {
      const since = (trendingSinces as readonly string[]).includes(holder.dataset.value ?? '')
        ? (holder.dataset.value as TrendingSince)
        : 'daily';
      if (since === state.trendingSince) return;
      switchTrending(state.trendingKind, since, state.trendingLanguage);
      return;
    }
    case 'trending-refresh':
      void loadTrending(true);
      return;
    case 'monitor-trending':
      void monitorTrending(holder.dataset.repo ?? '');
      return;
    case 'toggle-trending-lang':
      state.trendingLangOpen = !state.trendingLangOpen;
      state.repoMenuOpen = false;
      paint();
      return;
    case 'pick-trending-lang': {
      const value = holder.dataset.value ?? 'all';
      const allowed = trendingLanguages.some((item) => item.value === value) ? value : 'all';
      state.trendingLangOpen = false;
      if (allowed === state.trendingLanguage) {
        paint();
        return;
      }
      switchTrending(state.trendingKind, state.trendingSince, allowed);
      return;
    }
    case 'see-unread':
      state.feed = 'unread';
      navigate('activity');
      return;
    case 'open-release': {
      event.stopPropagation();
      const id = Number(holder.dataset.id);
      if (Number.isFinite(id)) void openRelease(id);
      return;
    }
    case 'open-release-repo': {
      const repo = holder.dataset.repo ?? '';
      const latest = data?.repos.find((item) => item.full_name === repo)?.latest;
      const release = data?.releases.find((item) => item.repo === repo && (!latest || item.tag === latest.tag));
      if (release) void openRelease(release.id);
      else toast('该仓库还没有发布记录', 'info');
      return;
    }
    case 'close-overlay':
      // Scrims only close when the backdrop itself is clicked, not when the
      // click bubbles up from the dialog / palette content.
      if (holder.dataset.dismiss === 'self' && event.target !== holder) return;
      closeOverlay();
      return;
    case 'open-add':
      openAdd();
      return;
    case 'submit-add':
      void submitAdd();
      return;
    case 'lookup':
      void runLookup(state.addInput);
      return;
    case 'suggest': {
      const value = holder.dataset.value ?? '';
      state.addInput = value;
      state.preview = null;
      state.addError = null;
      const input = document.querySelector<HTMLInputElement>('[data-role="add-input"]');
      if (input) input.value = value;
      patchAddStatus();
      void runLookup(value);
      return;
    }
    case 'toggle-pause':
      void togglePause(holder.dataset.repo ?? '', holder.dataset.paused !== 'true');
      return;
    case 'check':
      void checkNow();
      return;
    case 'check-repo':
      void checkNow(holder.dataset.repo);
      return;
    case 'confirm-remove':
      state.confirmRepo = holder.dataset.repo ?? null;
      paint();
      return;
    case 'remove-confirm':
      void removeRepo(holder.dataset.repo ?? '');
      return;
    case 'mark-all':
      void markAllRead();
      return;
    case 'notify':
      state.notifyOpen = !state.notifyOpen;
      paint();
      return;
    case 'palette':
      state.paletteOpen = true;
      state.paletteQuery = '';
      paint();
      window.setTimeout(() => document.querySelector<HTMLInputElement>('[data-role="palette-input"]')?.focus(), 30);
      return;
    case 'palette-repo': {
      const repo = holder.dataset.repo ?? '';
      state.paletteOpen = false;
      state.search = repo;
      state.route = 'activity';
      window.location.hash = '#/activity';
      paint();
      return;
    }
    case 'copy-link':
      void copyLink(holder.dataset.url ?? '');
      return;
    case 'login':
      void login();
      return;
    case 'logout':
      void logout();
      return;
    case 'reload':
      if (root) root.innerHTML = renderBooting();
      void load();
      return;
    default:
      return;
  }
}

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement | null;
  if (!target?.dataset.role) return;
  const role = target.dataset.role;
  const value = target.value;
  if (role === 'add-input') {
    state.addInput = value;
    state.addError = null;
    if (state.preview && state.preview.key !== value.trim()) state.preview = null;
    patchAddStatus();
    return;
  }
  if (role === 'search') {
    state.search = value;
    state.repoMenuOpen = false;
    keepFocus(role, () => paint());
    return;
  }
  if (role === 'palette-input') {
    state.paletteQuery = value;
    keepFocus(role, () => paint());
    return;
  }
}

function keepFocus(role: string, render: () => void): void {
  render();
  const input = document.querySelector<HTMLInputElement>(`[data-role="${role}"]`);
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    state.paletteOpen = true;
    state.paletteQuery = '';
    paint();
    window.setTimeout(() => document.querySelector<HTMLInputElement>('[data-role="palette-input"]')?.focus(), 30);
    return;
  }
  if (event.key === 'Escape') {
    if (state.repoMenuOpen || state.trendingLangOpen) {
      state.repoMenuOpen = false;
      state.trendingLangOpen = false;
      paint();
      return;
    }
    if (state.drawerId !== null || state.addOpen || state.paletteOpen || state.confirmRepo || state.notifyOpen) {
      closeOverlay();
      if (state.notifyOpen) {
        state.notifyOpen = false;
        paint();
      }
      return;
    }
    if (state.navOpen) {
      state.navOpen = false;
      paint();
    }
    return;
  }
  const target = event.target as HTMLInputElement | null;
  if (target?.dataset.role === 'add-input' && event.key === 'Enter') {
    event.preventDefault();
    if (state.preview?.data) void submitAdd();
    else void runLookup(target.value);
  }
}

function onImageError(event: Event): void {
  const target = event.target as HTMLElement | null;
  if (!(target instanceof HTMLImageElement) || !target.classList.contains('repo-avatar')) return;
  const fallback = target.dataset.fallback ?? initials('GM');
  const span = document.createElement('span');
  span.className = 'repo-avatar fallback';
  span.textContent = fallback;
  target.replaceWith(span);
}

/* ------------------------------------------------------------------- boot */

async function boot(): Promise<void> {
  try {
    await app.ready;
  } catch (error) {
    // An unauthenticated web session makes the initial state read answer 401:
    // that is the normal "signed out" path, not a connection failure.
    const status = (error as { status?: number }).status;
    if (status === 401 && app.mode === 'web') {
      showLogin();
      return;
    }
    if (root) root.innerHTML = renderError('无法连接应用服务，请重新打开应用或稍后重试。');
    return;
  }
  await load();
  scheduleRefresh();
  if (!countdownTimer) countdownTimer = window.setInterval(tickCountdowns, 1000);
}

document.addEventListener('click', onDocumentClick);
document.addEventListener('input', onInput);
document.addEventListener('keydown', onKeyDown);
document.addEventListener('error', onImageError, true);
window.addEventListener('hashchange', () => {
  reconcileRoute();
  paint();
  if (state.route === 'trending') void loadTrending();
});
window.addEventListener('beforeunload', () => {
  window.clearInterval(refreshTimer);
  window.clearInterval(countdownTimer);
  app.dispose();
});

void boot();
