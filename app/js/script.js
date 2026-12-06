// Screenplay elements, for the Script kind only.
//
// Every line of a script can be an element: a scene heading, action, a character's
// name, dialogue, and so on. The line says which with `data-el`, and the element
// decides how the line is set (indents, capitals) and what comes after it.
//
//   Return on a line with words    starts the element that usually follows
//   Return on an empty line        opens the Elements menu; a key picks one
//   Tab on an empty line           steps to the next likely element
//   Tab after words                (character, dialogue) starts a parenthetical
//
// Layout follows the screenplay convention of a 60-character line in a 12-point
// typewriter face, so one `ch` is a tenth of an inch on paper.

import { openMenu } from './ui.js';

/**
 * key: what picks it in the Elements menu.   next: what Return starts after it.
 * tab: what Tab turns an empty one into.     tabNew: what Tab starts after one with words.
 * indent / width: in characters, from the left edge of the action.
 * before: blank lines above it.              caps, align, and so on: how it is set.
 */
export const ELEMENTS = [
  { id: 'general', key: 'G', name: 'General', next: 'general', before: 0 },
  { id: 'scene', key: 'S', name: 'Scene Heading', next: 'action', tab: 'action', before: 2, caps: true },
  { id: 'action', key: 'A', name: 'Action', next: 'action', tab: 'character', before: 1 },
  { id: 'character', key: 'C', name: 'Character', next: 'dialogue', tab: 'transition', tabNew: 'paren', before: 1, caps: true, indent: 20 },
  { id: 'paren', key: 'P', name: 'Parenthetical', next: 'dialogue', tab: 'dialogue', tabNew: 'dialogue', before: 0, indent: 15, width: 25 },
  { id: 'dialogue', key: 'D', name: 'Dialogue', next: 'action', tab: 'paren', tabNew: 'paren', before: 0, indent: 10, width: 35 },
  { id: 'transition', key: 'T', name: 'Transition', next: 'scene', tab: 'scene', before: 1, caps: true, align: 'right', inset: 4 },
  { id: 'shot', key: 'H', name: 'Shot', next: 'action', tab: 'action', before: 1, caps: true },
  { id: 'cast', key: 'L', name: 'Cast List', next: 'action', before: 0 },
  { id: 'act', key: 'N', name: 'New Act', next: 'scene', before: 2, caps: true, align: 'center', underline: true },
  { id: 'sequence', key: 'Q', name: 'Sequence', next: 'scene', before: 2, caps: true, bold: true },
  { id: 'endact', key: 'E', name: 'End of Act', next: 'act', before: 1, caps: true, align: 'center', underline: true },
  { id: 'summary', key: '0', name: 'Summary', next: 'action', before: 1, italic: true },
  { id: 'outline1', key: '1', name: 'Outline 1', next: 'outline2', before: 2, caps: true, bold: true },
  { id: 'outline2', key: '2', name: 'Outline 2', next: 'outline3', before: 1, bold: true, indent: 4 },
  { id: 'outline3', key: '3', name: 'Outline 3', next: 'outline3', before: 1, indent: 8 },
  { id: 'note', key: '4', name: 'Note', next: 'action', before: 1, italic: true },
];

const BY_ID = new Map(ELEMENTS.map((element) => [element.id, element]));
const LINE_WIDTH = 60;

/** The element a line is. A line that doesn't say is General. */
export function elementOf(line) {
  return BY_ID.get(line?.dataset?.el) || BY_ID.get('general');
}

const textOf = (line) => line.textContent.replace(/​/g, '');
const isEmptyParen = (text) => /^\(\s*\)$/.test(text.trim());
/** Nothing written on it yet (an untouched parenthetical is just its brackets). */
const isBlank = (line) => { const text = textOf(line); return !text.trim() || (elementOf(line).id === 'paren' && isEmptyParen(text)); };

function emptyOut(line) {
  line.textContent = '';
  line.append(document.createElement('br'));
}

/** Makes a line an element. Returns where the caret belongs if the line's text had to change, else null. */
function applyElement(line, id) {
  const was = elementOf(line).id;
  if (id === 'general') delete line.dataset.el;
  else line.dataset.el = id;
  const text = textOf(line);
  if (id === 'paren') {
    // A parenthetical wears its brackets as real text, so it prints and exports with them.
    if (!text.trim()) { line.textContent = '()'; return [line.firstChild, 1]; }
    if (!/^\(.*\)$/.test(text.trim())) {
      if (line.lastChild?.nodeName === 'BR') line.lastChild.remove();
      line.prepend('(');
      line.append(')');
      return [line, line.childNodes.length - 1];
    }
  } else if (was === 'paren' && isEmptyParen(text)) {
    emptyOut(line);
    return [line, 0];
  }
  return null;
}

/**
 * Teaches an editor to write a script. Returns:
 *   onKeyDown   give this to the editor (createEditor's onKeyDown)
 *   openMenu    opens the Elements menu, under `anchor` or at the caret's line
 *   current     the element the caret is in
 */
export function attachScript(editor, { onElement } = {}) {
  editor.el.classList.add('is-script');
  // A new script opens on its first scene heading.
  const first = editor.el.firstElementChild;
  if (editor.el.children.length === 1 && !textOf(first).trim() && !first.dataset.el) first.dataset.el = 'scene';

  const current = () => elementOf(editor.lineAtCaret());

  function setElement(id) {
    editor.focus();                               // back to where the writer was, if a menu took the keyboard
    const lines = editor.selectedLines();
    let caret = null;
    for (const line of lines) caret = applyElement(line, id) || caret;
    if (caret && lines.length === 1) editor.setCaret(...caret);
    editor.commit();
    onElement?.();
  }

  function openElements(anchor) {
    const line = editor.lineAtCaret();
    const here = elementOf(line).id;
    let at = anchor;
    if (!at && line) { const box = line.getBoundingClientRect(); at = { x: box.left, y: box.bottom - 2 }; }
    if (!at) return;
    openMenu(at, [
      { heading: 'Elements' },
      ...ELEMENTS.map((element) => ({
        label: element.name, key: element.key, checked: element.id === here, focus: element.id === here,
        onSelect: () => setElement(element.id),
      })),
    ], { minWidth: 200, compact: true, onClose: () => { if (document.activeElement === document.body) editor.focus(); } });
  }

  /** Starts a new line below the caret's, as the given element. */
  function newLine(id) {
    const line = editor.splitLine();
    if (!line) return;
    const caret = applyElement(line, id);
    if (caret) editor.setCaret(...caret);
    editor.commit();
    line.scrollIntoView({ block: 'nearest' });
    onElement?.();
  }

  function onReturn(event) {
    const line = editor.lineAtCaret();
    if (!line || editor.hasSelection()) return false;
    const element = elementOf(line);
    event.preventDefault();
    if (isBlank(line)) { openElements(); return true; }
    // At the end of a line Return moves on to what follows; in the middle it splits the line in two.
    const rest = editor.textAfterCaret().trim();
    const atEnd = !rest || (element.id === 'paren' && rest === ')');
    if (atEnd) editor.caretToLineEnd(line);
    newLine(atEnd ? element.next : element.id);
    return true;
  }

  function onTab(event) {
    const line = editor.lineAtCaret();
    if (!line) return false;
    const element = elementOf(line);
    if (element.id === 'general') return false;            // plain lines keep their tab stops
    event.preventDefault();
    if (isBlank(line)) { if (element.tab) setElement(element.tab); return true; }
    if (element.tabNew && !editor.hasSelection()) { editor.caretToLineEnd(line); newLine(element.tabNew); }
    return true;
  }

  return {
    current,
    openMenu: openElements,
    onKeyDown(event) {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
      if (event.key === 'Enter') return onReturn(event);
      if (event.key === 'Tab') return onTab(event);
      return false;
    },
  };
}

// ── A script as plain text ───────────────────────────────────────────────────

function linesOf(root) {
  return [...root.children].map((line) => {
    const element = elementOf(line);
    const text = textOf(line).replace(/ /g, ' ');
    return { element, text: element.caps ? text.toUpperCase() : text };
  });
}

/** The words of a script, one line per element, capitals as they will print. Used for search, counts and previews. */
export function scriptText(root) {
  return linesOf(root).map((line) => line.text).join('\n');
}

function wrap(text, width) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) { out.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  out.push(line);
  return out;
}

/** A script laid out as a text file: indented, wrapped and spaced the way it would be typed. */
export function scriptToText(html) {
  const template = document.createElement('template');
  template.innerHTML = String(html || '');
  const out = [];
  linesOf(template.content).forEach(({ element, text }, index) => {
    if (element.id === 'general') { out.push(text); return; }         // plain lines go out as written
    if (index > 0) for (let i = 0; i < element.before; i++) out.push('');
    const indent = element.indent || 0;
    const width = element.width || LINE_WIDTH - indent - (element.inset || 0);
    for (const row of wrap(text, width)) {
      let pad = indent;
      if (element.align === 'right') pad = LINE_WIDTH - (element.inset || 0) - row.length;
      else if (element.align === 'center') pad = Math.floor((LINE_WIDTH - row.length) / 2);
      out.push(row ? ' '.repeat(Math.max(0, pad)) + row : '');
    }
  });
  return out.join('\n');
}

/** How a line of a script is set in RTF (see rtf.js `lineStyle`). One character is a tenth of an inch: 144 twips. */
export function rtfLineStyle(line, index) {
  const element = elementOf(line);
  if (element.id === 'general') return null;
  const twips = (chars) => Math.round(chars * 144);
  const indent = element.indent || 0;
  const right = element.width ? LINE_WIDTH - indent - element.width : (element.inset || 0);
  let para = '';
  if (indent) para += `\\li${twips(indent)}`;
  if (right) para += `\\ri${twips(right)}`;
  if (element.align === 'right') para += '\\qr';
  if (element.align === 'center') para += '\\qc';
  if (index > 0 && element.before) para += `\\sb${element.before * 240}`;
  let chars = '';
  if (element.caps) chars += '\\caps';
  if (element.bold) chars += '\\b';
  if (element.italic) chars += '\\i';
  if (element.underline) chars += '\\ul';
  return { para, chars };
}
