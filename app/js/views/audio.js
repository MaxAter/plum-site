// The Audio tab: record melody and lyric ideas, keep them with the song, and
// read the lyric while you sing.

import { AUDIO_TYPES, pickFiles } from '../actions.js';
import { api } from '../api.js';
import { h, icon, iconButton, mount } from '../dom.js';
import { HOSTED } from '../platform.js';
import { sanitizeHtml } from '../sanitize.js';
import { kindOf } from '../kinds.js';
import { fontFor, saveSong } from '../store.js';
import { confirmDialog, toast } from '../ui.js';
import { fileExtension, fontStack, formatDuration, formatWhen, stripExtension, uid } from '../util.js';

const RECORD_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];

function extensionFor(mime) {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'ogg';
  return 'm4a';
}

/** Length of an audio file in seconds, or null if the browser can't tell. */
function measureDuration(url) {
  return new Promise((resolve) => {
    const probe = new Audio();
    const done = (value) => { probe.removeAttribute('src'); resolve(value); };
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => done(Number.isFinite(probe.duration) ? probe.duration : null);
    probe.onerror = () => done(null);
    setTimeout(() => done(null), 4000);
    probe.src = url;
  });
}

export function renderAudio(container, song) {
  song.recordings ??= [];
  let currentId = null;            // the recording loaded in the player
  let recorder = null;
  let stream = null;
  let audioContext = null;
  let meterFrame = 0;
  let timerId = 0;
  let recordStart = 0;
  let disposed = false;

  const player = new Audio();
  player.preload = 'metadata';

  const recordBtn = h('button', { class: 'rec-btn', type: 'button', onclick: () => (recorder ? stopRecording() : startRecording()) });
  const recordTime = h('span', { class: 'time' });
  const meterFill = h('i');
  const meter = h('div', { class: 'meter', hidden: true, title: 'Input level' }, meterFill);
  const playBtn = h('button', { class: 'play-btn', type: 'button', title: 'Play', onclick: () => togglePlay(currentId || song.recordings[0]?.id) });
  const seek = h('input', {
    class: 'seek', type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position',
    oninput: () => {
      const total = durationOf(currentId);
      if (total) player.currentTime = (seek.value / 1000) * total;
    },
  });
  const playTime = h('span', { class: 'time' }, '0:00 / 0:00');
  const list = h('div', { class: 'rec-list' });
  const lyricPane = h('div', { class: 'audio-lyric' });

  mount(container, h('div', { class: 'audio' },
    h('div', { class: 'transport' },
      recordBtn, recordTime, meter,
      h('span', { class: 'tool-sep' }),
      playBtn, seek, playTime,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => chooseFiles() }, icon('import', 'icon-sm'), 'Add audio…')),
    list,
    lyricPane));

  // ── lyric, to read while recording ───────────────────────────────────────

  const font = fontFor(song);
  const kind = kindOf(song);
  mount(lyricPane, h('div', { class: 'audio-lyric-inner' },
    h('div', { class: 'pane-label' }, kind.tab),
    song.lyricText?.trim()
      ? h('div', { class: `editor selectable${kind.prose ? ' is-prose' : ''}${kind.script ? ' is-script' : ''}`, style: { minHeight: '0', fontFamily: fontStack(font.family), fontSize: `${font.size}px` }, html: sanitizeHtml(song.lyricHtml) })
      : h('div', { class: 'muted' }, `Nothing written yet. What you write in the ${kind.tab} tab will show here while you record.`)));

  // ── list ─────────────────────────────────────────────────────────────────

  const durationOf = (id) => {
    const rec = song.recordings.find((r) => r.id === id);
    if (id === currentId && Number.isFinite(player.duration) && player.duration > 0) return player.duration;
    return rec?.duration || 0;
  };

  function renderList() {
    if (!song.recordings.length) {
      mount(list, h('div', { class: 'empty' },
        icon('mic'),
        h('h3', null, 'No recordings yet'),
        h('p', null, 'Press Record to capture a melody or a line while it’s fresh, or drop .mp3 and .m4a files here — handy for voice memos from your phone.')));
      return;
    }
    const sorted = [...song.recordings].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    mount(list, sorted.map((rec) => {
      const playing = rec.id === currentId && !player.paused;
      const name = h('input', {
        class: 'name', type: 'text', value: rec.title, 'aria-label': 'Recording name', spellcheck: false,
        onchange: () => { rec.title = name.value.trim() || 'Untitled audio'; name.value = rec.title; saveSong(song.id, { touch: false, silent: true }); },
        onkeydown: (event) => { if (event.key === 'Enter') name.blur(); },
      });
      return h('div', { class: `rec-row${rec.id === currentId ? ' is-current' : ''}`, dataset: { id: rec.id } },
        h('button', { class: 'play-btn', type: 'button', title: playing ? 'Pause' : 'Play', 'aria-label': playing ? 'Pause' : 'Play', onclick: () => togglePlay(rec.id) }, icon(playing ? 'pause' : 'play')),
        name,
        h('span', { class: 'dur' }, rec.duration ? formatDuration(rec.duration) : ''),
        h('span', { class: 'when' }, formatWhen(rec.createdAt)),
        h('div', { class: 'actions' },
          HOSTED
            ? iconButton('import', 'Download recording', () => api.revealAudio(rec.id, rec.title).catch((error) => toast(error.message, { error: true })), 'sm')
            : iconButton('folder', 'Show in Finder', () => api.revealAudio(rec.id).catch((error) => toast(error.message, { error: true })), 'sm'),
          iconButton('trash', 'Delete recording', () => removeRecording(rec), 'sm')));
    }));
  }

  async function removeRecording(rec) {
    const ok = await confirmDialog({
      title: `Delete “${rec.title}”?`,
      message: HOSTED ? 'The recording is removed from this browser. This can’t be undone.' : 'The recording is moved to the Trash folder inside your library.',
      confirmLabel: 'Delete', danger: true,
    });
    if (!ok) return;
    if (currentId === rec.id) { player.pause(); currentId = null; player.removeAttribute('src'); }
    song.recordings = song.recordings.filter((r) => r.id !== rec.id);
    saveSong(song.id, { touch: false, silent: true });
    api.deleteAudio(rec.id).catch(() => {});
    renderList();
    renderPlayer();
  }

  // ── playback ─────────────────────────────────────────────────────────────

  async function togglePlay(id) {
    if (!id) return;
    if (currentId !== id) {
      currentId = id;
      try {
        const src = await api.audioSrc(id);
        if (currentId !== id || disposed) return;      // another recording was chosen while this one loaded
        player.src = src;
        await player.play();
      } catch (error) {
        toast(`Couldn’t play that recording (${error.message}).`, { error: true });
      }
    } else if (player.paused) {
      player.play().catch(() => {});
    } else {
      player.pause();
    }
  }

  function renderPlayer() {
    const total = durationOf(currentId);
    const playing = currentId && !player.paused;
    mount(playBtn, icon(playing ? 'pause' : 'play'));
    playBtn.title = playing ? 'Pause' : 'Play';
    playBtn.disabled = !song.recordings.length;
    seek.disabled = !currentId;
    seek.value = total ? Math.round((player.currentTime / total) * 1000) : 0;
    playTime.textContent = `${formatDuration(currentId ? player.currentTime : 0)} / ${formatDuration(total)}`;
  }
  for (const type of ['play', 'pause', 'ended']) player.addEventListener(type, () => { renderList(); renderPlayer(); });
  player.addEventListener('timeupdate', renderPlayer);
  player.addEventListener('loadedmetadata', () => {
    // Fill in a missing length (imported libraries don't carry one).
    const rec = song.recordings.find((r) => r.id === currentId);
    if (rec && !rec.duration && Number.isFinite(player.duration)) {
      rec.duration = player.duration;
      saveSong(song.id, { touch: false, silent: true });
      renderList();
    }
    renderPlayer();
  });

  // ── recording ────────────────────────────────────────────────────────────

  function renderRecordButton() {
    recordBtn.classList.toggle('is-recording', Boolean(recorder));
    mount(recordBtn, h('span', { class: 'dot' }), recorder ? 'Stop' : 'Record');
    meter.hidden = !recorder;
    if (!recorder) recordTime.textContent = '';
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast('Recording isn’t available in this window.', { error: true });
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (error) {
      const denied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
      toast(denied
        ? (HOSTED
          ? 'Plum needs the microphone. Allow it for this site in your browser, then press Record again.'
          : 'Plum needs microphone access. Allow it in System Settings › Privacy & Security › Microphone.')
        : `Couldn’t start recording: ${error.message}`, { error: true, duration: 7000 });
      return;
    }
    if (disposed) { stream.getTracks().forEach((track) => track.stop()); return; }
    player.pause();

    const mime = RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) || '';
    const chunks = [];
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => finishRecording(chunks, recorder.mimeType || mime, (performance.now() - recordStart) / 1000);
    recorder.start(1000);
    recordStart = performance.now();

    // Level meter
    try {
      audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const draw = () => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        meterFill.style.width = `${Math.min(100, Math.round(Math.sqrt(peak) * 100))}%`;
        meterFill.style.background = peak > 0.95 ? 'var(--record)' : 'var(--success)';
        meterFrame = requestAnimationFrame(draw);
      };
      draw();
    } catch { /* the meter is a nicety */ }

    timerId = setInterval(() => { recordTime.textContent = formatDuration((performance.now() - recordStart) / 1000); }, 250);
    recordTime.textContent = '0:00';
    renderRecordButton();
  }

  function stopRecording() {
    if (!recorder) return;
    try { recorder.stop(); } catch { /* already stopped */ }
    stream?.getTracks().forEach((track) => track.stop());
    cancelAnimationFrame(meterFrame);
    clearInterval(timerId);
    audioContext?.close().catch(() => {});
    audioContext = null;
    stream = null;
  }

  async function finishRecording(chunks, mime, seconds) {
    recorder = null;
    if (!disposed) renderRecordButton();
    const blob = new Blob(chunks, { type: mime || 'audio/mp4' });
    if (blob.size < 200) { if (!disposed) toast('Nothing was recorded.'); return; }
    const id = uid('aud');
    const ext = extensionFor(mime || 'audio/mp4');
    try {
      await api.putAudio(id, blob, ext);
    } catch (error) {
      toast(`The recording couldn’t be saved: ${error.message}`, { error: true });
      return;
    }
    song.recordings.push({ id, title: 'Untitled audio', createdAt: new Date().toISOString(), duration: seconds, ext, size: blob.size });
    saveSong(song.id, { silent: disposed });
    if (disposed) return;
    renderList();
    renderPlayer();
    const field = list.querySelector(`[data-id="${id}"] .name`);
    field?.focus();
    field?.select();
  }

  // ── bringing audio files in ──────────────────────────────────────────────

  async function addFiles(files) {
    const usable = files.filter((file) => AUDIO_TYPES.has(fileExtension(file.name)));
    if (!usable.length) { if (files.length) toast('Drop audio files here: .mp3, .m4a, .wav or .aiff.', { error: true }); return; }
    for (const file of usable) {
      const id = uid('aud');
      const ext = fileExtension(file.name);
      try {
        await api.putAudio(id, file, ext);
        const duration = await measureDuration(await api.audioSrc(id));
        song.recordings.push({ id, title: stripExtension(file.name), createdAt: new Date().toISOString(), duration, ext, size: file.size });
      } catch (error) {
        toast(`Couldn’t add ${file.name}: ${error.message}`, { error: true });
      }
    }
    saveSong(song.id, { silent: true });
    renderList();
    renderPlayer();
  }
  async function chooseFiles() {
    addFiles(await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.aif,.aiff,.caf' }));
  }
  const onDrop = (event) => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.stopPropagation();           // audio dropped here is a recording, not a lyric import
    addFiles([...event.dataTransfer.files]);
  };
  list.addEventListener('drop', onDrop);
  list.addEventListener('dragover', (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });

  renderRecordButton();
  renderList();
  renderPlayer();

  return () => {
    disposed = true;
    stopRecording();           // an in-progress take is still saved
    player.pause();
    player.removeAttribute('src');
    mount(container);
  };
}
