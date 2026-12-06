// Things that exist once per window and that several views need to reach.

export const ctx = {
  /** The lyric editor of the open song, or null. Side panels insert text through it. */
  editor: null,
  /** The takes of the piece on screen, when its kind has them (takes.js); the Takes panel reads this. */
  takes: null,
  /** The sections of the piece on screen (sections.js); the Arrange panel reads this. */
  sections: null,
  /** True while the lyric is showing its chord sheet instead of the editor. */
  chordSheet: false,
};

/** Bridge to the Mac app shell. Null when running in a plain browser (the dev preview). */
const handler = window.webkit?.messageHandlers?.plum;
export const native = handler ? { post: (message) => { try { handler.postMessage(message); } catch { /* shell went away */ } } } : null;
