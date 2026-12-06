// Keys, diatonic chords, and the ChordPro-style chord sheet ("[C]Hold me [G]close").

import { h } from './dom.js';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const KEYS = [
  { id: 'numbers', label: 'Numbers', group: 'Any key' },
  ...['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].map((k) => ({ id: k, label: k, group: 'Major' })),
  ...['Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m'].map((k) => ({ id: k, label: k, group: 'Minor' })),
];

function pitchClass(note) {
  let pc = NATURAL[note[0]];
  for (const ch of note.slice(1)) pc += ch === '#' ? 1 : ch === 'b' ? -1 : 0;
  return ((pc % 12) + 12) % 12;
}

/** Spell a scale so every letter name is used once (F# major has an E#, not an F). */
function spellScale(root, intervals) {
  const start = LETTERS.indexOf(root[0]);
  const rootPc = pitchClass(root);
  return intervals.map((interval, degree) => {
    const letter = LETTERS[(start + degree) % 7];
    let diff = (rootPc + interval - NATURAL[letter] + 120) % 12;
    if (diff > 6) diff -= 12;
    return letter + (diff > 0 ? '#'.repeat(diff) : 'b'.repeat(-diff));
  });
}

/** The seven chords built on the degrees of a key. */
export function diatonicChords(keyId) {
  if (!keyId || keyId === 'numbers') return ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const minor = keyId.endsWith('m');
  const root = minor ? keyId.slice(0, -1) : keyId;
  const notes = spellScale(root, minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]);
  const qualities = minor ? ['m', 'dim', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', 'dim'];
  return notes.map((note, i) => note + qualities[i]);
}

const CHORD = new RegExp(
  '^(?:' +
    // letter chords: C, F#m7, Bbmaj7, Gsus4, D/F#, Cadd9, E7#9 …
    '[A-G](?:#|b|♯|♭)?(?:maj|min|dim|aug|sus|add|m|M|\\+|°|ø)?\\d*(?:(?:maj|min|dim|aug|sus|add|b|#|\\+|-)\\d*)*(?:\\/[A-G](?:#|b|♯|♭)?)?' +
    '|N\\.?C\\.?' +
    // Roman numerals and Nashville numbers
    '|(?:b|#)?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(?:°|dim|\\+|maj7|m7|7|sus4|sus2)?' +
    '|[1-7](?:m|-|°|7|maj7)?' +
  ')$'
);

export const isChord = (token) => CHORD.test(token.trim());

// "Chorus", "Verse 2:", "Pre-Chorus" on a line of their own (not "Bridge over troubled water").
const SECTION = /^\s*((?:verse|chorus|pre[- ]?chorus|post[- ]?chorus|bridge|intro|outro|hook|refrain|interlude|tag|solo|instrumental|turnaround|coda)(?:\s+(?:\d+|[ivx]+))?)\s*:?\s*$/i;
const BRACKET_ONLY = /^\s*\[([^\]]+)\]\s*$/;

/** Does the lyric contain at least one bracketed chord? */
export function hasChords(text) {
  const re = /\[([^\]\n]+)\]/g;
  let match;
  while ((match = re.exec(text))) if (isChord(match[1])) return true;
  return false;
}

function parseLine(line) {
  const bracketed = BRACKET_ONLY.exec(line);
  if (bracketed && !isChord(bracketed[1])) return { type: 'section', text: bracketed[1].trim() };   // "[Chorus]"
  const named = SECTION.exec(line);
  if (named) return { type: 'section', text: named[1].trim() };
  const segments = [];
  let chord = '';
  let last = 0;
  let any = false;
  const re = /\[([^\]\n]+)\]/g;
  let match;
  while ((match = re.exec(line))) {
    if (!isChord(match[1])) continue;                 // "[whispered]" stays as written
    const before = line.slice(last, match.index);
    if (before || chord) segments.push({ chord, text: before });
    chord = match[1].trim();
    last = match.index + match[0].length;
    any = true;
  }
  const rest = line.slice(last);
  if (rest || chord) segments.push({ chord, text: rest });
  if (!any) return line.trim() ? { type: 'text', text: line } : { type: 'blank' };
  return { type: 'chords', segments };
}

export function transposeChord(chord, semitones) {
  if (!semitones) return chord;
  return chord.replace(/[A-G](?:#|b|♯|♭)?/g, (note, offset, whole) => {
    // Only roots and slash-bass notes are note names; skip letters inside words like "add".
    const prev = whole[offset - 1];
    if (prev && /[a-z]/i.test(prev) && prev !== '/') return note;
    const normal = note.replace('♯', '#').replace('♭', 'b');
    const pc = (pitchClass(normal) + semitones + 120) % 12;
    return (normal.includes('b') || semitones < 0 ? FLATS : SHARPS)[pc];
  });
}

/** Render lyric text with bracketed chords as a sheet: chords above the words. */
export function renderChordSheet(text, { transpose = 0 } = {}) {
  const sheet = h('div', { class: 'chord-sheet' });
  for (const raw of String(text || '').split('\n')) {
    const line = parseLine(raw);
    if (line.type === 'blank') sheet.append(h('div', { class: 'cs-blank' }));
    else if (line.type === 'section') sheet.append(h('div', { class: 'cs-section' }, line.text));
    else if (line.type === 'text') sheet.append(h('div', { class: 'cs-line' }, h('span', { class: 'cs-seg' }, h('span', { class: 'cs-text' }, line.text))));
    else {
      const row = h('div', { class: 'cs-line' });
      for (const segment of line.segments) {
        const shown = /^[A-G]/.test(segment.chord) ? transposeChord(segment.chord, transpose) : segment.chord;
        row.append(h('span', { class: 'cs-seg' },
          h('span', { class: 'cs-chord' }, shown || ' '),
          // A chord with no words under it still needs width so the next chord doesn't collide.
          h('span', { class: 'cs-text' }, segment.text || ' ')));
      }
      sheet.append(row);
    }
  }
  return sheet;
}
