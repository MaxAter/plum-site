// Menus, dialogs and toasts.

import { h, icon, append } from './dom.js';

const overlays = () => document.getElementById('overlays');

// ── Toasts ─────────────────────────────────────────────────────────────────

let toastStack = null;

export function toast(message, { action, onAction, error = false, duration = 3400 } = {}) {
  if (!toastStack) {
    toastStack = h('div', { class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastStack);
  }
  const el = h('div', { class: `toast${error ? ' is-error' : ''}` }, h('span', null, message));
  let timer = null;
  const dismiss = () => { clearTimeout(timer); el.remove(); };
  if (action) el.append(h('button', { type: 'button', onclick: () => { dismiss(); onAction?.(); } }, action));
  toastStack.append(el);
  timer = setTimeout(dismiss, action ? Math.max(duration, 6000) : duration);
  return dismiss;
}

// ── Menus ──────────────────────────────────────────────────────────────────

let closeCurrentMenu = null;

/**
 * items: { label, sub?, icon?, checked?, danger?, disabled?, meta?, key?, focus?, onSelect } | { separator: true } | { heading: 'text' }
 *   key: one character that picks the item while the menu is open, shown in front of its label.
 *        A menu with keys holds the keyboard until something is picked or it is dismissed.
 *   focus: start with this item highlighted, so Return picks it.
 * anchor: an element (menu opens beneath it) or { x, y }.
 * onClose runs once, however the menu goes away.
 */
export function openMenu(anchor, items, { align = 'start', minWidth, compact = false, onClose } = {}) {
  closeCurrentMenu?.();
  const menu = h('div', { class: `menu${compact ? ' menu-compact' : ''}`, role: 'menu', tabIndex: -1 });
  if (minWidth) menu.style.minWidth = `${minWidth}px`;

  const buttons = [];
  const keyed = new Map();          // key (upper case) → its button
  let startFocused = null;
  for (const item of items) {
    if (!item) continue;
    if (item.separator) { menu.append(h('div', { class: 'menu-sep' })); continue; }
    if (item.heading) { menu.append(h('div', { class: 'menu-label' }, item.heading)); continue; }
    const button = h('button', {
      class: `menu-item${item.danger ? ' is-danger' : ''}`, type: 'button', role: 'menuitem', disabled: Boolean(item.disabled),
      onclick: () => { close(); item.onSelect?.(); },
    },
      item.key ? h('span', { class: 'kbd menu-key', 'aria-hidden': 'true' }, item.key) : null,
      item.icon ? icon(item.icon) : null,
      h('span', { class: 'grow' }, item.label, item.sub ? h('span', { class: 'sub' }, item.sub) : null),
      item.meta ? h('span', { class: 'meta' }, item.meta) : null,
      item.checked ? icon('check', 'check icon-sm') : null);
    if (item.key) { keyed.set(String(item.key).toUpperCase(), button); button.setAttribute('aria-keyshortcuts', item.key); }
    if (item.focus) startFocused = button;
    buttons.push(button);
    menu.append(button);
  }
  overlays().append(menu);

  // Position: under the anchor, kept inside the window.
  const rect = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const { width, height } = menu.getBoundingClientRect();
  let left = align === 'end' ? rect.right - width : rect.left;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  const previousFocus = document.activeElement;
  let focusIndex = -1;
  const focusItem = (index) => {
    const enabled = buttons.filter((b) => !b.disabled);
    if (!enabled.length) return;
    focusIndex = (index + enabled.length) % enabled.length;
    enabled.forEach((b, i) => b.classList.toggle('is-focused', i === focusIndex));
    enabled[focusIndex].focus({ preventScroll: false });
  };

  function onKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); previousFocus?.focus?.(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(focusIndex + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(focusIndex <= 0 ? -1 : focusIndex - 1); }
    else if (keyed.size && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // A key on the list picks its item. Any other character goes nowhere: it must not be typed behind the menu.
      event.preventDefault();
      event.stopPropagation();
      const button = keyed.get(event.key.toUpperCase());
      if (button && !button.disabled) button.click();
    }
  }
  function onPointer(event) {
    if (!menu.contains(event.target)) close();
  }
  function close() {
    if (closeCurrentMenu !== close) return;
    closeCurrentMenu = null;
    menu.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('blur', close);
    window.removeEventListener('resize', close);
    onClose?.();
  }
  closeCurrentMenu = close;
  // Listen from the next tick so the click that opened the menu doesn't close it.
  setTimeout(() => {
    if (closeCurrentMenu !== close) return;
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    const enabled = buttons.filter((b) => !b.disabled);
    if (startFocused && enabled.includes(startFocused)) focusItem(enabled.indexOf(startFocused));
    else if (keyed.size) menu.focus({ preventScroll: true });      // take the keyboard from the page beneath
  }, 0);
  return close;
}

// ── Dialogs ────────────────────────────────────────────────────────────────

const openModals = [];

/**
 * actions: [{ label, primary?, danger?, onClick? }] — onClick may return false (or a promise of it) to keep the dialog open.
 */
export function openModal({ title, body, actions = [], wide = false, bare = false, onClose, dismissable = true } = {}) {
  const previousFocus = document.activeElement;
  const modal = h('div', { class: `modal${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });
  const backdrop = h('div', { class: 'modal-backdrop' }, modal);

  if (bare) {
    append(modal, [body]);
  } else {
    if (title) modal.append(h('div', { class: 'modal-header' }, h('h2', { class: 'modal-title grow' }, title)));
    const bodyEl = h('div', { class: 'modal-body' });
    append(bodyEl, [typeof body === 'string' ? h('p', null, body) : body]);
    modal.append(bodyEl);
    if (actions.length) {
      const footer = h('div', { class: 'modal-footer' });
      for (const action of actions) {
        const button = h('button', {
          class: `btn${action.primary ? ' btn-primary' : ''}${action.danger ? ' btn-danger' : ''}`, type: 'button',
          onclick: async () => {
            button.disabled = true;
            let result;
            try { result = await action.onClick?.(); } finally { button.disabled = false; }
            if (result !== false) close();
          },
        }, action.label);
        if (action.primary) button.dataset.primary = '1';
        footer.append(button);
      }
      modal.append(footer);
    }
  }

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    const index = openModals.indexOf(api);
    if (index >= 0) openModals.splice(index, 1);
    onClose?.();
    previousFocus?.focus?.();
  }
  function onKey(event) {
    if (openModals[openModals.length - 1] !== api) return;      // only the top dialog reacts
    if (event.key === 'Escape' && dismissable) { event.preventDefault(); event.stopPropagation(); close(); }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      const tag = event.target?.tagName;
      if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT' || event.target?.isContentEditable) return;
      const primary = modal.querySelector('[data-primary]');
      if (primary && !primary.disabled) { event.preventDefault(); primary.click(); }
    }
  }
  backdrop.addEventListener('pointerdown', (event) => { if (event.target === backdrop && dismissable) close(); });
  document.addEventListener('keydown', onKey, true);

  const api = { el: modal, close };
  openModals.push(api);
  overlays().append(backdrop);
  const focusTarget = modal.querySelector('[autofocus], input:not([type=hidden]), textarea, select') || modal.querySelector('[data-primary]') || modal;
  if (focusTarget === modal) modal.tabIndex = -1;
  focusTarget.focus();
  if (focusTarget.select && focusTarget.tagName === 'INPUT') focusTarget.select();
  return api;
}

export const anyModalOpen = () => openModals.length > 0;

export function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    openModal({
      title,
      body: message,
      onClose: () => resolve(answer),
      actions: [
        { label: cancelLabel },
        { label: confirmLabel, primary: !danger, danger, onClick: () => { answer = true; } },
      ],
    });
    // A destructive confirm should not be the Enter-key default.
  });
}

export function promptDialog({ title, message, label, value = '', placeholder = '', confirmLabel = 'OK' }) {
  return new Promise((resolve) => {
    let answer = null;
    const input = h('input', { class: 'input', type: 'text', value, placeholder, autofocus: true, style: { width: '100%' } });
    openModal({
      title,
      body: h('div', null,
        message ? h('p', { style: { marginBottom: '10px' } }, message) : null,
        h('div', { class: 'field' }, label ? h('label', null, label) : null, input)),
      onClose: () => resolve(answer),
      actions: [
        { label: 'Cancel' },
        { label: confirmLabel, primary: true, onClick: () => { answer = input.value; } },
      ],
    });
  });
}
