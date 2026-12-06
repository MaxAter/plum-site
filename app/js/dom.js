// DOM construction helpers and the icon set.

/**
 * h('button', { class: 'btn', onclick: fn }, 'Label')
 * Props that exist on the element are set as properties; the rest as attributes.
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null) continue;
      if (key === 'class') el.className = value;
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'for') el.htmlFor = value;
      else if (key === 'html') el.innerHTML = value;       // callers pass sanitised markup only
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key.includes('-') || key === 'role' || key === 'list') { if (value !== false) el.setAttribute(key, value === true ? '' : value); }
      else if (key in el) { try { el[key] = value; } catch { el.setAttribute(key, value); } }
      else if (value !== false) el.setAttribute(key, value === true ? '' : value);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Replace an element's children in one go. */
export function mount(el, ...children) {
  clear(el);
  append(el, children);
  return el;
}

const S = 'stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const F = 'fill="currentColor" stroke="none"';

const ICONS = {
  plus: `<path ${S} d="M12 5v14M5 12h14"/>`,
  search: `<circle ${S} cx="11" cy="11" r="6.5"/><path ${S} d="m20 20-4.2-4.2"/>`,
  sidebar: `<rect ${S} x="3" y="4.5" width="18" height="15" rx="3"/><path ${S} d="M9.5 4.5v15"/>`,
  section: `<path ${S} stroke-width="2.4" d="M4 5.5h8"/><path ${S} d="M4 11h16M4 15.5h16M4 20h10"/>`,
  arrange: `<path ${S} d="M4 7h9M4 12h9M4 17h9M18 5v14M15.5 7.5 18 5l2.5 2.5M15.5 16.5 18 19l2.5-2.5"/>`,
  list: `<path ${S} d="M4 6.5h16M4 12h16M4 17.5h10"/>`,
  'layers-on': `<path ${F} d="M12 4 3.5 8.5 12 13l8.5-4.5L12 4z"/><path ${S} d="M12 4 3.5 8.5 12 13l8.5-4.5L12 4zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>`,
  layers: `<path ${S} d="M12 4 3.5 8.5 12 13l8.5-4.5L12 4zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>`,
  'chevron-left': `<path ${S} d="m14.5 18-6-6 6-6"/>`,
  'chevron-right': `<path ${S} d="m9.5 18 6-6-6-6"/>`,
  'chevron-down': `<path ${S} d="m6 9.5 6 6 6-6"/>`,
  'chevron-up': `<path ${S} d="m6 14.5 6-6 6 6"/>`,
  settings: `<path ${S} d="M4 6.5h8M18 6.5h2M4 12h2M12 12h8M4 17.5h10M20 17.5h0"/><circle ${S} cx="15" cy="6.5" r="2.3"/><circle ${S} cx="9" cy="12" r="2.3"/><circle ${S} cx="17" cy="17.5" r="2.3"/>`,
  words: `<path ${S} d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7.5 9.5h9M7.5 13h5"/>`,
  split: `<rect ${S} x="3.5" y="5" width="17" height="14" rx="2.5"/><path ${S} d="M12 5v14"/>`,
  popout: `<path ${S} d="M13.5 5H19v5.5M19 5l-7.5 7.5M10 6.5H6.5A1.5 1.5 0 0 0 5 8v9.5A1.5 1.5 0 0 0 6.5 19H16a1.5 1.5 0 0 0 1.5-1.5V14"/>`,
  dock: `<rect ${S} x="3.5" y="5" width="17" height="14" rx="2.5"/><path ${S} d="M14.5 5v14"/>`,
  x: `<path ${S} d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
  check: `<path ${S} d="m5 12.5 4.5 4.5L19 7"/>`,
  trash: `<path ${S} d="M4.5 7h15M10 11v6M14 11v6M6.5 7l.9 11.2a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8L17.5 7M9.5 7V5.2a1.2 1.2 0 0 1 1.2-1.2h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/>`,
  copy: `<rect ${S} x="9" y="9" width="11" height="11" rx="2.2"/><path ${S} d="M5 15V6.2A2.2 2.2 0 0 1 7.2 4H15"/>`,
  file: `<path ${S} d="M13.5 3.5H8a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8l-4.5-4.5z"/><path ${S} d="M13.5 3.5V8H18M9 13h6M9 16.5h4"/>`,
  play: `<path ${F} d="M8 5.3v13.4a.6.6 0 0 0 .9.5l11-6.7a.6.6 0 0 0 0-1L8.9 4.8a.6.6 0 0 0-.9.5z"/>`,
  pause: `<rect ${F} x="6.5" y="5" width="4" height="14" rx="1.2"/><rect ${F} x="13.5" y="5" width="4" height="14" rx="1.2"/>`,
  mic: `<rect ${S} x="9" y="3" width="6" height="11" rx="3"/><path ${S} d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>`,
  note: `<path ${S} d="M9 17.5V6l10-2v11.5"/><circle ${S} cx="6.5" cy="17.5" r="2.5"/><circle ${S} cx="16.5" cy="15.5" r="2.5"/>`,
  pencil: `<path ${S} d="M4 20h4L19.5 8.5a1.9 1.9 0 0 0 0-2.7l-1.3-1.3a1.9 1.9 0 0 0-2.7 0L4 16v4zM13.5 6.5l4 4"/>`,
  type: `<path ${S} d="M3.5 18 8 6h1l4.5 12M5.2 14h6.6"/><circle ${S} cx="18" cy="15" r="3"/><path ${S} d="M21 12v6"/>`,
  printer: `<path ${S} d="M7 9V4h10v5M7 17H5.2A2.2 2.2 0 0 1 3 14.8v-3.6A2.2 2.2 0 0 1 5.2 9h13.6a2.2 2.2 0 0 1 2.2 2.2v3.6a2.2 2.2 0 0 1-2.2 2.2H17M7 14h10v6H7z"/>`,
  book: `<path ${S} d="M5 5a1.5 1.5 0 0 1 1.5-1.5H19V17H7.5A2.5 2.5 0 0 0 5 19.5V5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-4"/>`,
  tag: `<path ${S} d="M3.5 11.8V5a1.5 1.5 0 0 1 1.5-1.5h6.8a1.5 1.5 0 0 1 1 .4l7.3 7.3a1.5 1.5 0 0 1 0 2.1l-6.8 6.8a1.5 1.5 0 0 1-2.1 0L3.9 12.9a1.5 1.5 0 0 1-.4-1.1z"/><circle ${F} cx="8" cy="8" r="1.3"/>`,
  swap: `<path ${S} d="M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5"/>`,
  rhyme: `<circle ${S} cx="9" cy="12" r="5.2"/><circle ${S} cx="15" cy="12" r="5.2"/>`,
  chords: `<rect ${S} x="5" y="5.5" width="14" height="14.5" rx="1.5"/><path ${S} d="M5 10.3h14M5 15.2h14M9.7 5.5V20M14.3 5.5V20M5 3h14"/><circle ${F} cx="9.7" cy="12.7" r="1.5"/><circle ${F} cx="14.3" cy="17.6" r="1.5"/>`,
  hash: `<path ${S} d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>`,
  tuner: `<path ${S} d="M9 3v7.5a3 3 0 0 0 6 0V3M12 13.5V21"/>`,
  import: `<path ${S} d="M12 4v11M7 10.5l5 5 5-5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/>`,
  export: `<path ${S} d="M12 15.5V4M7 8.5l5-5 5 5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/>`,
  folder: `<path ${S} d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>`,
  more: `<circle ${F} cx="5.5" cy="12" r="1.6"/><circle ${F} cx="12" cy="12" r="1.6"/><circle ${F} cx="18.5" cy="12" r="1.6"/>`,
  eye: `<path ${S} d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle ${S} cx="12" cy="12" r="2.8"/>`,
  insert: `<path ${S} d="M19.5 5v5.5a3 3 0 0 1-3 3H6M10 9.5l-4 4 4 4"/>`,
  info: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M12 11v5M12 8h.01"/>`,
  alert: `<path ${S} d="M12 4.5 3.5 19h17L12 4.5zM12 10.5v4M12 17h.01"/>`,
  duplicate: `<rect ${S} x="9" y="9" width="11" height="11" rx="2.2"/><path ${S} d="M5 15V6.2A2.2 2.2 0 0 1 7.2 4H15M14.5 12v5M12 14.5h5"/>`,
  feather: `<path ${S} d="M6 18C6 10.500 10.500 5.500 19 5c.300 8.500-4.500 13-13 13zM3.500 20.500 13.500 10.500M9 15h5.500M12 12h4.800"/>`,
  'book-open': `<path ${S} d="M12 6.800C10.200 5.500 7.800 4.800 4.500 4.800v12.700c3.300 0 5.700.7 7.500 2 1.800-1.300 4.200-2 7.500-2V4.800c-3.300 0-5.700.7-7.500 2zM12 6.800v12.700"/>`,
  clapper: `<rect ${S} x="3.5" y="10.5" width="17" height="9.5" rx="2"/><path ${S} d="M3.700 10.300 19.600 6M7.600 9.200l1.300-3.300M12.600 7.900l1.300-3.300M17 6.700l1-2.600M3.700 10.300 3 7.700l15.900-4.300.7 2.600"/>`,
  calendar: `<rect ${S} x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path ${S} d="M4 10.200h16M8.500 3.500v4M15.500 3.500v4"/>`,
  quill: `<path ${S} stroke-width="1.9" d="M6.500 17.500C6.500 10 11 5 19.500 4.500c.300 8.500-4.500 13-13 13zM3.500 20.500 14 10"/>`,
  mark: `<path ${S} stroke-width="1.9" d="M9.2 17.4V6.4l10-2.3v11.2"/><ellipse ${F} cx="6.5" cy="17.7" rx="3" ry="2.35" transform="rotate(-18 6.5 17.7)"/><ellipse ${F} cx="16.5" cy="15.6" rx="3" ry="2.35" transform="rotate(-18 16.5 15.6)"/>`,
};

export function icon(name, className = 'icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className === 'icon' ? 'icon' : `icon ${className}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

/** An icon-only button with an accessible name and tooltip. */
export function iconButton(name, label, onclick, extraClass = '') {
  return h('button', { class: `icon-btn ${extraClass}`.trim(), title: label, 'aria-label': label, type: 'button', onclick }, icon(name));
}
