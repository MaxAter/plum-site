// One tool of the Words panel, drawn the same way for all of them: a box for the word,
// then what the tool found, in groups from near to far (wordbook.js). Like the rhyme
// finder it follows the writer's clicks: click a word in the writing and it is looked up.
// The rhyme finder itself is its own view (rhymes.js), since it has settings of its own.

import { ctx } from '../context.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { on, state } from '../store.js';
import { toast } from '../ui.js';
import { debounce } from '../util.js';
import { findOpposites, findSynonyms } from '../wordbook.js';

/** The tools, in the order of their tabs. `manual` ones wait for Return and don't follow clicks. */
export const WORD_TOOLS = [
  { id: 'rhymes', label: 'Rhymes', icon: 'rhyme' },
  { id: 'thesaurus', label: 'Synonyms', icon: 'swap', find: findSynonyms, heading: 'Find another word' },
  { id: 'opposites', label: 'Opposites', icon: 'swap', find: findOpposites, heading: 'Find the opposite' },
];
export const wordTool = (id) => WORD_TOOLS.find((tool) => tool.id === id);
export const toolOffered = (tool) => !tool.needs || Boolean(state.boot?.features?.[tool.needs]);

/** The word the tools are on, so a change of tab carries it along. `typed`: the writer typed it, it wasn't clicked. */
export const shared = { word: '', typed: false };

export function renderWordTool(container, tool) {
  const cleanups = [];
  let run = 0;
  let target = '';          // the word in the writing these results are for, as it was written
  let swapped = '';         // what was last put in its place, so another click can try a different one

  const input = h('input', {
    class: 'input', type: 'search', placeholder: tool.placeholder || 'Word to look up', 'aria-label': tool.placeholder || 'Word to look up', spellcheck: false,
    autocapitalize: 'off', autocomplete: 'off',
    oninput: () => { target = ''; swapped = ''; if (!tool.manual) { shared.word = input.value.trim(); shared.typed = true; search(); } },
    onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); search.cancel(); lookup(); } },
  });
  const results = h('div', { class: 'rhyme-results' });

  mount(container, h('div', { class: 'rhymes' },
    h('div', { class: 'rhyme-controls' },
      h('div', { class: 'row' },
        h('div', { class: 'search-field grow' }, icon('search'), input),
        tool.manual ? null : iconButton('insert', 'Use the word at the cursor', () => useCursorWord(true)))),
    results));

  const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();
  const wordInWriting = () => (ctx.editor ? (ctx.editor.selectionText().trim() || ctx.editor.wordAtCaret()) : '');

  function pick(word, event) {
    if (event.shiftKey && !tool.manual) { target = ''; swapped = ''; input.value = word; shared.word = word; shared.typed = true; lookup(); return; }
    const editor = ctx.editor;
    if (!editor || ctx.chordSheet) {
      navigator.clipboard?.writeText(word).then(() => toast(`Copied “${word}”.`), () => {});
      return;
    }
    // Still on the word that was looked up (or on the one just tried in its place): swap it.
    const here = wordInWriting();
    if ((same(here, target) || same(here, swapped)) && editor.replaceWord(word)) {
      swapped = word;
      toast(`Swapped in “${word}”.`);
    } else {
      editor.insertWord(word);
      toast(`Inserted “${word}”.`);
    }
  }

  const item = (word) => h('button', { class: 'rhyme-item', type: 'button', onclick: (event) => pick(word, event) }, h('span', { class: 'w' }, word));
  const note = (text) => h('div', { class: 'sidebar-empty' }, text);

  function renderResults(data) {
    const nodes = [];
    if (!data) {
      nodes.push(h('div', { class: 'empty' }, icon(tool.icon), h('h3', null, tool.heading),
        h('p', null, tool.hint || 'Type a word, or click one in your writing.')));
    } else if (!data.groups.length) {
      nodes.push(note(tool.manual ? 'Nothing came back for that. Try saying it another way.'
        : `Nothing here for “${data.word}”. Try a plainer form of the word, or another tab.`));
    } else {
      if (data.base !== data.word) nodes.push(note(`Showing words for “${data.base}”.`));
      for (const group of data.groups) {
        nodes.push(h('div', { class: 'rhyme-group-label' }, `${group.label} · ${group.items.length}`));
        nodes.push(h('div', { class: 'rhyme-grid' }, group.items.map(item)));
      }
      const use = !ctx.editor ? 'copy it' : tool.manual ? 'put it in your writing' : 'swap it in';
      nodes.push(note(`Click one to ${use}.${tool.manual ? '' : ' Shift-click to look it up instead.'}`));
    }
    mount(results, nodes);
    results.scrollTop = 0;
  }

  async function lookup() {
    const word = input.value.trim();
    const mine = ++run;
    if (!word) { renderResults(null); return; }
    if (tool.manual) mount(results, note('Thinking…'));
    try {
      const data = await tool.find(word);
      if (mine === run) renderResults(data);
    } catch (error) {
      if (mine === run) mount(results, note(tool.manual ? error.message : `Couldn’t look that up: ${error.message}`));
    }
  }
  const search = debounce(lookup, 160);

  function show(word) {
    search.cancel();
    target = word;
    swapped = '';
    shared.word = word;
    shared.typed = false;
    input.value = word;
    lookup();
  }

  function useCursorWord(announce) {
    const word = wordInWriting();
    if (!word || /\s/.test(word)) { if (announce) toast('Put the cursor on a word in your writing first.'); return; }
    show(word);
  }

  cleanups.push(on('word-target', (id) => { if (id !== tool.id) return; if (!tool.manual) useCursorWord(false); input.focus(); input.select(); }));

  if (!tool.manual) {
    // Follow the writer's clicks. The caret stays in the writing, so they can carry on typing.
    const followClick = (event) => {
      const editor = ctx.editor;
      if (!editor || event.button !== 0 || !editor.el.contains(event.target)) return;
      setTimeout(() => {                       // once the click has settled, the editor has the new caret
        if (ctx.editor !== editor) return;
        const word = wordInWriting();
        if (!word || /\s/.test(word) || same(word, target) || same(word, swapped)) return;
        show(word);
      }, 0);
    };
    document.addEventListener('mouseup', followClick);
    cleanups.push(() => document.removeEventListener('mouseup', followClick));
  }

  renderResults(null);
  if (!tool.manual) {
    // A word typed in another tab comes along; otherwise start from the word the cursor is in.
    if (shared.typed && shared.word) { input.value = shared.word; lookup(); } else useCursorWord(false);
  }
  requestAnimationFrame(() => { if (!input.value) input.focus(); });

  return () => {
    search.cancel();
    cleanups.forEach((off) => off());
    mount(container);
  };
}
