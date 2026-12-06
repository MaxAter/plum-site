// The Arrange panel: the sections of the piece on screen, in order (sections.js).
// Click one to go to it; drag it, or use its arrows, to move it; repeat it with Duplicate.

import { ctx } from '../context.js';
import { h, iconButton, mount } from '../dom.js';
import { kindOf } from '../kinds.js';
import { on, state } from '../store.js';

export function renderArrangePanel(container) {
  const body = h('div', { class: 'arrange-panel' });
  mount(container, body);
  let dragging = null;

  const clearDrop = () => { for (const row of body.querySelectorAll('.drop-before, .drop-after')) row.classList.remove('drop-before', 'drop-after'); };

  function row(item, total) {
    const sections = ctx.sections;
    const el = h('div', {
      class: `arrange-row${item.current ? ' is-current' : ''}${item.strong ? ' is-strong' : ''}${item.fixed ? ' is-fixed' : ''}`,
      draggable: !item.fixed,
      onclick: () => sections.goTo(item.index),
    },
      h('div', { class: 'arrange-text' },
        h('div', { class: 'arrange-name' }, item.name),
        item.preview ? h('div', { class: 'arrange-preview' }, item.preview) : null),
      h('span', { class: 'arrange-count' }, item.count ? String(item.count) : ''),
      item.fixed ? null : h('div', { class: 'arrange-actions', onclick: (event) => event.stopPropagation() },
        iconButton('chevron-up', 'Move up', () => sections.move(item.index, item.index - 1), 'sm'),
        iconButton('chevron-down', 'Move down', () => sections.move(item.index, item.index + 1), 'sm'),
        iconButton('duplicate', 'Duplicate', () => sections.duplicate(item.index), 'sm')));
    if (item.fixed) return el;
    const [up, down] = el.querySelectorAll('.arrange-actions button');
    up.disabled = item.index === 0;
    down.disabled = item.index === total - 1;
    el.addEventListener('dragstart', (event) => {
      dragging = item.index;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', item.name);
      el.classList.add('is-dragging');
    });
    el.addEventListener('dragend', () => { dragging = null; el.classList.remove('is-dragging'); clearDrop(); });
    el.addEventListener('dragover', (event) => {
      if (dragging === null) return;
      event.preventDefault();
      const box = el.getBoundingClientRect();
      const after = event.clientY > box.top + box.height / 2;
      clearDrop();
      el.classList.add(after ? 'drop-after' : 'drop-before');
    });
    el.addEventListener('drop', (event) => {
      if (dragging === null) return;
      event.preventDefault();
      const after = el.classList.contains('drop-after');
      const from = dragging;
      let to = item.index + (after ? 1 : 0);
      if (to > from) to -= 1;
      dragging = null;
      clearDrop();
      sections.move(from, to);
    });
    return el;
  }

  function render() {
    const sections = ctx.sections;
    const song = state.view.name === 'song' ? state.songs.get(state.view.songId) : null;
    const kind = song ? kindOf(song) : null;
    if (!sections || !kind) {
      mount(body, h('p', { class: 'arrange-hint' }, 'Open a piece of writing on its text tab to arrange it.'));
      return;
    }
    const { opening, rows } = sections.list();
    if (!rows.length) {
      mount(body, h('p', { class: 'arrange-hint' }, kind.script
        ? 'Scene headings, acts and sequences appear here as you write them. Drag one to move the whole scene.'
        : `No sections yet. Put the cursor on a line and choose Section in the toolbar to label it (${kind.sections.slice(0, 3).map((item) => item.name).join(', ')}…). Each label starts a section you can move from here.`));
      return;
    }
    mount(body,
      opening ? row(opening, rows.length) : null,
      rows.map((item) => row(item, rows.length)),
      h('p', { class: 'arrange-hint' }, 'Drag a section to move it, with everything under it.'));
  }

  const cleanups = [on('sections', render), on('view', render)];
  render();
  return () => { cleanups.forEach((off) => off()); mount(container); };
}
