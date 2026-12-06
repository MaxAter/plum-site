// Talks to the rhyme worker. The worker (and its 135,000-word table) is only
// started the first time something asks for rhymes or syllable counts.

let worker = null;
let nextId = 1;
const waiting = new Map();

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./rhyme-worker.js', import.meta.url));
  worker.onmessage = (event) => {
    const { id, result, error } = event.data;
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    if (error) entry.reject(new Error(error)); else entry.resolve(result);
  };
  worker.onerror = (event) => {
    for (const entry of waiting.values()) entry.reject(new Error(event.message || 'The rhyme dictionary failed to load.'));
    waiting.clear();
  };
  return worker;
}

function call(type, payload) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ensureWorker().postMessage({ id, type, payload });
  });
}

/** @returns {Promise<{word, unknown, groups: {label, items: {w, s, r}[]}[], total, shown}>} */
export function findRhymes({ word, strength = 'perfect', syllables = 0, includeRare = false, limit = 600 }) {
  return call('query', { word, strength, syllables, includeRare, limit });
}

/** Syllable count for each line of text. */
export function countSyllables(lines) {
  return call('syllables', { lines });
}

