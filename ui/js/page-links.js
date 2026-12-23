import { markdownCodeLines } from './core/markdown.js';
import { normalizePageName as normalize } from './core/page-references.js';
import { h } from './core/util.js';
import { t } from './i18n.js';
import * as W from './core/workspace.js';
import { editRange } from './cards/note-editor.js';

import { inlineEmojis, rememberEmoji } from './emoji-picker.js';
import { t } from './i18n.js';

let nextId = 0;

function unfinishedToken(input) {
  if (input.selectionStart !== input.selectionEnd) return null;
  const before = input.value.slice(0, input.selectionStart);
  const lines = before.split('\n');
  const link = /\[\[([^\[\]]*)$/.exec(lines.at(-1));
  const match = link || /::([\p{L}\p{M}\d_+-]{0,48})$/u.exec(lines.at(-1));
  if (!match || markdownCodeLines(lines).at(-1)) return null;
  if ((lines.at(-1).slice(0, match.index).match(/`/g)?.length || 0) % 2) return null;
  if (!link) return { emoji: true, start: before.length - match[0].length, end: before.length, query: match[1].replaceAll('_', ' ') };
  const end = before.length + (input.value.slice(before.length, before.length + 2) === ']]' ? 2 : 0);
  return { start: before.length - match[0].length, end, query: match[1].trim() };
}

// Textareas do not expose a DOM range. Measure the insertion point at the
// editor's layout width, then account for canvas zoom and internal scrolling.
function caretBounds(input) {
  const rect = input.getBoundingClientRect();
  if (!input.offsetWidth) return rect;
  const style = getComputedStyle(input);
  const probe = h('div');
  for (const prop of ['font', 'lineHeight', 'letterSpacing', 'textAlign', 'padding', 'whiteSpace',
    'wordBreak', 'overflowWrap', 'tabSize', 'direction']) probe.style[prop] = style[prop];
  Object.assign(probe.style, { position: 'fixed', visibility: 'hidden', pointerEvents: 'none',
    left: '0', top: '0', boxSizing: 'border-box', width: input.clientWidth + 'px' });
  const marker = h('span', {}, '\u200b');
  probe.append(input.value.slice(0, input.selectionStart), marker, input.value.slice(input.selectionStart));
  document.body.append(probe);
  const scale = rect.width / input.offsetWidth;
  const left = rect.left + (input.clientLeft + marker.offsetLeft - input.scrollLeft) * scale;
  const top = rect.top + (input.clientTop + marker.offsetTop - input.scrollTop) * scale;
  const bottom = top + marker.offsetHeight * scale;
  probe.remove();
  return { left, top, bottom };
}

export function enhancePageLinks(input) {
  let pages, pending, results = [], selected = 0, token, dismissed;
  const list = h('div', { class: 'page-suggestions', role: 'listbox', id: `page-suggestions-${++nextId}`,
    'aria-label': t('Páginas para vincular'), 'data-no-drag': '' });
  input.setAttribute('aria-autocomplete', 'list');

  const localEscape = input.hasAttribute('data-escape-local');
  function close() {
    if (!localEscape && list.isConnected) input.removeAttribute('data-escape-local');
    token = null;
    list.remove();
    input.removeAttribute('aria-controls');
    input.removeAttribute('aria-activedescendant');
  }

  function place() {
    if (!list.isConnected) return;
    const rect = token?.emoji ? caretBounds(input) : input.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    list.style.width = `${width}px`;
    list.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
    if (token?.emoji) {
      const height = list.offsetHeight;
      const below = rect.bottom + 6;
      const top = below + height > innerHeight - 8 && rect.top > height + 8 ? rect.top - height - 6 : below;
      list.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + 'px';
      list.style.bottom = 'auto';
      return;
    }
    const below = window.innerHeight - rect.bottom;
    if (below < 220 && rect.top > below) {
      list.style.top = 'auto';
      list.style.bottom = `${window.innerHeight - rect.top + 4}px`;
    } else {
      list.style.bottom = 'auto';
      list.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 170))}px`;
    }
  }

  function choose(page) {
    const current = unfinishedToken(input);
    if (!page || !current || current.start !== token?.start || current.query !== token.query) return;
    if (current.emoji) {
      close();
      rememberEmoji(page.emoji);
      editRange(input, current.start, current.end, page.emoji);
      return;
    }
    const title = normalize(page.title);
    const ambiguous = pages.some((other) => other !== page
      && (normalize(other.title) === title || normalize(other.path.at(-1) || '') === title));
    const safeTitle = page.title.trim() && !/[\[\]/\r\n]/.test(page.title);
    const target = ambiguous || !safeTitle ? `/${W.boardDir(page.path)}` : page.title;
    close();
    editRange(input, current.start, current.end, `[[${target}]]`);
  }

  function mark() {
    for (const [i, option] of [...list.children].entries()) {
      if (option.getAttribute('role') === 'option') option.setAttribute('aria-selected', String(i === selected));
    }
    const current = list.children[selected];
    if (current?.getAttribute('role') === 'option') {
      input.setAttribute('aria-activedescendant', current.id);
      current.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function render() {
    token = unfinishedToken(input);
    if (!input.isConnected || document.activeElement !== input || !token || token.start === dismissed) {
      close();
      return;
    }
    if (!list.isConnected) document.body.append(list);
    input.setAttribute('data-escape-local', '');
    input.setAttribute('aria-controls', list.id);
    list.classList.toggle('inline-emojis', !!token.emoji);
    list.setAttribute('aria-label', token.emoji ? t('Inserir emoji') : 'Páginas para vincular');
    if (token.emoji) {
      renderEmojis(token);
      return;
    }
    const query = normalize(token.query);
    results = (pages || []).filter(({ title, path }) => normalize(`${title} /${W.boardDir(path)}`).includes(query))
      .slice(0, 12);
    selected = 0;
    list.replaceChildren(...results.map((page, i) => h('div', {
      class: 'page-suggestion', role: 'option', id: `${list.id}-${i}`,
      onPointerdown: (event) => event.preventDefault(), onClick: () => choose(page),
    }, h('strong', {}, page.title), h('small', {}, page.path.length ? `/${W.boardDir(page.path)}` : 'Raiz do workspace'))));
    if (!results.length) list.append(h('div', { class: 'page-suggestion-status', role: 'status' },
      pages ? 'Nenhuma página encontrada.' : 'Buscando páginas…'));
    place();
    mark();
    if (!pages && !pending) pending = W.listBoards().then((entries) => {
      pages = entries.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
      render();
    }).catch(() => { pages = []; render(); });
  }

  async function renderEmojis(request) {
    results = [];
    selected = 0;
    if (!list.childElementCount) {
      list.append(h('div', { class: 'page-suggestion-status', role: 'status' }, t('Carregando…')));
      place();
    }
    let entries;
    try { entries = await inlineEmojis(request.query); }
    catch { if (token === request) close(); return; }
    if (token !== request || document.activeElement !== input) return;
    results = entries;
    list.replaceChildren(...entries.map((entry, i) => h('div', {
      class: 'board-emoji-option', role: 'option', id: `${list.id}-${i}`,
      title: entry.name, 'aria-label': entry.name, onPointerdown: event => event.preventDefault(),
      onClick: () => choose(entry),
    }, entry.emoji)));
    if (!entries.length) list.append(h('div', { class: 'page-suggestion-status', role: 'status' }, t('Nenhum emoji encontrado.')));
    place();
    mark();
  }

  input.addEventListener('input', event => {
    if (event.isComposing) return;
    if (!unfinishedToken(input)) dismissed = undefined;
    render();
  });
  input.addEventListener('click', render);
  input.addEventListener('keyup', (event) => {
    if (['Home', 'End'].includes(event.key) || (!token?.emoji && ['ArrowLeft', 'ArrowRight'].includes(event.key))) render();
  });
  input.addEventListener('scroll', place);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (!list.isConnected || event.isComposing) return;
    const { key } = event;
    const horizontal = token?.emoji && (key === 'ArrowLeft' || key === 'ArrowRight');
    if (key !== 'Escape' && (!results.length || (!horizontal && !['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(key)))) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (key === 'Escape') { dismissed = token?.start; close(); }
    else if (key === 'Enter' || key === 'Tab') choose(results[selected]);
    else {
      const step = token.emoji && !horizontal ? 8 : 1;
      const delta = key === 'ArrowDown' || key === 'ArrowRight' ? step : -step;
      selected = (selected + delta % results.length + results.length) % results.length;
      mark();
    }
  }, true);
}
