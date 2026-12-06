// Writes the editor's HTML dialect as RTF, so exported writing opens with its
// formatting in TextEdit, Pages and Word.

import { sanitizeHtml } from './sanitize.js';

const SYSTEM_FONTS = {
  'System Serif': 'New York',
  'System Sans': 'Helvetica Neue',
  'System Mono': 'Menlo',
  'ui-serif': 'New York',
  '-apple-system': 'Helvetica Neue',
  'system-ui': 'Helvetica Neue',
  'ui-monospace': 'Menlo',
};

function firstFamily(cssValue) {
  const first = String(cssValue || '').split(',')[0].trim().replace(/^["']|["']$/g, '');
  return SYSTEM_FONTS[first] || first;
}

function parseColor(cssValue) {
  const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(cssValue || '');
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /^#([0-9a-f]{6})$/i.exec((cssValue || '').trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return null;
}

function escapeText(text) {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (code < 128) out += ch;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      // Outside the BMP: RTF wants the UTF-16 surrogate pair.
      const offset = code - 0x10000;
      const high = 0xd800 + (offset >> 10);
      const low = 0xdc00 + (offset & 0x3ff);
      out += `\\u${high - 65536}?\\u${low - 65536}?`;
    }
  }
  return out;
}

/**
 * `spaceAfter` (points) sets air between paragraphs, as the editor does for prose.
 * `lineStyle(line, index)` may return { para, chars }: RTF controls for that line's
 * paragraph (indents, alignment) and for its characters (capitals); scripts use it.
 */
export function htmlToRtf(html, baseFont = { family: 'System Serif', size: 17 }, { spaceAfter = 0, lineStyle = null } = {}) {
  const template = document.createElement('template');
  template.innerHTML = sanitizeHtml(html);

  const fonts = [SYSTEM_FONTS[baseFont.family] || baseFont.family || 'Helvetica Neue'];
  const colors = [];
  const fontIndex = (name) => {
    let i = fonts.indexOf(name);
    if (i < 0) { fonts.push(name); i = fonts.length - 1; }
    return i;
  };
  const colorIndex = (rgb) => {
    const key = rgb.join(',');
    let i = colors.indexOf(key);
    if (i < 0) { colors.push(key); i = colors.length - 1; }
    return i + 1;                        // colour 0 is "automatic"
  };

  const baseSize = Math.round((baseFont.size || 17) * 2);

  function inline(node, style) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.data) return '';
      let controls = `\\f${style.font}\\fs${style.size}`;
      if (style.bold) controls += '\\b';
      if (style.italic) controls += '\\i';
      if (style.underline) controls += '\\ul';
      if (style.strike) controls += '\\strike';
      if (style.color) controls += `\\cf${style.color}`;
      return `{${controls} ${escapeText(node.data)}}`;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.tagName === 'BR') return '';
    const next = { ...style };
    switch (node.tagName) {
      case 'B': next.bold = true; break;
      case 'I': next.italic = true; break;
      case 'U': next.underline = true; break;
      case 'S': next.strike = true; break;
      default: break;
    }
    if (node.style) {
      if (node.style.fontFamily) next.font = fontIndex(firstFamily(node.style.fontFamily));
      if (node.style.fontSize) next.size = Math.round(parseFloat(node.style.fontSize) * 2) || style.size;
      const rgb = parseColor(node.style.color);
      if (rgb) next.color = colorIndex(rgb);
      if (/bold|[6-9]00/.test(node.style.fontWeight)) next.bold = true;
      if (node.style.fontStyle === 'italic') next.italic = true;
      if (/underline/.test(node.style.textDecorationLine)) next.underline = true;
      if (/line-through/.test(node.style.textDecorationLine)) next.strike = true;
    }
    let out = '';
    for (const child of node.childNodes) out += inline(child, next);
    return out;
  }

  const base = { font: 0, size: baseSize, bold: false, italic: false, underline: false, strike: false, color: 0 };
  const spacing = spaceAfter > 0 ? `\\sa${Math.round(spaceAfter * 20)}` : '';     // twentieths of a point
  const body = [...template.content.children].map((line, index) => {
    let out = '';
    for (const child of line.childNodes) out += inline(child, base);
    if (!lineStyle) return out;
    // Each line resets the paragraph, then sets its own.
    const style = lineStyle(line, index) || { para: '', chars: '' };
    return `\\pard${spacing}${style.para} ${style.chars ? `{${style.chars} ${out}}` : out}`;
  }).join('\\par\n');

  const fontTable = fonts.map((name, i) => `{\\f${i}\\fnil ${escapeText(name)};}`).join('');
  const colorTable = `;${colors.map((c) => { const [r, g, b] = c.split(','); return `\\red${r}\\green${g}\\blue${b};`; }).join('')}`;
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl${fontTable}}{\\colortbl${colorTable}}\\pard${spacing}\\f0\\fs${baseSize} ${body}}`;
}
