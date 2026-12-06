// The website's stand-in for the local Plum service: the same calls as api.js,
// answered from this browser's own storage (IndexedDB) instead of files on a Mac.
//
//   songs, meta   one record per document, keyed by id
//   audio         recordings, as { blob, ext }
//   trash         deleted songs, kept for 30 days in case they are wanted back

import { convertInBrowser } from './import-rich.js';
import { VERSION } from './platform.js';
import { makeZip } from './zip.js';

// The database keeps the app's earlier name, so libraries made under it are still found.
const DB_NAME = 'cowriter';
const TRASH_DAYS = 30;

let opening = null;

function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['songs', 'meta', 'audio']) db.createObjectStore(name);
      db.createObjectStore('trash', { autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('This browser wouldn’t open storage for Plum. Private windows often block it.'));
    request.onblocked = () => reject(new Error('Plum is open in another tab that needs closing first.'));
  });
  return opening;
}

/** Runs `work(stores…)` in one transaction and resolves, once it commits, to what `work` returned. */
async function transact(names, mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    const result = work(...[].concat(names).map((name) => tx.objectStore(name)));
    tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    tx.onerror = tx.onabort = () => reject(new Error(tx.error?.name === 'QuotaExceededError'
      ? 'This browser is out of room for Plum. Export your writing, then delete some recordings.'
      : `Browser storage failed (${tx.error?.message || 'unknown error'}).`));
  });
}

const getAll = (store) => transact(store, 'readonly', (s) => s.getAll());
const getOne = (store, id) => transact(store, 'readonly', (s) => s.get(id));

// Recordings are handed to <audio> as object URLs, made on first use and reused after.
const audioUrls = new Map();

function forgetAudioUrl(id) {
  const url = audioUrls.get(id);
  if (url) URL.revokeObjectURL(url);
  audioUrls.delete(id);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function safeName(raw) {
  const name = String(raw || '').replace(/[/\\:\n\r\0]/g, '-').replace(/^\.+/, '').trim().slice(0, 120);
  return name || 'Untitled';
}

/** Adds " 2", " 3"… so two songs with one title don't land on the same name. */
function unique(name, taken) {
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    const dot = name.lastIndexOf('.');
    candidate = dot > 0 ? `${name.slice(0, dot)} ${n}${name.slice(dot)}` : `${name} ${n}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

async function emptyOldTrash() {
  const cutoff = Date.now() - TRASH_DAYS * 86400000;
  await transact('trash', 'readwrite', (trash) => {
    trash.openCursor().onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor) return;
      if (new Date(cursor.value.deletedAt).getTime() < cutoff) cursor.delete();
      cursor.continue();
    };
  });
}

export const browserApi = {
  async bootstrap() {
    await database();
    // Ask the browser not to clear the library when the device runs low on space.
    navigator.storage?.persist?.().catch(() => {});
    emptyOldTrash().catch(() => {});
    return {
      app: { name: 'Plum', version: VERSION || 'dev', mode: 'web' },
      user: { firstName: '' },
      dataDir: 'This browser, on this device',
    };
  },

  listDocs: (collection) => getAll(collection),
  getDoc: async (collection, id) => (await getOne(collection, id)) ?? null,
  putDoc: async (collection, id, doc) => {
    // Stored as plain data, exactly what the Mac app would write to a .json file.
    await transact(collection, 'readwrite', (store) => { store.put(JSON.parse(JSON.stringify(doc)), id); });
    return { ok: true };
  },
  deleteDoc: async (collection, id) => {
    await transact([collection, 'trash'], 'readwrite', (store, trash) => {
      store.get(id).onsuccess = (event) => {
        const doc = event.target.result;
        if (!doc) return;
        trash.add({ collection, id, doc, deletedAt: new Date().toISOString() });
        store.delete(id);
      };
    });
    return { ok: true };
  },

  async audioSrc(id) {
    if (audioUrls.has(id)) return audioUrls.get(id);
    const record = await getOne('audio', id);
    if (!record) throw new Error('That recording isn’t in this browser any more.');
    const url = URL.createObjectURL(record.blob);
    audioUrls.set(id, url);
    return url;
  },
  putAudio: async (id, blob, ext) => {
    if (!blob.size) throw new Error('Empty recording');
    forgetAudioUrl(id);
    await transact('audio', 'readwrite', (store) => { store.put({ blob, ext }, id); });
    return { ok: true, ext, size: blob.size };
  },
  deleteAudio: async (id) => {
    forgetAudioUrl(id);
    await transact('audio', 'readwrite', (store) => { store.delete(id); });
    return { ok: true };
  },
  /** There is no Finder to show it in, so the recording is downloaded instead. */
  revealAudio: async (id, name = 'Recording') => {
    const record = await getOne('audio', id);
    if (!record) throw new Error('That recording isn’t in this browser any more.');
    download(record.blob, `${safeName(name)}.${record.ext || 'm4a'}`);
    return { ok: true };
  },

  /** A page can't list the device's fonts, so offer ones most devices have. */
  fonts: async () => ['Arial', 'Courier New', 'Georgia', 'Helvetica', 'Palatino', 'Times New Roman', 'Trebuchet MS', 'Verdana'],
  convert: (bytes, ext) => convertInBrowser(bytes, ext),

  /** Same folders the Mac app would write, delivered as one .zip download. */
  async exportFolders(folders) {
    const encoder = new TextEncoder();
    const entries = [];
    const takenFolders = new Set();
    for (const folder of folders) {
      const folderName = unique(safeName(folder.name), takenFolders);
      const takenFiles = new Set();
      for (const file of folder.files || []) {
        let name = safeName(file.name);
        let data;
        if (typeof file.text === 'string') {
          data = encoder.encode(file.text);
        } else if (file.audioId) {
          const record = await getOne('audio', file.audioId);
          if (!record) continue;
          data = new Uint8Array(await record.blob.arrayBuffer());
          if (!/\.[A-Za-z0-9]+$/.test(name)) name += `.${record.ext || 'm4a'}`;
        } else {
          continue;
        }
        entries.push({ name: `${folderName}/${unique(name, takenFiles)}`, data });
      }
    }
    if (!entries.length) throw new Error('Nothing to export');
    const name = folders.length === 1 ? `${safeName(folders[0].name)}.zip` : 'Plum writing.zip';
    download(makeZip(entries), name);
    return { ok: true, download: name, files: entries.length, folders: folders.length };
  },

  exportPDF: async () => { throw new Error('Saving a PDF is only available in the Mac app.'); },

  async open(payload) {
    if (payload?.target === 'dictionary') {
      const word = String(payload.word || '').trim();
      if (!word) throw new Error('Nothing to look up');
      window.open(`https://en.wiktionary.org/wiki/${encodeURIComponent(word.toLowerCase())}`, '_blank', 'noopener');
      return { ok: true };
    }
    throw new Error('That’s only available in the Mac app.');
  },
};
