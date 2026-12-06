// Settings: who you are, how it looks, labels, and the library.

import { ACCENTS, resolveAccent } from '../accents.js';
import { countLabel } from '../kinds.js';
import { exportSongs, revealLibrary } from '../actions.js';
import { api } from '../api.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { HOSTED } from '../platform.js';
import { addLabel, removeLabel, renameLabel, setSetting, state } from '../store.js';
import { confirmDialog, openModal } from '../ui.js';

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'appearance', label: 'Appearance', icon: 'eye' },
  { id: 'labels', label: 'Labels', icon: 'tag' },
  { id: 'library', label: 'Library', icon: 'folder' },
];
const BUILT_IN_FONTS = ['System Serif', 'System Sans', 'System Mono'];

let open = null;      // the dialog currently showing, so a second request just switches section

export function openSettings(section = 'general') {
  if (open) { open.show(section); return; }

  const nav = h('div', { class: 'settings-nav' }, h('div', { class: 'modal-title' }, 'Settings'));
  const pane = h('div', { class: 'settings-pane' });
  const buttons = new Map();
  for (const item of SECTIONS) {
    const button = h('button', { class: 'nav-item', type: 'button', onclick: () => show(item.id) }, icon(item.icon), item.label);
    buttons.set(item.id, button);
    nav.append(button);
  }
  nav.append(h('span', { class: 'grow' }), h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Done'));

  const row = (name, desc, ...control) => h('div', { class: 'setting-row' },
    h('div', { class: 'info' }, h('div', { class: 'name' }, name), desc ? h('div', { class: 'desc' }, desc) : null),
    h('div', { class: 'control' }, control));

  const renderers = {
    general() {
      const name = h('input', { class: 'input', type: 'text', value: state.settings.userName, placeholder: 'Your name', style: { width: '200px' }, onchange: () => setSetting('userName', name.value.trim()) });
      const font = state.settings.defaultFont;
      const family = h('select', { class: 'select', style: { width: '200px' }, onchange: () => setSetting('defaultFont', { ...state.settings.defaultFont, family: family.value }) },
        h('optgroup', { label: 'Built in' }, BUILT_IN_FONTS.map((f) => h('option', { value: f }, f))));
      const onMac = h('optgroup', { label: HOSTED ? 'Common fonts' : 'On this Mac' });
      family.append(onMac);
      if (!BUILT_IN_FONTS.includes(font.family)) onMac.append(h('option', { value: font.family }, font.family));
      family.value = font.family;
      api.fonts().then((list) => {
        mount(onMac, list.map((f) => h('option', { value: f }, f)));
        family.value = state.settings.defaultFont.family;
      }).catch(() => {});
      const size = h('input', {
        class: 'input', type: 'number', min: 9, max: 72, value: font.size, style: { width: '70px' },
        onchange: () => setSetting('defaultFont', { ...state.settings.defaultFont, size: Math.min(72, Math.max(9, Number(size.value) || 17)) }),
      });
      mount(pane,
        h('h2', null, 'General'),
        h('p', { class: 'lead' }, 'The basics.'),
        row('Your name', 'Shown at the bottom of the sidebar.', name),
        row('Default font', 'What new writing starts in (scripts start in a typewriter font). Each piece can still have its own; change it from Format.', family, size));
    },

    appearance() {
      const themes = [['system', 'Match system'], ['light', 'Light'], ['dark', 'Dark']];
      const control = h('div', { class: 'segmented' }, themes.map(([id, label]) => h('button', {
        type: 'button', class: state.settings.theme === id ? 'is-active' : '',
        onclick: () => { setSetting('theme', id); renderers.appearance(); },
      }, label)));
      const chosen = resolveAccent(state.settings.accent);
      const accents = h('div', { class: 'accent-picker', role: 'radiogroup', 'aria-label': 'Accent colour' }, ACCENTS.map((accent) => h('button', {
        type: 'button', class: `accent-swatch${accent.id === chosen ? ' is-active' : ''}`, role: 'radio', 'aria-checked': String(accent.id === chosen),
        title: accent.name, 'aria-label': accent.name, style: { background: `var(--swatch-${accent.id})` },
        onclick: () => { setSetting('accent', accent.id); renderers.appearance(); },
      })));
      const syllables = h('input', { type: 'checkbox', checked: state.settings.showSyllables, onchange: () => setSetting('showSyllables', syllables.checked) });
      mount(pane,
        h('h2', null, 'Appearance'),
        h('p', { class: 'lead' }, 'How Plum looks.'),
        row('Colour mode', `Light, dark, or whatever your ${HOSTED ? 'device' : 'Mac'} is set to.`, control),
        row('Accent colour', `The colour of buttons, highlights and the cursor. Now: ${ACCENTS.find((accent) => accent.id === chosen).name}.`, accents),
        row('Syllable counts', 'Show the number of syllables beside each line of a song or poem.', h('label', { class: 'check' }, syllables, 'Show')));
    },

    labels() {
      const list = h('div', { class: 'label-list' });
      const renderList = () => {
        mount(list, state.labels.length ? state.labels.map((label) => {
          const input = h('input', { class: 'input', type: 'text', value: label.name, 'aria-label': 'Label name', onchange: () => renameLabel(label.id, input.value) });
          const used = [...state.songs.values()].filter((s) => s.labelId === label.id).length;
          return h('div', { class: 'label-row' }, input, h('span', { class: 'muted', style: { fontSize: '12.5px', minWidth: '62px' } }, countLabel(used)),
            iconButton('trash', 'Delete this label', async () => {
              if (used && !(await confirmDialog({ title: `Delete the label “${label.name}”?`, message: `${countLabel(used)} will lose this label. The writing itself stays.`, confirmLabel: 'Delete label', danger: true }))) return;
              removeLabel(label.id);
              renderList();
            }));
        }) : h('p', { class: 'hint' }, 'No labels yet.'));
      };
      const fresh = h('input', {
        class: 'input', type: 'text', placeholder: 'New label, e.g. Album, Novel, Finished', style: { flex: '1 1 auto' },
        onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); add(); } },
      });
      const add = () => { if (addLabel(fresh.value)) { fresh.value = ''; renderList(); fresh.focus(); } };
      renderList();
      mount(pane,
        h('h2', null, 'Labels'),
        h('p', { class: 'lead' }, 'Labels are another way to sort and filter your writing — by project, genre, mood, or how finished it is. They work across every kind: one label can hold an album’s songs or a book’s chapters. Assign one from the label button beside a title.'),
        list,
        h('div', { class: 'label-row' }, fresh, h('button', { class: 'btn', type: 'button', onclick: add }, icon('plus'), 'Add')));
    },

    library() {
      if (HOSTED) {
        mount(pane,
          h('h2', null, 'Library'),
          h('p', { class: 'lead' }, 'Everything saves automatically in this browser, on this device.'),
          row('Where it lives', 'What you write here stays in this browser. It doesn’t sync with the Mac or iPhone app, and clearing this site’s data in the browser removes it.'),
          row('Export everything', `Download all ${countLabel(state.songs.size)} as a .zip of .rtf and .txt documents, notes and audio.`,
            h('button', { class: 'btn', type: 'button', disabled: state.songs.size === 0, onclick: () => exportSongs([...state.songs.keys()]) }, icon('export'), 'Export…')),
          h('p', { class: 'hint', style: { marginTop: '14px' } },
            `Plum for the web, version ${state.boot.app.version}. Deleting can be undone for a few seconds; export regularly to keep a copy of your work.`));
        return;
      }
      mount(pane,
        h('h2', null, 'Library'),
        h('p', { class: 'lead' }, 'Everything saves automatically, as plain files you can back up or sync: one file per piece of writing, plus your recordings.'),
        row('Where it lives', h('span', { class: 'path' }, state.boot.dataDir), h('button', { class: 'btn', type: 'button', onclick: revealLibrary }, icon('folder'), 'Show in Finder')),
        row('Export everything', `Write all ${countLabel(state.songs.size)} out as folders of .rtf and .txt documents, notes and audio.`,
          h('button', { class: 'btn', type: 'button', disabled: state.songs.size === 0, onclick: () => exportSongs([...state.songs.keys()]) }, icon('export'), 'Export…')),
        h('p', { class: 'hint', style: { marginTop: '14px' } },
          'Deleted writing and recordings are moved to a Trash folder inside the library rather than erased, and the library keeps a daily backup of your writing in its Backups folder.'));
    },
  };

  function show(id) {
    const target = renderers[id] ? id : 'general';
    for (const [key, button] of buttons) button.classList.toggle('is-active', key === target);
    pane.scrollTop = 0;
    renderers[target]();
  }

  const dialog = openModal({
    bare: true, wide: true,
    body: h('div', { class: 'settings' }, nav, pane),
    onClose: () => { open = null; },
  });
  dialog.el.setAttribute('aria-label', 'Settings');
  open = { show };
  show(section);
}
