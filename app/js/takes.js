// Takes: other ways of saying a stretch of text, kept out of sight behind it.
//
// A stretch with takes is a <mark data-takes='["…","…"]' data-on="1"> around the words
// that are on the page; `data-takes` lists every take as plain text and `data-on` says
// which one the page shows. `data-sug` lists the takes the Mac suggested, by their text,
// so they can be told from the writer's own (sanitize.js keeps exactly these on a mark).
// The words inside the mark are the truth for the take that is on the page: typing over
// them edits that take, and the list catches up the next time it is read.
//
// Three ways in, all to the same list:
//   • the handle: a small stack icon in the margin beside the line the caret is in
//     (the topmost line of a selection). It opens that line's takes, or starts some.
//   • the Takes command (toolbar, ⌘J): the same, but for the selected words when
//     there is a selection inside one line.
//   • the solid mark in the margin beside any line that already has takes.
// The Takes panel (views/takes-panel.js) shows the same takes for the current line
// all the time, for writers who would rather see them than open them.
//
// The words themselves never look different: on the page, in print, PDF, export and
// counts they are ordinary text. The only sign that a line has takes is the solid stack
// mark in its margin, which is there for every such line and for no other.

import { h, icon } from './dom.js';
import { readTakes } from './sanitize.js';
import { emit } from './store.js';
import { toast } from './ui.js';
import { wayInPicker } from './ways-in.js';

const MAX_TAKES = 12;

export function attachTakes(editor, { kind } = {}) {
  let open = null;            // { mark, close, focusInput } while a list is showing
  let line = null;            // the line the handle sits beside

  const markAt = (node) => {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const mark = element?.closest?.('mark[data-takes]');
    return mark && editor.el.contains(mark) ? mark : null;
  };
  const marksIn = (element) => (element ? [...element.querySelectorAll('mark[data-takes]')] : []);

  /** A mark's takes, with the one on the page brought up to date with what is typed there. */
  function read(mark) {
    const takes = readTakes(mark) || { list: [''], on: 0, suggested: [] };
    takes.list[takes.on] = mark.textContent;
    return takes;
  }

  function write(mark, list, on, suggested = []) {
    mark.setAttribute('data-takes', JSON.stringify(list));
    mark.setAttribute('data-on', String(on));
    // A suggestion that has since been typed over, or discarded, is no longer one.
    const still = suggested.filter((take) => list.includes(take));
    if (still.length) mark.setAttribute('data-sug', JSON.stringify(still));
    else mark.removeAttribute('data-sug');
  }

  /** After any change to a stack: save it, and let the handle, the open list and the panel catch up. */
  function changed() {
    editor.commit();
    open?.render();
    sync();
  }

  // ── what can be done to a stack ──────────────────────────────────────────

  function swap(mark, index) {
    const { list, on, suggested } = read(mark);
    if (index === on || index < 0 || index >= list.length) return;
    mark.textContent = list[index];
    write(mark, list, index, suggested);
    changed();
  }

  /** Adds a take to the stack; `use` also puts it on the page, `suggestion` marks it as the Mac's. */
  function add(mark, text, { use = false, suggestion = false } = {}) {
    const clean = String(text).trim();
    const { list, on, suggested } = read(mark);
    if (!clean || list.length >= MAX_TAKES || list.includes(clean)) return false;
    list.push(clean);
    if (use) mark.textContent = clean;
    write(mark, list, use ? list.length - 1 : on, suggestion ? [...suggested, clean] : suggested);
    changed();
    return true;
  }

  function drop(mark, index) {
    const { list, on, suggested } = read(mark);
    if (index === on) return;
    list.splice(index, 1);
    write(mark, list, index < on ? on - 1 : on, suggested);
    changed();
  }

  /** Back to ordinary words: the take on the page stays, the others go. */
  function unwrap(mark) {
    if (open?.mark === mark) open.close({ tidy: false });
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent?.normalize();
    changed();
  }

  // ── starting a stack ─────────────────────────────────────────────────────

  function wrap(range) {
    if (range.cloneContents().querySelector('mark')) {
      toast('Part of that already has takes. Open them from the mark beside the line.');
      return null;
    }
    const mark = document.createElement('mark');
    mark.append(range.extractContents());
    range.insertNode(mark);
    // Pulling the words out can leave empty formatting shells on either side.
    for (const side of [mark.previousSibling, mark.nextSibling]) {
      if (side?.nodeType === Node.ELEMENT_NODE && side.tagName !== 'BR' && !side.textContent) side.remove();
    }
    write(mark, [mark.textContent], 0);
    editor.commit();
    return mark;
  }

  /** Open the takes of a whole line, starting a stack on it when it has none. */
  function openLine(target) {
    if (!target?.isConnected) return;
    const existing = marksIn(target)[0];
    if (existing) { show(existing, { focusInput: true }); return; }
    if (!target.textContent.trim()) { toast('Write a line first, then try other takes of it.'); return; }
    const range = document.createRange();
    range.selectNodeContents(target);
    const last = target.lastChild;
    if (last?.nodeType === Node.ELEMENT_NODE && last.tagName === 'BR') range.setEndBefore(last);
    const mark = wrap(range);
    if (mark) show(mark, { focusInput: true });
  }

  /** The Takes command: the stack the caret is in, or a new one on the selection (or the line). */
  function start() {
    const range = editor.range();
    if (!range) { toast('Click in the text first.'); return; }
    const existing = markAt(range.startContainer) || markAt(range.endContainer);
    if (existing) { show(existing, { focusInput: true }); return; }
    const lines = editor.selectedLines();
    if (range.collapsed || lines.length > 1) { openLine(lines[0]); return; }      // several lines: the topmost
    if (!range.toString().trim()) { toast('Select some words first.'); return; }
    const mark = wrap(range);
    if (mark) show(mark, { focusInput: true });
  }

  // ── the marks in the margin ──────────────────────────────────────────────

  const marginButton = (target, has) => h('button', {
    class: `takes-handle${has ? ' has-takes' : ''}`, type: 'button',
    title: has ? 'Show the takes of this line' : 'Try other takes of this line (⌘J)',
    'aria-label': has ? 'Show the takes of this line' : 'Try other takes of this line',
    style: { top: `${topOf(target)}px` },
    onmousedown: (event) => event.preventDefault(),            // keep the caret where it is
    onclick: () => openLine(target),
  }, icon(has ? 'layers-on' : 'layers'));
  const margin = h('div', { class: 'takes-margin' });

  function topOf(target) {
    const rowHeight = Math.min(target.offsetHeight, parseFloat(getComputedStyle(target).lineHeight) || target.offsetHeight);
    return editor.el.offsetTop + target.offsetTop + Math.max(0, (rowHeight - 22) / 2);
  }

  /**
   * Redraw the margin: a solid mark beside every line with takes, and a faint outline
   * beside the caret's line when it has none yet. Also tells the panel which line is current.
   */
  function sync() {
    const current = editor.selectedLines()[0] || null;
    line = current?.isConnected ? current : null;
    const buttons = [];
    for (const each of editor.lines()) {
      const has = marksIn(each).length > 0;
      if (has) buttons.push(marginButton(each, true));
      else if (each === line && each.textContent.trim()) buttons.push(marginButton(each, false));
    }
    margin.replaceChildren(...buttons);
    emit('takes');
  }

  /** The stacks on the current line, for the panel: [{ mark, list, on, suggested }]. */
  function stacks() {
    return line?.isConnected ? marksIn(line).map((mark) => ({ mark, ...read(mark) })) : [];
  }

  // ── the list ─────────────────────────────────────────────────────────────

  function show(mark, { focusInput = false } = {}) {
    if (open?.mark === mark) { if (focusInput) open.focusInput(); return; }
    open?.close();

    const nextWayIn = wayInPicker(kind);
    const wayIn = h('span', { class: 'takes-way' }, nextWayIn());
    const rows = h('div', { class: 'takes-rows', role: 'listbox', 'aria-label': 'Takes' });
    const input = h('input', {
      class: 'takes-input', type: 'text', placeholder: 'Another take', 'aria-label': 'Another take', spellcheck: true,
      onkeydown: (event) => {
        if (event.key === 'Tab' && !event.shiftKey) {
          // Tab keeps what was typed and moves to the next free row.
          event.preventDefault();
          if (add(mark, input.value)) input.value = '';
          input.focus();
        } else if (event.key === 'Enter') {
          // Return puts what was typed on the page and closes; on an empty row it just closes.
          event.preventDefault();
          if (input.value.trim()) add(mark, input.value, { use: true });
          close();
          editor.focus();
        }
      },
    });
    const number = h('span', { class: 'takes-n' });
    const keep = h('button', {
      class: 'btn btn-sm', type: 'button', title: 'Keep the take that is on the page and discard the others',
      onclick: () => { unwrap(mark); editor.focus(); },
    }, icon('check', 'icon-sm'), 'Keep this one');

    const panel = h('div', { class: 'takes', role: 'dialog', 'aria-label': 'Takes' },
      h('div', { class: 'takes-nudge' },
        h('span', { class: 'takes-label' }, 'A way in'),
        wayIn,
        h('button', {
          class: 'takes-another', type: 'button', title: 'Show another way in',
          onmousedown: (event) => event.preventDefault(),
          onclick: () => { wayIn.textContent = nextWayIn(); },
        }, 'Another')),
      rows,
      h('div', { class: 'takes-row takes-new' }, number, input),
      h('div', { class: 'takes-foot' }, h('span', { class: 'takes-hint' }, 'Tab for another · Return to use it'), keep));

    function render() {
      if (!mark.isConnected) return;
      const { list, on, suggested } = read(mark);
      rows.replaceChildren(...takeRows(mark, list, on, { removable: true, suggested }));
      number.textContent = String(list.length + 1);
      const full = list.length >= MAX_TAKES;
      input.disabled = full;
      input.placeholder = full ? `${MAX_TAKES} takes is the most a stack holds` : 'Another take';
      keep.hidden = list.length < 2;
      place();
    }

    /** Beneath the words, kept inside the window. */
    function place() {
      const rect = mark.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    }

    function onPointer(event) {
      if (panel.contains(event.target) || mark.contains(event.target)) return;
      if (event.target.closest?.('.takes-panel')) return;        // swapping from the side panel keeps the list open
      close();
    }
    function onKey(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
      editor.focus();
    }
    /** The words on the page changed under the open list. */
    function onInput() {
      if (!mark.isConnected || !mark.textContent) { close(); return; }
      render();
    }
    function close({ tidy = true } = {}) {
      if (open?.mark !== mark) return;
      open = null;
      panel.remove();
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      editor.el.removeEventListener('input', onInput);
      // A stack that never got a second take is just the words: leave no trace of it.
      if (tidy && mark.isConnected && read(mark).list.length < 2) unwrap(mark);
    }

    document.getElementById('overlays').append(panel);
    open = { mark, close, render, focusInput: () => input.focus() };
    render();
    // Listen from the next tick so the click that opened the list doesn't close it.
    setTimeout(() => {
      if (open?.mark !== mark) return;
      document.addEventListener('pointerdown', onPointer, true);
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
      editor.el.addEventListener('input', onInput);
    });
    if (focusInput) input.focus();
  }

  /** The rows of one stack, shared by the list under the words and the side panel. */
  function takeRows(mark, list, on, { removable = false, suggested = [] } = {}) {
    return list.map((text, index) => h('div', {
      class: `takes-row${index === on ? ' is-on' : ''}`, role: 'option', 'aria-selected': String(index === on), tabIndex: 0,
      onmousedown: (event) => event.preventDefault(),
      onclick: () => swap(mark, index),
      onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); swap(mark, index); } },
    },
      h('span', { class: 'takes-n' }, String(index + 1)),
      h('span', { class: 'takes-text' }, text),
      index === on ? h('span', { class: 'takes-on' }, 'On the page') : null,
      index !== on && removable
        ? h('button', {
          class: 'takes-drop', type: 'button', title: 'Discard this take', 'aria-label': `Discard take ${index + 1}`,
          onclick: (event) => { event.stopPropagation(); drop(mark, index); },
        }, icon('x', 'icon-sm'))
        : null));
  }

  return {
    handle: margin,
    start,
    sync,
    stacks,
    takeRows,
    destroy() {
      open?.close();
      margin.remove();
      line = null;
      emit('takes');
    },
  };
}
