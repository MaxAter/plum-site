// Guitar reference tuner: six reference tones for standard tuning, synthesised
// so the pitch is exact.

import { h } from '../dom.js';
import { openModal } from '../ui.js';

const STRINGS = [
  { note: 'E', octave: 2, hz: 82.407, name: 'Low E' },
  { note: 'A', octave: 2, hz: 110.0, name: 'A' },
  { note: 'D', octave: 3, hz: 146.832, name: 'D' },
  { note: 'G', octave: 3, hz: 195.998, name: 'G' },
  { note: 'B', octave: 3, hz: 246.942, name: 'B' },
  { note: 'E', octave: 4, hz: 329.628, name: 'High E' },
];

let audio = null;
let active = null;       // { stop }

/** A plucked-string tone: a harmonic-rich wave that starts bright and mellows as it rings out. */
function pluck(hz) {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  active?.stop();

  const harmonics = 24;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  const position = 0.19;                              // where along the string it is plucked
  for (let k = 1; k <= harmonics; k++) imag[k] = Math.sin(Math.PI * k * position) / (k * k);
  const wave = audio.createPeriodicWave(real, imag);

  const now = audio.currentTime;
  const oscillator = audio.createOscillator();
  oscillator.setPeriodicWave(wave);
  oscillator.frequency.value = hz;

  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(Math.min(9000, hz * 22), now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(500, hz * 3), now + 2.4);

  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.85, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.5);

  oscillator.connect(filter).connect(gain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(now + 5.6);

  const handle = {
    stop() {
      try {
        gain.gain.cancelScheduledValues(audio.currentTime);
        gain.gain.setTargetAtTime(0.0001, audio.currentTime, 0.03);
        oscillator.stop(audio.currentTime + 0.2);
      } catch { /* already finished */ }
      if (active === handle) active = null;
    },
  };
  oscillator.onended = () => { if (active === handle) active = null; };
  active = handle;
  return oscillator;
}

export function openTuner() {
  const buttons = STRINGS.map((string) => {
    const button = h('button', {
      class: 'string-btn', type: 'button', title: `${string.name} — ${string.hz.toFixed(1)} Hz`,
      onclick: () => {
        for (const other of buttons) other.classList.remove('is-ringing');
        button.classList.add('is-ringing');
        const oscillator = pluck(string.hz);
        oscillator.addEventListener('ended', () => button.classList.remove('is-ringing'));
      },
    }, string.note, h('small', null, String(string.octave)));
    return button;
  });

  openModal({
    title: 'Guitar reference tuner',
    body: h('div', null,
      h('p', null, 'Standard tuning. Click a string to hear its pitch, then tune to match.'),
      h('div', { class: 'tuner-strings' }, h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Low'), buttons, h('span', { class: 'muted', style: { fontSize: '12px' } }, 'High'))),
    actions: [{ label: 'Done', primary: true }],
    onClose: () => active?.stop(),
  });
}
