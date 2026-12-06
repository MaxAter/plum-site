// The Phrasebook: a library of idioms, sayings and quotations to browse by theme.
// Unlike the Words panel it has nothing to do with the word the cursor is on: it is a
// book to leaf through. Pick a theme, or search, then put a line into the writing or
// save it for later.
//
// The library is one file, data/phrasebook.txt (scripts/build-phrasebook.mjs), a line each:
//   kind <TAB> text <TAB> note <TAB> themes
// kind: i = idiom, s = saying, q = quotation. note: what an idiom or saying means, or
// "Author|Source" for a quotation. themes: ids from THEMES, comma-separated.

import { ctx } from '../context.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { setSetting, state } from '../store.js';
import { toast } from '../ui.js';
import { debounce } from '../util.js';

export const THEMES = [
  ['love', 'Love and desire'], ['heartbreak', 'Heartbreak and longing'], ['friends', 'Friendship and company'],
  ['family', 'Family and children'], ['home', 'Home and belonging'], ['time', 'Time'], ['age', 'Youth and age'],
  ['death', 'Death and loss'], ['hope', 'Hope and despair'], ['courage', 'Fear and courage'], ['joy', 'Joy and laughter'],
  ['sorrow', 'Sorrow and tears'], ['anger', 'Anger and conflict'], ['truth', 'Truth and lies'], ['wisdom', 'Wisdom and folly'],
  ['work', 'Work and effort'], ['money', 'Money and wealth'], ['success', 'Success and failure'], ['luck', 'Luck and fate'],
  ['change', 'Change'], ['nature', 'Nature and weather'], ['journeys', 'Journeys and the road'], ['dreams', 'Dreams and imagination'],
  ['faith', 'Faith and doubt'], ['freedom', 'Freedom'], ['power', 'Power and justice'], ['beauty', 'Beauty'],
  ['words', 'Words and silence'], ['patience', 'Patience and haste'], ['trouble', 'Trouble and danger'],
  ['endings', 'Beginnings and endings'], ['body', 'Body and health'], ['food', 'Food and drink'], ['animals', 'Animals'],
  ['night', 'Night and day'], ['memory', 'Memory and the past'], ['art', 'Art and music'], ['secrets', 'Secrets and trust'],
  ['kindness', 'Kindness and cruelty'], ['pride', 'Pride and humility'],
];
const THEME_NAME = new Map(THEMES);

const SHELVES = [['all', 'All'], ['i', 'Idioms'], ['s', 'Sayings'], ['q', 'Quotes'], ['saved', 'Saved']];
const KIND_NAME = { i: 'Idiom', s: 'Saying', q: 'Quote' };
const PAGE = 120;               // entries drawn at a time; more as the list is scrolled

let library = null;             // Promise<[entry]>
// Where the reader is, kept while the app is open so the panel comes back to the same page.
const at = { shelf: 'all', theme: null, query: '', shuffled: false };

const sortKey = (text) => text.toLowerCase().replace(/^[^a-z0-9]+/, '').replace(/^(a|an|the|to) /, '');

function load() {
  if (!library) {
    library = fetch(new URL('../../data/phrasebook.txt', import.meta.url))
      .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.text(); })
      .then((text) => {
        const entries = [];
        for (const line of text.split('\n')) {
          const [kind, words, note = '', themes = ''] = line.split('\t');
          if (!words || !KIND_NAME[kind]) continue;
          const entry = { kind, text: words, note, themes: themes ? themes.split(',') : [], key: `${kind}:${words}` };
          if (kind === 'q') { const [author, source = ''] = note.split('|'); entry.author = author; entry.source = source; }
          entry.hay = `${words} ${note}`.toLowerCase();
          entry.sort = sortKey(words);
          entries.push(entry);
        }
        return entries.sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
      });
    library.catch(() => { library = null; });           // a failed load is tried again next time
  }
  return library;
}

export function renderPhrasebook(container) {
  let entries = [];
  let listed = [];              // what the list is showing, in order
  let drawn = 0;

  const saved = () => new Set(state.settings.phrasebookSaved || []);

  const input = h('input', {
    class: 'input', type: 'search', placeholder: 'Search the phrasebook', 'aria-label': 'Search the phrasebook',
    spellcheck: false, autocapitalize: 'off', autocomplete: 'off', value: at.query,
    oninput: () => { at.query = input.value; search(); },
    onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); search.cancel(); render(); } },
  });
  const shelves = h('div', { class: 'word-tabs pb-shelves', role: 'tablist' },
    SHELVES.map(([id, label]) => h('button', {
      class: 'word-tab', type: 'button', role: 'tab', dataset: { id },
      onclick: () => { at.shelf = id; render(); },
    }, label)));
  const results = h('div', { class: 'rhyme-results pb-results' });
  results.addEventListener('scroll', () => {
    if (drawn < listed.length && results.scrollTop + results.clientHeight > results.scrollHeight - 400) drawMore();
  });

  mount(container, h('div', { class: 'rhymes phrasebook' },
    h('div', { class: 'rhyme-controls' }, h('div', { class: 'search-field' }, icon('search'), input)),
    shelves, results));

  const note = (text) => h('div', { class: 'sidebar-empty' }, text);
  const onShelf = (entry) => (at.shelf === 'all' ? true : at.shelf === 'saved' ? saved().has(entry.key) : entry.kind === at.shelf);

  // ── one entry ────────────────────────────────────────────────────────────

  function use(entry) {
    const text = entry.kind === 'q' ? `“${entry.text}”` : entry.text;
    const editor = ctx.editor;
    if (editor && !ctx.chordSheet) { editor.insertWord(text); toast('Put into your writing.'); return; }
    navigator.clipboard?.writeText(text).then(() => toast('Copied.'), () => {});
  }

  function row(entry) {
    const keep = iconButton(saved().has(entry.key) ? 'check' : 'plus', '', () => {
      const mine = saved();
      if (mine.has(entry.key)) mine.delete(entry.key); else mine.add(entry.key);
      setSetting('phrasebookSaved', [...mine]);
      if (at.shelf === 'saved') { render(); return; }
      el.replaceWith(row(entry));
    }, 'sm');
    keep.title = saved().has(entry.key) ? 'Saved. Click to remove it from Saved' : 'Save for later';
    keep.setAttribute('aria-label', keep.title);
    keep.classList.toggle('is-on', saved().has(entry.key));
    const detail = entry.kind === 'q'
      ? h('div', { class: 'pb-note' }, entry.author, entry.source ? h('span', { class: 'pb-source' }, `, ${entry.source}`) : null)
      : entry.note ? h('div', { class: 'pb-note' }, entry.note) : null;
    const el = h('div', { class: `pb-entry is-${entry.kind}${saved().has(entry.key) ? ' is-saved' : ''}` },
      h('div', { class: 'pb-main' },
        h('div', { class: 'pb-text' }, entry.kind === 'q' ? entry.text.replace(/ \/ /g, '\n') : entry.text),
        detail,
        at.shelf === 'all' || at.shelf === 'saved' ? h('div', { class: 'pb-kind' }, KIND_NAME[entry.kind]) : null),
      h('div', { class: 'pb-actions' },
        iconButton(ctx.editor ? 'insert' : 'copy', ctx.editor ? 'Put into your writing, at the cursor' : 'Copy', () => use(entry), 'sm'),
        keep));
    return el;
  }

  // ── the list ─────────────────────────────────────────────────────────────

  let listEl = null;
  function drawMore() {
    const next = listed.slice(drawn, drawn + PAGE);
    drawn += next.length;
    listEl.append(...next.map(row));
  }

  function showList(title, list, { back = true, empty } = {}) {
    listed = list;
    if (at.shuffled) {
      listed = [...list];
      for (let i = listed.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [listed[i], listed[j]] = [listed[j], listed[i]]; }
    }
    drawn = 0;
    listEl = h('div', { class: 'pb-list' });
    const shuffle = iconButton('swap', at.shuffled ? 'Back to A to Z' : 'Shuffle', () => { at.shuffled = !at.shuffled; render(); }, 'sm');
    shuffle.classList.toggle('is-on', at.shuffled);
    mount(results,
      h('div', { class: 'pb-head' },
        back ? h('button', { class: 'btn btn-sm pb-back', type: 'button', onclick: () => { at.theme = null; at.query = ''; input.value = ''; render(); } },
          icon('chevron-left', 'icon-sm'), 'Themes') : null,
        h('div', { class: 'pb-title' }, title),
        h('span', { class: 'pb-count' }, list.length.toLocaleString()),
        list.length > 2 ? shuffle : null),
      list.length ? listEl : note(empty || 'Nothing here.'));
    drawMore();
    results.scrollTop = 0;
  }

  function showThemes() {
    const pool = entries.filter(onShelf);
    const counts = new Map();
    for (const entry of pool) for (const theme of entry.themes) counts.set(theme, (counts.get(theme) || 0) + 1);
    const button = (id, label, count) => h('button', {
      class: 'pb-theme', type: 'button', onclick: () => { at.theme = id; render(); },
    }, h('span', { class: 'pb-theme-name' }, label), h('span', { class: 'pb-count' }, count.toLocaleString()));
    listed = [];
    drawn = 0;
    mount(results,
      h('div', { class: 'rhyme-group-label' }, 'Browse by theme'),
      h('div', { class: 'pb-themes' },
        THEMES.filter(([id]) => counts.get(id)).map(([id, label]) => button(id, label, counts.get(id)))),
      h('div', { class: 'pb-themes pb-everything' }, button('*', 'Everything, A to Z', pool.length)));
    results.scrollTop = 0;
  }

  function render() {
    for (const tab of shelves.querySelectorAll('.word-tab')) {
      const active = tab.dataset.id === at.shelf;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    // "giving up" should find "to give up": each word is looked for without its ending.
    const stem = (word) => { const cut = word.replace(/(ing|ed|es|s|e)$/, ''); return cut.length >= 3 ? cut : word; };
    const words = at.query.toLowerCase().split(/\s+/).filter(Boolean).map(stem);
    if (words.length) {
      const starts = words.map((word) => new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
      const found = entries.filter((entry) => onShelf(entry) && starts.every((test) => test.test(entry.hay)));
      // Those with the words in the phrase itself come before those that only mean it.
      const inText = (entry) => (starts.every((test) => test.test(entry.text.toLowerCase())) ? 0 : 1);
      found.sort((a, b) => inText(a) - inText(b));
      showList(`“${at.query.trim()}”`, found, { empty: 'Nothing found. Try another word, or fewer of them.' });
    } else if (at.shelf === 'saved') {
      showList('Saved', entries.filter(onShelf), { back: false, empty: 'Nothing saved yet. Press + beside a line to keep it here.' });
    } else if (at.theme) {
      const list = at.theme === '*' ? entries.filter(onShelf) : entries.filter((entry) => onShelf(entry) && entry.themes.includes(at.theme));
      showList(at.theme === '*' ? 'Everything' : THEME_NAME.get(at.theme) || at.theme, list);
    } else {
      showThemes();
    }
  }
  const search = debounce(render, 140);

  mount(results, note('Opening the phrasebook…'));
  let gone = false;
  load().then((all) => { if (gone) return; entries = all; render(); },
    (error) => { if (!gone) mount(results, note(`Couldn’t open the phrasebook: ${error.message}`)); });

  return () => { gone = true; search.cancel(); mount(container); };
}
