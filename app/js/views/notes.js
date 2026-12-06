// The Notes tab: free-form notes kept with a piece — outlines, research, feedback, spare lines.

import { h, icon, iconButton, mount } from '../dom.js';
import { createEditor } from '../editor.js';
import { kindOf } from '../kinds.js';
import { saveSong, state } from '../store.js';
import { confirmDialog } from '../ui.js';
import { firstLine, uid } from '../util.js';

export function renderNotes(container, song) {
  song.notes ??= [];
  let activeId = song.notes[0]?.id || null;
  let editor = null;

  const items = h('div', { class: 'notes-items' });
  const pane = h('div', { class: 'note-pane' });

  mount(container, h('div', { class: 'notes' },
    h('div', { class: 'notes-list' },
      h('div', { class: 'notes-list-head' }, h('span', { class: 'grow' }, 'Notes'), iconButton('plus', 'Add note', () => addNote(), 'sm')),
      items),
    pane));

  function addNote() {
    const now = new Date().toISOString();
    const note = { id: uid('n'), title: 'New note', html: '', text: '', createdAt: now, modifiedAt: now };
    song.notes.push(note);
    activeId = note.id;
    saveSong(song.id, { silent: true });
    renderItems();
    renderPane();
    const title = pane.querySelector('.note-title');
    title?.focus();
    title?.select();
  }

  async function deleteNote(note) {
    const ok = await confirmDialog({ title: `Delete “${note.title}”?`, message: `This note will be removed from “${song.title}”.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    song.notes = song.notes.filter((n) => n.id !== note.id);
    activeId = song.notes[0]?.id || null;
    saveSong(song.id, { silent: true });
    renderItems();
    renderPane();
  }

  function renderItems() {
    mount(items, song.notes.map((note) => h('button', {
      class: `note-item${note.id === activeId ? ' is-active' : ''}`, type: 'button', dataset: { id: note.id },
      onclick: () => { activeId = note.id; renderItems(); renderPane(); },
    },
      h('div', { class: 't' }, note.title || 'Untitled note'),
      h('div', { class: 's' }, firstLine(note.text) || 'Empty'))));
  }

  function renderPane() {
    editor?.destroy();
    editor = null;
    const note = song.notes.find((n) => n.id === activeId);
    if (!note) {
      mount(pane, h('div', { class: 'empty' },
        icon('pencil'),
        h('h3', null, 'No notes yet'),
        h('p', null, kindOf(song).id === 'song'
          ? 'Keep anything that belongs with the song: who you’ve pitched it to, feedback, spare lines, production ideas.'
          : 'Keep anything that belongs with this piece: an outline, research, feedback, lines you cut but can’t let go of.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => addNote() }, icon('plus'), 'Add a note')));
      return;
    }
    const title = h('input', {
      class: 'note-title', type: 'text', value: note.title, 'aria-label': 'Note title',
      oninput: () => {
        note.title = title.value;
        note.modifiedAt = new Date().toISOString();
        saveSong(song.id, { silent: true });
        const item = items.querySelector(`[data-id="${note.id}"] .t`);
        if (item) item.textContent = note.title || 'Untitled note';
      },
      onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); editor?.focusStart(); } },
    });
    editor = createEditor({
      placeholder: 'Write a note…',
      onChange: () => {
        note.html = editor.getHTML();
        note.text = editor.getText();
        note.modifiedAt = new Date().toISOString();
        saveSong(song.id, { silent: true });
        const item = items.querySelector(`[data-id="${note.id}"] .s`);
        if (item) item.textContent = firstLine(note.text) || 'Empty';
      },
    });
    editor.setHTML(note.html);
    editor.setBaseFont({ family: state.settings.defaultFont.family, size: Math.min(state.settings.defaultFont.size, 16) });
    const column = h('div', { class: 'editor-column', style: { paddingTop: '10px' } }, editor.el);
    mount(pane,
      h('div', { class: 'note-head' }, title, iconButton('trash', 'Delete note', () => deleteNote(note))),
      h('div', {
        class: 'editor-scroll',
        onmousedown: (event) => { if (event.target === event.currentTarget || event.target === column) { event.preventDefault(); editor.focus(); } },
      }, column));
  }

  renderItems();
  renderPane();

  return () => {
    editor?.destroy();
    mount(container);
  };
}
