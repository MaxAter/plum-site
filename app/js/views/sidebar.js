// The left column: start something new, the library by kind of writing, search, and
// everything written recently, grouped by date.

import { chooseAndImportLyrics, newSong, revealLibrary, showHelp } from '../actions.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { KINDS, kindOf } from '../kinds.js';
import { countsByKind, labelFor, on, openSong, setView, showLibrary, sortedSongs, state } from '../store.js';
import { HOSTED } from '../platform.js';
import { openMenu } from '../ui.js';
import { recencyGroup } from '../util.js';
import { openSettings } from './settings.js';
import { openSongMenu } from './song-menu.js';
import { openTuner } from './tuner.js';

export function initSidebar(el, { toggleSidebar }) {
  let query = '';

  const searchInput = h('input', {
    class: 'input', type: 'search', placeholder: 'Search your writing', 'aria-label': 'Search your writing', spellcheck: false,
    oninput: () => { query = searchInput.value.trim().toLowerCase(); renderList(); },
    onkeydown: (event) => {
      if (event.key === 'Escape') { searchInput.value = ''; query = ''; renderList(); searchInput.blur(); }
      if (event.key === 'Enter') { const first = list.querySelector('.song-link'); first?.click(); }
    },
  });
  const list = h('div', { class: 'sidebar-list' });
  const count = () => h('span', { class: 'nav-count' });
  const allCount = count();
  const allItem = h('button', { class: 'nav-item', type: 'button', onclick: () => showLibrary(null) }, icon('list'), 'All writing', allCount);
  // New opens a menu of every kind of writing (the same one as New in the library).
  const newItem = h('button', {
    class: 'nav-item nav-new', type: 'button', 'aria-haspopup': 'menu',
    onclick: () => openMenu(newItem, [
      { heading: 'What are you writing?' },
      ...KINDS.map((each, index) => ({ label: each.name, icon: each.icon, focus: index === 0, onSelect: () => newSong(each.id) })),
      { separator: true },
      { label: 'Start page', icon: 'list', onSelect: () => setView({ name: 'home' }) },
    ], { minWidth: 200 }),
  },
    h('span', { class: 'plus' }, icon('plus')), 'New');
  // One shelf per kind of writing; each opens the library narrowed to that kind.
  const kindItems = KINDS.map((kind) => {
    const n = count();
    const button = h('button', { class: 'nav-item nav-kind', type: 'button', onclick: () => showLibrary(kind.id) }, icon(kind.icon), kind.plural, n);
    return { kind, button, n };
  });
  const avatar = h('span', { class: 'avatar' });
  const profileName = h('div', { class: 'profile-name' });

  mount(el,
    h('div', { class: 'sidebar-top', dataset: { drag: '' } },
      h('span', { class: 'sidebar-brand' }, 'Plum'),
      iconButton('sidebar', 'Hide sidebar', toggleSidebar)),
    h('nav', { class: 'sidebar-nav' },
      // Opens the start screen: recent writing, and a way to begin each kind.
      // (⌘N asks what to start from anywhere.)
      newItem,
      allItem,
      h('div', { class: 'nav-kinds' }, kindItems.map((item) => item.button))),
    h('div', { class: 'sidebar-search' }, icon('search'), searchInput),
    list,
    h('div', { class: 'sidebar-footer' },
      h('button', { class: 'profile-btn', type: 'button', title: 'Settings', onclick: () => openSettings() },
        avatar, h('div', { class: 'grow' }, profileName, h('div', { class: 'profile-sub' }, 'Settings'))),
      iconButton('more', 'More', (event) => openMenu(event.currentTarget, [
        { label: 'Guitar reference tuner', icon: 'tuner', onSelect: openTuner },
        { separator: true },
        { label: 'Import files…', icon: 'import', onSelect: () => chooseAndImportLyrics() },
        ...(HOSTED ? [] : [{ label: 'Show library in Finder', icon: 'folder', onSelect: revealLibrary }]),
        { separator: true },
        { label: 'Help', icon: 'info', onSelect: showHelp },
        { label: 'Settings…', icon: 'settings', onSelect: () => openSettings() },
      ], { align: 'end' }))));

  function matches(song) {
    if (!query) return true;
    return song.title.toLowerCase().includes(query)
      || (song.lyricText || '').toLowerCase().includes(query)
      || (labelFor(song)?.name || '').toLowerCase().includes(query);
  }

  /** One piece of writing: its name opens it, and the three dots (or a right-click) open its menu. */
  function songRow(song) {
    const active = state.view.name === 'song' && state.view.songId === song.id;
    const kind = kindOf(song);
    const title = song.title || `Untitled ${kind.name}`;
    const row = h('div', { class: 'song-row' });
    // The row stays lit, with its dots showing, for as long as its menu is open.
    const menu = (anchor) => openSongMenu(anchor, song, {
      onOpen: () => row.classList.add('is-menu-open'),
      onClose: () => row.classList.remove('is-menu-open'),
    });
    const more = h('button', {
      class: 'song-more', type: 'button', title: 'More', 'aria-label': `More for ${title}`, 'aria-haspopup': 'menu',
      onclick: () => menu(more),
    }, icon('more'));
    row.append(
      h('button', {
        class: `song-link${active ? ' is-active' : ''}`, type: 'button', title: `${title} — ${kind.name}`,
        onclick: () => openSong(song.id),
      },
        icon(kind.icon, 'kind-icon'),
        h('span', { class: 't' }, title),
        (song.version || 1) > 1 ? h('span', { class: 'v' }, `v${song.version}`) : null),
      more);
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      menu({ x: event.clientX, y: event.clientY });
    });
    return row;
  }

  function renderList() {
    const inLibrary = state.view.name === 'songs';
    allItem.classList.toggle('is-active', inLibrary && !state.view.kind);
    newItem.classList.toggle('is-active', state.view.name === 'home');
    const counts = countsByKind();
    allCount.textContent = state.songs.size ? String(state.songs.size) : '';
    for (const item of kindItems) {
      item.button.classList.toggle('is-active', inLibrary && state.view.kind === item.kind.id);
      item.n.textContent = counts[item.kind.id] ? String(counts[item.kind.id]) : '';
    }
    const songs = sortedSongs('modifiedAt', 'desc').filter(matches);
    if (!songs.length) {
      mount(list, h('div', { class: 'sidebar-empty' }, query
        ? 'Nothing matches that search.'
        : 'Your writing will appear here. Start something with New.'));
      return;
    }
    const nodes = [];
    if (query) {
      nodes.push(h('div', { class: 'sidebar-group-label' }, `${songs.length} found`));
      for (const song of songs) nodes.push(songRow(song));
    } else {
      let group = null;
      for (const song of songs) {
        const next = recencyGroup(song.modifiedAt);
        if (next !== group) { group = next; nodes.push(h('div', { class: 'sidebar-group-label' }, group)); }
        nodes.push(songRow(song));
      }
    }
    const scroll = list.scrollTop;
    mount(list, nodes);
    list.scrollTop = scroll;
  }

  function renderProfile() {
    const name = state.settings.userName || 'Writer';
    avatar.textContent = name.trim().charAt(0).toUpperCase() || 'W';
    profileName.textContent = name;
  }

  on('songs', renderList);
  on('view', renderList);
  on('labels', renderList);
  on('settings', renderProfile);
  renderList();
  renderProfile();

  return {
    focusSearch() { searchInput.focus(); searchInput.select(); },
  };
}
