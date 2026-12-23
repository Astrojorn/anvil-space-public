import { t } from './i18n.js';
import { api } from './core/api.js';
import { findBacklinks } from './core/backlinks.js';
import { cardTypes } from './core/registry.js';
import { debounce, h, toast } from './core/util.js';
import * as W from './core/workspace.js';
import { modal } from './dialogs.js';

const showError = (error) => toast(error.message || String(error), 'error');

function markedText(text, query) {
  if (!query) return h('div', { class: 'r-text' }, text);
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const result = h('div', { class: 'r-text' });
  let start = 0;
  for (const match of text.matchAll(new RegExp(literal, 'giu'))) {
    result.append(text.slice(start, match.index), h('mark', {}, match[0]));
    start = match.index + match[0].length;
  }
  result.append(text.slice(start));
  return result;
}

function filter(label, choices) {
  const select = h('select', { class: 'field', 'aria-label': label },
    choices.map(([value, text]) => h('option', { value }, text)));
  return { select, control: h('label', { class: 'search-filter' }, label, select) };
}

function moveInResults(event, list, input) {
  const buttons = [...list.querySelectorAll('button')];
  if (!buttons.length) return;
  const index = buttons.indexOf(document.activeElement);
  if (event.key === 'Enter' && event.target === input) {
    event.preventDefault();
    buttons[0].click();
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const next = index < 0 && event.key === 'ArrowUp' ? buttons.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1);
  (next < 0 && input ? input : buttons[(next + buttons.length) % buttons.length]).focus();
}

export function showSearch(onOpen) {
  const anchor = document.activeElement;
  const dialog = modal({ title: t('Buscar'), wide: true, className: 'search', onClose: () => { delayed.cancel(); anchor?.focus(); } });
  const root = W.ws.root;
  const page = W.boardDir();
  const input = h('input', { class: 'field', type: 'search', placeholder: t('Buscar no workspace…'), 'aria-label': t('Texto da busca'), autocomplete: 'off' });
  const type = filter(t('Tipo'), [['', t('Todos os tipos')], ['page', t('Páginas e cards')], ['document', t('Documentos')], ['log', t('Logs')], ['other', t('Outros arquivos')]]);
  const scope = filter(t('Onde buscar'), [['all', t('Todo o workspace')], ['page', t('Página atual')], ['branch', t('Página e subpáginas')]]);
  const block = filter(t('Marcação'), [['', t('Qualquer bloco')], ['tag', t('# Tags')], ['mention', t('@ Menções')], ['rating', t('★ Estrelas')]]);
  const status = h('div', { class: 'search-status muted small', role: 'status' });
  const list = h('div', { class: 'results', 'aria-label': t('Resultados da busca') });
  dialog.body.append(input, h('div', { class: 'search-filters' }, type.control, scope.control, block.control), status, list);
  let sequence = 0;

  function criteria() {
    const text = input.value.trim();
    if (text.startsWith('#')) return { q: text.slice(1).trim(), mode: 'tag' };
    if (text.startsWith('@')) return { q: text.slice(1).trim(), mode: 'mention' };
    if (/^[★⭐]/u.test(text)) return { q: text.replace(/^[★⭐]+/u, '').trim(), mode: 'rating' };
    return { q: text, mode: block.select.value };
  }

  async function run(turn) {
    const { q, mode } = criteria();
    const options = { kind: mode ? 'page' : type.select.value || undefined, block: mode || undefined, contextual: true, page: scope.select.value === 'all' ? undefined : page,
      descendants: scope.select.value === 'branch' };
    const current = () => turn === sequence && dialog.el.isConnected && root === W.ws.root;
    try {
      await W.flush();
      if (!current()) return;
      const hits = await api.search(q, 81, options);
      if (!current()) return;
      status.textContent = hits.length > 80 ? t('Mostrando 80 resultados. Refine a busca para ver outros.')
        : hits.length === 1 ? t('1 resultado') : hits.length ? t('{count} resultados', { count: hits.length }) : t('Nada encontrado.');
      list.replaceChildren(...hits.slice(0, 80).map((hit) => h('button', { class: 'result', type: 'button', onClick: () => {
        dialog.close();
        if (root === W.ws.root) Promise.resolve(onOpen(hit)).catch(showError);
      } }, h('div', { class: 'r-path' }, t('{path} · linha {line}', { path: hit.path.replace(/\//g, ' › '), line: hit.line })), markedText(hit.text, q),
      hit.context?.length && h('div', { class: 'r-context' },
        h('span', { class: 'r-context-icon', 'aria-hidden': 'true' }, '↳'),
        hit.context.map((label) => h('span', { class: 'r-context-label' }, label))))));
    } catch (error) {
      if (current()) status.textContent = t('Não foi possível buscar. {error}', { error: error.message || error });
    }
  }

  const delayed = debounce(run, 160);
  function refresh(immediate = false) {
    delayed.cancel();
    const turn = ++sequence;
    list.replaceChildren();
    const { q, mode } = criteria();
    const ready = Boolean(mode) || q.length >= 2;
    type.select.disabled = Boolean(mode);
    status.textContent = ready ? t('Buscando…') : t('Digite para buscar ou use #, @ ou ★.');
    if (ready) (immediate ? run : delayed)(turn);
  }

  input.addEventListener('input', () => refresh());
  for (const field of [type.select, scope.select, block.select]) field.addEventListener('change', () => refresh(true));
  input.addEventListener('keydown', (event) => moveInResults(event, list, input));
  list.addEventListener('keydown', (event) => moveInResults(event, list, input));
  input.focus();
  refresh();
}

export function showBacklinks(anchor, onOpen) {
  const root = W.ws.root;
  const path = [...W.ws.path];
  const title = W.ws.board.title;
  const controller = new AbortController();
  const dialog = modal({ title: t('Backlinks'), wide: true, className: 'backlinks', onClose: () => { controller.abort(); anchor.focus(); } });
  const status = h('div', { class: 'search-status muted small', role: 'status' }, t('Buscando menções…'));
  const list = h('div', { class: 'results', 'aria-label': t('Menções à página') });
  dialog.body.append(h('p', { class: 'backlinks-target' }, title), status, list);
  dialog.el.querySelector('.modal-head button').focus();
  list.addEventListener('keydown', (event) => moveInResults(event, list));

  findBacklinks(path, controller.signal).then((hits) => {
    if (!dialog.el.isConnected || root !== W.ws.root) return;
    status.textContent = hits.length === 1 ? t('1 origem') : hits.length ? t('{count} origens', { count: hits.length }) : t('Nenhuma menção a esta página.');
    list.replaceChildren(...hits.map((hit) => {
      const name = hit.title || cardTypes.get(hit.cardType)?.label || t('Card');
      return h('button', { class: 'result', type: 'button', onClick: () => {
        dialog.close();
        if (root === W.ws.root) Promise.resolve(onOpen(hit)).catch(showError);
      } }, h('div', { class: 'r-path' }, `${hit.pageTitle} · ${name}`), markedText(hit.excerpt, hit.name));
    }));
  }).catch((error) => {
    if (dialog.el.isConnected) status.textContent = t('Não foi possível buscar backlinks. {error}', { error: error.message || error });
  });
}
