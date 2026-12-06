// Sections: the parts a piece is arranged in. A song has verses and choruses, a story has
// chapters, a script has scenes.
//
// A section starts at a label: a line of its own that names what follows ("Chorus",
// "Chapter 2"). The label is real text, so it prints, exports and copies like any other
// line; the line says it is a label with `data-el="sec"` (the same attribute a script
// uses for its elements). A section runs from its label to the line before the next one.
// In a script the scene headings, acts and sequences already do this job, so they are
// the labels there and nothing new is added.
//
//   Section in the toolbar      labels the caret's line: an empty line becomes the label,
//                               a line with words gets one above it
//   Return on a label           moves on to an ordinary line
//   Delete at a label's start   turns it back into an ordinary line
//   Typing "Chorus" or "Verse 2" on a line of its own in a song or poem, then Return,
//                               makes it a label
//
// The Arrange panel (views/arrange-panel.js) lists the sections and reorders them.

import { openMenu } from './ui.js';

export const LABEL = 'sec';
const SCRIPT_HEADS = new Set(['scene', 'act', 'sequence']);

export const isLabel = (line) => line?.dataset?.el === LABEL;

const textOf = (line) => line.textContent.replace(/[​ ]/g, ' ').trim();
const isBlank = (line) => !textOf(line);

function blankLine() {
  const div = document.createElement('div');
  div.append(document.createElement('br'));
  return div;
}

/** How a label is set in RTF (see rtf.js `lineStyle`): bold. */
export function rtfSectionStyle(line) {
  return isLabel(line) ? { para: '', chars: '\\b' } : null;
}

/**
 * Teaches an editor about sections. Returns:
 *   onKeyDown   give this to the editor (createEditor's onKeyDown)
 *   openMenu    the menu of labels for this kind of writing, under `anchor` or at the caret's line
 *   list        the sections, in order, for the Arrange panel
 *   goTo, move, duplicate   what the Arrange panel does with them
 */
export function attachSections(editor, { kind, onChange } = {}) {
  const names = kind.sections || [];
  const isHead = kind.script ? (line) => SCRIPT_HEADS.has(line.dataset?.el) : isLabel;

  // ── reading the piece as sections ────────────────────────────────────────

  /** `pre` is whatever comes before the first label; each section is its label and the lines under it. */
  function parts() {
    const sections = [];
    let current = { head: null, lines: [] };
    for (const line of editor.lines()) {
      if (isHead(line)) { sections.push(current); current = { head: line, lines: [line] }; }
      else current.lines.push(line);
    }
    sections.push(current);
    return { pre: sections.shift(), sections };
  }

  function describe(section) {
    const body = section.lines.filter((line) => line !== section.head && !isBlank(line));
    return {
      name: section.head ? textOf(section.head) || 'Untitled section' : 'Opening',
      preview: body.length ? textOf(body[0]) : '',
      count: body.length,
      strong: section.head?.dataset?.el === 'act',
    };
  }

  function list() {
    const { pre, sections } = parts();
    const caret = editor.lineAtCaret();
    const rows = sections.map((section, index) => ({ ...describe(section), index, current: section.lines.includes(caret) }));
    const opening = pre.lines.some((line) => !isBlank(line))
      ? { ...describe(pre), index: -1, fixed: true, current: pre.lines.includes(caret) } : null;
    return { opening, rows };
  }

  // ── numbering ────────────────────────────────────────────────────────────

  /** "Verse 1", "Verse 2"… follow their order on the page. Labels the writer worded differently are left alone. */
  function renumber() {
    for (const item of names) {
      if (!item.numbered) continue;
      const pattern = new RegExp(`^${item.name}\\s+\\d+$`, 'i');
      let n = 0;
      for (const line of editor.lines()) {
        if (!isLabel(line) || !pattern.test(textOf(line))) continue;
        n += 1;
        const wanted = `${item.name} ${n}`;
        if (textOf(line) !== wanted) line.textContent = wanted;
      }
    }
  }

  function done() {
    renumber();
    editor.commit();
    onChange?.();
  }

  // ── labelling a line ─────────────────────────────────────────────────────

  /** Labels the caret's line (the top one, when several are selected). `item` is one of the kind's names, or null to type one. */
  function label(item) {
    editor.focus();
    const line = editor.selectedLines()[0] || editor.lineAtCaret();
    if (!line) return;
    let target = line;
    let caretStays = false;
    if (!isLabel(line) && !isBlank(line)) {
      target = document.createElement('div');
      line.before(target);
      caretStays = Boolean(item);
    }
    target.dataset.el = LABEL;
    // In verse a section stands apart from the one above by a blank line, in the text file too.
    const above = target.previousElementSibling;
    if (!kind.prose && above && !isBlank(above)) target.before(blankLine());
    if (item) {
      target.textContent = item.numbered ? `${item.name} 0` : item.name;
      if (!caretStays) {
        const next = target.nextElementSibling || target.parentNode.appendChild(blankLine());
        editor.setCaret(next, 0);
      }
    } else {
      if (!target.firstChild) target.append(document.createElement('br'));
      editor.caretToLineEnd(target);
    }
    done();
  }

  function unlabel(line) {
    delete line.dataset.el;
    done();
  }

  function openLabels(anchor) {
    if (kind.script) return;
    const line = editor.lineAtCaret();
    let at = anchor;
    if (!at && line) { const box = line.getBoundingClientRect(); at = { x: box.left, y: box.bottom - 2 }; }
    if (!at) return;
    const here = isLabel(line) ? textOf(line).toLowerCase() : null;
    openMenu(at, [
      { heading: 'Label this section' },
      ...names.map((item, index) => ({
        label: item.name, key: index < 9 ? String(index + 1) : undefined,
        checked: here !== null && here.replace(/\s+\d+$/, '') === item.name.toLowerCase(),
        onSelect: () => label(item),
      })),
      { separator: true },
      { label: 'Your own…', key: '0', onSelect: () => label(null) },
      isLabel(line) ? { label: 'Remove this label', onSelect: () => { editor.focus(); unlabel(line); } } : null,
    ], { minWidth: 200, compact: true, onClose: () => { if (document.activeElement === document.body) editor.focus(); } });
  }

  // ── keys ─────────────────────────────────────────────────────────────────

  // "Chorus", "verse 2:", "[Bridge]" typed on a line of its own, in verse.
  const typed = !kind.prose && !kind.script && names.length
    ? new RegExp(`^\\[?\\s*(${names.map((item) => item.name.replace(/-/g, '[- ]?')).join('|')})(?:\\s+(\\d+))?\\s*\\]?:?$`, 'i')
    : null;

  function typedLabel(line) {
    const match = typed?.exec(textOf(line));
    if (!match) return null;
    const item = names.find((entry) => entry.name.toLowerCase().replace(/[- ]/g, '') === match[1].toLowerCase().replace(/[- ]/g, ''));
    if (!item) return null;
    return match[2] ? `${item.name} ${match[2]}` : item.name;
  }

  function caretAtLineStart(line) {
    const sel = document.getSelection();
    if (!sel?.isCollapsed || !line.contains(sel.anchorNode)) return false;
    const before = document.createRange();
    before.selectNodeContents(line);
    before.setEnd(sel.anchorNode, sel.anchorOffset);
    return before.toString().replace(/​/g, '') === '';
  }

  function onKeyDown(event) {
    if (kind.script || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
    const line = editor.lineAtCaret();
    if (!line || editor.hasSelection()) return false;

    if (event.key === 'Enter') {
      if (isLabel(line)) {
        event.preventDefault();
        if (isBlank(line)) { unlabel(line); return true; }           // an empty label: give the line back
        const next = editor.splitLine();
        const first = next?.previousElementSibling;
        // Whichever half holds the words stays the label; the other is an ordinary line.
        if (first && isBlank(first) && !isBlank(next)) delete first.dataset.el;
        else if (next) delete next.dataset.el;
        done();
        return true;
      }
      const name = typedLabel(line);
      if (name && !editor.textAfterCaret().trim()) {
        event.preventDefault();
        line.textContent = name;
        line.dataset.el = LABEL;
        editor.caretToLineEnd(line);
        const next = editor.splitLine();
        if (next) delete next.dataset.el;
        done();
        return true;
      }
      return false;
    }

    if (event.key === 'Backspace' && isLabel(line) && caretAtLineStart(line)) {
      event.preventDefault();
      unlabel(line);
      return true;
    }
    return false;
  }

  // ── arranging ────────────────────────────────────────────────────────────

  function goTo(index) {
    const { pre, sections } = parts();
    const section = index < 0 ? pre : sections[index];
    const line = section?.head || section?.lines[0];
    if (!line) return;
    const next = section.head ? section.lines[1] : null;
    editor.caretToLineEnd(next && !isBlank(next) ? next : line);
    line.scrollIntoView({ block: 'start', behavior: 'smooth' });
    onChange?.();
  }

  /** A section without the blank lines that trail it; `tail` is how many there were. */
  function trimmed(section) {
    const body = [...section.lines];
    let tail = 0;
    while (body.length > 1 && isBlank(body[body.length - 1])) { body.pop().remove(); tail += 1; }
    return { body, tail };
  }

  /** Lays the sections out again in the order given, with the piece's usual gap between them. */
  function relay(order, sections) {
    const cut = sections.map(trimmed);
    const gaps = cut.slice(0, -1).map((section) => section.tail).sort((a, b) => a - b);
    const gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : (kind.prose ? 0 : 1);
    const root = editor.el;
    const caret = editor.lineAtCaret();        // taking lines out of the page loses the caret; it goes back to its line after
    for (const section of cut) for (const line of section.body) line.remove();
    order.forEach((from, position) => {
      const body = Array.isArray(from) ? from : cut[from].body;
      root.append(...body);
      if (position < order.length - 1) for (let i = 0; i < gap; i++) root.append(blankLine());
    });
    if (caret?.isConnected) editor.caretToLineEnd(caret);
  }

  /** Moves the section at `from` so that it ends up at position `to`. */
  function move(from, to) {
    const { sections } = parts();
    if (!sections[from] || to === from || to < 0 || to >= sections.length) return;
    const order = sections.map((_, index) => index);
    order.splice(to, 0, order.splice(from, 1)[0]);
    const head = sections[from].head;
    relay(order, sections);
    done();
    head.scrollIntoView({ block: 'nearest' });
  }

  /** Repeats a section straight after itself: a second chorus, say. */
  function duplicate(index) {
    const { sections } = parts();
    if (!sections[index]) return;
    const order = sections.map((_, i) => i);
    const copy = sections[index].lines.filter((line, i, all) => !all.slice(i).every(isBlank)).map((line) => line.cloneNode(true));
    order.splice(index + 1, 0, copy);
    relay(order, sections);
    done();
    copy[0].scrollIntoView({ block: 'nearest' });
  }

  return { onKeyDown, openMenu: openLabels, list, goTo, move, duplicate, hasLabels: !kind.script };
}
