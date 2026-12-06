// The kinds of writing Plum keeps. Every piece in the library is one of these.
//
//   name / plural   as headings: "Journal entry", "Journal"
//   many            in a sentence: "3 journal entries"
//   tab, text       what its main tab and its text are called: "Lyric", "lyric"
//   rhymes, chords, syllables   which tools its toolbar offers
//   takes           other takes of a line can be kept behind it (takes.js); on trial for verse
//   prose           paragraphs rather than lines: a little space is set between them
//   script          lines are screenplay elements (scene heading, dialogue…): see script.js
//   font            the font it starts in, when that isn't the writer's default
//   sections        the labels its Section menu offers (sections.js); `numbered` ones count themselves: Verse 1, Verse 2
//
// A note on names: Plum began as a songwriting notebook (called Cowriter), so in the code (and on
// disk) a piece of writing is still called a "song" and its text a "lyric". `kind`
// says what it really is; a piece saved before kinds existed is a song.

export const KINDS = [
  {
    id: 'song', name: 'Song', plural: 'Songs', many: 'songs', icon: 'note', tab: 'Lyric', text: 'lyric',
    placeholder: 'Start with a title, a hook, or the line you can’t stop singing…',
    blurb: 'Lyrics with chords, rhymes and voice memos',
    rhymes: true, chords: true, syllables: true, prose: false, takes: true,
    sections: [{ name: 'Intro' }, { name: 'Verse', numbered: true }, { name: 'Pre-Chorus' }, { name: 'Chorus' }, { name: 'Post-Chorus' }, { name: 'Bridge' }, { name: 'Hook' }, { name: 'Instrumental' }, { name: 'Outro' }],
  },
  {
    id: 'poem', name: 'Poem', plural: 'Poems', many: 'poems', icon: 'feather', tab: 'Poem', text: 'poem',
    placeholder: 'Start with an image, a first line, or the feeling you can’t shake…',
    blurb: 'Verse, with rhymes and syllable counts',
    rhymes: true, chords: false, syllables: true, prose: false, takes: true,
    sections: [{ name: 'Part', numbered: true }, { name: 'Stanza', numbered: true }, { name: 'Refrain' }, { name: 'Coda' }],
  },
  {
    id: 'story', name: 'Story', plural: 'Stories', many: 'stories', icon: 'book-open', tab: 'Draft', text: 'story',
    placeholder: 'Once upon a time, or however yours begins…',
    blurb: 'Fiction: short stories, chapters, scenes',
    rhymes: false, chords: false, syllables: false, prose: true,
    sections: [{ name: 'Chapter', numbered: true }, { name: 'Part', numbered: true }, { name: 'Scene', numbered: true }, { name: 'Prologue' }, { name: 'Interlude' }, { name: 'Epilogue' }],
  },
  {
    id: 'essay', name: 'Essay', plural: 'Essays', many: 'essays', icon: 'file', tab: 'Draft', text: 'essay',
    placeholder: 'Say what you think, then find out why…',
    blurb: 'Articles, posts, speeches, arguments',
    rhymes: false, chords: false, syllables: false, prose: true,
    sections: [{ name: 'Introduction' }, { name: 'Section', numbered: true }, { name: 'Background' }, { name: 'Argument' }, { name: 'Counterargument' }, { name: 'Conclusion' }],
  },
  {
    id: 'script', name: 'Script', plural: 'Scripts', many: 'scripts', icon: 'clapper', tab: 'Script', text: 'script',
    placeholder: 'INT. WHERE IT BEGINS - DAY',
    blurb: 'Screenplays, stage plays, sketches',
    rhymes: false, chords: false, syllables: false, prose: false, script: true,
    font: { family: 'Courier', size: 16 },          // 12 point: ten characters to the inch
  },
  {
    id: 'journal', name: 'Journal entry', plural: 'Journal', many: 'journal entries', icon: 'calendar', tab: 'Entry', text: 'entry',
    placeholder: 'What happened today? What are you thinking about?',
    blurb: 'Dated entries, just for you',
    rhymes: false, chords: false, syllables: false, prose: true,
    sections: [{ name: 'Today' }, { name: 'Thoughts' }, { name: 'Grateful for' }, { name: 'To do' }, { name: 'Tomorrow' }],
  },
  {
    id: 'page', name: 'Page', plural: 'Pages', many: 'pages', icon: 'pencil', tab: 'Page', text: 'page',
    placeholder: 'Anything at all: a letter, a list, an idea to come back to…',
    blurb: 'Anything else: letters, lists, loose ideas',
    rhymes: false, chords: false, syllables: false, prose: true,
    sections: [{ name: 'Section', numbered: true }, { name: 'Notes' }, { name: 'Ideas' }, { name: 'To do' }],
  },
];

const BY_ID = new Map(KINDS.map((kind) => [kind.id, kind]));

export const DEFAULT_KIND = 'song';

/** The kind for an id, or for a piece of writing. Unknown and missing kinds read as songs. */
export function kindOf(pieceOrId) {
  const id = typeof pieceOrId === 'string' ? pieceOrId : pieceOrId?.kind;
  return BY_ID.get(id) || BY_ID.get(DEFAULT_KIND);
}

export const isKind = (id) => BY_ID.has(id);

/** "Untitled Song", "Untitled Poem"… A journal entry is named for the day it is started. */
export function untitledFor(kindId) {
  const kind = kindOf(kindId);
  if (kind.id === 'journal') {
    return new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  return `Untitled ${kind.name}`;
}

/** "3 songs", "1 poem", "2 journal entries". */
export function countLabel(n, kindId) {
  const kind = kindId ? kindOf(kindId) : null;
  if (!kind) return `${n} ${n === 1 ? 'piece' : 'pieces'}`;
  return `${n} ${n === 1 ? kind.name.toLowerCase() : kind.many}`;
}

/** Was this title left as the placeholder name for some kind ("Untitled Song")? */
export function isPlaceholderTitle(title) {
  const clean = String(title || '').trim();
  return !clean || KINDS.some((kind) => clean === `Untitled ${kind.name}`);
}
