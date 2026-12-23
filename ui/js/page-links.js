import { markdownCodeLines } from './core/markdown.js';
import { normalizePageName as normalize } from './core/page-references.js';
import { h } from './core/util.js';
import { t } from './i18n.js';
import * as W from './core/workspace.js';
import { editRange } from './cards/note-editor.js';

let nextId = 0;

function unfinishedLink(input) {
  if (input.selectionStart !== input.selectionEnd) return null;
  const before = input.value.slice(0, input.selectionStart);
  const lines = before.split('\n');
  const match = /\[\[([^\[\]]*)$/.exec(lines.at(-1));
  if (!match || markdownCodeLines(lines).at(-1)) return null;
  if ((lines.at(-1).slice(0, match.index).match(/`/g)?.length || 0) % 2) return null;
  const end = before.length + (input.value.slice(before.length, before.length + 2) === ']]' ? 2 : 0);
  return { start: before.length - match[0].length, end, query: match[1].trim() };
}

export function enhancePageLinks(input) {
  let pages, pending, results = [], selected = 0, token, dismissed;
  const list = h('div', { class: 'page-suggestions', role: 'listbox', id: `page-suggestions-${++nextId}`,
    'aria-label': t('Páginas para vincular'), 'data-no-drag': '' });
  input.setAttribute('aria-autocomplete', 'list');

  function close() {
    list.remove();
    input.removeAttribute('aria-controls');
    input.removeAttribute('aria-activedescendant');
  }

  function place() {
    if (!list.isConnected) return;
    const rect = input.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    list.style.width = `${width}px`;
    list.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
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
    const current = unfinishedLink(input);
    if (!page || !current) return;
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
    token = unfinishedLink(input);
    if (!input.isConnected || document.activeElement !== input || !token || token.start === dismissed) {
      close();
      return;
    }
    if (!list.isConnected) document.body.append(list);
    input.setAttribute('aria-controls', list.id);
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

  input.addEventListener('input', () => {
    if (!unfinishedLink(input)) dismissed = undefined;
    render();
  });
  input.addEventListener('click', render);
  input.addEventListener('keyup', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) render();
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (!list.isConnected || event.isComposing) return;
    const { key } = event;
    if (key !== 'Escape' && (!results.length || !['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(key))) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (key === 'Escape') { dismissed = token?.start; close(); }
    else if (key === 'Enter' || key === 'Tab') choose(results[selected]);
    else {
      selected = (selected + (key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      mark();
    }
  }, true);
}
