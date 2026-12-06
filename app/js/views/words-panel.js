// The Words panel: every word tool behind one toolbar button, a tab each (word-tool.js).
// The tabs share the word being looked up, so switching tab asks the same word a new
// question. A tab can also be opened as a panel of its own, to see two side by side.

import { h, iconButton, mount } from '../dom.js';
import { on, openPanel, setSetting, state } from '../store.js';
import { renderRhymes } from './rhymes.js';
import { WORD_TOOLS, renderWordTool, toolOffered } from './word-tool.js';

export const renderTool = (body, tool) => (tool.id === 'rhymes' ? renderRhymes(body) : renderWordTool(body, tool));

export function renderWords(container) {
  const tools = WORD_TOOLS.filter(toolOffered);
  const tabs = h('div', { class: 'word-tabs', role: 'tablist' });
  const body = h('div', { class: 'panel-body' });
  mount(container, tabs, body);
  let cleanup = null;
  let showing = null;

  const current = () => tools.find((tool) => tool.id === state.settings.wordsTab) || tools[0];

  function show() {
    const tool = current();
    for (const button of tabs.querySelectorAll('.word-tab')) {
      const active = button.dataset.id === tool.id;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    }
    if (showing === tool.id) return;
    cleanup?.();
    showing = tool.id;
    cleanup = renderTool(body, tool);
  }

  mount(tabs,
    tools.map((tool) => h('button', {
      class: 'word-tab', type: 'button', role: 'tab', dataset: { id: tool.id },
      onclick: () => { if (state.settings.wordsTab !== tool.id) setSetting('wordsTab', tool.id); show(); },
    }, tool.label)),
    h('span', { class: 'grow' }),
    iconButton('split', 'Open this tab as a panel of its own, beside this one', () => openPanel(current().id), 'sm'));

  const off = on('settings', (change) => { if (change?.key === 'wordsTab') show(); });
  show();
  return () => { off(); cleanup?.(); mount(container); };
}
