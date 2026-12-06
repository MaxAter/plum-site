// What the Words panel knows about a word, apart from its rhymes (rhyme-client.js).
// Every finder resolves to { word, base, groups: [{ label, items: [word, …] }] }, where
// `base` is the form that was found ("whispered" is looked up as "whisper").
//
// The lists come from files in data/ made from WordNet (scripts/build-word-data.mjs),
// one word per line as  word <TAB> near,near|further,further.  They are part of the
// page, so they work on the website too. One thing needs the Mac app: the related words
// under Synonyms (the word list built into macOS, Sources/Plum/Related.swift).

import { api } from './api.js';
import { state } from './store.js';

const tables = new Map();        // file name → Promise<Map>

function table(name, parse) {
  if (!tables.has(name)) {
    const loading = fetch(new URL(`../data/${name}.txt`, import.meta.url))
      .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.text(); })
      .then(parse);
    loading.catch(() => tables.delete(name));           // a failed load is tried again next time
    tables.set(name, loading);
  }
  return tables.get(name);
}

function byWord(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab > 0) map.set(line.slice(0, tab), line.slice(tab + 1));
  }
  return map;
}

const lists = (name) => table(name, byWord);
const irregular = () => table('irregular', byWord);

const tidy = (raw) => String(raw || '').trim().toLowerCase().replace(/’/g, "'");

/** The word as written, then the dictionary forms it might be: "ran" → run, "stories" → story. */
async function forms(word) {
  const out = [word];
  const add = (form) => { if (form && form.length > 1 && !out.includes(form)) out.push(form); };
  add((await irregular()).get(word));
  const endings = [['ies', 'y'], ['ied', 'y'], ['iest', 'y'], ['ier', 'y'], ['ing', ''], ['ing', 'e'], ['ed', ''], ['ed', 'e'], ['est', ''], ['est', 'e'], ['er', ''], ['er', 'e'], ['es', ''], ['s', ''], ['ly', ''], ["'s", '']];
  for (const [ending, instead] of endings) {
    if (!word.endsWith(ending) || word.length - ending.length < 2) continue;
    const stem = word.slice(0, -ending.length);
    add(stem + instead);
    if (!instead && stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) add(stem.slice(0, -1));   // running → run
  }
  return out;
}

/** Looks a word up in one of the lists, as written or in a dictionary form. → { base, groups: [[…], […]] } */
async function listed(name, word) {
  const map = await lists(name);
  const base = (await forms(word)).find((form) => map.has(form));
  return { base: base || word, groups: base ? map.get(base).split('|').map((group) => (group ? group.split(',') : [])) : [] };
}

const result = (word, base, labelled) => ({
  word, base, groups: labelled.map(([label, items]) => ({ label, items: items || [] })).filter((group) => group.items.length),
});

export async function findSynonyms(raw) {
  const word = tidy(raw);
  if (!word) return result(word, word, []);
  const { base, groups: [same = [], close = []] } = await listed('synonyms', word);
  let related = null;
  if (state.boot?.features?.relatedWords) {
    // Synonyms are still worth showing if this fails.
    try { related = await api.related(base, [...same, ...close].slice(0, 16)); } catch { related = null; }
  }
  const taken = new Set([word, base, ...same, ...close]);
  const fresh = (related?.words || []).filter((item) => !taken.has(item));
  return result(word, same.length || close.length ? base : related?.word || base, [
    ['Synonyms', same], ['Close in meaning', close], ['Closely related', fresh.slice(0, 16)], ['Loosely related', fresh.slice(16, 48)],
  ]);
}

export async function findOpposites(raw) {
  const word = tidy(raw);
  if (!word) return result(word, word, []);
  const { base, groups: [direct, near] } = await listed('opposites', word);
  return result(word, base, [['Opposites', direct], ['Near opposites', near]]);
}
