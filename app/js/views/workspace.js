// One piece of writing: title, kind, label and version in the top bar, then its text,
// Audio and Notes. Which tools the text gets depends on its kind (see kinds.js).

import { duplicateSongs, lookUp, printSong } from '../actions.js';
import { api } from '../api.js';
import { HOSTED } from '../platform.js';
import { ctx } from '../context.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { createEditor } from '../editor.js';
import { kindOf, untitledFor } from '../kinds.js';
import { KEYS, diatonicChords, hasChords, renderChordSheet } from '../music.js';
import { attachScript, scriptText } from '../script.js';
import { attachSections, isLabel } from '../sections.js';
import { countSyllables } from '../rhyme-client.js';
import { htmlToText } from '../sanitize.js';
import { attachTakes } from '../takes.js';
import {
  countWords, emit, fontFor, labelFor, on, openSong, panelOpen, saveSong, setSetting, setView, sortedSongs, state, togglePanel,
} from '../store.js';
import { toast } from '../ui.js';
import { debounce, fontStack } from '../util.js';
import { renderAudio } from './audio.js';
import { renderNotes } from './notes.js';
import { openKindMenu, openLabelMenu } from './song-menu.js';

const COLORS = [
  { name: 'Default', value: null },
  { name: 'Orange', value: '#c7692b' },
  { name: 'Red', value: '#c0392b' },
  { name: 'Amber', value: '#b7791f' },
  { name: 'Green', value: '#2f7a4d' },
  { name: 'Blue', value: '#2f6fb3' },
  { name: 'Purple', value: '#7d4fb3' },
  { name: 'Grey', value: '#8a8880' },
];
const BUILT_IN_FONTS = ['System Serif', 'System Sans', 'System Mono'];
let installedFonts = null;      // loaded once, the first time the format bar opens

export function renderWorkspace({ body, topLeft, topRight }, song) {
  const cleanups = [];
  let tabCleanup = null;
  const kind = kindOf(song);

  // ── top bar ──────────────────────────────────────────────────────────────

  // Previous and Next walk the shelf this piece was opened from, or the whole library.
  const order = () => sortedSongs(state.settings.sort.key, state.settings.sort.dir, state.view.kind === song.kind ? song.kind : null).map((s) => s.id);
  const step = (delta) => {
    const ids = order();
    const index = ids.indexOf(song.id);
    const next = ids[index + delta];
    if (next) openSong(next);
  };
  const prev = iconButton('chevron-left', 'Previous', () => step(-1), 'sm');
  const next = iconButton('chevron-right', 'Next', () => step(1), 'sm');

  const titleInput = h('input', {
    class: 'song-title-input', type: 'text', value: song.title, 'aria-label': 'Title', spellcheck: false,
    oninput: () => {
      song.title = titleInput.value;
      sizeTitle();
      saveSong(song.id);
    },
    onblur: () => {
      const clean = titleInput.value.trim() || untitledFor(song.kind);
      if (clean !== song.title || titleInput.value !== clean) {
        song.title = clean;
        titleInput.value = clean;
        sizeTitle();
        saveSong(song.id);
      }
    },
    onkeydown: (event) => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); titleInput.blur(); ctx.editor?.focus(); } },
  });
  const sizeTitle = () => { titleInput.style.width = `${Math.min(46, Math.max(7, titleInput.value.length + 2))}ch`; };
  sizeTitle();

  const versionBadge = h('button', {
    class: 'badge', type: 'button', title: `Version — click to make a new version of this ${kind.text}`,
    style: { border: 0 }, onclick: () => duplicateSongs([song.id]),
  }, `v${song.version || 1}`);

  const kindBtn = h('button', {
    class: 'kind-btn', type: 'button', title: 'Kind of writing — click to change it', 'aria-haspopup': 'menu',
    onclick: () => openKindMenu(kindBtn, song),
  }, icon(kind.icon), kind.name);

  const labelBtn = h('button', { class: 'label-btn', type: 'button', onclick: () => openLabelMenu(labelBtn, song) });
  function renderLabel() {
    const label = labelFor(song);
    labelBtn.classList.toggle('has-label', Boolean(label));
    mount(labelBtn, icon('tag'), label ? label.name : 'Label');
  }
  renderLabel();

  const saveState = h('span', { class: 'save-state', 'aria-live': 'polite' });
  let savedTimer = null;
  function renderSaveState() {
    clearTimeout(savedTimer);
    if (state.saveError) { saveState.textContent = 'Couldn’t save — retrying on next edit'; saveState.style.color = 'var(--danger)'; return; }
    saveState.style.color = '';
    if (state.saving > 0) { saveState.textContent = 'Saving…'; return; }
    if (saveState.textContent === 'Saving…') {
      saveState.textContent = 'Saved';
      savedTimer = setTimeout(() => { saveState.textContent = ''; }, 1600);
    }
  }
  cleanups.push(on('saving', renderSaveState));
  cleanups.push(on('save-error', renderSaveState));
  cleanups.push(() => clearTimeout(savedTimer));

  const tabs = h('div', { class: 'segmented', role: 'tablist' });
  const tabButton = (id, label) => h('button', {
    type: 'button', role: 'tab', dataset: { tab: id }, onclick: () => setView({ tab: id }),
  }, label);
  mount(tabs, tabButton('lyric', kind.tab), tabButton('audio', 'Audio'), tabButton('notes', 'Notes'));

  mount(topLeft, prev, next, titleInput, versionBadge, kindBtn, labelBtn);
  mount(topRight, saveState, tabs);

  cleanups.push(on('labels', renderLabel));
  cleanups.push(on('songs', () => {
    // The title and label can also change from the piece's menu in the sidebar.
    if (document.activeElement !== titleInput && titleInput.value !== song.title) { titleInput.value = song.title; sizeTitle(); }
    renderLabel();
    const ids = order();
    const index = ids.indexOf(song.id);
    prev.disabled = index <= 0;
    next.disabled = index < 0 || index >= ids.length - 1;
  }));
  {
    const ids = order();
    const index = ids.indexOf(song.id);
    prev.disabled = index <= 0;
    next.disabled = index < 0 || index >= ids.length - 1;
  }

  // ── tab bodies ───────────────────────────────────────────────────────────

  const container = h('div', { class: 'workspace' });
  mount(body, container);

  function showTab(tab) {
    tabCleanup?.();
    tabCleanup = null;
    for (const button of tabs.children) {
      const active = button.dataset.tab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    }
    if (tab === 'audio') tabCleanup = renderAudio(container, song);
    else if (tab === 'notes') tabCleanup = renderNotes(container, song);
    else tabCleanup = renderLyric(container, song);
  }
  showTab(state.view.tab || 'lyric');
  cleanups.push(on('view', (view) => { if (view.name === 'song' && view.songId === song.id) showTab(view.tab); }));

  return () => {
    tabCleanup?.();
    cleanups.forEach((off) => off());
    mount(topLeft);
    mount(topRight);
  };
}

// ── The text itself (the Lyric tab of a song, the Draft tab of a story…) ─────

function renderLyric(container, song) {
  const cleanups = [];
  const kind = kindOf(song);
  let chordsOpen = false;
  let formatOpen = false;
  let sheetMode = false;
  let transpose = 0;
  let touched = false;

  const baseFont = () => fontFor(song);

  let script = null;            // set for scripts: the Elements menu and its keys (script.js)
  let takes = null;             // set for verse: other takes of a line, kept behind it (takes.js)
  let sections = null;          // labels like Chorus or Chapter 2, and the order of what they head (sections.js)
  const scheduleSections = debounce(() => emit('sections'), 120);
  cleanups.push(() => scheduleSections.cancel());
  const editor = createEditor({
    placeholder: kind.placeholder,
    onKeyDown: (event) => script?.onKeyDown(event) || sections?.onKeyDown(event),
    onSelection: () => { syncElement(); takes?.sync(); if (panelOpen('arrange')) scheduleSections(); },
    onChange: () => {
      song.lyricHtml = editor.getHTML();
      song.lyricText = script ? scriptText(editor.el) : editor.getText();
      saveSong(song.id, { silent: true });
      if (!touched) { touched = true; emit('songs', { id: song.id }); }     // moves it to the top of Recents
      scheduleGutter();
      scheduleCount();
      takes?.sync();
      scheduleSections();
    },
  });
  editor.setHTML(song.lyricHtml);
  editor.setBaseFont(baseFont());
  editor.el.classList.toggle('is-prose', Boolean(kind.prose));
  if (kind.script) script = attachScript(editor, { onElement: () => syncElement() });
  if (kind.takes) {
    takes = attachTakes(editor, { kind });
    cleanups.push(() => { takes.destroy(); if (ctx.takes === takes) ctx.takes = null; });
  }
  ctx.takes = takes;
  sections = attachSections(editor, { kind, onChange: () => emit('sections') });
  ctx.sections = sections;
  ctx.editor = editor;
  ctx.chordSheet = false;

  const gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' });
  const column = h('div', { class: 'editor-column' }, gutter, editor.el, takes?.handle);
  const scroller = h('div', {
    class: 'editor-scroll',
    onmousedown: (event) => {
      // Clicking the empty page below the text puts the cursor at the end.
      if (event.target === scroller || event.target === column) {
        event.preventDefault();
        if (!sheetMode) editor.focus();
      }
    },
  }, column);

  // ── toolbar ──────────────────────────────────────────────────────────────

  const tool = (name, label, onclick, extra = '') => h('button', { class: `tool-btn ${extra}`.trim(), type: 'button', title: label, onclick }, icon(name), label);
  const wordsBtn = tool('words', 'Words', () => togglePanel('words'));
  wordsBtn.title = 'Words — rhymes, synonyms and opposites for the word you click (⌘R)';
  const phrasebookBtn = tool('book-open', 'Phrasebook', () => togglePanel('phrasebook'));
  phrasebookBtn.title = 'Phrasebook — idioms, sayings and quotes to browse by theme (⇧⌘P)';
  const chordsBtn = tool('chords', 'Chords', () => { chordsOpen = !chordsOpen; if (!chordsOpen && sheetMode) setSheetMode(false); renderBars(); });
  const takesBtn = h('button', {
    class: 'tool-btn', type: 'button', title: 'Takes — try other ways of saying the selected words, or this line (⌘J)',
    onmousedown: (event) => event.preventDefault(), onclick: () => takes?.start(),
  }, icon('layers'), 'Takes');
  const takesPanelBtn = tool('sidebar', 'Takes panel', () => togglePanel('takes'));
  takesPanelBtn.title = 'Takes panel — keep the takes of the line you are on in view';
  const sectionBtn = h('button', {
    class: 'tool-btn', type: 'button', title: 'Section — label this line as a part of the piece, like a chorus or a chapter (⇧⌘L)',
    'aria-haspopup': 'menu', onmousedown: (event) => event.preventDefault(), onclick: () => sections.openMenu(sectionBtn),
  }, icon('section'), 'Section', icon('chevron-down', 'icon-sm'));
  const arrangeBtn = tool('arrange', 'Arrange', () => togglePanel('arrange'));
  arrangeBtn.title = 'Arrange — see the sections in order, and move them (⇧⌘A)';
  const formatBtn = tool('type', 'Format', () => { formatOpen = !formatOpen; renderBars(); });
  const syllablesBtn = tool('hash', 'Syllables', () => { setSetting('showSyllables', !state.settings.showSyllables); renderGutterState(); });
  const dictionaryBtn = tool('book', 'Dictionary', () => lookUp(editor.selectionText() || editor.wordAtCaret()));
  const printBtn = tool('printer', 'Print', () => printSong(song));
  const wordCount = h('span', { class: 'word-count', 'aria-live': 'off' });
  // In a script: which element the caret is in, and the menu to change it.
  const elementName = h('span');
  const elementsBtn = h('button', {
    class: 'tool-btn element-btn', type: 'button', title: 'Elements — what this line of the script is. Return on an empty line opens the same menu.',
    'aria-haspopup': 'menu', onmousedown: (event) => event.preventDefault(), onclick: () => script?.openMenu(elementsBtn),
  }, icon('list'), elementName, icon('chevron-down', 'icon-sm'));
  function syncElement() { if (script) elementName.textContent = script.current().name; }
  syncElement();
  // Each kind of writing gets the tools that suit it: rhymes for verse, chords for songs, elements for scripts.
  const toolbar = h('div', { class: 'toolbar' },
    kind.script ? elementsBtn : sectionBtn, arrangeBtn,
    wordsBtn, phrasebookBtn, kind.chords ? chordsBtn : null, takes ? takesBtn : null, formatBtn, kind.syllables ? syllablesBtn : null, takes ? takesPanelBtn : null,
    h('span', { class: 'tool-sep' }), dictionaryBtn, printBtn, h('span', { class: 'grow' }), wordCount);
  const chordBar = h('div', { class: 'subbar', hidden: true });
  const formatBar = h('div', { class: 'subbar', hidden: true });

  mount(container, toolbar, chordBar, formatBar, scroller);

  const syncPanel = () => {
    wordsBtn.classList.toggle('is-on', panelOpen('words'));
    phrasebookBtn.classList.toggle('is-on', panelOpen('phrasebook'));
    takesPanelBtn.classList.toggle('is-on', panelOpen('takes'));
    arrangeBtn.classList.toggle('is-on', panelOpen('arrange'));
  };
  cleanups.push(on('panel', syncPanel));
  syncPanel();

  // ── how much is written ──────────────────────────────────────────────────

  function updateCount() {
    const text = song.lyricText || '';
    const words = countWords(text);
    const lines = text.split('\n').filter((line) => line.trim()).length;
    // Words always; lines (for verse) or reading time (for prose) when there is room for them.
    const extra = !kind.prose ? `${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}`
      : words >= 250 ? `${Math.round(words / 250)} min read` : '';
    mount(wordCount, words ? [
      extra && !kind.prose ? h('span', { class: 'wc-extra' }, `${extra} · `) : null,
      `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`,
      extra && kind.prose ? h('span', { class: 'wc-extra' }, ` · ${extra}`) : null,
    ] : null);
    wordCount.title = `${text.replace(/\n/g, '').length.toLocaleString()} characters`;
  }
  const scheduleCount = debounce(updateCount, 220);
  cleanups.push(() => scheduleCount.cancel());
  updateCount();

  // ── chords ───────────────────────────────────────────────────────────────

  function setSheetMode(on) {
    sheetMode = on;
    ctx.chordSheet = on;
    if (on) {
      const sheet = renderChordSheet(song.lyricText, { transpose });
      sheet.style.fontFamily = fontStack(baseFont().family);
      sheet.style.fontSize = `${baseFont().size}px`;
      mount(column, sheet);
    } else {
      transpose = 0;
      mount(column, gutter, editor.el, takes?.handle);
      scheduleGutter();
      takes?.sync();
    }
    renderBars();
  }

  function insertChord(chord) {
    if (sheetMode) return;
    editor.insertText(state.settings.chordBrackets ? `[${chord}]` : `${chord} `);
  }

  function renderChordBar() {
    chordBar.hidden = !chordsOpen;
    if (!chordsOpen) return;
    if (sheetMode) {
      mount(chordBar,
        h('button', { class: 'btn btn-sm', type: 'button', title: 'Resume editing of the lyric text', onclick: () => { setSheetMode(false); editor.focus(); } }, icon('pencil', 'icon-sm'), 'Edit'),
        h('span', { class: 'subbar-label' }, hasChords(song.lyricText)
          ? 'Chords are shown above the words. Click Edit to keep writing.'
          : 'No bracketed chords in this lyric yet — add some from the palette, like [C] or [Am].'),
        h('span', { class: 'grow' }),
        h('span', { class: 'subbar-label' }, 'Transpose'),
        h('div', { class: 'size-step' },
          iconButton('chevron-down', 'Down a semitone', () => { transpose -= 1; setSheetMode(true); }, 'sm'),
          h('span', { class: 'size-value' }, transpose > 0 ? `+${transpose}` : String(transpose)),
          iconButton('chevron-up', 'Up a semitone', () => { transpose += 1; setSheetMode(true); }, 'sm')));
      return;
    }
    const key = song.chordKey || 'numbers';
    const keySelect = h('select', {
      class: 'select', 'aria-label': 'Key',
      onchange: () => { song.chordKey = keySelect.value; saveSong(song.id, { touch: false, silent: true }); renderChordBar(); },
    });
    let group = null;
    let optgroup = null;
    for (const item of KEYS) {
      if (item.group !== group) { group = item.group; optgroup = h('optgroup', { label: group }); keySelect.append(optgroup); }
      optgroup.append(h('option', { value: item.id }, item.label));
    }
    keySelect.value = key;
    const brackets = h('input', {
      type: 'checkbox', checked: state.settings.chordBrackets,
      onchange: () => setSetting('chordBrackets', brackets.checked),
    });
    mount(chordBar,
      h('button', { class: 'btn btn-sm', type: 'button', title: 'Switch to view chords above the lyrics', onclick: () => setSheetMode(true) }, icon('eye', 'icon-sm'), 'View'),
      h('span', { class: 'subbar-label' }, 'Key'),
      keySelect,
      diatonicChords(key).map((chord) => h('button', {
        class: 'chord-btn', type: 'button', draggable: true, 'aria-label': `Insert chord ${chord}`,
        title: 'Click to insert at the cursor, or drag into the lyric',
        onmousedown: (event) => event.preventDefault(),          // keep the caret in the lyric
        onclick: () => insertChord(chord),
        ondragstart: (event) => {
          event.dataTransfer.setData('text/plain', state.settings.chordBrackets ? `[${chord}]` : `${chord} `);
          event.dataTransfer.effectAllowed = 'copy';
        },
      }, chord)),
      h('label', { class: 'check', title: 'Use ChordPro style brackets' }, brackets, 'Use [ ]'));
  }

  // ── format ───────────────────────────────────────────────────────────────

  function applyFont(change) {
    if (editor.hasSelection()) {
      if (change.family) editor.format('fontName', change.family);
      if (change.size) editor.format('fontSize', change.size);
    } else {
      song.font = { ...baseFont(), ...change };
      editor.setBaseFont(song.font);
      saveSong(song.id, { silent: true });
      scheduleGutter();
    }
    renderFormatBar();
  }

  function renderFormatBar() {
    formatBar.hidden = !formatOpen;
    if (!formatOpen) return;
    const font = baseFont();
    const families = [...BUILT_IN_FONTS, ...(installedFonts || [])];
    if (!families.includes(font.family)) families.push(font.family);
    const fontSelect = h('select', { class: 'select', 'aria-label': 'Font', style: { maxWidth: '190px' }, onchange: () => applyFont({ family: fontSelect.value }) },
      h('optgroup', { label: 'Built in' }, BUILT_IN_FONTS.map((name) => h('option', { value: name }, name))),
      h('optgroup', { label: HOSTED ? 'Common fonts' : 'On this Mac' }, families.filter((name) => !BUILT_IN_FONTS.includes(name)).map((name) => h('option', { value: name }, name))));
    fontSelect.value = font.family;

    const mini = (label, title, command, style) => h('button', {
      class: 'icon-btn sm', type: 'button', title, 'aria-label': title, style,
      onmousedown: (event) => event.preventDefault(),
      onclick: () => editor.format(command),
    }, label);

    mount(formatBar,
      fontSelect,
      h('div', { class: 'size-step' },
        iconButton('chevron-down', 'Smaller', () => applyFont({ size: Math.max(9, font.size - 1) }), 'sm'),
        h('span', { class: 'size-value', title: 'Size' }, `${font.size}`),
        iconButton('chevron-up', 'Bigger', () => applyFont({ size: Math.min(96, font.size + 1) }), 'sm')),
      h('span', { class: 'tool-sep' }),
      mini('B', 'Bold', 'bold', { fontWeight: '700' }),
      mini('I', 'Italic', 'italic', { fontStyle: 'italic', fontFamily: 'var(--font-serif)' }),
      mini('U', 'Underline', 'underline', { textDecoration: 'underline' }),
      mini('S', 'Strikethrough', 'strikeThrough', { textDecoration: 'line-through' }),
      h('span', { class: 'tool-sep' }),
      COLORS.map((color) => h('button', {
        class: 'swatch', type: 'button', title: color.name, 'aria-label': `${color.name} text colour`,
        style: { background: color.value || 'transparent' },
        onmousedown: (event) => event.preventDefault(),
        onclick: () => {
          if (!editor.hasSelection()) { toast('Select some text to colour it.'); return; }
          editor.format('color', color.value);
        },
      }, color.value ? null : icon('x', 'icon-sm'))),
      h('span', { class: 'subbar-label subbar-hint', title: `Font and size apply to the selection, or to the whole ${kind.text} when nothing is selected.` },
        `Applies to the selection, or the whole ${kind.text} if nothing is selected.`));

    if (!installedFonts) {
      installedFonts = [];
      api.fonts().then((list) => { installedFonts = list; if (formatOpen) renderFormatBar(); }).catch(() => {});
    }
  }

  function renderBars() {
    chordsBtn.classList.toggle('is-on', chordsOpen);
    formatBtn.classList.toggle('is-on', formatOpen);
    renderChordBar();
    renderFormatBar();
  }

  // ── syllable counts ──────────────────────────────────────────────────────

  let gutterRun = 0;
  async function updateGutter() {
    takes?.sync();
    if (!kind.syllables || !state.settings.showSyllables || sheetMode) { mount(gutter); return; }
    const run = ++gutterRun;
    const lines = editor.lines();
    let counts;
    try { counts = await countSyllables(lines.map((line) => (isLabel(line) ? '' : htmlToText(line)))); } catch { return; }
    if (run !== gutterRun) return;
    const top = editor.el.offsetTop - gutter.offsetTop;
    mount(gutter, lines.map((line, index) => (counts[index]
      ? h('span', { style: { top: `${top + line.offsetTop + Math.max(0, (Math.min(line.offsetHeight, parseFloat(getComputedStyle(line).lineHeight) || line.offsetHeight) - 16) / 2)}px` } }, String(counts[index]))
      : null)));
  }
  const scheduleGutter = debounce(updateGutter, 180);
  function renderGutterState() {
    const onNow = Boolean(kind.syllables) && state.settings.showSyllables;
    syllablesBtn.classList.toggle('is-on', onNow);
    column.classList.toggle('with-gutter', onNow);
    updateGutter();
  }
  const resize = new ResizeObserver(() => scheduleGutter());
  resize.observe(editor.el);
  cleanups.push(() => resize.disconnect());
  // Opening a panel or the sidebar re-wraps the lines; recount once the slide has finished.
  const relayout = () => setTimeout(scheduleGutter, 320);
  window.addEventListener('resize', relayout);
  cleanups.push(() => window.removeEventListener('resize', relayout));
  cleanups.push(on('panel', relayout));
  cleanups.push(on('settings', (change) => {
    if (change?.key === 'defaultFont' && !song.font) { editor.setBaseFont(baseFont()); scheduleGutter(); }
    if (change?.key === 'sidebarCollapsed') relayout();
    if (change?.key === 'showSyllables') renderGutterState();
  }));

  // ── commands from menus and shortcuts ────────────────────────────────────

  cleanups.push(on('command', (name) => {
    switch (name) {
      case 'format-bold': editor.format('bold'); break;
      case 'format-italic': editor.format('italic'); break;
      case 'format-underline': editor.format('underline'); break;
      case 'format-bigger': applyFont({ size: Math.min(96, baseFont().size + 1) }); break;
      case 'format-smaller': applyFont({ size: Math.max(9, baseFont().size - 1) }); break;
      case 'format-panel': formatOpen = !formatOpen; renderBars(); break;
      case 'chords':
        if (!kind.chords) { toast('Chords are for songs. Change this to a song from the kind button beside its title.'); break; }
        chordsOpen = !chordsOpen; if (!chordsOpen && sheetMode) setSheetMode(false); renderBars(); break;
      case 'dictionary': lookUp(editor.selectionText() || editor.wordAtCaret()); break;
      case 'takes':
        if (!takes) toast('Takes are for songs and poems for now.');
        else if (!sheetMode) takes.start();
        break;
      case 'section':
        if (kind.script) toast('In a script, scene headings and acts are the sections. Use Elements (⌘E).');
        else if (!sheetMode) sections.openMenu();
        break;
      case 'elements':
        if (script) script.openMenu();
        else toast('Elements are for scripts. Change this to a script from the kind button beside its title.');
        break;
      default: break;
    }
  }));

  renderBars();
  renderGutterState();
  requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body) editor.focusStart(); });

  return () => {
    scheduleGutter.cancel();
    cleanups.forEach((off) => off());
    if (ctx.editor === editor) ctx.editor = null;
    if (ctx.sections === sections) { ctx.sections = null; emit('sections'); }
    ctx.chordSheet = false;
    editor.destroy();
    mount(container);
  };
}
