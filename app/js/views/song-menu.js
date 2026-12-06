// The menu of things to do with one piece of writing (the three dots beside it in the
// sidebar), and the kind and label pickers it shares with the piece's top bar.

import {
  copyLyric, duplicateSongs, exportSongPDF, exportSongs, printSong, removeSongs, renameSong, revealSong,
} from '../actions.js';
import { KINDS, kindOf } from '../kinds.js';
import { HOSTED } from '../platform.js';
import { addLabel, saveSong, setKind, state } from '../store.js';
import { openMenu, promptDialog } from '../ui.js';
import { openSettings } from './settings.js';

/**
 * anchor: the element the menu hangs from, or { x, y } for a right-click.
 * onOpen / onClose bracket the whole visit, including the label picker if it is opened from here.
 */
export function openSongMenu(anchor, song, { onOpen, onClose } = {}) {
  onOpen?.();
  const kind = kindOf(song);
  openMenu(anchor, [
    { label: 'Rename…', icon: 'pencil', onSelect: () => renameSong(song) },
    { label: 'Duplicate', icon: 'duplicate', onSelect: () => duplicateSongs([song.id]) },
    { label: 'Label…', icon: 'tag', onSelect: () => { onOpen?.(); openLabelMenu(anchor, song, { onClose }); } },
    { label: 'Change kind…', icon: kind.icon, meta: kind.name, onSelect: () => { onOpen?.(); openKindMenu(anchor, song, { onClose }); } },
    { separator: true },
    { label: `Copy ${kind.text}`, icon: 'copy', disabled: !(song.lyricText || '').trim(), onSelect: () => copyLyric(song) },
    { label: 'Print…', icon: 'printer', onSelect: () => printSong(song) },
    { label: 'Export as PDF…', icon: 'file', onSelect: () => exportSongPDF(song) },
    { label: 'Export files…', icon: 'export', onSelect: () => exportSongs([song.id]) },
    ...(HOSTED ? [] : [{ label: 'Show in Finder', icon: 'folder', onSelect: () => revealSong(song) }]),
    { separator: true },
    { label: 'Delete…', icon: 'trash', danger: true, onSelect: () => removeSongs([song.id]) },
  ], { minWidth: 210, onClose });
}

/** Say what kind of writing a piece is. Its text, notes and recordings stay as they are. */
export function openKindMenu(anchor, song, { onClose } = {}) {
  openMenu(anchor, [
    { heading: 'Kind of writing' },
    ...KINDS.map((kind) => ({
      label: kind.name, icon: kind.icon, checked: song.kind === kind.id,
      onSelect: () => { if (state.songs.has(song.id)) setKind(song.id, kind.id); },
    })),
  ], { minWidth: 210, onClose });
}

/** Pick, clear or create the label for a piece. */
export function openLabelMenu(anchor, song, { onClose } = {}) {
  const assign = (labelId) => {
    if (!state.songs.has(song.id)) return;
    song.labelId = labelId;
    saveSong(song.id, { touch: false });
  };
  openMenu(anchor, [
    ...state.labels.map((label) => ({ label: label.name, checked: song.labelId === label.id, onSelect: () => assign(label.id) })),
    state.labels.length ? { label: 'No label', checked: !song.labelId, onSelect: () => assign(null) } : null,
    state.labels.length ? { separator: true } : null,
    {
      label: 'New label…', icon: 'plus',
      onSelect: async () => {
        const name = await promptDialog({ title: 'New label', message: 'Labels group your writing by project, genre, mood — whatever helps you find it.', placeholder: 'e.g. Album, Novel, Finished', confirmLabel: 'Add' });
        const label = name && addLabel(name);
        if (label) assign(label.id);
      },
    },
    { label: 'Manage labels…', icon: 'settings', onSelect: () => openSettings('labels') },
  ], { minWidth: 210, onClose });
}
