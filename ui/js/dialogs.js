// dialogs.js — modal, menu popover e prompts simples.
import { t } from './i18n.js';
import { h, $, icon } from './core/util.js';

const root = () => $('#overlay-root');

// Move real focus so Enter, Space, Tab and assistive technology use the same button.
export function navigateResults(input, list, { selector = 'button', grid = false } = {}) {
  function navigate(event) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { key, target } = event;
    const searching = target === input;
    const vertical = key === 'ArrowDown' || key === 'ArrowUp';
    const lateral = grid && !searching && (key === 'ArrowLeft' || key === 'ArrowRight');
    if (!vertical && !lateral && !(searching && key === 'Enter')) return;

    const items = [...list.querySelectorAll(selector)].filter(el => !el.disabled && !el.hidden);
    if (!items.length) return;
    const index = searching ? -1 : items.indexOf(target);
    if (!searching && index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Enter') {
      // Never toggle trash selection from the search field.
      if (!event.repeat && items[0].matches('button')) items[0].click();
      return;
    }
    const forward = key === 'ArrowDown' || key === 'ArrowRight';
    const columns = grid && vertical ? getComputedStyle(list).gridTemplateColumns.split(' ').length : 1;
    const next = searching ? (forward ? 0 : items.length - 1) : index + (forward ? columns : -columns);
    let destination = items[next];
    if (next < 0) destination = input || items.at(-1);
    else if (!destination) destination = grid ? items.at(-1) : items[0];
    destination.focus({ preventScroll: true });
    destination.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  input?.addEventListener('keydown', navigate);
  list.addEventListener('keydown', navigate);
}

/** Abre um modal. Devolve { el, body, close }. `onClose` roda ao fechar. */
export function modal({ title = '', wide = false, full = false, trapFocus = full, className = '', anchor, onClose, canClose = () => true } = {}) {
  const body = h('div', { class: 'modal-body' });
  const closeBtn = h('button', { class: 'icon-btn', title: t('Fechar (Esc)'), 'aria-label': t('Fechar'),
    html: icon('x', full ? 22 : 18), onClick: () => close() });
  const box = h('div', { class: `modal-box ${wide ? 'wide' : ''} ${full ? 'screen' : ''} ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || undefined },
    h('div', { class: 'modal-head' }, h('h2', {}, title), closeBtn), body);
  const back = h('div', { class: full ? 'modal-back screen-back' : anchor ? 'modal-back modal-anchored' : 'modal-back' }, box);
  let closed = false;
  let resize;
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: height } = box;
    const margin = 8;
    const above = r.top - margin * 2, below = innerHeight - r.bottom - margin * 2;
    box.style.left = Math.max(margin, Math.min(r.right - w, innerWidth - w - margin)) + 'px';
    const top = height <= below || below >= above ? r.bottom + margin : r.top - height - margin;
    box.style.top = Math.max(margin, Math.min(top, innerHeight - height - margin)) + 'px';
  };
  const onKey = (e) => {
    if (root().lastElementChild !== back) return;
    if (e.key === 'Escape' && !e.target.closest?.('[data-escape-local]')) {
      e.stopPropagation();
      close();
    }
    if (trapFocus && e.key === 'Tab') {
      const items = [...box.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex]')]
        .filter((item) => item.tabIndex >= 0 && !item.matches(':disabled') && !item.closest('[inert]') && item.getClientRects().length);
      const first = items[0] || closeBtn, last = items.at(-1) || closeBtn;
      if (!box.contains(document.activeElement) || (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
  };
  function close() {
    if (closed || !canClose()) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    if (resize) {
      resize.disconnect();
      window.removeEventListener('resize', place);
    }
    back.remove();
    onClose?.();
  }
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey, true);
  root().append(back);
  if (anchor) {
    resize = new ResizeObserver(place);
    resize.observe(box);
    window.addEventListener('resize', place);
    place();
  }
  return { el: box, body, close, head: box.firstChild.firstChild };
}

export function askText(title, { placeholder = '', initial = '', okLabel = t('OK') } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    const input = h('input', { class: 'field', type: 'text', placeholder, value: initial });
    const m = modal({ title, onClose: () => finish(null) });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(input.value.trim() || null);
    });
    m.body.append(
      input,
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onClick: () => finish(null) }, t('Cancelar')),
        h('button', { class: 'btn primary', onClick: () => finish(input.value.trim() || null) }, okLabel)),
    );
    setTimeout(() => { input.focus(); input.select(); }, 20);
  });
}

let openMenu = null;
let nextMenuPanel = 0;
export function closeMenu() { openMenu?.(); openMenu = null; }

/**
 * Menu popover ancorado em `anchor`.
 * items: { label, icon?, glyph?, hint?, className?, run, disabled?, sep?, header?, swatches?, panel?, context? }
 */
export function menu(anchor, items, { align = 'left', up = false, side, keyboard = !!side, className = '', hoverRegion, point, preserveFocus = false, reorder, contextClassName = '', minTop, parent } = {}) {
  if (!parent) closeMenu();
  const el = h('div', { class: `menu ${className}`, role: 'menu' });
  const group = !parent && items.some((item) => item.context) ? h('div') : null;
  let closeChild;
  const openContext = (anchor, items) => {
    closeChild?.();
    stay();
    closeChild = menu(anchor, items, {
      side: 'right', minTop, className: `menu-context ${contextClassName}`,
      parent: { group, onClose: () => { closeChild = null; } },
    });
  };
  if (preserveFocus) el.addEventListener('mousedown', (event) => event.preventDefault());
  const hoverNodes = hoverRegion ? [hoverRegion, el] : [];
  let leaveTimer, dragged, destination;
  const stay = () => clearTimeout(leaveTimer);
  const leave = () => {
    stay();
    leaveTimer = setTimeout(() => {
      if (!dragged && !closeChild && openMenu === close && !hoverNodes.some((node) => node.matches(':hover'))
          && !el.contains(document.activeElement)) closeMenu();
    }, 160);
  };
  const close = () => {
    stay();
    closeChild?.();
    for (const node of hoverNodes) {
      node.removeEventListener('pointerenter', stay);
      node.removeEventListener('pointerleave', leave);
    }
    (group || el).remove();
    window.removeEventListener('resize', place);
    document.removeEventListener('pointerdown', away, true);
    document.removeEventListener('keydown', esc, true);
    parent?.onClose();
  };
  const away = (e) => {
    if ((group || el).contains(e.target)) return;
    if (parent) close();
    else if (!(hoverRegion || anchor).contains(e.target)) closeMenu();
  };
  const esc = (e) => {
    if (e.key !== 'Escape' || closeChild) return;
    if (parent || (keyboard && el.contains(document.activeElement))) {
      e.stopPropagation();
      anchor.focus({ preventScroll: true });
    }
    if (parent) close();
    else closeMenu();
  };
  const runItem = (item) => { closeMenu(); item.run?.(); };
  for (const it of items) {
    if (it.swatches) {
      el.append(h('div', { class: 'menu-swatches', role: 'group' }, it.swatches.map((swatch) => h('button', {
        type: 'button', class: 'menu-swatch', role: 'menuitemradio',
        'aria-label': swatch.label, 'aria-checked': String(!!swatch.active), title: swatch.label,
        style: swatch.color ? '--swatch:' + swatch.color : undefined,
        onClick: () => {
          if (!swatch.keepMenu) return runItem(swatch);
          if (parent) {
            anchor.focus({ preventScroll: true });
            close();
          }
          swatch.run?.();
        },
      }))));
      continue;
    }
    if (it.sep) { el.append(h('div', { class: 'menu-sep' })); continue; }
    if (it.header) { el.append(h('div', { class: 'menu-head' }, it.header)); continue; }
    if (it.panel) {
      it.panel.id ||= 'menu-panel-' + ++nextMenuPanel;
      it.panel.hidden = true;
    }
    el.append(h('button', {
      class: ['menu-item', it.disabled && 'disabled', it.active && 'active', it.className].filter(Boolean).join(' '), role: 'menuitem', disabled: it.disabled,
      'aria-expanded': it.panel ? 'false' : undefined, 'aria-controls': it.panel?.id,
      onClick: (event) => {
        if (it.context && !it.run && !it.panel) return;
        if (!it.panel) { runItem(it); return; }
        it.panel.hidden = !it.panel.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!it.panel.hidden));
        place();
        if (!it.panel.hidden) event.currentTarget.scrollIntoView({ block: 'nearest' });
      },
      'data-tab-color': it.tabColor, title: it.tooltip,
      draggable: reorder && it.reorderKey !== undefined ? 'true' : undefined,
      'aria-haspopup': it.context ? 'menu' : undefined,
      onContextmenu: it.context && ((event) => {
        event.preventDefault();
        openContext(event.currentTarget, it.context());
      }),
      onKeydown: it.context && ((event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        event.stopPropagation();
        openContext(event.currentTarget, it.context());
      }),
      onDragstart: reorder && it.reorderKey !== undefined && ((event) => {
        dragged = event.currentTarget;
        dragged.dataset.dragging = '';
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-anvil-menu-row', String(it.reorderKey));
        stay();
      }),
      onDragover: reorder && it.reorderKey !== undefined && ((event) => {
        if (!dragged) return;
        const row = event.currentTarget;
        if (row === dragged) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (destination && destination !== row) delete destination.dataset.dropSide;
        destination = row;
        const rect = row.getBoundingClientRect();
        row.dataset.dropSide = event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
      }),
      onDragleave: reorder && it.reorderKey !== undefined && (({ currentTarget, relatedTarget }) => {
        if (currentTarget.contains(relatedTarget)) return;
        delete currentTarget.dataset.dropSide;
        if (destination === currentTarget) destination = null;
      }),
      onDrop: reorder && it.reorderKey !== undefined && ((event) => {
        const row = event.currentTarget;
        if (!dragged || row === dragged) return;
        event.preventDefault();
        const source = event.dataTransfer.getData('application/x-anvil-menu-row');
        const after = event.clientY >= row.getBoundingClientRect().top + row.offsetHeight / 2;
        delete dragged.dataset.dragging;
        if (destination) delete destination.dataset.dropSide;
        dragged = destination = null;
        stay();
        reorder(source, it.reorderKey, after);
      }),
      onDragend: reorder && it.reorderKey !== undefined && (({ currentTarget }) => {
        delete currentTarget.dataset.dragging;
        if (destination) delete destination.dataset.dropSide;
        dragged = destination = null;
        if (hoverRegion) leave();
      }),
    },
    h('span', { class: 'mi', 'aria-hidden': 'true', html: it.icon && !it.glyph ? icon(it.icon, 18) : undefined }, it.glyph),
    h('span', { class: 'ml' }, it.label),
    it.hint ? h('span', { class: 'mh' }, it.hint) : null,
    it.panel ? h('span', { class: 'menu-disclosure-caret', 'aria-hidden': 'true', html: icon('down', 14) }) : null));
    if (it.panel) el.append(it.panel);
  }
  function place() {
    const r = anchor.getBoundingClientRect();
    const floor = minTop?.() ?? 8;
    if (minTop) el.style.maxHeight = Math.max(0, window.innerHeight - floor - 8) + 'px';
    const w = el.offsetWidth, hh = el.offsetHeight;
    const left = point ? point.x : side === 'right' ? (r.right + w + 16 <= window.innerWidth ? r.right + 8 : r.left - w - 8)
      : align === 'right' ? r.right - w : r.left;
    const top = point ? point.y : side ? r.top : up ? r.top - hh - 8 : r.bottom + (hoverRegion ? 3 : 8);
    el.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px';
    el.style.top = Math.max(floor, Math.min(top, window.innerHeight - hh - 8)) + 'px';
  }
  if (group) root().append(group);
  (group || parent?.group || root()).append(el);
  window.addEventListener('resize', place);
  place();
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', esc, true);
  if (!parent) openMenu = close;
  for (const node of hoverNodes) {
    node.addEventListener('pointerenter', stay);
    node.addEventListener('pointerleave', leave);
  }
  if (keyboard) {
    const visibleButtons = () => [...el.querySelectorAll('button:not(:disabled)')].filter((button) => !button.closest('[hidden]'));
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); return; }
      const horizontal = document.activeElement?.matches('.menu-swatch, .menu-inline-option') && ['ArrowLeft', 'ArrowRight'].includes(event.key);
      if (!horizontal && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault(); event.stopPropagation();
      const buttons = horizontal && document.activeElement.matches('.menu-inline-option')
        ? [...document.activeElement.parentElement.querySelectorAll('button:not(:disabled)')]
        : visibleButtons();
      const index = buttons.indexOf(document.activeElement) + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1);
      buttons[(index + buttons.length) % buttons.length]?.focus();
    });
    if (!hoverRegion) (el.querySelector('.menu-item.active') || visibleButtons()[0])?.focus({ preventScroll: true });
  }
  return close;
}
