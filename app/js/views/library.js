// The library as a sortable, searchable table: everything, or one kind of writing.

import { chooseAndImportLyrics, duplicateSongs, exportSongs, newSong, removeSongs } from '../actions.js';
import { h, icon, mount } from '../dom.js';
import { countLabel, KINDS, kindOf } from '../kinds.js';
import { openMenu } from '../ui.js';
import { labelFor, on, openSong, setSetting, sortedSongs, state, wordsIn } from '../store.js';
import { firstLine, formatDateTime } from '../util.js';

/** The rows currently selected in the table, for menu commands such as Export. */
export const librarySelection = new Set();

// `only: 'all'` columns show when the library lists every kind. As the window narrows,
// `narrow: false` columns step aside first, then `narrow: 'mid'` ones.
const ALL_COLUMNS = [
  { key: 'title', label: 'Title & first line', width: null },
  { key: 'kind', label: 'Kind', width: '132px', only: 'all' },
  { key: 'label', label: 'Label', width: '15%', narrow: 'mid' },
  { key: 'words', label: 'Words', width: '78px' },
  { key: 'createdAt', label: 'Created', width: '172px', narrow: false },
  { key: 'modifiedAt', label: 'Modified', width: '172px' },
];

export function renderLibrary({ body }) {
  const cleanups = [];
  let query = '';
  let labelFilter = '';        // '' = any, '-' = no label, otherwise a label id
  let anchor = null;           // last clicked row, for shift-selection
  let visible = [];
  let kind = state.view.kind || null;      // which shelf is showing; null = all writing
  let columns = [];

  const search = h('input', {
    class: 'input', type: 'search', 'aria-label': 'Search', spellcheck: false,
    oninput: () => { query = search.value.trim().toLowerCase(); renderRows(); },
  });
  const scope = h('select', { class: 'select', 'aria-label': 'Search in', onchange: () => { setSetting('searchScope', scope.value); renderRows(); } },
    h('option', { value: 'all' }, 'All fields'),
    h('option', { value: 'title' }, 'Title'),
    h('option', { value: 'lyric' }, 'Text'),
    h('option', { value: 'label' }, 'Label'));
  scope.value = state.settings.searchScope || 'all';
  const labelSelect = h('select', { class: 'select', 'aria-label': 'Filter by label', onchange: () => { labelFilter = labelSelect.value; renderRows(); } });
  const count = h('span', { class: 'count' });
  const headRow = h('tr');
  const tbody = h('tbody');
  const colgroup = h('colgroup');
  const table = h('table', { class: 'songs-table' }, colgroup, h('thead', null, headRow), tbody);
  const cellClass = (column) => (column.narrow === false ? 'col-wide' : column.narrow === 'mid' ? 'col-mid' : null);
  const tableWrap = h('div', { class: 'table-wrap', tabIndex: 0, onkeydown: onKey }, table);

  const duplicateBtn = h('button', { class: 'btn', type: 'button', title: 'Make a new version with the same title and text', onclick: () => duplicateSongs([...librarySelection]) }, icon('duplicate'), 'Duplicate');
  const exportBtn = h('button', { class: 'btn', type: 'button', onclick: () => exportSongs([...librarySelection]) }, icon('export'), 'Export…');
  const deleteBtn = h('button', { class: 'btn btn-danger', type: 'button', onclick: () => removeSongs([...librarySelection]) }, icon('trash'), 'Delete');
  const importBtn = h('button', {
    class: 'btn', type: 'button', title: 'Import documents: .txt, .rtf, .doc or .docx',
    onclick: () => chooseAndImportLyrics(kind),
  }, icon('import'), 'Import…');
  const pageTitle = h('h1', { class: 'page-title grow' });
  // New opens a menu of every kind of writing; on a shelf, that shelf's kind comes first.
  const newBtn = h('button', {
    class: 'btn btn-primary', type: 'button', 'aria-haspopup': 'menu',
    onclick: () => {
      const order = [...KINDS].sort((a, b) => (b.id === kind) - (a.id === kind));
      openMenu(newBtn, [
        { heading: 'What are you writing?' },
        ...order.map((each, index) => ({ label: each.name, icon: each.icon, focus: index === 0, onSelect: () => newSong(each.id) })),
      ], { align: 'end', minWidth: 200 });
    },
  });

  mount(body, h('div', { class: 'library' },
    h('div', { class: 'library-header' },
      pageTitle,
      h('div', { class: 'library-actions' }, importBtn, exportBtn, duplicateBtn, deleteBtn, newBtn)),
    h('div', { class: 'library-tools' },
      h('div', { class: 'search-field' }, icon('search'), search),
      scope, labelSelect, count),
    tableWrap));

  function matches(song) {
    if (labelFilter === '-' && song.labelId) return false;
    if (labelFilter && labelFilter !== '-' && song.labelId !== labelFilter) return false;
    if (!query) return true;
    const where = scope.value;
    const inTitle = song.title.toLowerCase().includes(query);
    const inLyric = (song.lyricText || '').toLowerCase().includes(query);
    const inLabel = (labelFor(song)?.name || '').toLowerCase().includes(query);
    if (where === 'title') return inTitle;
    if (where === 'lyric') return inLyric;
    if (where === 'label') return inLabel;
    return inTitle || inLyric || inLabel;
  }

  function renderLabels() {
    const previous = labelFilter;
    mount(labelSelect,
      h('option', { value: '' }, 'All labels'),
      state.labels.map((label) => h('option', { value: label.id }, label.name)),
      h('option', { value: '-' }, 'No label'));
    labelSelect.value = [...labelSelect.options].some((o) => o.value === previous) ? previous : '';
    labelFilter = labelSelect.value;
    labelSelect.hidden = state.labels.length === 0;
  }

  /** The parts that depend on which shelf is showing: heading, buttons, columns. */
  function renderShelf() {
    const shelf = kind ? kindOf(kind) : null;
    pageTitle.textContent = shelf ? shelf.plural : 'All writing';
    search.placeholder = shelf ? `Search ${shelf.many}` : 'Search your writing';
    mount(newBtn, icon('plus'), shelf ? `New ${shelf.name.toLowerCase()}` : 'New', icon('chevron-down', 'icon-sm'));
    columns = ALL_COLUMNS.filter((column) => !(column.only === 'all' && shelf));
    mount(colgroup, columns.map((column) => h('col', { class: cellClass(column), style: column.width ? { width: column.width } : null })));
    renderHead();
  }

  function renderHead() {
    const { key, dir } = state.settings.sort;
    mount(headRow, columns.map((column) => h('th', { class: cellClass(column), 'aria-sort': key === column.key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('button', {
        class: 'sort-btn', type: 'button',
        onclick: () => {
          const next = key === column.key ? (dir === 'asc' ? 'desc' : 'asc') : (['title', 'label', 'kind'].includes(column.key) ? 'asc' : 'desc');
          setSetting('sort', { key: column.key, dir: next });
          renderHead();
          renderRows();
        },
      }, column.label, key === column.key ? icon(dir === 'asc' ? 'chevron-up' : 'chevron-down') : null))));
  }

  function updateButtons() {
    const n = librarySelection.size;
    duplicateBtn.disabled = n === 0;
    exportBtn.disabled = n === 0;
    deleteBtn.disabled = n === 0;
    const total = kind ? [...state.songs.values()].filter((s) => s.kind === kind).length : state.songs.size;
    count.textContent = n > 1 ? `${n} of ${visible.length} selected` : visible.length === total ? countLabel(total, kind) : `${visible.length} of ${countLabel(total, kind)}`;
  }

  function select(id, event) {
    if (event?.shiftKey && anchor) {
      const ids = visible.map((s) => s.id);
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        librarySelection.clear();
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) librarySelection.add(ids[i]);
      }
    } else if (event?.metaKey || event?.ctrlKey) {
      if (librarySelection.has(id)) librarySelection.delete(id); else librarySelection.add(id);
      anchor = id;
    } else {
      librarySelection.clear();
      librarySelection.add(id);
      anchor = id;
    }
    for (const row of tbody.children) row.classList.toggle('is-selected', librarySelection.has(row.dataset.id));
    updateButtons();
  }

  function renderRows() {
    const { key, dir } = state.settings.sort;
    visible = sortedSongs(key, dir, kind).filter(matches);
    for (const id of [...librarySelection]) if (!visible.some((s) => s.id === id)) librarySelection.delete(id);

    if (!visible.length) {
      const shelf = kind ? kindOf(kind) : null;
      const none = shelf ? ![...state.songs.values()].some((s) => s.kind === kind) : state.songs.size === 0;
      mount(tbody, h('tr', { class: 'is-empty' }, h('td', { colSpan: columns.length, style: { height: '180px', textAlign: 'center', whiteSpace: 'normal' } },
        !none
          ? 'Nothing matches that search.'
          : shelf
            ? h('span', null, `No ${shelf.many} yet. Start one with `, h('strong', null, `New ${shelf.name.toLowerCase()}`), ', or import one you already have.')
            : h('span', null, 'Nothing here yet. Start something with ', h('strong', null, 'New'), ', or import writing you already have.'))));
      updateButtons();
      return;
    }
    const cells = {
      title: (song) => h('td', null, h('div', { class: 'cell-title' },
        h('span', { class: 't' }, song.title || `Untitled ${kindOf(song).name}`),
        (song.version || 1) > 1 ? h('span', { class: 'badge', title: `Version ${song.version}` }, `v${song.version}`) : null,
        h('span', { class: 's' }, firstLine(song.lyricText)))),
      kind: (song) => h('td', null, h('span', { class: 'kind-tag' }, icon(kindOf(song).icon), kindOf(song).name)),
      label: (song) => { const label = labelFor(song); return h('td', { class: 'col-mid' }, label ? h('span', { class: 'label-pill' }, label.name) : ''); },
      words: (song) => h('td', { class: 'num' }, wordsIn(song) ? wordsIn(song).toLocaleString() : ''),
      createdAt: (song) => h('td', { class: 'num col-wide' }, formatDateTime(song.createdAt)),
      modifiedAt: (song) => h('td', { class: 'num' }, formatDateTime(song.modifiedAt)),
    };
    mount(tbody, visible.map((song) => h('tr', {
      class: librarySelection.has(song.id) ? 'is-selected' : '',
      dataset: { id: song.id },
      onclick: (event) => select(song.id, event),
      ondblclick: () => openSong(song.id, 'lyric'),
    }, columns.map((column) => cells[column.key](song)))));
    updateButtons();
  }

  function onKey(event) {
    if (event.target !== tableWrap) return;
    const ids = visible.map((s) => s.id);
    if (!ids.length) return;
    const current = anchor && ids.includes(anchor) ? ids.indexOf(anchor) : -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.min(ids.length - 1, Math.max(0, current + (event.key === 'ArrowDown' ? 1 : -1)));
      select(ids[next], event.shiftKey ? event : null);
      if (event.shiftKey) anchor = ids[next];
      tbody.children[next]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && librarySelection.size === 1) {
      event.preventDefault();
      openSong([...librarySelection][0], 'lyric');
    } else if ((event.key === 'Backspace' || event.key === 'Delete') && librarySelection.size) {
      event.preventDefault();
      removeSongs([...librarySelection]);
    } else if (event.key === 'a' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      ids.forEach((id) => librarySelection.add(id));
      renderRows();
    }
  }

  renderLabels();
  renderShelf();
  renderRows();
  cleanups.push(on('songs', renderRows));
  // Moving between shelves in the sidebar keeps this screen and changes what it lists.
  cleanups.push(on('view', (view) => {
    if (view.name !== 'songs' || (view.kind || null) === kind) return;
    kind = view.kind || null;
    librarySelection.clear();
    anchor = null;
    renderShelf();
    renderRows();
    tableWrap.scrollTop = 0;
  }));
  cleanups.push(on('labels', () => { renderLabels(); renderRows(); }));

  return () => {
    cleanups.forEach((off) => off());
    librarySelection.clear();
  };
}
