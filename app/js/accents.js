// The accent colours offered in Settings › Appearance. The colours themselves are in
// styles/tokens.css, one block per accent; this is only the list the picker shows.

export const DEFAULT_ACCENT = 'slate';

export const ACCENTS = [
  { id: 'slate', name: 'Slate' },
  { id: 'sky', name: 'Sky' },
  { id: 'lavender', name: 'Lavender' },
  { id: 'rose', name: 'Rose' },
  { id: 'peach', name: 'Peach' },
  { id: 'butter', name: 'Butter' },
  { id: 'sage', name: 'Sage' },
  { id: 'mint', name: 'Mint' },
];

/** The saved choice if it is one we know, otherwise the default. */
export function resolveAccent(id) {
  return ACCENTS.some((accent) => accent.id === id) ? id : DEFAULT_ACCENT;
}
