// The welcome video: a short silent film of Plum being used, shown the first time the
// app opens, with a caption under it for each part. Each part plays round and round
// until Next is clicked; Skip tutorial closes it. Help can show it again.
//
// The film, its first frame and the caption timings are made by scripts/record-tutorial.mjs
// (`make tutorial`) and kept in web/tutorial/.
//
// settings.tutorialSeen: true once it has been shown.

import { h, icon } from './dom.js';
import { setSetting, state } from './store.js';
import { anyModalOpen, openModal } from './ui.js';

const FILM = 'tutorial/plum-basics.mp4';
const POSTER = 'tutorial/poster.jpg';
const CHAPTERS = 'tutorial/chapters.json';

let showing = null;

export async function showTutorial({ markSeen = true } = {}) {
  if (showing) return;
  showing = true;
  let plan;
  let filmUrl;
  try {
    // The film is read whole and played from memory, so it plays the same in the Mac app
    // and on the website.
    const [chaptersReply, filmReply] = await Promise.all([fetch(CHAPTERS), fetch(FILM)]);
    if (!chaptersReply.ok || !filmReply.ok) throw new Error('missing');
    plan = await chaptersReply.json();
    filmUrl = URL.createObjectURL(new Blob([await filmReply.arrayBuffer()], { type: 'video/mp4' }));
  } catch {
    showing = null;          // no film in this copy: say nothing and carry on
    return;
  }

  const { chapters } = plan;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const video = h('video', { class: 'welcome-film', poster: POSTER, preload: 'auto', 'aria-label': 'A short film of Plum being used. The captions underneath say what each part shows.' });
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.src = filmUrl;

  const bigPlay = h('button', { class: 'welcome-big', type: 'button', onclick: () => toggle() }, icon('play'), h('span', null, 'Play'));
  const screen = h('div', { class: 'welcome-screen' }, video, bigPlay);

  // One stretch of the bar for each part of the film; clicking one jumps to it.
  const fills = [];
  const bar = h('div', { class: 'welcome-bar' }, chapters.map((chapter, index) => {
    const fill = h('span', { class: 'welcome-fill' });
    fills.push(fill);
    const end = chapters[index + 1]?.at ?? plan.length;
    return h('button', {
      class: 'welcome-part', type: 'button', title: chapter.title, 'aria-label': `Part ${index + 1}: ${chapter.title}`,
      style: { flexGrow: String(Math.max(1, end - chapter.at)) },
      onclick: () => go(index),
    }, fill);
  }));

  const captionTitle = h('h3', { class: 'welcome-caption-title' });
  const captionText = h('p', { class: 'welcome-caption-text' });
  const caption = h('div', { class: 'welcome-caption', 'aria-live': 'polite' }, captionTitle, captionText);

  const playButton = h('button', { class: 'icon-btn', type: 'button', onclick: () => toggle() });
  const count = h('span', { class: 'welcome-time' });
  const skip = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => modal.close() }, 'Skip tutorial');
  const next = h('button', { class: 'btn btn-primary', type: 'button', dataset: { primary: '1' }, onclick: () => go(part + 1) });

  const body = h('div', { class: 'welcome' },
    h('div', { class: 'welcome-head' },
      h('h2', { class: 'modal-title' }, 'Welcome to Plum'),
      h('p', { class: 'welcome-sub' }, `The basics in ${chapters.length} short steps. There is no sound.`)),
    screen, bar, caption,
    h('div', { class: 'welcome-foot' }, playButton, count, h('span', { class: 'grow' }), skip, next));

  // Each part plays round and round until Next is clicked.
  let part = 0;
  let frame = 0;
  let rest = 0;            // the short hold at the end of a part before it starts again
  const lengthOf = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : plan.length);
  const startOf = (index) => (index === 0 ? 0 : chapters[index].at);
  const endOf = (index) => chapters[index + 1]?.at ?? lengthOf();

  function drawPart() {
    captionTitle.textContent = chapters[part].title;
    captionText.textContent = chapters[part].text;
    count.textContent = `${part + 1} of ${chapters.length}`;
    const last = part === chapters.length - 1;
    next.textContent = last ? 'Start writing' : 'Next';
    skip.hidden = last;
  }
  function draw() {
    const at = video.currentTime;
    fills.forEach((fill, index) => {
      const share = index < part ? 1 : index > part ? 0 : Math.min(1, Math.max(0, (at - startOf(index)) / (endOf(index) - startOf(index))));
      fill.style.transform = `scaleX(${share})`;
    });
  }
  function again() {
    clearTimeout(rest);
    rest = 0;
    video.currentTime = startOf(part) + 0.01;
    play();
  }
  function loop() {
    draw();
    // At the end of the part: hold the last picture for a moment, then start the part again.
    if (!rest && (video.ended || video.currentTime >= endOf(part) - 0.06)) {
      video.pause();
      rest = setTimeout(again, 1100);
    }
    frame = requestAnimationFrame(loop);
  }
  function drawControls() {
    const paused = video.paused && !rest && !video.ended;      // at the very end it is about to start again
    playButton.replaceChildren(icon(paused ? 'play' : 'pause'));
    const label = paused ? 'Play' : 'Pause';
    playButton.title = label;
    playButton.setAttribute('aria-label', label);
    bigPlay.hidden = !paused;
    cancelAnimationFrame(frame);
    if (paused) draw(); else loop();
  }
  function play() {
    video.play().catch(() => drawControls());       // not allowed to start by itself: the Play button stays up
  }
  function toggle() {
    if (rest) { clearTimeout(rest); rest = 0; drawControls(); return; }      // paused during the hold
    if (video.paused) {
      if (video.ended || video.currentTime >= endOf(part) - 0.06) again(); else play();
    } else video.pause();
  }
  /** Move to a part of the film; past the last one, the tutorial is over. */
  function go(index) {
    if (index >= chapters.length) { modal.close(); return; }
    part = Math.max(0, index);
    drawPart();
    again();
  }
  for (const name of ['play', 'pause', 'ended', 'loadedmetadata']) video.addEventListener(name, drawControls);
  video.addEventListener('click', toggle);

  function onKey(event) {
    if (event.target?.tagName === 'BUTTON' && (event.key === ' ' || event.key === 'Enter')) return;
    if (event.key === ' ') { event.preventDefault(); toggle(); }
    if (event.key === 'ArrowRight' && part < chapters.length - 1) { event.preventDefault(); go(part + 1); }
    if (event.key === 'ArrowLeft' && part > 0) { event.preventDefault(); go(part - 1); }
  }

  const modal = openModal({
    title: 'Welcome to Plum',
    bare: true,
    body,
    onClose: () => {
      showing = null;
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(filmUrl);
      if (markSeen && !state.settings.tutorialSeen) setSetting('tutorialSeen', true);
    },
  });
  modal.el.classList.add('modal-welcome');
  modal.el.addEventListener('keydown', onKey);
  showing = modal;
  drawPart();
  drawControls();
  if (!calm) play();
}

/** Show the film by itself the first time Plum opens, once the window has settled. */
export function initTutorial() {
  if (state.settings.tutorialSeen) return;
  let tries = 12;
  const offer = () => setTimeout(() => {
    if (state.settings.tutorialSeen || showing) return;
    if (anyModalOpen() || document.querySelector('#overlays .menu')) { tries -= 1; if (tries > 0) offer(); return; }
    showTutorial();
  }, 500);
  offer();
}
