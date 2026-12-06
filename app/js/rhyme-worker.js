// Rhyme lookups and syllable counts, off the main thread.
//
// Loads data/rhymes.txt (see scripts/build-rhyme-data.mjs for the format): each
// pronunciation is a string where vowels are A–O followed by a stress digit and
// consonants are a–x. Rhyming is then plain string work on those codes.

/* eslint-env worker */

const words = [];        // spelling
const phones = [];       // encoded pronunciation
const ranks = [];        // >0 common (lower = more common), 0 dictionary word, -1 name/rare
const syllableCount = [];

const byWord = new Map();      // spelling → [entry index]
const byPerfect = new Map();   // sounds from the last stressed vowel onward
const byEnd = new Map();       // sounds from the last vowel onward
const byVowels = new Map();    // just the vowels from the last stressed vowel onward
const byCoda = new Map();      // the consonants after the last vowel (or the final vowel itself)

// Consonant families, for "family rhymes" (night / ride, home / alone).
const FAMILY = {};
for (const ch of 'acfnri') FAMILY[ch] = 'plosive';       // B D G P T K
for (const ch of 'etsdpwqxbhg') FAMILY[ch] = 'fricative'; // F V TH DH S Z SH ZH CH JH HH
for (const ch of 'klm') FAMILY[ch] = 'nasal';             // M N NG
for (const ch of 'jouv') FAMILY[ch] = 'liquid';           // L R W Y

function analyse(p) {
  let lastVowel = -1;
  let primary = -1;
  let secondary = -1;
  let count = 0;
  for (let i = 0; i < p.length; i++) {
    const c = p.charCodeAt(i);
    if (c >= 65 && c <= 79) {              // A–O
      count++;
      lastVowel = i;
      const stress = p[i + 1];
      if (stress === '1') primary = i;
      else if (stress === '2') secondary = i;
    }
  }
  const stressed = primary >= 0 ? primary : secondary >= 0 ? secondary : lastVowel;
  const strip = (s) => s.replace(/[012]/g, '');
  const tail = strip(p.slice(stressed));
  const coda = p.slice(lastVowel + 2);
  return {
    count,
    perfect: tail,
    end: strip(p.slice(lastVowel)),
    vowels: tail.replace(/[a-x]/g, ''),
    coda: coda || `^${p[lastVowel]}`,
  };
}

function push(map, key, index) {
  const list = map.get(key);
  if (list) list.push(index); else map.set(key, [index]);
}

const ready = (async () => {
  const response = await fetch(new URL('../data/rhymes.txt', self.location.href));
  if (!response.ok) throw new Error(`rhyme data missing (${response.status})`);
  const text = await response.text();
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end);
    start = end + 1;
    const a = line.indexOf('\t');
    const b = line.indexOf('\t', a + 1);
    if (a < 0 || b < 0) continue;
    const index = words.length;
    const word = line.slice(0, a);
    const p = line.slice(a + 1, b);
    words.push(word);
    phones.push(p);
    ranks.push(Number(line.slice(b + 1)));
    const k = analyse(p);
    syllableCount.push(k.count);
    push(byWord, word, index);
    push(byPerfect, k.perfect, index);
    push(byEnd, k.end, index);
    push(byVowels, k.vowels, index);
    push(byCoda, k.coda, index);
  }
})();

function lookup(raw) {
  const clean = String(raw || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z'-]/g, '');
  const tries = [clean];
  if (clean.endsWith("in'")) tries.push(`${clean.slice(0, -1)}g`);       // lovin' → loving
  tries.push(clean.replace(/^'+|'+$/g, ''));
  if (clean.endsWith("'s")) tries.push(clean.slice(0, -2));
  if (clean.includes('-')) tries.push(clean.split('-').pop());
  for (const candidate of tries) {
    const found = candidate && byWord.get(candidate);
    if (found) return { word: candidate, entries: found };
  }
  return { word: clean, entries: null };
}

function sameFamily(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (!FAMILY[a[i]] || FAMILY[a[i]] !== FAMILY[b[i]]) return false;
  }
  return true;
}

function query({ word, strength, syllables, includeRare, limit }) {
  const found = lookup(word);
  if (!found.entries) return { word: found.word, unknown: true, groups: [], total: 0 };

  // best[spelling] = { tier, index }
  const best = new Map();
  const consider = (index, tier) => {
    const spelling = words[index];
    if (spelling === found.word) return;
    const current = best.get(spelling);
    if (!current || tier < current.tier) best.set(spelling, { tier, index });
  };

  for (const entry of found.entries) {
    const k = analyse(phones[entry]);
    // "Masculine" ending: the stress falls on the last syllable (night, again).
    // Otherwise the word ends in unstressed syllables (lover, morning).
    const masculine = k.perfect === k.end;
    if (strength === 'perfect') {
      for (const i of byPerfect.get(k.perfect) || []) consider(i, 0);
      // Words that share the final syllable but stress an earlier one (night / midnight).
      // For words like "lover" that would be every "-er" word, so it lives under Loose instead.
      if (masculine) for (const i of byEnd.get(k.end) || []) consider(i, 1);
    } else if (strength === 'near') {
      for (const i of byVowels.get(k.vowels) || []) {
        const other = analyse(phones[i]);
        if (other.perfect === k.perfect) continue;                 // that's a perfect rhyme, not a near one
        consider(i, sameFamily(other.coda, k.coda) ? 0 : 1);
      }
    } else {
      if (!masculine) {
        for (const i of byEnd.get(k.end) || []) {
          if (analyse(phones[i]).perfect !== k.perfect) consider(i, 0);
        }
      }
      for (const i of byCoda.get(k.coda) || []) {
        if (analyse(phones[i]).end !== k.end) consider(i, 1);       // the rest is covered by stronger settings
      }
    }
  }

  const labels = {
    perfect: ['Perfect rhymes', 'End rhymes'],
    near: ['Family rhymes', 'Vowel rhymes'],
    loose: ['Same last syllable', 'Same ending sound'],
  }[strength] || ['Rhymes'];

  const items = [];
  for (const [spelling, { tier, index }] of best) {
    const rank = ranks[index];
    if (rank < 0 && !includeRare) continue;
    const count = syllableCount[index];
    if (syllables && (syllables >= 5 ? count < 5 : count !== syllables)) continue;
    items.push({ w: spelling, s: count, r: rank, t: tier });
  }
  // Common words first (most common first), then other dictionary words, then names and rarities.
  const order = (item) => (item.r > 0 ? item.r : item.r === 0 ? 1e6 : 2e6);
  items.sort((a, b) => a.t - b.t || order(a) - order(b) || a.w.localeCompare(b.w));

  const total = items.length;
  const shown = items.slice(0, limit || 600);
  const groups = labels.map((label, tier) => ({ label, items: shown.filter((item) => item.t === tier) }))
    .filter((group) => group.items.length);
  return { word: found.word, unknown: false, groups, total, shown: shown.length };
}

/** A rough count for words the dictionary doesn't know. */
function guessSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  let count = (w.match(/[aeiouy]+/g) || []).length;
  if (w.length > 2 && w.endsWith('e') && !/[aeiouy]le$/.test(w) && !w.endsWith('ee')) count--;
  if (/[^aeiouy]ed$/.test(w) && !/[td]ed$/.test(w)) count--;
  return Math.max(1, count);
}

function countSyllables(lines) {
  return lines.map((line) => {
    // Chords in brackets aren't sung; remove them without splitting the word they sit in ("clos[Em]e").
    const tokens = String(line).replace(/\[[^\]]*\]/g, '').match(/[A-Za-z][A-Za-z'’]*/g);
    if (!tokens) return 0;
    let total = 0;
    for (const token of tokens) {
      const found = lookup(token);
      total += found.entries ? syllableCount[found.entries[0]] : guessSyllables(token);
    }
    return total;
  });
}

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  try {
    await ready;
    const result = type === 'query' ? query(payload) : type === 'syllables' ? countSyllables(payload.lines) : null;
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
