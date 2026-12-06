// The library and everything else the page can't do alone. In the Mac app that is the
// local API served by the Plum process (see Sources/Plum/Router.swift); on the
// website it is this browser's own storage (see api-browser.js). Views only see `api`.

import { browserApi } from './api-browser.js';
import { HOSTED } from './platform.js';

export class ApiError extends Error {
  constructor(status, message, type) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

async function request(method, path, { json, body, headers = {}, signal } = {}) {
  const init = { method, headers: { 'X-Plum': '1', ...headers }, signal };
  if (json !== undefined) {
    init.body = JSON.stringify(json);
    init.headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    init.body = body;
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, 'The app’s local service isn’t responding.', 'offline');
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!response.ok) {
    throw new ApiError(response.status, data?.error?.message || `Request failed (${response.status})`, data?.error?.type);
  }
  return data;
}

const enc = encodeURIComponent;

const localApi = {
  bootstrap: () => request('GET', '/api/bootstrap'),

  listDocs: async (collection) => (await request('GET', `/api/docs/${collection}`)).docs,
  /** Resolves to null when there is no such document. */
  getDoc: (collection, id) => request('GET', `/api/docs/${collection}/${enc(id)}?missing=null`),
  putDoc: (collection, id, doc) => request('PUT', `/api/docs/${collection}/${enc(id)}`, { json: doc }),
  deleteDoc: (collection, id) => request('DELETE', `/api/docs/${collection}/${enc(id)}`),

  /** Resolves to something an <audio> element can play. */
  audioSrc: async (id) => `/api/audio/${enc(id)}`,
  putAudio: (id, blob, ext) => request('PUT', `/api/audio/${enc(id)}?ext=${enc(ext)}`, { body: blob, headers: { 'Content-Type': 'application/octet-stream' } }),
  deleteAudio: (id) => request('DELETE', `/api/audio/${enc(id)}`),
  revealAudio: (id) => request('POST', `/api/audio/${enc(id)}/reveal`, { json: {} }),

  fonts: async () => (await request('GET', '/api/fonts')).families,
  /** Mac app only, where `boot.features.relatedWords` is true: { word, words }, the words nearest in meaning to one word, nearest first. `near`: its synonyms, to hold it to its meaning. */
  related: (word, near = []) => request('GET', `/api/related?word=${enc(word)}&near=${enc(near.join(','))}`),
  convert: (bytes, ext) => request('POST', `/api/convert?ext=${enc(ext)}`, { body: bytes, headers: { 'Content-Type': 'application/octet-stream' } }),

  exportFolders: (folders) => request('POST', '/api/export', { json: { folders } }),
  /** Mac app only: asks where to save, then writes the print sheet as a PDF. Resolves to { name, path } or { cancelled }. */
  exportPDF: (name) => request('POST', '/api/export/pdf', { json: { name } }),
  /** target: 'dictionary' (with word), 'library', 'song' (with id; shows its file in Finder) or 'export' (the last saved PDF). */
  open: (payload) => request('POST', '/api/open', { json: payload }),
};

export const api = HOSTED ? browserApi : localApi;
