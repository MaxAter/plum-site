// The start screen: what was worked on most recently, and a way to begin each kind
// of writing.

import { chooseAndImportLyrics } from '../actions.js';
import { h, icon, mount } from '../dom.js';
import { KINDS, kindOf } from '../kinds.js';
import { createSong, on, openSong, sortedSongs, wordsIn } from '../store.js';
import { firstLine, formatWhen, plural } from '../util.js';

/** How many recent pieces to show. */
const RECENT = 6;

export function renderHome({ body }) {
  const cleanups = [];

  /** A new untitled piece of the given kind, opened on the tab the writer wants to start in. */
  function startBlank(kind, tab = 'lyric') {
    const song = createSong({ kind });
    openSong(song.id, tab);
  }

  const recent = h('section', { class: 'home-recent' });
  const startLead = h('p', { class: 'home-lead' });
  const starters = h('section', { class: 'home-start' },
    h('h2', { class: 'home-heading' }, 'Start something new'),
    startLead,
    h('div', { class: 'starter-chips' }, KINDS.map((kind) =>
      h('button', { class: 'chip', type: 'button', title: kind.blurb, onclick: () => startBlank(kind.id) }, icon(kind.icon), kind.name))),
    h('div', { class: 'starter-chips is-quiet' },
      h('button', { class: 'chip', type: 'button', onclick: () => chooseAndImportLyrics() }, icon('import'), 'Bring in a draft'),
      h('button', { class: 'chip', type: 'button', title: 'Starts a new song on its Audio tab', onclick: () => startBlank('song', 'audio') }, icon('mic'), 'Record an idea')));
  const inner = h('div', { class: 'home-inner' }, recent, starters);

  function renderRecent() {
    const songs = sortedSongs('modifiedAt', 'desc');
    inner.classList.toggle('has-songs', songs.length > 0);
    if (!songs.length) {
      // An empty library: the page is only the invitation to begin.
      mount(recent);
      startLead.textContent = 'Everything you write will live here: songs, poems, stories, essays, scripts and journal entries. Pick one to begin.';
      return;
    }
    startLead.textContent = '';
    const words = songs.reduce((total, song) => total + wordsIn(song), 0);
    mount(recent,
      h('div', { class: 'home-head' },
        h('h1', { class: 'home-heading' }, 'Pick up where you left off'),
        h('span', { class: 'home-summary' }, `${plural(songs.length, 'piece')} · ${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`)),
      h('div', { class: 'song-cards' }, songs.slice(0, RECENT).map((song) => {
        const kind = kindOf(song);
        return h('button', { class: 'song-card', type: 'button', onclick: () => openSong(song.id, 'lyric') },
          h('div', { class: 't' }, song.title),
          h('div', { class: 's' }, firstLine(song.lyricText) || `No ${kind.text} yet`),
          h('div', { class: 'd' }, h('span', { class: 'kind-tag' }, icon(kind.icon), kind.name), formatWhen(song.modifiedAt)));
      })));
  }

  mount(body, h('div', { class: 'home' }, inner));
  renderRecent();
  cleanups.push(on('songs', renderRecent));

  return () => cleanups.forEach((off) => off?.());
}
