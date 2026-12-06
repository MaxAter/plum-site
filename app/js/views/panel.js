// The panels on the right: Words (rhymes, synonyms and opposites, a tab each), the Phrasebook,
// the takes of the current line and the piece's sections. Any of them can be open at once, side by side, each with a
// width of its own (drag its left edge). A panel can also be popped out into a window of
// its own, and put back.
//
// A popped-out panel is still drawn by this page: the new window starts empty and the
// panel's elements are simply placed in it. So nothing has to be passed between windows;
// the panel keeps talking to the editor exactly as it does when docked.

import { h, icon, iconButton, mount } from '../dom.js';
import { closePanel, dockPanel, on, popPanel, setSetting, state } from '../store.js';
import { toast } from '../ui.js';
import { clamp } from '../util.js';
import { renderArrangePanel } from './arrange-panel.js';
import { renderPhrasebook } from './phrasebook.js';
import { renderTakesPanel } from './takes-panel.js';
import { WORD_TOOLS } from './word-tool.js';
import { renderTool, renderWords } from './words-panel.js';

const PANELS = {
  words: { title: 'Words', icon: 'words', render: renderWords },
  // Each tab of Words can also stand as a panel of its own.
  ...Object.fromEntries(WORD_TOOLS.map((tool) => [tool.id, { title: tool.label, icon: tool.icon, render: (body) => renderTool(body, tool) }])),
  phrasebook: { title: 'Phrasebook', icon: 'book-open', render: renderPhrasebook },
  takes: { title: 'Takes', icon: 'layers', render: renderTakesPanel },
  arrange: { title: 'Arrange', icon: 'arrange', render: renderArrangePanel },
};
const ORDER = Object.keys(PANELS);          // left to right when docked
const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 260;

export function initPanels(dock) {
  const shown = new Map();        // id → { mode, el, body, cleanup, key, win, stop }

  const widthOf = (id) => state.settings.panelWidths?.[id] || DEFAULT_WIDTH;
  const songKey = () => (state.view.name === 'song' ? state.view.songId : '');

  function build(id, mode) {
    const spec = PANELS[id];
    const body = h('div', { class: 'panel-body' });
    const title = h('div', { class: 'panel-title' }, icon(spec.icon), spec.title);
    if (mode === 'window') {
      const el = h('div', { class: 'panel is-window' },
        h('div', { class: 'panel-header' },
          title, h('span', { class: 'grow' }),
          iconButton('dock', 'Put back in the main window', () => dockPanel(id))),
        body);
      return { el, body };
    }
    // Docked: the name is a button that pops the panel out; the left edge resizes it.
    const pop = h('button', { class: 'panel-title panel-pop', type: 'button', title: `Open ${spec.title} in its own window`, onclick: () => popPanel(id) },
      icon(spec.icon), spec.title, icon('popout', 'icon-sm'));
    const resizer = h('div', { class: 'panel-resizer', title: 'Drag to resize' });
    const el = h('aside', { class: 'panel', 'aria-label': spec.title, style: { width: `${widthOf(id)}px` } },
      resizer,
      h('div', { class: 'panel-header', dataset: { drag: '' } },
        pop, h('span', { class: 'grow' }),
        iconButton('popout', `Open ${spec.title} in its own window`, () => popPanel(id)),
        iconButton('x', `Close ${spec.title}`, () => closePanel(id))),
      body);
    resizer.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      resizer.classList.add('is-dragging');
      let width = el.offsetWidth;
      const move = (e) => {
        width = clamp(el.getBoundingClientRect().right - e.clientX, MIN_WIDTH, Math.round(window.innerWidth * 0.62));
        el.style.width = `${width}px`;
      };
      const up = () => {
        resizer.classList.remove('is-dragging');
        resizer.removeEventListener('pointermove', move);
        resizer.removeEventListener('pointerup', up);
        setSetting('panelWidths', { ...(state.settings.panelWidths || {}), [id]: Math.round(width) });
      };
      resizer.addEventListener('pointermove', move);
      resizer.addEventListener('pointerup', up);
    });
    return { el, body };
  }

  // ── a window of its own ──────────────────────────────────────────────────

  /** The look of this window (theme, accent, stylesheets), given to a popped-out one. */
  function dress(doc) {
    const from = document.documentElement;
    for (const name of ['lang', 'data-theme', 'data-accent']) {
      if (from.hasAttribute(name)) doc.documentElement.setAttribute(name, from.getAttribute(name));
    }
  }

  function openWindow(id) {
    const spec = PANELS[id];
    const width = widthOf(id);
    const left = Math.max(0, window.screenX + window.outerWidth - width - 40);
    const win = window.open(`about:blank#${id}`, `plum-${id}`, `popup=yes,width=${width},height=${Math.min(720, Math.max(420, window.innerHeight - 120))},left=${left},top=${window.screenY + 90}`);
    if (!win) return null;
    const doc = win.document;
    doc.title = spec.title;
    dress(doc);
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      if (link.media === 'print') continue;
      const copy = doc.createElement('link');
      copy.rel = 'stylesheet';
      copy.href = link.href;                       // absolute, so it loads from a blank page
      doc.head.append(copy);
    }
    doc.body.className = 'popout';
    return win;
  }

  function closeWindow(entry) {
    entry.stop?.();
    try { entry.win?.close(); } catch { /* already gone */ }
    entry.win = null;
  }

  // ── keeping what is on screen in step with the store ─────────────────────

  function remove(id) {
    const entry = shown.get(id);
    if (!entry) return;
    entry.cleanup?.();
    if (entry.mode === 'window') closeWindow(entry);
    entry.el.remove();
    shown.delete(id);
  }

  function add(id, mode) {
    const entry = { mode, ...build(id, mode), cleanup: null, key: null, win: null, stop: null };
    if (mode === 'window') {
      const win = openWindow(id);
      if (!win) {
        toast(`Couldn’t open a window for ${PANELS[id].title}.`);
        dockPanel(id);
        return;
      }
      entry.win = win;
      win.document.body.append(entry.el);
      // The writer closing that window closes the panel. (`closed` is watched as well:
      // not every kind of window says goodbye.)
      const gone = () => { if (shown.get(id) === entry && entry.win) { entry.win = null; closePanel(id); } };
      win.__plumGone = gone;
      win.addEventListener('pagehide', gone);
      const watch = setInterval(() => { if (win.closed) gone(); }, 600);
      entry.stop = () => { clearInterval(watch); win.removeEventListener('pagehide', gone); win.__plumGone = null; };
    } else {
      // Docked panels keep one order, whatever order they were opened in.
      const after = ORDER.slice(ORDER.indexOf(id) + 1).map((other) => shown.get(other)).find((other) => other?.mode === 'dock');
      dock.insertBefore(entry.el, after?.el || null);
    }
    shown.set(id, entry);
  }

  function render() {
    for (const id of [...shown.keys()]) {
      if (state.panels[id] !== shown.get(id).mode) remove(id);
    }
    for (const id of ORDER) {
      const mode = state.panels[id];
      if (mode && !shown.has(id)) add(id, mode);
    }
    // Each panel is drawn for the piece on screen, and again when that changes.
    const key = songKey();
    for (const [id, entry] of shown) {
      if (entry.key === key) continue;
      entry.cleanup?.();
      entry.key = key;
      entry.cleanup = PANELS[id].render(entry.body);
    }
    dock.hidden = ![...shown.values()].some((entry) => entry.mode === 'dock');
  }

  on('panel', render);
  on('view', render);
  on('settings', (change) => {
    if (change && change.key !== 'theme' && change.key !== 'accent') return;
    for (const entry of shown.values()) if (entry.win) dress(entry.win.document);
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    setTimeout(() => { for (const entry of shown.values()) if (entry.win) dress(entry.win.document); }, 0);
  });
  // Their windows go when this one does.
  window.addEventListener('pagehide', () => { for (const entry of shown.values()) if (entry.win) closeWindow(entry); });
  render();
}
