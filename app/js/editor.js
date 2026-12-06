// A small rich-text editor for lyrics and notes, built on contenteditable.
// Documents are lines (<div>) with inline formatting; see sanitize.js for the dialect.

import { h } from './dom.js';
import { fontStack } from './util.js';
import { sanitizeHtml, htmlToText } from './sanitize.js';

const WORD = /[A-Za-z0-9'’\-]/;

function emptyLine() {
  const div = document.createElement('div');
  div.append(document.createElement('br'));
  return div;
}

/**
 * onKeyDown(event) sees each key before the editor does, and returns true when it has
 * dealt with it (scripts use this for Return and Tab; see script.js).
 */
export function createEditor({ placeholder = '', onChange, onSelection, onKeyDown, readOnly = false } = {}) {
  const el = h('div', {
    class: 'editor',
    contentEditable: readOnly ? 'false' : 'true',
    spellcheck: true,
    dataset: { placeholder },
    role: 'textbox',
    'aria-multiline': 'true',
  });

  let saved = null;          // the last selection that was inside this editor
  let composing = false;

  // ── structure ────────────────────────────────────────────────────────────

  /** Keep every line in its own top-level <div>, without losing the caret. */
  function normalize() {
    const sel = document.getSelection();
    const inside = sel && sel.rangeCount && el.contains(sel.anchorNode);
    const snapshot = inside ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] : null;
    let changed = false;

    let run = null;
    for (const node of [...el.childNodes]) {
      const isLine = node.nodeType === Node.ELEMENT_NODE && (node.tagName === 'DIV' || node.tagName === 'P');
      if (isLine) { run = null; continue; }
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
        if (run) { node.remove(); run = null; } else { el.replaceChild(emptyLine(), node); }
        changed = true;
        continue;
      }
      if (!run) { run = document.createElement('div'); el.insertBefore(run, node); }
      run.append(node);
      changed = true;
    }
    if (!el.firstChild) {
      el.append(emptyLine());
      if (inside) { sel.collapse(el.firstChild, 0); return; }
    }
    if (changed && snapshot && snapshot[0].isConnected && snapshot[2].isConnected) {
      try { sel.setBaseAndExtent(...snapshot); } catch { /* selection endpoints were replaced */ }
    }
  }

  function refreshEmpty() {
    const blank = el.children.length <= 1 && el.textContent.replace(/[​\n]/g, '') === '';
    el.classList.toggle('is-empty', blank);
  }

  function changed() {
    refreshEmpty();
    onChange?.();
  }

  // ── selection ────────────────────────────────────────────────────────────

  function liveRange() {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount) return null;
    if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return null;
    return sel.getRangeAt(0);
  }

  /** Remember where the caret or selection is right now, if it is in this editor. */
  function capture() {
    const range = liveRange();
    if (!range) return;
    saved = range.cloneRange();
    onSelection?.();
  }

  function onSelectionChange() {
    // Only the writer's own caret moves count. While focus is elsewhere (a toolbar
    // button, the rhyme finder) the browser may shuffle the selection; ignore that.
    // `selectionchange` arrives late, so the moment of leaving is captured on blur.
    if (document.activeElement !== el) return;
    capture();
  }
  document.addEventListener('selectionchange', onSelectionChange);
  el.addEventListener('mouseup', capture);
  el.addEventListener('keyup', capture);

  function savedIsValid() {
    return saved && el.contains(saved.startContainer) && el.contains(saved.endContainer);
  }

  /** The caret or selection to act on: the live one while the editor has focus, else the remembered one. */
  function current() {
    if (document.activeElement === el) {
      const range = liveRange();
      if (range) saved = range.cloneRange();
    }
    return savedIsValid() ? saved : null;
  }

  /** Put the caret back where it last was in this editor (or at the end). */
  function restoreSelection() {
    el.focus({ preventScroll: true });
    const sel = document.getSelection();
    if (savedIsValid()) {
      sel.removeAllRanges();
      sel.addRange(saved.cloneRange());      // a copy: the browser rewrites the range it is given
    } else {
      const range = document.createRange();
      range.selectNodeContents(el.lastChild || el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      saved = range.cloneRange();
    }
  }

  function rangeText(range) {
    const holder = document.createElement('div');
    holder.append(range.cloneContents());
    return htmlToText(holder);
  }

  function lineOf(node) {
    let current = node;
    while (current && current.parentNode !== el) current = current.parentNode;
    return current && current.nodeType === Node.ELEMENT_NODE ? current : null;
  }

  // Highlight the remembered selection while focus is elsewhere (e.g. in the rhyme finder).
  el.addEventListener('blur', () => {
    capture();
    if (window.Highlight && CSS.highlights && savedIsValid() && !saved.collapsed) {
      CSS.highlights.set('cw-saved-selection', new Highlight(saved));
    }
  });
  el.addEventListener('focus', () => { CSS.highlights?.delete('cw-saved-selection'); });

  // ── editing events ───────────────────────────────────────────────────────

  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => { composing = false; normalize(); changed(); });
  el.addEventListener('input', () => {
    if (composing) return;
    normalize();
    changed();
  });

  el.addEventListener('paste', (event) => {
    if (readOnly) return;
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (text) insertText(text, { restore: false });
  });

  el.addEventListener('drop', (event) => {
    if (readOnly) return;
    if (event.dataTransfer?.files?.length) return;          // file drops are handled by the app
    const text = event.dataTransfer?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (range && el.contains(range.startContainer)) {
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    insertText(text, { restore: false });
  });

  el.addEventListener('keydown', (event) => {
    if (!readOnly && onKeyDown?.(event)) return;
    if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      document.execCommand('insertText', false, '\t');
    }
  });

  // ── operations ───────────────────────────────────────────────────────────

  /** Insert text at the caret, replacing any selection. Line breaks become new lines. */
  function insertText(text, { restore = true } = {}) {
    if (restore) restoreSelection();
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, index) => {
      if (index > 0) document.execCommand('insertParagraph');
      if (line) document.execCommand('insertText', false, line);
    });
    normalize();
    capture();
    changed();
  }

  /**
   * Insert a single word (a rhyme, say) where the writer would want it: after the word
   * the caret is in rather than in the middle of it, with a space when one is needed.
   */
  function insertWord(word) {
    restoreSelection();
    const sel = document.getSelection();
    if (sel.isCollapsed && sel.anchorNode?.nodeType === Node.TEXT_NODE) {
      const text = sel.anchorNode.data;
      let offset = sel.anchorOffset;
      while (offset < text.length && WORD.test(text[offset])) offset++;
      if (offset !== sel.anchorOffset) sel.collapse(sel.anchorNode, offset);
      const before = text[offset - 1];
      const after = text[offset];
      const lead = before && !/[\s(\[“"‘'-]/.test(before) ? ' ' : '';
      const trail = after && !/[\s.,;:!?)\]”"’']/.test(after) ? ' ' : '';
      insertText(lead + word + trail, { restore: false });
    } else {
      insertText(word, { restore: false });
    }
  }

  /**
   * Put `word` in place of the word the caret is in (or of the selection), keeping its
   * capital. Returns false, and changes nothing, when the caret is not in a word.
   */
  function replaceWord(word) {
    const range = current();
    if (!range) return false;
    restoreSelection();
    const sel = document.getSelection();
    let old = '';
    if (!range.collapsed) {
      old = rangeText(range).trim();
    } else {
      const node = range.startContainer;
      if (node.nodeType !== Node.TEXT_NODE) return false;
      const text = node.data;
      let start = range.startOffset;
      let end = range.startOffset;
      while (start > 0 && WORD.test(text[start - 1])) start--;
      while (end < text.length && WORD.test(text[end])) end++;
      while (start < end && /['’-]/.test(text[start])) start++;
      while (end > start && /['’-]/.test(text[end - 1])) end--;
      if (start === end) return false;
      old = text.slice(start, end);
      sel.setBaseAndExtent(node, start, node, end);
    }
    if (!old) return false;
    let next = word;
    if (old.length > 1 && old === old.toUpperCase() && old !== old.toLowerCase()) next = word.toUpperCase();
    else if (old[0] !== old[0].toLowerCase()) next = word[0].toUpperCase() + word.slice(1);
    document.execCommand('insertText', false, next);
    normalize();
    capture();
    changed();
    return true;
  }

  function replaceFonts(apply) {
    const created = [];
    for (const font of [...el.querySelectorAll('font')]) {
      const span = document.createElement('span');
      apply(span, font);
      while (font.firstChild) span.append(font.firstChild);
      font.replaceWith(span);
      created.push(span);
    }
    if (created.length) {
      const range = document.createRange();
      range.setStartBefore(created[0]);
      range.setEndAfter(created[created.length - 1]);
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      saved = range.cloneRange();
    }
    return created;
  }

  /** Apply formatting to the current selection. */
  function format(command, value) {
    restoreSelection();
    const css = (on) => document.execCommand('styleWithCSS', false, on);
    switch (command) {
      case 'bold':
      case 'italic':
      case 'underline':
      case 'strikeThrough':
        css(false);
        document.execCommand(command);
        break;
      case 'color': {
        // Mark the range with <font>, then turn the marks into the colour we want (or none).
        css(false);
        document.execCommand('foreColor', false, '#010203');
        for (const span of replaceFonts(() => {})) {
          for (const inner of span.querySelectorAll('[style]')) inner.style.color = '';
          if (value) span.style.color = value;
        }
        break;
      }
      case 'fontName': {
        css(false);
        document.execCommand('fontName', false, 'cw-font-mark');
        for (const span of replaceFonts(() => {})) {
          for (const inner of span.querySelectorAll('[style]')) inner.style.fontFamily = '';
          if (value) span.style.fontFamily = fontStack(value);
        }
        break;
      }
      case 'fontSize': {
        css(false);
        document.execCommand('fontSize', false, '7');
        for (const span of replaceFonts(() => {})) {
          for (const inner of span.querySelectorAll('[style]')) inner.style.fontSize = '';
          if (value) span.style.fontSize = `${value}px`;
        }
        break;
      }
      case 'clear':
        document.execCommand('removeFormat');
        break;
      default:
        return;
    }
    // Spans left with nothing to say are noise.
    for (const span of [...el.querySelectorAll('span')]) {
      if (!span.getAttribute('style')?.trim()) span.replaceWith(...span.childNodes);
    }
    normalize();
    capture();
    changed();
  }

  // ── queries ──────────────────────────────────────────────────────────────

  function selectionText() {
    const range = current();
    return range && !range.collapsed ? rangeText(range) : '';
  }

  /** The line the caret is on: its text and 1-based number. */
  function currentLine() {
    const range = current();
    if (!range) return null;
    const line = lineOf(range.endContainer === el ? el.childNodes[Math.max(0, range.endOffset - 1)] : range.endContainer);
    if (!line) return null;
    return { text: htmlToText(line), number: [...el.children].indexOf(line) + 1, element: line };
  }

  function wordAtCaret() {
    const range = current();
    if (!range) return '';
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return '';
    const text = node.data;
    let start = range.startOffset;
    let end = range.startOffset;
    while (start > 0 && WORD.test(text[start - 1])) start--;
    while (end < text.length && WORD.test(text[end])) end++;
    return text.slice(start, end).replace(/^['’-]+|['’-]+$/g, '');
  }

  /** The word a writer most likely wants a rhyme for. */
  function rhymeTarget() {
    const lastWord = (text) => {
      const words = String(text).replace(/\[[^\]]*\]/g, ' ').match(/[A-Za-z][A-Za-z'’-]*/g);
      return words ? words[words.length - 1].replace(/['’-]+$/, '') : '';
    };
    const selected = selectionText();
    if (selected.trim()) return lastWord(selected);
    const word = wordAtCaret();
    if (word) return word;
    const line = currentLine();
    if (line) {
      const here = lastWord(line.text);
      if (here) return here;
      let previous = line.element.previousElementSibling;
      while (previous) {
        const found = lastWord(htmlToText(previous));
        if (found) return found;
        previous = previous.previousElementSibling;
      }
    }
    return '';
  }

  // ── lines, for callers that work line by line (scripts) ──────────────────

  /** The line the caret is in, as its element. */
  function lineAtCaret() {
    const range = current();
    if (!range) return null;
    return lineOf(range.endContainer === el ? el.childNodes[Math.max(0, range.endOffset - 1)] : range.endContainer);
  }

  /** Every line the selection touches (just the caret's line when nothing is selected). */
  function selectedLines() {
    const range = current();
    if (!range) return [];
    const top = (node, offset) => lineOf(node === el ? el.childNodes[Math.min(offset, el.childNodes.length - 1)] : node);
    const first = top(range.startContainer, range.startOffset);
    const last = top(range.endContainer, Math.max(0, range.endOffset - (range.endContainer === el ? 1 : 0)));
    if (!first || !last) return [first || last].filter(Boolean);
    const lines = [];
    for (let line = first; line; line = line.nextElementSibling) {
      lines.push(line);
      if (line === last) break;
    }
    return lines;
  }

  /** The text between the caret and the end of its line. */
  function textAfterCaret() {
    const range = current();
    const line = lineAtCaret();
    if (!range || !line) return '';
    const rest = document.createRange();
    rest.selectNodeContents(line);
    rest.setStart(range.endContainer, range.endOffset);
    return rest.toString();
  }

  /** Put the caret at a point in the document (a node and an offset into it). */
  function setCaret(node, offset) {
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    saved = range.cloneRange();
  }

  function caretToLineEnd(line) {
    const last = line.lastChild;
    if (last && last.nodeType === Node.ELEMENT_NODE && last.tagName === 'BR') setCaret(line, line.childNodes.length - 1);
    else setCaret(line, line.childNodes.length);
  }

  /** Break the line at the caret, as Return does. Resolves to the new line (the one the caret is now in). */
  function splitLine() {
    restoreSelection();
    document.execCommand('insertParagraph');
    normalize();
    const range = liveRange();
    if (range) saved = range.cloneRange();
    return lineAtCaret();
  }

  /** Call after changing lines directly: tidies the structure, remembers the caret, and reports the change. */
  function commit() {
    normalize();
    capture();
    changed();
  }

  // ── public API ───────────────────────────────────────────────────────────

  function setHTML(html) {
    el.innerHTML = sanitizeHtml(html);
    if (!el.firstChild) el.append(emptyLine());
    saved = null;
    CSS.highlights?.delete('cw-saved-selection');
    refreshEmpty();
  }

  setHTML('');

  return {
    el,
    setHTML,
    getHTML: () => sanitizeHtml(el.innerHTML),
    getText: () => htmlToText(el),
    setBaseFont(font) {
      el.style.fontFamily = fontStack(font?.family || 'System Serif');
      el.style.fontSize = `${font?.size || 17}px`;
    },
    focus: () => restoreSelection(),
    focusStart() {
      el.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(el.firstChild || el);
      range.collapse(true);
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    },
    insertText,
    insertWord,
    replaceWord,
    format,
    selectionText,
    /** A copy of the caret or selection to act on, or null when there is none in this editor. */
    range: () => { const range = current(); return range ? range.cloneRange() : null; },
    hasSelection: () => { const range = current(); return Boolean(range && !range.collapsed); },
    currentLine,
    wordAtCaret,
    rhymeTarget,
    lines: () => [...el.children],
    lineAtCaret,
    selectedLines,
    textAfterCaret,
    setCaret,
    caretToLineEnd,
    splitLine,
    commit,
    destroy() {
      document.removeEventListener('selectionchange', onSelectionChange);
      CSS.highlights?.delete('cw-saved-selection');
    },
  };
}
