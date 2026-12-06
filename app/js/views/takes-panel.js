// The Takes panel: the takes kept behind the line the caret is in, always in view
// (takes.js). A line with no takes shows nothing at all.

import { ctx } from '../context.js';
import { h, mount } from '../dom.js';
import { on } from '../store.js';

export function renderTakesPanel(container) {
  const body = h('div', { class: 'takes-panel' });
  mount(container, body);

  function render() {
    const takes = ctx.takes;
    const stacks = takes?.stacks() || [];
    body.replaceChildren(...stacks.map(({ mark, list, on: shown, suggested }) => h('div', { class: 'takes-stack' },
      takes.takeRows(mark, list, shown, { suggested }))));
  }

  const cleanups = [on('takes', render), on('view', render)];
  render();
  return () => { cleanups.forEach((off) => off()); mount(container); };
}
