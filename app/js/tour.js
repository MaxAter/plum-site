// The short tour shown the first time Plum opens: three notes, each pointing at one part
// of the window. The note about the toolbar needs a piece to be open, so on an empty
// library it waits and shows by itself the first time one is.
//
// settings.tour: undefined (not seen) · 'tools-pending' (seen, toolbar note still owed) · 'done'

import { h } from './dom.js';
import { on, setSetting, state } from './store.js';
import { anyModalOpen } from './ui.js';

const STEPS = {
  start: {
    anchor: () => document.querySelector('.sidebar-nav'),
    side: 'right',
    title: 'Start here',
    text: 'New begins a song, poem, story, essay, script, journal entry or page. Each kind has a shelf of its own below.',
  },
  tools: {
    anchor: () => document.querySelector('.toolbar'),
    side: 'below',
    title: 'Tools beside the page',
    text: 'Rhymes, the Phrasebook, sections, takes and more open next to your writing. Each kind of writing gets the tools that suit it.',
  },
  library: {
    anchor: () => document.querySelector('.sidebar-list'),
    side: 'right',
    title: 'Everything you write',
    text: 'Your pieces are kept here, newest first, and Search finds any line. Settings, at the bottom, has your name, theme and colour.',
  },
};

let active = null;   // { names, index, nodes, cleanup }

const visible = (node) => {
  if (!node) return false;
  const box = node.getBoundingClientRect();
  return box.width > 8 && box.height > 8;
};

function place() {
  if (!active) return;
  const step = STEPS[active.names[active.index]];
  const target = step.anchor();
  if (!visible(target)) { finish(); return; }
  const { ring, note } = active.nodes;
  const box = target.getBoundingClientRect();
  const pad = 4;
  const top = Math.max(4, box.top - pad);
  const left = Math.max(4, box.left - pad);
  const width = Math.min(window.innerWidth - 4, box.right + pad) - left;
  const height = Math.min(window.innerHeight - 4, box.bottom + pad) - top;
  Object.assign(ring.style, { top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });

  note.dataset.side = step.side;
  const noteBox = note.getBoundingClientRect();
  const gap = 16;
  let x;
  let y;
  if (step.side === 'right') {
    x = left + width + gap;
    y = top + Math.min(height / 2, 150) - noteBox.height / 2;
  } else {
    x = left + Math.min(width / 2, 380) - noteBox.width / 2;
    y = top + height + gap;
  }
  x = Math.max(12, Math.min(x, window.innerWidth - noteBox.width - 12));
  y = Math.max(12, Math.min(y, window.innerHeight - noteBox.height - 12));
  Object.assign(note.style, { left: `${x}px`, top: `${y}px` });
}

function render() {
  const { names, index, nodes } = active;
  const step = STEPS[names[index]];
  const last = index === names.length - 1;
  nodes.note.replaceChildren(
    h('span', { class: 'tour-tail', 'aria-hidden': 'true' }),
    h('h3', { class: 'tour-title', id: 'tour-title' }, step.title),
    h('p', { class: 'tour-text' }, step.text),
    h('div', { class: 'tour-foot' },
      names.length > 1 ? h('span', { class: 'tour-count' }, `${index + 1} of ${names.length}`) : null,
      h('span', { class: 'tour-spacer' }),
      last ? null : h('button', { class: 'btn btn-ghost', type: 'button', onclick: finish }, 'Skip'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: next }, last ? 'Done' : 'Next')));
  place();
  nodes.note.querySelector('.btn-primary')?.focus();
}

function next() {
  if (!active) return;
  if (active.index >= active.names.length - 1) { finish(); return; }
  active.index++;
  render();
}

function finish() {
  if (!active) return;
  const owed = active.owesTools && !active.names.includes('tools');
  active.cleanup();
  active = null;
  setSetting('tour', owed ? 'tools-pending' : 'done');
}

function show(names, { owesTools = false } = {}) {
  names = names.filter((name) => visible(STEPS[name].anchor()));
  if (!names.length || active) return false;
  const ring = h('div', { class: 'tour-ring', 'aria-hidden': 'true' });
  const note = h('div', { class: 'tour-note', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-title' });
  const layer = h('div', { class: 'tour', onmousedown: (event) => { if (!note.contains(event.target)) event.preventDefault(); } }, ring, note);
  const onKey = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); }
    else if (event.key === 'ArrowRight' || event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); next(); }
    else if (event.key === 'ArrowLeft' && active.index > 0) { event.preventDefault(); active.index--; render(); }
    else if (event.key !== 'Tab') { event.stopPropagation(); }
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  document.getElementById('overlays').append(layer);
  active = {
    names, index: 0, nodes: { ring, note }, owesTools,
    cleanup: () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      layer.remove();
    },
  };
  render();
  return true;
}

/** Show the whole tour now, whatever has been seen before (Help ▸ Show the tour). */
export function replayTour() {
  if (active) return;
  show(['start', 'tools', 'library']);
}

/** Called once the window is built. */
export function initTour() {
  const begin = () => {
    if (active || anyModalOpen()) return;
    const seen = state.settings.tour;
    if (seen === 'done') return;
    if (seen === 'tools-pending') { show(['tools']); return; }
    const hasToolbar = visible(STEPS.tools.anchor());
    show(hasToolbar ? ['start', 'tools', 'library'] : ['start', 'library'], { owesTools: !hasToolbar });
  };
  // Let the first view settle (and the window finish sizing) before measuring anything.
  setTimeout(begin, 500);
  on('view', () => { if (state.settings.tour === 'tools-pending') setTimeout(begin, 350); });
}
