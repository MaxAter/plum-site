// Reads Word, OpenDocument and RTF files in the browser, for the website. The Mac app
// leaves this to macOS (Sources/Plum/Convert.swift), which also keeps fonts and
// colours; here the words, line breaks and bold / italic / underline / strike survive.
//
// Every reader resolves to { html, text } in the lyric editor's dialect: one <div> per line.

import { readZipEntry } from './zip.js';
import { escapeHtml } from './util.js';

/** lines: [[{ text, b, i, u, s }]] */
function build(lines) {
  while (lines.length > 1 && !lines[lines.length - 1].some((run) => run.text)) lines.pop();
  const html = lines.map((runs) => {
    const inner = runs.filter((run) => run.text).map((run) => {
      let out = escapeHtml(run.text);
      if (run.s) out = `<s>${out}</s>`;
      if (run.u) out = `<u>${out}</u>`;
      if (run.i) out = `<i>${out}</i>`;
      if (run.b) out = `<b>${out}</b>`;
      return out;
    }).join('');
    return inner ? `<div>${inner}</div>` : '<div><br></div>';
  }).join('');
  const text = lines.map((runs) => runs.map((run) => run.text).join('')).join('\n');
  return { html, text };
}

function parseXml(bytes) {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The document inside that file couldn’t be read.');
  return doc;
}

// ── Word (.docx) ───────────────────────────────────────────────────────────

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function docxFlag(properties, name) {
  const el = properties?.getElementsByTagNameNS(W, name)[0];
  if (!el) return false;
  const value = el.getAttributeNS(W, 'val');
  return !(value === '0' || value === 'false' || value === 'none');
}

async function fromDocx(buffer) {
  const xml = await readZipEntry(buffer, 'word/document.xml');
  if (!xml) throw new Error('That doesn’t look like a Word document.');
  const doc = parseXml(xml);
  const lines = [];
  for (const paragraph of doc.getElementsByTagNameNS(W, 'p')) {
    let line = [];
    for (const run of paragraph.getElementsByTagNameNS(W, 'r')) {
      const properties = [...run.children].find((child) => child.namespaceURI === W && child.localName === 'rPr');
      const style = { b: docxFlag(properties, 'b'), i: docxFlag(properties, 'i'), u: docxFlag(properties, 'u'), s: docxFlag(properties, 'strike') };
      for (const piece of run.children) {
        if (piece.namespaceURI !== W) continue;
        if (piece.localName === 't') line.push({ text: piece.textContent, ...style });
        else if (piece.localName === 'tab') line.push({ text: '\t', ...style });
        else if (piece.localName === 'br' || piece.localName === 'cr') { lines.push(line); line = []; }
      }
    }
    lines.push(line);
  }
  return build(lines);
}

// ── OpenDocument (.odt) ────────────────────────────────────────────────────

const ODF_TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';

async function fromOdt(buffer) {
  const xml = await readZipEntry(buffer, 'content.xml');
  if (!xml) throw new Error('That doesn’t look like an OpenDocument file.');
  const doc = parseXml(xml);
  const lines = [];
  const walk = (node, line) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { line.push({ text: child.nodeValue }); continue; }
      if (child.nodeType !== 1) continue;
      if (child.namespaceURI === ODF_TEXT && child.localName === 'line-break') { lines.push([...line]); line.length = 0; }
      else if (child.namespaceURI === ODF_TEXT && child.localName === 'tab') line.push({ text: '\t' });
      else if (child.namespaceURI === ODF_TEXT && child.localName === 's') line.push({ text: ' '.repeat(Number(child.getAttributeNS(ODF_TEXT, 'c')) || 1) });
      else walk(child, line);
    }
  };
  for (const paragraph of doc.querySelectorAll('*')) {
    if (paragraph.namespaceURI !== ODF_TEXT || (paragraph.localName !== 'p' && paragraph.localName !== 'h')) continue;
    const line = [];
    walk(paragraph, line);
    lines.push(line);
  }
  return build(lines);
}

// ── RTF ────────────────────────────────────────────────────────────────────

/** Groups whose contents are not the document's words. */
const RTF_SKIP = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr',
  'footerl', 'footerr', 'footnote', 'generator', 'listtable', 'listoverridetable', 'expandedcolortbl',
  'themedata', 'datastore', 'latentstyles', 'rsidtbl', 'xmlnstbl', 'mmathPr', 'fldinst',
]);
const RTF_CHARS = {
  tab: '\t', emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•',
  emspace: ' ', enspace: ' ', '~': ' ', _: '-',
};
const cp1252 = new TextDecoder('windows-1252');

function fromRtf(buffer) {
  const src = new TextDecoder('latin1').decode(buffer);
  if (!src.startsWith('{\\rtf')) throw new Error('That doesn’t look like an RTF file.');
  const lines = [];
  let line = [];
  const stack = [];
  let state = { b: false, i: false, u: false, s: false, skip: false, uc: 1 };
  let pendingSkip = 0;           // characters to drop after a \uN (its plain-text fallback)

  const put = (text) => {
    if (state.skip) return;
    const last = line[line.length - 1];
    if (last && last.b === state.b && last.i === state.i && last.u === state.u && last.s === state.s) last.text += text;
    else line.push({ text, b: state.b, i: state.i, u: state.u, s: state.s });
  };
  const newLine = () => { if (!state.skip) { lines.push(line); line = []; } };

  for (let at = 0; at < src.length; at++) {
    const ch = src[at];
    if (ch === '{') { stack.push({ ...state }); continue; }
    if (ch === '}') { state = stack.pop() || state; pendingSkip = 0; continue; }
    if (ch === '\r' || ch === '\n') continue;
    if (ch !== '\\') {
      if (pendingSkip > 0) { pendingSkip--; continue; }
      put(ch);
      continue;
    }

    const next = src[at + 1];
    if (next === '\\' || next === '{' || next === '}') { at++; if (pendingSkip > 0) pendingSkip--; else put(next); continue; }
    if (next === '\n' || next === '\r') { at++; newLine(); continue; }
    if (next === '*') { at++; state.skip = true; continue; }
    if (next === "'") {
      const byte = parseInt(src.substr(at + 2, 2), 16);
      at += 3;
      if (pendingSkip > 0) pendingSkip--;
      else if (!Number.isNaN(byte)) put(cp1252.decode(new Uint8Array([byte])));
      continue;
    }
    const match = /^([a-zA-Z]+)(-?\d+)?[ ]?/.exec(src.slice(at + 1, at + 40));
    if (!match) {                                    // a control symbol such as \~ or \_
      at++;
      if (RTF_CHARS[next]) put(RTF_CHARS[next]);
      continue;
    }
    at += match[0].length;
    const word = match[1];
    const arg = match[2] === undefined ? null : Number(match[2]);
    const on = arg !== 0;

    if (RTF_SKIP.has(word)) state.skip = true;
    else if (word === 'par' || word === 'line' || word === 'sect' || word === 'row') newLine();
    else if (word === 'b') state.b = on;
    else if (word === 'i') state.i = on;
    else if (word === 'ul') state.u = on;
    else if (word === 'ulnone') state.u = false;
    else if (word === 'strike') state.s = on;
    else if (word === 'plain') { state.b = false; state.i = false; state.u = false; state.s = false; }
    else if (word === 'uc') state.uc = arg ?? 1;
    else if (word === 'u' && arg !== null) { put(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); pendingSkip = state.uc; }
    else if (RTF_CHARS[word]) put(RTF_CHARS[word]);
  }
  lines.push(line);
  return build(lines);
}

// ── Entry point ────────────────────────────────────────────────────────────

/** Same contract as the Mac app's /api/convert. */
export async function convertInBrowser(buffer, ext) {
  switch (ext) {
    case 'docx': return fromDocx(buffer);
    case 'odt': return fromOdt(buffer);
    case 'rtf': return fromRtf(buffer);
    default:
      throw new Error(`.${ext} files can only be brought in with the Mac app. Save it as .docx, .rtf or .txt and try again.`);
  }
}
