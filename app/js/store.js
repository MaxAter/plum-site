// The app's state and its persistence. Views read from `state`, change it through
// the functions here, and re-render when the matching event fires.

import { api } from './api.js';
import { DEFAULT_KIND, isKind, isPlaceholderTitle, kindOf, untitledFor } from './kinds.js';
import { scriptToText } from './script.js';
import { uid, debounce } from './util.js';

const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

export function emit(event, detail) {
  for (const fn of [...(listeners.get(event) || [])]) {
    try { fn(detail); } catch (error) { console.error(`listener for "${event}" failed`, error); }
  }
}

export const DEFAULT_SETTINGS = {
  theme: 'system',                 // system | light | dark
  accent: 'slate',                 // one of the ids in accents.js
  userName: '',
  defaultFont: { family: 'System Serif', size: 17 },
  panelWidth: 400,                 // (before panels each had a width of their own)
  panelWidths: {},                 // panel id → its width when docked
  sidebarCollapsed: false,
  sort: { key: 'modifiedAt', dir: 'desc' },
  searchScope: 'all',              // all | title | lyric | label
  chordBrackets: true,
  showSyllables: false,
  phrasebookSaved: [],             // lines kept from the Phrasebook (views/phrasebook.js), as kind:text
  wordsTab: 'rhymes',              // the tab the Words panel is on: a tool id from views/word-tool.js
  rhymeStrength: 'perfect',        // perfect | near | loose
  rhymeIncludeRare: false,
  lastKind: 'song',                // the kind of writing started most recently (see kinds.js)
};

/** Settings from earlier versions that nothing reads any more; dropped from the library on load. */
const RETIRED_SETTINGS = ['model', 'effort'];

export const state = {
  boot: null,
  songs: new Map(),                // every piece of writing, of any kind (see kinds.js for the naming)
  labels: [],                      // [{ id, name }]
  settings: structuredClone(DEFAULT_SETTINGS),
  view: { name: 'home', songId: null, tab: 'lyric', kind: null },   // kind: which kind the library lists (null = all)
  // The panels that are open (views/panel.js): id → 'dock' (beside the writing) or 'window' (popped out).
  // Ids: words, each word tool on its own (rhymes, thesaurus, opposites…), takes, arrange. Several can be open at once.
  panels: {},
  saving: 0,                       // number of writes in flight or waiting
  saveError: null,
};

// ── Loading ────────────────────────────────────────────────────────────────

export async function load() {
  const [boot, songs, metaDocs] = await Promise.all([
    api.bootstrap(),
    api.listDocs('songs'),
    api.listDocs('meta'),
  ]);
  const meta = metaDocs.find((doc) => doc?.id === 'library') || null;
  state.boot = boot;
  state.songs = new Map(songs.filter((s) => s && s.id).map((s) => [s.id, normalizeSong(s)]));
  if (meta) {
    state.labels = Array.isArray(meta.labels) ? meta.labels : [];
    state.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(meta.settings || {}) };
    for (const key of RETIRED_SETTINGS) delete state.settings[key];
  }
  if (!state.settings.userName) state.settings.userName = boot.user?.firstName || '';
}

function normalizeSong(song) {
  if (!isKind(song.kind)) song.kind = DEFAULT_KIND;       // written before kinds existed: a song
  song.title ??= untitledFor(song.kind);
  song.version ??= 1;
  song.lyricHtml ??= '';
  song.lyricText ??= '';
  song.notes ??= [];
  song.recordings ??= [];
  song.labelId ??= null;
  song.createdAt ??= new Date().toISOString();
  song.modifiedAt ??= song.createdAt;
  return song;
}

// ── Saving ─────────────────────────────────────────────────────────────────
// Edits are written a moment after they happen. `flush()` writes whatever is
// still waiting (the native shell calls it before quitting).

const dirtySongs = new Set();
let metaDirty = false;
let inFlight = Promise.resolve();

function updateSaving() {
  state.saving = dirtySongs.size + (metaDirty ? 1 : 0) + pendingWrites;
  emit('saving');
}

let pendingWrites = 0;

async function write(fn) {
  pendingWrites++;
  updateSaving();
  try {
    await fn();
    if (state.saveError) { state.saveError = null; }
  } catch (error) {
    console.error('save failed', error);
    state.saveError = error.message || 'Could not save';
    emit('save-error', state.saveError);
  } finally {
    pendingWrites--;
    updateSaving();
  }
}

const scheduleFlush = debounce(() => { flush(); }, 450);

export function flush() {
  scheduleFlush.cancel();
  const songIds = [...dirtySongs];
  dirtySongs.clear();
  const writeMeta = metaDirty;
  metaDirty = false;
  if (!songIds.length && !writeMeta) {
    updateSaving();
    return inFlight;
  }
  const prev = inFlight;
  const batch = (async () => {
    pendingWrites++;
    updateSaving();
    try {
      await prev;
      const jobs = songIds.map((id) => {
        const song = state.songs.get(id);
        return song ? write(() => api.putDoc('songs', id, song)) : null;
      });
      if (writeMeta) {
        jobs.push(write(() => api.putDoc('meta', 'library', { id: 'library', schema: 1, labels: state.labels, settings: state.settings })));
      }
      await Promise.all(jobs);
    } finally {
      pendingWrites--;
      updateSaving();
    }
  })();
  inFlight = batch;
  return inFlight;
}

/** Mark a song changed. `touch: false` keeps its modified date (e.g. when only a recording was renamed). */
export function saveSong(id, { touch = true, silent = false } = {}) {
  const song = state.songs.get(id);
  if (!song) return;
  if (touch) song.modifiedAt = new Date().toISOString();
  dirtySongs.add(id);
  updateSaving();
  scheduleFlush();
  if (!silent) emit('songs', { id });
}

export function saveMeta() {
  metaDirty = true;
  updateSaving();
  scheduleFlush();
}

export function setSetting(key, value) {
  state.settings[key] = value;
  saveMeta();
  emit('settings', { key });
}

// ── Songs ──────────────────────────────────────────────────────────────────

export function createSong(fields = {}) {
  const now = new Date().toISOString();
  const kind = kindOf(fields.kind).id;
  const song = normalizeSong({
    id: uid('s'),
    kind,
    title: untitledFor(kind),
    version: 1,
    author: '',
    labelId: null,
    lyricHtml: '',
    lyricText: '',
    font: null,
    notes: [],
    recordings: [],
    createdAt: now,
    modifiedAt: now,
    ...fields,
  });
  state.songs.set(song.id, song);
  saveSong(song.id, { touch: false });
  if (state.settings.lastKind !== song.kind) { state.settings.lastKind = song.kind; saveMeta(); }
  return song;
}

/** Turns a piece into another kind of writing. A name that was only a placeholder follows along. */
export function setKind(id, kindId) {
  const song = state.songs.get(id);
  if (!song || !isKind(kindId) || song.kind === kindId) return;
  if (isPlaceholderTitle(song.title)) song.title = untitledFor(kindId);
  song.kind = kindId;
  saveSong(id, { touch: false });
  emit('kind', { id });
}

/** How many pieces there are of each kind: { song: 12, poem: 3, … }. */
export function countsByKind() {
  const counts = {};
  for (const song of state.songs.values()) counts[song.kind] = (counts[song.kind] || 0) + 1;
  return counts;
}

/** A new version of a piece: the title and text carry over; notes and recordings start fresh. */
export function duplicateSong(id) {
  const source = state.songs.get(id);
  if (!source) return null;
  const sameTitle = [...state.songs.values()].filter((s) => s.title === source.title && s.kind === source.kind);
  const version = Math.max(...sameTitle.map((s) => s.version || 1)) + 1;
  return createSong({
    kind: source.kind,
    title: source.title,
    version,
    author: source.author || '',
    labelId: source.labelId,
    lyricHtml: source.lyricHtml,
    lyricText: source.lyricText,
    font: source.font ? { ...source.font } : null,
    chordKey: source.chordKey,
  });
}

/** Removes songs from the library (their files move to the library's Trash folder). Returns what was removed, for undo. */
export function deleteSongs(ids) {
  const removed = [];
  for (const id of ids) {
    const song = state.songs.get(id);
    if (!song) continue;
    removed.push(song);
    state.songs.delete(id);
    dirtySongs.delete(id);
    write(() => api.deleteDoc('songs', id));
  }
  if (state.view.songId && !state.songs.has(state.view.songId)) setView({ name: 'songs' });
  emit('songs', {});
  return removed;
}

export function restoreSongs(songs) {
  for (const song of songs) {
    state.songs.set(song.id, song);
    saveSong(song.id, { touch: false, silent: true });
  }
  emit('songs', {});
}

export function currentSong() {
  return state.view.name === 'song' ? state.songs.get(state.view.songId) || null : null;
}

/** `kind` narrows the list to one kind of writing; leave it out for everything. */
export function sortedSongs(key = 'modifiedAt', dir = 'desc', kind = null) {
  const songs = kind ? [...state.songs.values()].filter((s) => s.kind === kind) : [...state.songs.values()];
  const factor = dir === 'asc' ? 1 : -1;
  const labelName = (s) => labelFor(s)?.name || '';
  songs.sort((a, b) => {
    let cmp = 0;
    if (key === 'title') cmp = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    else if (key === 'label') cmp = labelName(a).localeCompare(labelName(b), undefined, { sensitivity: 'base' });
    else if (key === 'version') cmp = (a.version || 1) - (b.version || 1);
    else if (key === 'kind') cmp = kindOf(a).name.localeCompare(kindOf(b).name);
    else if (key === 'words') cmp = wordsIn(a) - wordsIn(b);
    else cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
    if (cmp === 0) cmp = String(a.modifiedAt).localeCompare(String(b.modifiedAt));
    return cmp * factor;
  });
  return songs;
}

/** Words in some text. Bracketed chords ([Am]) aren't words. */
export function countWords(text) {
  const words = String(text || '').replace(/\[[^\]\n]*\]/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return words ? words.length : 0;
}

const wordCounts = new WeakMap();      // piece → { text, n }, so sorting a long library doesn't recount

export function wordsIn(song) {
  if (!song) return 0;
  const text = song.lyricText || '';
  const known = wordCounts.get(song);
  if (known && known.text === text) return known.n;
  const n = countWords(text);
  wordCounts.set(song, { text, n });
  return n;
}

/**
 * A piece's text as it should leave the app (a .txt file, the clipboard). Verse goes
 * out as written. Prose gets a blank line between paragraphs, the plain-text way of
 * showing what the editor shows as space (see sanitize.js `tightenParagraphs`).
 * A script goes out indented and spaced like a typed screenplay.
 */
export function plainTextOf(song) {
  const text = song?.lyricText || '';
  if (kindOf(song).script) return scriptToText(song.lyricHtml);
  if (!kindOf(song).prose) return text;
  const lines = text.split('\n');
  const last = lines.findLastIndex((line) => line.trim());
  const out = [];
  lines.forEach((line, index) => {
    out.push(line);
    if (line.trim() && index < last) out.push('');
  });
  return out.join('\n');
}

/** The font a piece is written in: its own, else its kind's, else the writer's default. */
export function fontFor(song) {
  return song?.font || kindOf(song).font || state.settings.defaultFont;
}

// ── Labels ─────────────────────────────────────────────────────────────────

export function labelFor(song) {
  return song?.labelId ? state.labels.find((l) => l.id === song.labelId) || null : null;
}

export function addLabel(name) {
  const clean = name.trim();
  if (!clean) return null;
  const existing = state.labels.find((l) => l.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const label = { id: uid('l'), name: clean };
  state.labels.push(label);
  saveMeta();
  emit('labels');
  return label;
}

export function renameLabel(id, name) {
  const label = state.labels.find((l) => l.id === id);
  if (!label || !name.trim()) return;
  label.name = name.trim();
  saveMeta();
  emit('labels');
  emit('songs', {});
}

export function removeLabel(id) {
  state.labels = state.labels.filter((l) => l.id !== id);
  for (const song of state.songs.values()) {
    if (song.labelId === id) { song.labelId = null; saveSong(song.id, { touch: false, silent: true }); }
  }
  saveMeta();
  emit('labels');
  emit('songs', {});
}

// ── Navigation ─────────────────────────────────────────────────────────────

export function setView(next) {
  const view = { ...state.view, ...next };
  if (view.name !== 'song') view.songId = null;
  if (view.name === 'song' && !state.songs.has(view.songId)) view.name = 'songs';
  if (!isKind(view.kind)) view.kind = null;
  state.view = view;
  emit('view', view);
}

export function openSong(id, tab) {
  setView({ name: 'song', songId: id, tab: tab || state.view.tab || 'lyric' });
}

/** The library, listing one kind of writing or (with no kind) all of it. */
export function showLibrary(kind = null) {
  setView({ name: 'songs', kind });
}

export const panelOpen = (id) => Boolean(state.panels[id]);
export const dockedPanels = () => Object.keys(state.panels).filter((id) => state.panels[id] === 'dock');

function setPanelMode(id, mode) {
  if ((state.panels[id] || null) === mode) return;
  const panels = { ...state.panels };
  delete panels[id];
  if (mode) panels[id] = mode;              // last opened is last in the list
  state.panels = panels;
  emit('panel', id);
}

/** Opens a panel beside the writing; one that is already open, docked or in its own window, is left where it is. */
export function openPanel(id) { if (!state.panels[id]) setPanelMode(id, 'dock'); }
export function closePanel(id) { setPanelMode(id, null); }
export function togglePanel(id) { setPanelMode(id, state.panels[id] ? null : 'dock'); }
/** Moves an open panel into a window of its own, or back beside the writing. */
export function popPanel(id) { setPanelMode(id, 'window'); }
export function dockPanel(id) { setPanelMode(id, 'dock'); }
