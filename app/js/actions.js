// App-level actions: the things menus, buttons and shortcuts all call.

import { api } from './api.js';
import { ctx, native } from './context.js';
import { h, icon, mount } from './dom.js';
import { KINDS, countLabel, isPlaceholderTitle, kindOf, untitledFor } from './kinds.js';
import { renderChordSheet } from './music.js';
import { rtfLineStyle } from './script.js';
import { rtfSectionStyle } from './sections.js';
import { HOSTED } from './platform.js';
import { htmlToRtf } from './rtf.js';
import { sanitizeHtml, textToHtml, tightenParagraphs } from './sanitize.js';
import {
  state, createSong, currentSong, duplicateSong, deleteSongs, fontFor, plainTextOf, restoreSongs, openSong, saveSong, emit, flush,
} from './store.js';
import { toast, confirmDialog, promptDialog, openModal } from './ui.js';
import { fileExtension, stripExtension, plural, fontStack } from './util.js';

const TEXT_TYPES = new Set(['txt', 'text', 'md', 'lyric', 'lyrics']);
const RICH_TYPES = new Set(['rtf', 'rtfd', 'doc', 'docx', 'odt']);
export const AUDIO_TYPES = new Set(['mp3', 'm4a', 'mp4', 'aac', 'wav', 'aif', 'aiff', 'caf', 'webm', 'ogg']);

// ── Writing ────────────────────────────────────────────────────────────────

/** A row of buttons, one per kind of writing. `onPick` hears each choice; returns { el, select }. */
function kindPicker(selected, onPick) {
  const buttons = new Map();
  const el = h('div', { class: 'kind-grid', role: 'radiogroup', 'aria-label': 'Kind of writing' }, KINDS.map((kind) => {
    const button = h('button', {
      class: 'kind-option', type: 'button', role: 'radio', title: kind.blurb,
      onclick: () => { select(kind.id); onPick?.(kind.id); },
    }, icon(kind.icon), h('span', { class: 'n' }, kind.name));
    buttons.set(kind.id, button);
    return button;
  }));
  function select(id) {
    for (const [kindId, button] of buttons) {
      button.classList.toggle('is-active', kindId === id);
      button.setAttribute('aria-checked', String(kindId === id));
    }
  }
  select(selected);
  return { el, select };
}

/** Asks which kind of writing something is. Resolves to a kind id, or null if the writer backs out. */
export function askKind({ title, message }) {
  return new Promise((resolve) => {
    let answer = null;
    const picker = kindPicker(null, (id) => { answer = id; dialog.close(); });
    const dialog = openModal({
      title,
      body: h('div', null, message ? h('p', { style: { marginBottom: '12px' } }, message) : null, picker.el),
      actions: [{ label: 'Cancel' }],
      onClose: () => resolve(answer),
    });
  });
}

/**
 * Starts something new. With a kind, asks only for a title; without one, asks what
 * is being written as well (starting on the kind used last).
 */
export async function newSong(kindId) {
  let kind = kindOf(kindId || state.settings.lastKind);
  const chosen = await new Promise((resolve) => {
    let answer = null;
    const input = h('input', { class: 'input', type: 'text', value: untitledFor(kind.id), autofocus: true, style: { width: '100%' }, 'aria-label': 'Title' });
    const blurb = h('p', { class: 'hint' }, kind.blurb);
    const picker = kindId ? null : kindPicker(kind.id, (id) => {
      // A title nobody has typed yet follows the kind; one the writer typed stays.
      if (isPlaceholderTitle(input.value) || input.value === untitledFor(kind.id)) input.value = untitledFor(id);
      kind = kindOf(id);
      blurb.textContent = kind.blurb;
      input.focus();
      input.select();
    });
    openModal({
      title: kindId ? `New ${kind.name.toLowerCase()}` : 'New',
      body: h('div', null,
        picker ? [h('div', { class: 'field-label', style: { marginBottom: '8px' } }, 'What are you writing?'), picker.el, blurb] : null,
        h('div', { class: 'field' },
          h('label', null, 'Title'),
          input,
          h('span', { class: 'hint' }, 'A working title is fine; you can change it any time.'))),
      onClose: () => resolve(answer),
      actions: [
        { label: 'Cancel' },
        { label: 'Create', primary: true, onClick: () => { answer = { kind: kind.id, title: input.value }; } },
      ],
    });
  });
  if (!chosen) return null;
  const song = createSong({ kind: chosen.kind, title: chosen.title.trim() || untitledFor(chosen.kind) });
  openSong(song.id, 'lyric');
  requestAnimationFrame(() => ctx.editor?.focusStart());
  return song;
}

export function duplicateSongs(ids) {
  let last = null;
  for (const id of ids) last = duplicateSong(id) || last;
  if (!last) return;
  emit('songs', {});
  if (ids.length === 1) {
    openSong(last.id, 'lyric');
    toast(`Created version ${last.version} of “${last.title}”.`);
  } else {
    toast(`Duplicated ${plural(ids.length, 'piece')}.`);
  }
}

export async function renameSong(song) {
  const kind = kindOf(song);
  const title = await promptDialog({ title: `Rename ${kind.name.toLowerCase()}`, value: song.title, placeholder: untitledFor(kind.id), confirmLabel: 'Rename' });
  if (title === null || !state.songs.has(song.id)) return;
  const clean = title.trim() || untitledFor(kind.id);
  if (clean === song.title) return;
  song.title = clean;
  saveSong(song.id, { touch: false });        // a new name isn't new writing, so the piece keeps its place in the list
}

/** Puts text on the clipboard; resolves to whether it worked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* not permitted here: try the older way */ }
  const area = h('textarea', { value: text, style: { position: 'fixed', top: '0', opacity: '0', pointerEvents: 'none', userSelect: 'text', webkitUserSelect: 'text' } });
  document.body.append(area);
  area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  area.remove();
  return copied;
}

export async function copyLyric(song) {
  if (await copyText(plainTextOf(song))) toast(`Copied the text of “${song.title}”.`);
  else toast('The text couldn’t be copied.', { error: true });
}

export async function removeSongs(ids) {
  const songs = ids.map((id) => state.songs.get(id)).filter(Boolean);
  if (!songs.length) return;
  const one = songs.length === 1;
  // "3 poems" when they are all one kind, "3 pieces" when mixed.
  const sameKind = songs.every((song) => song.kind === songs[0].kind) ? songs[0].kind : null;
  const many = countLabel(songs.length, sameKind);
  const ok = await confirmDialog({
    title: one ? `Delete “${songs[0].title}”?` : `Delete ${many}?`,
    message: HOSTED
      ? `This removes the text, notes and recordings from your library in this browser. You can undo it for a few seconds afterwards.`
      : `This removes the text, notes and recordings from your library. ${one ? 'It is' : 'They are'} moved to the Trash folder inside the library, not erased.`,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!ok) return;
  const removed = deleteSongs(ids);
  let undone = false;
  toast(one ? `Deleted “${songs[0].title}”.` : `Deleted ${many}.`, {
    action: 'Undo',
    onAction: () => { undone = true; restoreSongs(removed); },
  });
  // Recordings follow their piece into the Trash once the chance to undo has passed.
  setTimeout(() => {
    if (undone) return;
    for (const song of removed) for (const rec of song.recordings || []) api.deleteAudio(rec.id).catch(() => {});
  }, 7000);
}

// ── Import ─────────────────────────────────────────────────────────────────

export function pickFiles({ accept = '', multiple = true } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

async function songFromFile(file, kind) {
  const ext = fileExtension(file.name);
  const title = stripExtension(file.name).trim() || untitledFor(kind);
  let body;
  let font = null;
  if (RICH_TYPES.has(ext)) {
    const converted = await api.convert(await file.arrayBuffer(), ext);
    body = { html: converted.html, text: converted.text };
    font = converted.font || null;
  } else {
    const text = (await file.text()).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    body = { html: textToHtml(text), text };
  }
  // Prose keeps its paragraphs apart with space, not with the blank lines a file uses.
  if (kindOf(kind).prose) body = tightenParagraphs(body.html);
  return createSong({ kind, title, lyricHtml: body.html, lyricText: body.text, font });
}

/** The shelf the library is showing, if it is showing one: imports made there land on it. */
function shelfInView() {
  return state.view.name === 'songs' ? state.view.kind || null : null;
}

/**
 * Turn documents into pieces of writing: the file name becomes the title, the contents
 * the text. Without a kind (and not on a shelf of the library) the writer is asked which.
 */
export async function importLyricFiles(files, kindId) {
  const usable = files.filter((file) => {
    const ext = fileExtension(file.name);
    return TEXT_TYPES.has(ext) || RICH_TYPES.has(ext);
  });
  const skipped = files.length - usable.length;
  if (!usable.length) {
    if (files.length) toast(`Those files aren’t text documents. Try .txt, .rtf${HOSTED ? '' : ', .doc'} or .docx.`, { error: true });
    return [];
  }
  const kind = kindId || shelfInView() || await askKind({
    title: usable.length === 1 ? `Bring in “${stripExtension(usable[0].name)}”` : `Bring in ${usable.length} files`,
    message: usable.length === 1 ? 'What kind of writing is it?' : 'What kind of writing are they? You can change any of them afterwards.',
  });
  if (!kind) return [];
  const created = [];
  const failed = [];
  for (const file of usable) {
    try { created.push(await songFromFile(file, kind)); } catch (error) { console.error(error); failed.push(file.name); }
  }
  emit('songs', {});
  if (created.length === 1 && !failed.length) {
    openSong(created[0].id, 'lyric');
    toast(`Imported “${created[0].title}”.`);
  } else if (created.length) {
    toast(`Imported ${countLabel(created.length, kind)}${failed.length ? `; ${failed.length} couldn’t be read` : ''}${skipped ? `; ${skipped} skipped` : ''}.`);
  }
  if (!created.length && failed.length) toast(`Couldn’t read ${failed.join(', ')}.`, { error: true });
  return created;
}

export async function chooseAndImportLyrics(kindId) {
  const files = await pickFiles({ accept: HOSTED ? '.txt,.text,.md,.rtf,.docx,.odt' : '.txt,.text,.md,.rtf,.rtfd,.doc,.docx,.odt' });
  if (files.length) await importLyricFiles(files, kindId);
}

// ── Export ─────────────────────────────────────────────────────────────────

export async function exportSongs(ids) {
  const songs = ids.map((id) => state.songs.get(id)).filter(Boolean);
  if (!songs.length) { toast('Select something to export.'); return; }
  await flush();
  const sameKind = songs.every((song) => song.kind === songs[0].kind) ? songs[0].kind : null;
  const folders = songs.map((song) => {
    const font = fontFor(song);
    const base = song.title || untitledFor(song.kind);
    const kind = kindOf(song);
    // A script in its standard face goes out at 12 point, the size its indents are measured in.
    const rtfFont = kind.script && !song.font ? { family: 'Courier', size: 12 } : font;
    const files = [
      { name: `${base}.rtf`, text: htmlToRtf(song.lyricHtml, rtfFont, { spaceAfter: kind.prose ? font.size * 0.7 : 0, lineStyle: kind.script ? rtfLineStyle : rtfSectionStyle }) },
      { name: `${base}.txt`, text: plainTextOf(song) },
    ];
    for (const note of song.notes || []) {
      files.push({ name: `Note - ${note.title || 'Untitled'}.rtf`, text: htmlToRtf(note.html || '', state.settings.defaultFont) });
    }
    for (const rec of song.recordings || []) files.push({ name: rec.title || 'Recording', audioId: rec.id });
    return { name: (song.version || 1) > 1 ? `${base} v${song.version}` : base, files };
  });
  try {
    const result = await api.exportFolders(folders);
    if (result.cancelled) return;
    toast(result.download
      ? `Exported ${countLabel(songs.length, sameKind)} as “${result.download}” in your downloads.`
      : `Exported ${countLabel(songs.length, sameKind)} to ${result.path}`, { duration: 5000 });
  } catch (error) {
    toast(error.message, { error: true });
  }
}

// ── Print, PDF, dictionary, Finder ─────────────────────────────────────────

/** Lays a piece out on the hidden print sheet, which Print and Export as PDF both draw from. */
function fillPrintSheet(song) {
  const font = fontFor(song);
  // The chord sheet is printed only for the song on screen, while it is showing one.
  const asChords = ctx.chordSheet && currentSong()?.id === song.id;
  const body = asChords
    ? renderChordSheet(song.lyricText)
    : h('div', { class: `print-lyric${kindOf(song).prose ? ' is-prose' : ''}${kindOf(song).script ? ' is-script' : ''}`, html: sanitizeHtml(song.lyricHtml) });
  body.style.fontFamily = fontStack(font.family);
  body.style.fontSize = `${Math.min(font.size, 22)}px`;
  mount(document.getElementById('print-sheet'),
    h('h1', null, song.title),
    (song.version || 1) > 1 ? h('p', { class: 'print-meta' }, `Version ${song.version}`) : null,
    body);
}

export function printSong(song) {
  if (!song) { toast('Open something you’ve written to print it.'); return; }
  fillPrintSheet(song);
  if (native) native.post({ type: 'print' });
  else window.print();
}

/** Saves the same pages Print would produce as a PDF, wherever the writer chooses. */
export async function exportSongPDF(song) {
  if (!song) { toast('Open something you’ve written to export it as a PDF.'); return; }
  fillPrintSheet(song);
  if (!native) {
    // A browser tab can't write files; its print dialog can save a PDF instead.
    toast('Choose “Save as PDF” in the print dialog.');
    window.print();
    return;
  }
  try {
    const base = song.title || untitledFor(song.kind);
    const result = await api.exportPDF((song.version || 1) > 1 ? `${base} v${song.version}` : base);
    if (result.cancelled) return;
    toast(`Saved “${result.name}”.`, {
      duration: 8000,
      action: 'Show in Finder',
      onAction: () => api.open({ target: 'export' }).catch((error) => toast(error.message, { error: true })),
    });
  } catch (error) {
    toast(error.message, { error: true });
  }
}

export async function lookUp(word) {
  try {
    await api.open({ target: 'dictionary', word: (word || '').trim() });
  } catch (error) {
    toast(error.message, { error: true });
  }
}

export function revealLibrary() {
  api.open({ target: 'library' }).catch((error) => toast(error.message, { error: true }));
}

/** Shows the piece's own file in a Finder window. */
export async function revealSong(song) {
  try {
    await flush();                             // one made a moment ago may not be on disk yet
    await api.open({ target: 'song', id: song.id });
  } catch (error) {
    toast(error.message, { error: true });
  }
}

export function showHelp() {
  const section = (title, ...items) => [h('h3', null, title), h('ul', null, items.map((item) => h('li', null, item)))];
  openModal({
    title: 'Plum help',
    wide: true,
    actions: [{ label: 'Watch the video', onClick: () => { setTimeout(() => window.__plumCommand?.('tutorial'), 80); } }, { label: 'Show the tour', onClick: () => { setTimeout(() => window.__plumCommand?.('tour'), 80); } }, { label: 'Done', primary: true }],
    body: h('div', { class: 'help' },
      h('p', null, 'Plum is a home for everything you write: songs, poems, stories, essays, scripts, journal entries and loose pages, each with its text, voice memos and notes.'),
      section('Starting and finding',
        'New (⌘N) asks what you’re writing and what to call it. The start screen has a button for each kind, and can also bring in a draft or start with a recording.',
        'The sidebar has a shelf for each kind of writing; All writing (⌘0) lists everything. Click a column to sort, search by title, text or label, and double-click to open.',
        `Point at anything in the sidebar and click the three dots beside its name (or right-click it) to rename, duplicate or label it, change its kind, copy its text, print it, save it as a PDF, ${HOSTED ? 'export its files' : 'show its file in Finder'}, or delete it.`,
        'Duplicate (⌘D) makes a new version with the same title and text, so you can rewrite without losing the old one.',
        `Drop .txt, .rtf${HOSTED ? '' : ', .doc'} or .docx files onto the window to import them: the file name becomes the title, and Plum asks what kind of writing they are.`),
      section('Writing',
        'Every kind has Format (⌘T) for font, size and colour, applied to the selection or to the whole piece when nothing is selected. A count of words (and lines, for verse) sits at the right of the toolbar.',
        'Stories, essays, journal entries and pages are set as paragraphs: press Return once for a new one.',
        'The kind button beside the title turns one kind of writing into another, such as a poem into a song. Nothing is lost.',
        'Section (⇧⌘L) labels a part of the piece: Verse and Chorus in a song, Chapter and Scene in a story, and so on for each kind, or a name of your own. An empty line becomes the label; a line with words gets one above it. In a song or poem you can also just type Chorus or Verse 2 on a line of its own and press Return.',
        'Arrange (⇧⌘A) lists the sections in order. Click one to go to it, drag it to move it with everything under it, or duplicate it to repeat a chorus. In a script the list is its scenes and acts.',
        'Words (⌘R) gathers the word tools in one panel, a tab each: Rhymes, Synonyms and Opposites. Click a word in your writing and every tab is about that word. Click a result to swap it in; Shift-click to look it up instead.',
        'Phrasebook (⇧⌘P) is a library of idioms, sayings and quotations to browse. Pick a theme such as Love, Time or Luck, or search for a word or a meaning. The arrow puts a line into your writing at the cursor, and + keeps it under Saved.',
        'Any panel can be popped out into its own window from its name, and a tab of Words can be opened beside it as a panel of its own. Drag a panel’s left edge to resize it.'),
      section('Scripts',
        'Every line of a script is an element: Scene Heading, Action, Character, Parenthetical, Dialogue, Transition and the rest. Each is set the way a screenplay sets it, with its indents, capitals and the blank lines above it, so you never type those yourself.',
        'Press Return on an empty line to open the Elements menu, then press the key beside the element you want (S for Scene Heading, C for Character, D for Dialogue…), or use the arrow keys and Return. Esc closes it. The Elements button in the toolbar and ⌘E open the same menu, and change every line you have selected.',
        'Return after a line with words moves on to what usually follows: Action after a Scene Heading, Dialogue after a Character. Tab on an empty line steps to the next likely element (Action to Character, say), and Tab after a character’s name or a line of dialogue starts a parenthetical.',
        'Printing, PDF and exported files keep the screenplay layout.'),
      section('Songs and poems',
        'Rhymes (⌘R) finds rhymes for the word at the cursor, from strong to loose, filtered by syllables. Syllables shows a count beside every line.',
        'In a song, Chords (⇧⌘K) shows a palette for the key you pick. Click a chord to insert it at the cursor, or drag it into the line. With brackets on, View shows the chords above the words.'),
      section('Audio and notes',
        'Record ideas in the Audio tab, or drop in .mp3 and .m4a files. The text stays visible while you record.',
        'Notes holds anything else about a piece: outlines, research, feedback, spare lines.'),
      section('Your library',
        HOSTED
          ? 'Everything is saved automatically in this browser, on this device. It doesn’t sync with the Mac or iPhone app, and clearing the browser’s site data removes it, so use Settings › Library › Export to keep a copy.'
          : 'Everything is saved automatically as plain files. Settings › Library shows where, and deleted writing goes to a Trash folder there rather than being erased.'),
      section('Appearance',
        'Settings › Appearance switches between light and dark, and lets you pick the accent colour used for buttons and highlights.')),
  });
}
