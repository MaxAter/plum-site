// Startup: load the library, build the window's three columns, and route between views.

import { resolveAccent } from './accents.js';
import {
  chooseAndImportLyrics, duplicateSongs, exportSongPDF, exportSongs, importLyricFiles, newSong, printSong, showHelp,
} from './actions.js';
import { native } from './context.js';
import { h, icon, iconButton, mount } from './dom.js';
import { currentSong, emit, flush, load, on, openPanel, closePanel, dockedPanels, panelOpen, openSong, setSetting, setView, showLibrary, sortedSongs, state, togglePanel } from './store.js';
import { replayTour } from './tour.js';
import { initTutorial, showTutorial } from './tutorial.js';
import { anyModalOpen, toast } from './ui.js';
import { fileExtension } from './util.js';
import { renderHome } from './views/home.js';
import { librarySelection, renderLibrary } from './views/library.js';
import { initPanels } from './views/panel.js';
import { openSettings } from './views/settings.js';
import { initSidebar } from './views/sidebar.js';
import { openTuner } from './views/tuner.js';
import { renderWorkspace } from './views/workspace.js';

const root = document.documentElement;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const preference = state.settings.theme || 'system';
  const dark = preference === 'dark' || (preference === 'system' && darkQuery.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  native?.post({ type: 'theme', mode: preference, background: dark ? '#262624' : '#faf9f5' });
}

/** The accent is an attribute on <html>; tokens.css holds the colours for each one. */
function applyAccent() {
  root.dataset.accent = resolveAccent(state.settings.accent);
}

// ── Shell ──────────────────────────────────────────────────────────────────

let sidebar = null;
let viewCleanup = null;
let shownView = null;       // "<name>:<song id>"

function buildShell() {
  const app = document.getElementById('app');
  const sidebarEl = h('aside', { class: 'sidebar', 'aria-label': 'Library' });
  const topRight = h('div', { class: 'topbar-right' });
  const viewEl = h('div', { class: 'view' });
  const panelsEl = h('div', { class: 'panels', hidden: true });
  const toggleMain = iconButton('sidebar', 'Show sidebar', toggleSidebar, 'sidebar-toggle-main');
  const viewLeft = h('div', { class: 'topbar-left' });

  mount(app,
    sidebarEl,
    h('main', { class: 'main' },
      h('header', { class: 'topbar', dataset: { drag: '' } }, h('div', { class: 'row', style: { gap: '4px', flex: 'none' } }, toggleMain), viewLeft, topRight),
      viewEl),
    panelsEl);

  // Every column needs room. In a narrow window the sidebar steps aside while panels
  // are open on the right, unless the writer asks for it back.
  let sidebarForced = false;
  const cramped = () => { const open = dockedPanels().length; return open > 0 && window.innerWidth < 1180 + (open - 1) * 340; };
  function syncSidebar() {
    const hidden = state.settings.sidebarCollapsed || (cramped() && !sidebarForced);
    app.classList.toggle('is-sidebar-collapsed', hidden);
  }
  function toggleSidebar() {
    if (cramped() && !state.settings.sidebarCollapsed) sidebarForced = !sidebarForced;
    else setSetting('sidebarCollapsed', !state.settings.sidebarCollapsed);
    syncSidebar();
  }
  on('panel', () => { sidebarForced = false; syncSidebar(); });
  window.addEventListener('resize', syncSidebar);
  syncSidebar();

  sidebar = initSidebar(sidebarEl, { toggleSidebar });
  initPanels(panelsEl);

  function renderView() {
    const view = state.view;
    const key = `${view.name}:${view.songId || ''}`;
    if (key === shownView) return;           // same screen (a tab change is handled inside the workspace)
    viewCleanup?.();
    viewCleanup = null;
    shownView = key;
    mount(viewLeft);
    mount(topRight);
    const slots = { body: viewEl, topLeft: viewLeft, topRight };
    if (view.name === 'song') {
      const song = state.songs.get(view.songId);
      viewCleanup = song ? renderWorkspace(slots, song) : renderLibrary(slots);
    } else if (view.name === 'songs') {
      viewCleanup = renderLibrary(slots);
    } else {
      viewCleanup = renderHome(slots);
    }
  }
  on('view', renderView);
  // A piece that becomes another kind of writing gets that kind's tabs and tools.
  on('kind', ({ id }) => { if (state.view.songId === id) { shownView = null; renderView(); } });
  renderView();

  return { toggleSidebar };
}

// ── Commands (menu bar, shortcuts) ─────────────────────────────────────────

function runCommand(name, shell) {
  const song = currentSong();
  switch (name) {
    // On a shelf of the library, New starts that kind; anywhere else it asks which.
    case 'new-song': newSong(state.view.name === 'songs' ? state.view.kind : null); break;
    case 'duplicate-song':
      if (song) duplicateSongs([song.id]);
      else if (librarySelection.size) duplicateSongs([...librarySelection]);
      else toast('Select something to duplicate.');
      break;
    case 'import': chooseAndImportLyrics(); break;
    case 'export':
      if (state.view.name === 'songs' && librarySelection.size) exportSongs([...librarySelection]);
      else if (song) exportSongs([song.id]);
      else toast('Select something in the library to export it.');
      break;
    case 'print': printSong(song); break;
    case 'export-pdf': exportSongPDF(song); break;
    case 'settings': openSettings(); break;
    case 'search':
      if (state.settings.sidebarCollapsed) shell.toggleSidebar();
      sidebar?.focusSearch();
      break;
    case 'show-songs': showLibrary(null); break;
    case 'tab-lyric': case 'tab-audio': case 'tab-notes':
      if (song) setView({ tab: name.slice(4) });
      break;
    case 'prev-song': case 'next-song': {
      if (!song) break;
      const ids = sortedSongs(state.settings.sort.key, state.settings.sort.dir, state.view.kind === song.kind ? song.kind : null).map((s) => s.id);
      const target = ids[ids.indexOf(song.id) + (name === 'next-song' ? 1 : -1)];
      if (target) openSong(target);
      break;
    }
    case 'toggle-sidebar': shell.toggleSidebar(); break;
    case 'rhymes':
      // Rhymes on its own if it is open that way; otherwise the Rhymes tab of Words.
      if (!panelOpen('rhymes')) { setSetting('wordsTab', 'rhymes'); openPanel('words'); }
      emit('rhyme-target');
      break;
    case 'words': togglePanel('words'); break;
    case 'arrange': togglePanel('arrange'); break;
    case 'phrasebook': togglePanel('phrasebook'); break;
    case 'thesaurus':
      if (!panelOpen('thesaurus')) { setSetting('wordsTab', 'thesaurus'); openPanel('words'); }
      emit('word-target', 'thesaurus');
      break;
    case 'tuner': openTuner(); break;
    case 'help': showHelp(); break;
    case 'tour': replayTour(); break;
    case 'tutorial': showTutorial({ markSeen: false }); break;
    case 'chords': case 'dictionary': case 'format-panel': case 'elements': case 'takes': case 'section':
    case 'format-bold': case 'format-italic': case 'format-underline': case 'format-bigger': case 'format-smaller':
      // These belong to the editor on a piece's first tab.
      if (song && state.view.tab !== 'lyric') setView({ tab: 'lyric' });
      if (song) requestAnimationFrame(() => emit('command', name));
      else toast('Open something you’ve written first.');
      break;
    default: break;
  }
}

function installShortcuts(shell) {
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !anyModalOpen() && dockedPanels().length && !event.defaultPrevented) {
      // Esc closes the panel opened last.
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !document.activeElement?.isContentEditable) closePanel(dockedPanels().pop());
      return;
    }
    // In the Mac app the menu bar owns the shortcuts. In a browser tab, handle the ones a page can.
    if (native || !(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const map = event.shiftKey
      ? { k: 'chords', e: 'export', i: 'import', a: 'arrange', l: 'section', r: 'thesaurus', p: 'phrasebook' }
      : { k: 'search', r: 'rhymes', e: 'elements', j: 'takes', d: 'duplicate-song', 1: 'tab-lyric', 2: 'tab-audio', 3: 'tab-notes', 0: 'show-songs', p: 'print', ',': 'settings' };
    const command = map[key];
    if (!command || anyModalOpen()) return;
    event.preventDefault();
    runCommand(command, shell);
  });
}

// ── Native shell integration ───────────────────────────────────────────────

function installNativeBridge(shell) {
  window.__plumCommand = (name) => { if (!anyModalOpen() || name === 'settings') runCommand(name, shell); };
  window.__plumFlush = () => flush();
  window.__plumChrome = ({ fullscreen, lightsRight, lightsCenterY }) => {
    root.dataset.native = '1';
    root.style.setProperty('--lights-space', fullscreen ? '0px' : `${Math.ceil(lightsRight) + 6}px`);
    if (!fullscreen && lightsCenterY > 0) root.style.setProperty('--titlebar-h', `${Math.max(40, Math.round(lightsCenterY * 2))}px`);
  };
  if (!native) return;
  root.dataset.native = '1';

  // The top strip of each column drags the window, like a title bar.
  const interactive = 'button, a, input, textarea, select, [contenteditable="true"], .segmented, [data-no-drag]';
  document.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || !event.target.closest('[data-drag]') || event.target.closest(interactive)) return;
    native.post({ type: event.detail === 2 ? 'titlebar-double-click' : 'drag' });
  });
  native.post({ type: 'ready' });
}

function installGlobalGuards() {
  // A file dropped on the window should be imported, never navigated to.
  let depth = 0;
  let hint = null;
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    depth++;
    if (!hint) { hint = h('div', { class: 'drop-hint' }, 'Drop documents to bring them into your library'); document.querySelector('.view')?.append(hint); }
  });
  window.addEventListener('dragleave', (event) => {
    if (!hasFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) { hint?.remove(); hint = null; }
  });
  window.addEventListener('dragover', (event) => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    hint?.remove();
    hint = null;
    const files = [...event.dataTransfer.files];
    const lyricFiles = files.filter((file) => !['mp3', 'm4a', 'wav', 'aif', 'aiff', 'caf', 'mp4', 'aac'].includes(fileExtension(file.name)));
    if (lyricFiles.length) importLyricFiles(lyricFiles);
    else if (files.length) toast('Open a piece’s Audio tab and drop audio files onto its list.');
  });

  // Keep the app feeling native: no page-style context menu outside text.
  window.addEventListener('contextmenu', (event) => {
    const target = event.target;
    const textual = target.closest?.('input, textarea, [contenteditable="true"], .selectable');
    if (!textual) event.preventDefault();
  });

  window.addEventListener('pagehide', () => { flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
}

// ── Boot ───────────────────────────────────────────────────────────────────

async function boot() {
  applyTheme();
  try {
    await load();
  } catch (error) {
    console.error(error);
    mount(document.getElementById('app'), h('div', { class: 'empty' },
      icon('alert'),
      h('h3', null, 'Plum couldn’t open your library'),
      h('p', null, error.message || 'The local service did not respond.'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => window.location.reload() }, 'Try again')));
    return;
  }
  applyTheme();
  applyAccent();
  darkQuery.addEventListener('change', applyTheme);
  on('settings', (change) => {
    if (!change || change.key === 'theme') applyTheme();
    if (!change || change.key === 'accent') applyAccent();
  });
  on('save-error', (message) => toast(`Couldn’t save: ${message}`, { error: true }));

  const shell = buildShell();
  installShortcuts(shell);
  installNativeBridge(shell);
  installGlobalGuards();
  document.title = 'Plum';
  // On trial: the welcome video opens the first time, in place of the three-note tour
  // (which Help can still show).
  initTutorial();
}

boot();
