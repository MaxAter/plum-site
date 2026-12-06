// Small helpers shared across the UI.

export function uid(prefix = 'id') {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let out = '';
  for (const b of bytes) out += b.toString(36).padStart(2, '0');
  return `${prefix}_${out.slice(0, 14)}`;
}

export function debounce(fn, ms) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
  };
  wrapped.cancel = () => { clearTimeout(timer); timer = null; };
  wrapped.pending = () => timer !== null;
  return wrapped;
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export function formatDateTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateTime.format(d);
}

/** "2:14 PM" for today, "Yesterday", otherwise a date. */
export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = dayDiff(d);
  if (days === 0) return timeOnly.format(d);
  if (days === 1) return 'Yesterday';
  return dateOnly.format(d);
}

function dayDiff(d) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfThat = new Date(d);
  startOfThat.setHours(0, 0, 0, 0);
  return Math.round((startOfToday - startOfThat) / 86400000);
}

/** Bucket used to group the sidebar list, the way a chat history is grouped. */
export function recencyGroup(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Older';
  const days = dayDiff(d);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= 7) return 'Previous 7 days';
  if (days <= 30) return 'Previous 30 days';
  if (d.getFullYear() === new Date().getFullYear()) {
    return d.toLocaleString(undefined, { month: 'long' });
  }
  return String(d.getFullYear());
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** First non-empty line of a lyric, used as a preview snippet. */
export function firstLine(text) {
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (t) return t;
  }
  return '';
}

export function fileExtension(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function stripExtension(name) {
  return String(name || '').replace(/\.[A-Za-z0-9]+$/, '');
}

/** CSS font-family value for a stored family name. */
export function fontStack(family) {
  switch (family) {
    case 'System Serif': return 'ui-serif, "New York", Georgia, serif';
    case 'System Sans': return '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
    case 'System Mono': return 'ui-monospace, "SF Mono", Menlo, monospace';
    case 'Courier': return 'Courier, "Courier New", ui-monospace, monospace';
    default: return `"${String(family).replace(/"/g, '')}", ui-serif, Georgia, serif`;
  }
}
