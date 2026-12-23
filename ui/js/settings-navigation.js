import { t } from './i18n.js';
import { h, icon } from './core/util.js';

const WHEEL_GESTURE_PAUSE_MS = 240;
const CATEGORY_SCROLL_DISTANCE = 96;
// Require a fresh, deliberate gesture at either end of the shortcuts list.
const SHORTCUT_PAUSE_MS = 460;
const SHORTCUT_DISTANCE = 240;

const normalizeSearch = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

export function mountSettingsNavigation(dialog, content, initialIndex, onSectionChange) {
  const search = h('input', { class: 'field', type: 'search', placeholder: t('Buscar configuração…'),
    'aria-label': t('Buscar configuração'), spellcheck: 'false' });
  const searchBox = h('div', { class: 'settings-search' },
    h('span', { html: icon('search', 17), 'aria-hidden': 'true' }), search);
  dialog.head.after(searchBox);
  const nav = h('nav', { class: 'settings-nav', 'aria-label': t('Categorias das configurações') });
  const sections = [...content.children];
  const entries = sections.map((section, index) => {
    const [heading, ...items] = section.children;
    heading.id = `settings-heading-${index}`;
    section.id = `settings-section-${index}`;
    section.setAttribute('aria-labelledby', heading.id);
    const button = h('button', { class: 'settings-tab', type: 'button', 'aria-controls': section.id,
      onClick: () => goTo(index) }, heading.textContent);
    nav.append(button);
    return { section, heading, items, button };
  });
  dialog.body.append(nav, content);
  const empty = h('p', { class: 'settings-empty muted', role: 'status', hidden: true }, t('Nenhuma configuração encontrada.'));
  content.append(empty);

  let current = -1;
  let searching = false;
  let previous = initialIndex;
  let lastWheel = -Infinity;
  let wheelDirection = 0;
  let edgeDistance = 0;
  let scrolledInGesture = false;
  let pageTurned = false;

  function goTo(index, byWheel = false) {
    if (!byWheel) lastWheel = -Infinity;
    const active = entries[index];
    const focusWasInside = index !== current && entries[current]?.section.contains(document.activeElement);
    entries[current]?.button.removeAttribute('aria-current');
    current = index;
    for (const entry of entries) entry.section.hidden = entry !== active;
    active?.button.setAttribute('aria-current', 'location');
    content.scrollTop = 0;
    if (focusWasInside) active?.button.focus({ preventScroll: true });
    if (active) onSectionChange(index, searching);
  }

  content.addEventListener('wheel', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || !event.deltaY
        || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const direction = Math.sign(event.deltaY);
    const shortcuts = entries[current]?.section.matches('.shortcut-settings');
    const pause = shortcuts ? SHORTCUT_PAUSE_MS : WHEEL_GESTURE_PAUSE_MS;
    if (event.timeStamp - lastWheel >= pause) {
      scrolledInGesture = false;
      pageTurned = false;
      edgeDistance = 0;
    } else if (direction !== wheelDirection) {
      edgeDistance = 0;
    }
    lastWheel = event.timeStamp;
    wheelDirection = direction;
    if (pageTurned) {
      event.preventDefault();
      return;
    }

    const maxScroll = content.scrollHeight - content.clientHeight;
    const canScroll = direction > 0 ? content.scrollTop < maxScroll - 1 : content.scrollTop > 1;
    if (current < 0) return;
    if (canScroll) {
      scrolledInGesture = true;
      edgeDistance = 0;
      return;
    }
    event.preventDefault();
    // Keep inertia from the scroll that reached the edge on the current category.
    if (scrolledInGesture) return;
    if (shortcuts && entries[current].section.matches('[data-filtered], :has(.shortcut-search [aria-pressed=true])')) {
      edgeDistance = 0;
      return;
    }
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? content.clientHeight : 1;
    const distance = Math.abs(event.deltaY) * unit;
    edgeDistance += shortcuts ? Math.min(distance, 80) : distance;
    if (edgeDistance < (shortcuts ? SHORTCUT_DISTANCE : CATEGORY_SCROLL_DISTANCE)) return;
    for (let i = current + direction; i >= 0 && i < entries.length; i += direction) {
      if (entries[i].button.hidden) continue;
      goTo(i, true);
      pageTurned = true;
      break;
    }
  }, { passive: false });

  function filter() {
    const terms = normalizeSearch(search.value).trim().split(/\s+/).filter(Boolean);
    if (terms.length && !searching) previous = current;
    searching = terms.length > 0;
    search.toggleAttribute('data-escape-local', searching);
    for (const { heading, items, button } of entries) {
      const category = normalizeSearch(heading.textContent);
      const categoryMatch = terms.every((term) => category.includes(term));
      for (const item of items) {
        const text = category + ' ' + normalizeSearch(
          [item.textContent, ...Array.from(item.querySelectorAll('[aria-label]'), (el) => el.getAttribute('aria-label'))].join(' '));
        item.hidden = !categoryMatch && !terms.every((term) => text.includes(term));
      }
      button.hidden = !categoryMatch && items.every((item) => item.hidden);
    }
    const first = entries.findIndex(({ button }) => !button.hidden);
    empty.hidden = first !== -1;
    goTo(searching ? first : previous);
  }
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !searching) return;
    event.preventDefault();
    event.stopPropagation();
    search.value = '';
    filter();
  });
  dialog.el.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'f' || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    search.focus({ preventScroll: true });
    search.select();
  });
  nav.addEventListener('keydown', (event) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const visible = entries.filter(({ button }) => !button.hidden);
    const at = visible.findIndex(({ button }) => button === event.target);
    if (at < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
      : (at + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    const entry = visible[next];
    goTo(entries.indexOf(entry));
    entry.button.focus({ preventScroll: true });
  });
  goTo(initialIndex);
  entries[initialIndex].button.focus({ preventScroll: true });
}
