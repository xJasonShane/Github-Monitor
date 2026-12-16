const ICONS: Record<string, string> = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12L16 12h5"/>',
  repo: '<path d="M4 19V6a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  external: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 8v5M12 16h.01"/><circle cx="12" cy="12" r="9"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/>',
  pause: '<rect x="7" y="5" width="3.5" height="14" rx="1.2"/><rect x="13.5" y="5" width="3.5" height="14" rx="1.2"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  star: '<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4 6.4 20.3l1.1-6.2L3 9.7l6.2-.9z"/>',
  tag: '<path d="M20 12.5 12.5 20 4 11.5V4h7.5z"/><circle cx="8.5" cy="8.5" r="1.4"/>',
  shield: '<path d="M12 3 5 6v6c0 4.6 3.1 7.6 7 9 3.9-1.4 7-4.4 7-9V6z"/>',
  bolt: '<path d="M13 3 5 14h5l-1 7 8-11h-5z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l2 2M14 9l2 2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  sparkle: '<path d="M12 4v4M12 16v4M4 12h4M16 12h4M6.5 6.5l2.5 2.5M15 15l2.5 2.5M17.5 6.5 15 9M9 15l-2.5 2.5"/>',
  github: '<path fill="currentColor" stroke="none" d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/>',
  dots: '<circle cx="12" cy="6" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="18" r="1.4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15h-.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/>',
  trend: '<path d="M4 16.5 9 11l3.5 3.5L20 7"/><path d="M15 7h5v5"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  fork: '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
};

export function icon(name: keyof typeof ICONS | string, extra = ''): string {
  const body = ICONS[name] ?? ICONS.sparkle;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initials(value: string): string {
  const clean = value.trim();
  if (!clean) return 'G';
  const parts = clean.split(/[\s/_@.-]+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function repoAvatar(url: string | null, name: string): string {
  if (url) {
    return `<img class="repo-avatar" src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${escapeHtml(initials(name))}">`;
  }
  return `<span class="repo-avatar fallback">${escapeHtml(initials(name))}</span>`;
}

export function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '—';
  const diff = Date.now() - time;
  if (diff < 0) return '即将';
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < day * 2) return `昨天 ${formatClock(iso)}`;
  if (diff < day * 7) return `${Math.floor(diff / day)} 天前`;
  return formatDate(iso);
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatFull(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${formatClock(iso)}`;
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function dayLabel(key: string): string {
  const today = dayKey(new Date().toISOString());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  if (key === today) return '今天';
  if (key === dayKey(yesterdayDate.toISOString())) return '昨天';
  return formatDate(`${key}T00:00:00`);
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 12) return '早上好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function countdown(target: string | null): string {
  if (!target) return '--:--';
  const diff = Date.parse(target) - Date.now();
  if (Number.isNaN(diff)) return '--:--';
  if (diff <= 0) return '00:00';
  const total = Math.floor(diff / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function todayLabel(): string {
  const date = new Date();
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][date.getDay()];
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${week}`;
}

interface ChangeLine {
  kind: 'feat' | 'fix' | 'perf' | 'chore';
  text: string;
}

export function highlightLines(body: string | null, max = 3): ChangeLine[] {
  if (!body) return [];
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s>*+-]+/, '').replace(/^\[?[ xX]\]?\s*/, '').trim())
    .filter((line) => line.length > 8 && !line.startsWith('#') && !line.startsWith('![') && !line.startsWith('<'));
  return lines.slice(0, max).map((line) => {
    const lower = line.toLowerCase();
    let kind: ChangeLine['kind'] = 'chore';
    if (/(fix|修复|bug|repair|patch)/.test(lower)) kind = 'fix';
    else if (/(perf|性能|optimi|speed|加速|latency)/.test(lower)) kind = 'perf';
    else if (/(add|新增|feat|support|支持|new)/.test(lower)) kind = 'feat';
    return { kind, text: line.replace(/[`_*]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1') };
  });
}

const CHANGE_LABEL: Record<ChangeLine['kind'], string> = {
  feat: '新增',
  fix: '修复',
  perf: '性能',
  chore: '优化',
};

export function renderHighlights(body: string | null, max = 3): string {
  const lines = highlightLines(body, max);
  if (lines.length === 0) return '';
  const rows = lines
    .map((line) => `<span class="hl"><b class="${line.kind}">${CHANGE_LABEL[line.kind]}</b><span>${escapeHtml(line.text)}</span></span>`)
    .join('');
  return `<div class="hl-row">${rows}</div>`;
}

export function renderChanges(body: string | null, max = 5): string {
  const lines = highlightLines(body, max);
  if (lines.length === 0) return '<p class="summary-text">该版本没有提供结构化变更说明，可在 GitHub 上查看完整内容。</p>';
  return `<div class="change-list">${lines
    .map((line) => `<div class="change-row"><b class="${line.kind}">${CHANGE_LABEL[line.kind]}</b><span>${escapeHtml(line.text)}</span></div>`)
    .join('')}</div>`;
}

export function summaryOf(body: string | null): string {
  if (!body) return '该版本没有提供更新说明。';
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain || '该版本没有提供更新说明。';
}

/** Minimal, escaped markdown renderer for release notes. */
export function renderMarkdown(body: string | null): string {
  if (!body) return '<p class="summary-text">这个版本还没有发布说明。</p>';
  const escaped = escapeHtml(body.replace(/<!--[\s\S]*?-->/g, ''));
  const lines = escaped.split(/\r?\n/);
  const out: string[] = [];
  let listOpen = false;
  const closeList = () => {
    if (listOpen) {
      out.push('</ul>');
      listOpen = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length <= 2 ? 'h3' : 'h4';
      out.push(`<${level}>${inline(heading[2])}</${level}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      closeList();
      out.push('<hr>');
      continue;
    }
    const bullet = /^\s*[*+-]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!listOpen) {
        out.push('<ul>');
        listOpen = true;
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join('');
}

function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>');
}

export function tagVersion(tag: string): string {
  return `<span class="tag ver">${escapeHtml(tag)}</span>`;
}

export function preTag(prerelease: boolean): string {
  return prerelease ? '<span class="tag pre">预发布</span>' : '<span class="tag">稳定版</span>';
}

export function stars(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return String(value);
}

export function formatCount(value: number): string {
  return String(Math.max(0, Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
