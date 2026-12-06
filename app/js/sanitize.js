// Rich text is stored as a small HTML dialect: one <div> per line, with
// <b>/<i>/<u>/<s> and <span style> for font, size and colour. In a script a line
// may also name its element (<div data-el="scene">). A stretch of text may keep other
// takes behind it (<mark data-takes data-on data-sug>, see takes.js). Everything that
// enters the editor (saved documents, imports, pastes) is reduced to that dialect
// here, so no markup from outside can carry script or layout into the app.

import { escapeHtml } from './util.js';

const INLINE = new Map([
  ['B', 'b'], ['STRONG', 'b'], ['I', 'i'], ['EM', 'i'], ['U', 'u'],
  ['S', 's'], ['STRIKE', 's'], ['DEL', 's'], ['SPAN', 'span'], ['FONT', 'span'],
]);
const BLOCKS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'TR', 'SECTION', 'ARTICLE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'HEAD', 'TITLE', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT']);
const STYLE_PROPS = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'background-color'];
const FONT_SIZES = [0, 10, 13, 16, 18, 24, 32, 48];
/** A line may carry one attribute, `data-el`: which element of a script it is (see script.js). */
const LINE_ELEMENT = /^[a-z][a-z0-9]{0,15}$/;

/**
 * The takes kept behind a <mark>: { list, on, suggested }, where `list` is every take as
 * plain text, `on` is the one the page shows, and `suggested` holds those the Mac offered. Null when the element doesn't carry a sound list.
 */
export function readTakes(element) {
  let list;
  try { list = JSON.parse(element.getAttribute('data-takes') || ''); } catch { return null; }
  if (!Array.isArray(list) || !list.length || list.length > 40) return null;
  if (!list.every((take) => typeof take === 'string' && take.length <= 4000)) return null;
  const on = Number(element.getAttribute('data-on'));
  if (!Number.isInteger(on) || on < 0 || on >= list.length) return null;
  // `data-sug` names the takes that were suggested rather than written, by their text.
  let suggested = [];
  try { suggested = JSON.parse(element.getAttribute('data-sug') || '[]'); } catch { suggested = []; }
  if (!Array.isArray(suggested)) suggested = [];
  suggested = suggested.filter((take) => typeof take === 'string' && list.includes(take)).slice(0, 40);
  return { list, on, suggested };
}

function copyStyle(from, to) {
  for (const prop of STYLE_PROPS) {
    const value = from.style.getPropertyValue(prop);
    if (value && !/url\(|expression|javascript:/i.test(value)) to.style.setProperty(prop, value);
  }
  // `text-decoration: underline` shorthand shows up from some sources.
  const decoration = from.style.getPropertyValue('text-decoration');
  if (decoration && /underline|line-through/.test(decoration) && !to.style.getPropertyValue('text-decoration-line')) {
    to.style.setProperty('text-decoration-line', decoration.match(/underline|line-through/g).join(' '));
  }
  if (from.tagName === 'FONT') {
    const color = from.getAttribute('color');
    const face = from.getAttribute('face');
    const size = Number(from.getAttribute('size'));
    if (color && /^[#\w(),.\s%]+$/.test(color)) to.style.color = color;
    if (face && !/url\(|expression|javascript:/i.test(face)) to.style.fontFamily = face;
    if (size >= 1 && size <= 7) to.style.fontSize = `${FONT_SIZES[size]}px`;
  }
}

function copyChildren(source, target) {
  for (const node of source.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.append(node.data);
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = node.tagName;
    if (DROP.has(tag)) continue;
    if (tag === 'BR') { target.append(document.createElement('br')); continue; }
    if (BLOCKS.has(tag)) {
      const div = document.createElement('div');
      const element = node.getAttribute('data-el');
      if (element && LINE_ELEMENT.test(element)) div.setAttribute('data-el', element);
      copyChildren(node, div);
      target.append(div);
      continue;
    }
    if (tag === 'MARK') {
      const takes = readTakes(node);
      if (!takes) { copyChildren(node, target); continue; }        // an ordinary highlight: keep its text
      const mark = document.createElement('mark');
      mark.setAttribute('data-takes', JSON.stringify(takes.list));
      mark.setAttribute('data-on', String(takes.on));
      if (takes.suggested.length) mark.setAttribute('data-sug', JSON.stringify(takes.suggested));
      copyChildren(node, mark);
      if (mark.childNodes.length) target.append(mark);
      continue;
    }
    const mapped = INLINE.get(tag);
    if (!mapped) { copyChildren(node, target); continue; }        // unknown inline: keep its text
    const el = document.createElement(mapped);
    if (mapped === 'span') {
      copyStyle(node, el);
      if (!el.getAttribute('style')) { copyChildren(node, target); continue; }   // a span with nothing to say
    }
    copyChildren(node, el);
    if (el.childNodes.length) target.append(el);
  }
}

/** Lines must be top-level <div>s: lift nested blocks, wrap stray inline runs. */
function flattenLines(root) {
  const out = document.createElement('div');
  let run = null;
  const pushRun = () => { if (run) { out.append(run); run = null; } };
  const visit = (parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'DIV') {
        if (node.querySelector('div')) { pushRun(); visit(node); pushRun(); }
        else { pushRun(); out.append(node); }
      } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR' && parent === root) {
        if (run) pushRun(); else out.append(emptyLine());
      } else {
        if (!run) run = document.createElement('div');
        run.append(node);
      }
    }
  };
  visit(root);
  pushRun();
  for (const line of out.children) {
    if (!line.textContent && !line.querySelector('br')) line.append(document.createElement('br'));
  }
  return out;
}

function emptyLine() {
  const div = document.createElement('div');
  div.append(document.createElement('br'));
  return div;
}

export function sanitizeHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = String(html || '');
  const clean = document.createElement('div');
  copyChildren(template.content, clean);
  return flattenLines(clean).innerHTML;
}

export function textToHtml(text) {
  return String(text || '').replace(/\r\n?/g, '\n').split('\n')
    .map((line) => (line ? `<div>${escapeHtml(line)}</div>` : '<div><br></div>'))
    .join('');
}

/** Plain text of a rich-text element or fragment, one line per block. */
export function htmlToText(root) {
  const lines = [];
  let current = '';
  let open = false;
  const flush = () => { lines.push(current); current = ''; open = false; };
  const walk = (parent) => {
    const children = parent.childNodes;
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (node.nodeType === Node.TEXT_NODE) {
        current += node.data;
        open = true;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'BR') {
          // A <br> that only keeps an empty line open is not a line break of its own.
          const isFiller = i === children.length - 1 && BLOCKS.has(parent.tagName);
          if (!isFiller) flush();
          else open = true;
        } else if (BLOCKS.has(node.tagName)) {
          if (open) flush();
          open = true;
          walk(node);
          flush();
        } else {
          walk(node);
        }
      }
    }
  };
  walk(root);
  if (open) flush();
  return lines.join('\n').replace(/ /g, ' ').replace(/​/g, '');
}

/**
 * For prose. A text file marks its paragraphs with a blank line between them; in the
 * editor the space between paragraphs does that job. So one blank line is dropped from
 * each gap between paragraphs (store.js `plainTextOf` puts it back on the way out).
 * Returns { html, text }.
 */
export function tightenParagraphs(html) {
  const template = document.createElement('template');
  template.innerHTML = sanitizeHtml(html);
  const lines = [...template.content.children];
  const blank = (line) => !line.textContent.trim();
  for (let i = 1; i < lines.length; i++) {
    if (!blank(lines[i]) || blank(lines[i - 1])) continue;
    let end = i;                                   // lines[i..end) is a run of blank lines after a paragraph
    while (end < lines.length && blank(lines[end])) end++;
    if (end < lines.length) lines[i].remove();     // …and before another one
    i = end;
  }
  const holder = document.createElement('div');
  holder.append(template.content);
  return { html: holder.innerHTML, text: htmlToText(holder) };
}

export function htmlStringToText(html) {
  const template = document.createElement('template');
  template.innerHTML = sanitizeHtml(html);
  return htmlToText(template.content);
}
