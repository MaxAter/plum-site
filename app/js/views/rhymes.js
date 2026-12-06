// The rhyme finder: dictionary rhymes from strong to loose, filtered by syllables.

import { ctx } from '../context.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { findRhymes } from '../rhyme-client.js';
import { on, setSetting, state } from '../store.js';
import { toast } from '../ui.js';
import { debounce } from '../util.js';
import { shared } from './word-tool.js';

const STRENGTHS = [
  { id: 'perfect', label: 'Strong', title: 'Perfect rhymes: night / light / tonight' },
  { id: 'near', label: 'Near', title: 'Same vowel sound, different ending: night / time / ride' },
  { id: 'loose', label: 'Weak', title: 'Same closing sound only: night / late / boat' },
];

export function renderRhymes(container) {
  const cleanups = [];
  let syllables = 0;
  let run = 0;

  const input = h('input', {
    class: 'input', type: 'search', placeholder: 'Word to rhyme', 'aria-label': 'Word to rhyme', spellcheck: false,
    autocapitalize: 'off', autocomplete: 'off',
    oninput: () => { shared.word = input.value.trim(); shared.typed = true; search(); },
    onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); search.cancel(); lookup(); } },
  });
  const strength = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Rhyme strength' },
    STRENGTHS.map((item) => h('button', {
      type: 'button', title: item.title, dataset: { id: item.id },
      onclick: () => { setSetting('rhymeStrength', item.id); syncControls(); lookup(); },
    }, item.label)));
  const syllableSelect = h('select', { class: 'select', 'aria-label': 'Syllables', onchange: () => { syllables = Number(syllableSelect.value); lookup(); } },
    h('option', { value: 0 }, 'Any length'),
    [1, 2, 3, 4].map((n) => h('option', { value: n }, `${n} syllable${n > 1 ? 's' : ''}`)),
    h('option', { value: 5 }, '5 or more'));
  const rare = h('input', { type: 'checkbox', checked: state.settings.rhymeIncludeRare, onchange: () => { setSetting('rhymeIncludeRare', rare.checked); lookup(); } });
  const results = h('div', { class: 'rhyme-results' });

  mount(container, h('div', { class: 'rhymes' },
    h('div', { class: 'rhyme-controls' },
      h('div', { class: 'row' },
        h('div', { class: 'search-field grow' }, icon('search'), input),
        iconButton('insert', 'Use the word at the cursor', () => useCursorWord(true))),
      h('div', { class: 'rhyme-row-controls' }, strength, syllableSelect),
      h('label', { class: 'check' }, rare, 'Include names and rare words')),
    results));

  function syncControls() {
    for (const button of strength.children) button.classList.toggle('is-active', button.dataset.id === state.settings.rhymeStrength);
  }

  function pick(word) {
    if (ctx.editor && !ctx.chordSheet) {
      ctx.editor.insertWord(word);
      toast(`Inserted “${word}”.`);
    } else {
      navigator.clipboard?.writeText(word).then(() => toast(`Copied “${word}”.`), () => {});
    }
  }

  function item(word, count, isRare) {
    return h('button', { class: `rhyme-item${isRare ? ' is-rare' : ''}`, type: 'button', title: ctx.editor ? 'Insert at the cursor' : 'Copy', onclick: () => pick(word) },
      h('span', { class: 'w' }, word), h('span', { class: 'n' }, count ? String(count) : ''));
  }

  function renderResults(data) {
    const nodes = [];
    if (!data) {
      nodes.push(h('div', { class: 'empty' }, icon('rhyme'), h('h3', null, 'Find a rhyme'), h('p', null, 'Type a word, or click one in your writing.')));
    } else if (data.unknown) {
      nodes.push(h('div', { class: 'sidebar-empty' }, `“${data.word}” isn’t in the pronunciation dictionary. Check the spelling, or try another form of the word.`));
    } else if (!data.groups.length) {
      nodes.push(h('div', { class: 'sidebar-empty' }, 'No rhymes at this setting. Try a weaker strength, a different length, or include rare words.'));
    } else {
      for (const group of data.groups) {
        nodes.push(h('div', { class: 'rhyme-group-label' }, `${group.label} · ${group.items.length}`));
        nodes.push(h('div', { class: 'rhyme-grid' }, group.items.map((r) => item(r.w, r.s, r.r < 0))));
      }
      if (data.total > data.shown) nodes.push(h('div', { class: 'sidebar-empty' }, `Showing the ${data.shown} most common of ${data.total}. Narrow it by syllables to see the rest.`));
    }
    mount(results, nodes);
    results.scrollTop = 0;
  }

  async function lookup() {
    const word = input.value.trim();
    const mine = ++run;
    if (!word) { renderResults(null); return; }
    try {
      const data = await findRhymes({ word, strength: state.settings.rhymeStrength, syllables, includeRare: state.settings.rhymeIncludeRare });
      if (mine === run) renderResults(data);
    } catch (error) {
      if (mine === run) mount(results, h('div', { class: 'sidebar-empty' }, `The rhyme dictionary couldn’t load: ${error.message}`));
    }
  }
  const search = debounce(lookup, 160);

  function useCursorWord(announce) {
    const word = ctx.editor?.rhymeTarget() || '';
    if (!word) { if (announce) toast('Put the cursor on a word in your writing first.'); return; }
    shared.word = word;
    shared.typed = false;
    input.value = word;
    lookup();
  }

  cleanups.push(on('rhyme-target', () => { useCursorWord(false); input.focus(); input.select(); }));

  // Follow the writer's clicks: a click on a word in the writing looks that word up.
  // The caret stays in the writing, so they can carry on typing.
  function followClick(event) {
    const editor = ctx.editor;
    if (!editor || event.button !== 0 || !editor.el.contains(event.target)) return;
    // Once the click has settled: by then the editor has the new caret.
    setTimeout(() => {
      if (ctx.editor !== editor) return;
      const word = editor.rhymeTarget();
      if (!word || word.toLowerCase() === input.value.trim().toLowerCase()) return;
      search.cancel();
      shared.word = word;
      shared.typed = false;
      input.value = word;
      lookup();
    }, 0);
  }
  document.addEventListener('mouseup', followClick);
  cleanups.push(() => document.removeEventListener('mouseup', followClick));

  syncControls();
  renderResults(null);
  // A word typed in another tab of the Words panel comes along; otherwise start from the cursor.
  if (shared.typed && shared.word) { input.value = shared.word; lookup(); } else useCursorWord(false);
  requestAnimationFrame(() => { if (!input.value) input.focus(); });

  return () => {
    search.cancel();
    cleanups.forEach((off) => off());
    mount(container);
  };
}
