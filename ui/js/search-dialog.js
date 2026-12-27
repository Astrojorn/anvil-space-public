import { t } from './i18n.js';
import { api } from './core/api.js';
import { findBacklinks } from './core/backlinks.js';
import { cardTypes } from './core/registry.js';
import { debounce, h, toast } from './core/util.js';
import * as W from './core/workspace.js';
import { navigateResults, modal } from './dialogs.js';

const showError = (error) => toast(error.message || String(error), 'error');

const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function excerpt(raw) {
  return raw.replace(/^title:\s*["']?(.*?)["']?$/, '$1')
    .replace(/<\/?(?:span|strong|em|b|i|u|s|mark|br|font|sub|sup|div|p)\b[^>]*(?:>|$)/gi, '')
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s*)/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/(\*\*|__|~~|\x60)(.+?)\1/g, '$2')
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, k) => ({amp:'&', lt:'<', gt:'>', quot:'"', nbsp:' ', '#39':"'"})[k])
    .trim();
}

function markedText(text, query) {
  const result = h('div', { class: 'r-text' });
  const term = fold(query);
  if (!term) { result.textContent = text; return result; }
  const offsets = [];
  let normalized = '';
  for (const { 0: part, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const piece = fold(part);
    normalized += piece;
    for (let i = 0; i < piece.length; i++) offsets.push(index);
  }
  offsets.push(text.length);
  let start = 0;
  for (let at = normalized.indexOf(term); at >= 0; at = normalized.indexOf(term, at + term.length)) {
    const end = offsets[at + term.length];
    result.append(text.slice(start, offsets[at]), h('mark', {}, text.slice(offsets[at], end)));
    start = end;
  }
  result.append(text.slice(start));
  return result;
}

function searchScope(change) {
  const control = h('div', { class: 'search-scope', role: 'radiogroup', 'aria-label': t('Onde buscar') });
  const keys = ['all', 'page', 'branch'];
  const buttons = ['Todo o workspace', 'Página atual', 'Página e subpáginas'].map((label, i) =>
    h('button', { type: 'button', role: 'radio', tabindex: i ? -1 : 0, 'aria-checked': String(!i),
      onClick: () => choose(i) }, t(label)));
  let selected = 0;
  function choose(next) {
    buttons[selected].tabIndex = -1;
    buttons[selected].setAttribute('aria-checked', 'false');
    buttons[next].tabIndex = 0;
    buttons[next].setAttribute('aria-checked', 'true');
    buttons[next].focus();
    if (selected !== next) { selected = next; change(); }
  }
  control.append(...buttons);
  control.addEventListener('keydown', event => {
    const last = buttons.length - 1;
    const next = { ArrowRight: selected + 1, ArrowDown: selected + 1, ArrowLeft: selected - 1,
      ArrowUp: selected - 1, Home: 0, End: last }[event.key];
    if (!Number.isInteger(next) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    choose((next + buttons.length) % buttons.length);
  });
  return { control, get value() { return keys[selected]; } };
}

function locationLabel(hit) {
  if (hit.label) return hit.label;
  if (/^topics\//.test(hit.path)) return t('Tópicos');
  const path = hit.path.replace(/(^|\/)board\.md$/, '').replace(/\.md$/, '').replaceAll('/', ' › ');
  return path || W.ws.titles?.[0] || t('Space');
}

function filter(label, choices) {
  const select = h('select', { class: 'field', 'aria-label': label },
    choices.map(([value, text]) => h('option', { value }, text)));
  return { select, control: h('label', { class: 'search-filter' }, label, select) };
}

export function showSearch(onOpen) {
  const anchor = document.activeElement;
  const dialog = modal({ title: t('Buscar'), wide: true, trapFocus: true, className: 'search', onClose: () => { delayed.cancel(); anchor?.focus(); } });
  const root = W.ws.root;
  const page = W.boardDir();
  const input = h('input', { class: 'field', type: 'search', placeholder: t('Buscar no workspace…'), 'aria-label': t('Texto da busca'), autocomplete: 'off' });
  const type = filter('Tipo', [['', 'Todos os tipos'], ['page', 'Páginas e cards'], ['document', 'Documentos'], ['log', 'Logs'], ['other', 'Outros arquivos']]);
  const scope = searchScope(() => refresh(true));
  const block = filter('Marcação', [['', 'Qualquer bloco'], ['tag', '# Tags'], ['mention', '@ Menções'], ['rating', '★ Estrelas']]);
  const status = h('div', { class: 'search-status muted small', role: 'status' });
  const list = h('div', { class: 'results', 'aria-label': 'Resultados da busca' });
  dialog.body.append(input, h('div', { class: 'search-filters' }, scope.control, type.control, block.control), status, list);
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
    const options = { kind: mode ? 'page' : type.select.value || undefined, block: mode || undefined, contextual: true, page: scope.value === 'all' ? undefined : page,
      descendants: scope.value === 'branch' };
    const current = () => turn === sequence && dialog.el.isConnected && root === W.ws.root;
    try {
      await W.flush();
      if (!current()) return;
      const hits = await api.search(q, 81, options);
      if (!current()) return;
      status.textContent = hits.length > 80 ? 'Mostrando 80 resultados. Refine a busca para ver outros.'
        : hits.length === 1 ? '1 resultado' : hits.length ? `${hits.length} resultados` : 'Nada encontrado.';
      list.replaceChildren(...hits.slice(0, 80).map((hit) => h('button', { class: 'result', type: 'button', onClick: () => {
        dialog.close();
        if (root === W.ws.root) Promise.resolve(onOpen(hit)).catch(showError);
      } }, h('div', { class: 'r-path' }, locationLabel(hit)), markedText(excerpt(hit.text), q),
      hit.context?.length && h('div', { class: 'r-context' },
        h('span', { class: 'r-context-icon', 'aria-hidden': 'true' }, '↳'),
        hit.context.map((label) => h('span', { class: 'r-context-label' }, excerpt(label)))))));
    } catch (error) {
      if (current()) status.textContent = `Não foi possível buscar. ${error.message || error}`;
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
    status.textContent = ready ? 'Buscando…' : 'Digite para buscar ou use #, @ ou ★.';
    if (ready) (immediate ? run : delayed)(turn);
  }

  input.addEventListener('input', () => refresh());
  for (const field of [type.select, block.select]) field.addEventListener('change', () => refresh(true));
  navigateResults(input, list);
  list.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      const step = Math.max(1, Math.floor(list.clientHeight / Math.max(event.target.offsetHeight, 1)));
      const current = [...list.children].indexOf(event.target);
      const next = current + (event.key === 'PageDown' ? step : -step);
      list.children[Math.max(0, Math.min(next, list.children.length - 1))]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      (event.key === 'Home' ? list.firstElementChild : list.lastElementChild)?.focus();
    } else if (event.key === 'Backspace' || (event.key.length === 1 && event.key !== ' ')) {
      input.focus();
    }
  });
  input.focus();
  refresh();
}

export function showBacklinks(anchor, onOpen) {
  const root = W.ws.root;
  const path = [...W.ws.path];
  const title = W.ws.board.title;
  const controller = new AbortController();
  const dialog = modal({ title: 'Backlinks', wide: true, className: 'backlinks', onClose: () => { controller.abort(); anchor.focus(); } });
  const status = h('div', { class: 'search-status muted small', role: 'status' }, 'Buscando menções…');
  const list = h('div', { class: 'results', 'aria-label': 'Menções à página' });
  dialog.body.append(h('p', { class: 'backlinks-target' }, title), status, list);
  dialog.el.querySelector('.modal-head button').focus();
  navigateResults(null, list);

  findBacklinks(path, controller.signal).then((hits) => {
    if (!dialog.el.isConnected || root !== W.ws.root) return;
    status.textContent = hits.length === 1 ? '1 origem' : hits.length ? `${hits.length} origens` : 'Nenhuma menção a esta página.';
    list.replaceChildren(...hits.map((hit) => {
      const name = hit.title || cardTypes.get(hit.cardType)?.label || 'Card';
      return h('button', { class: 'result', type: 'button', onClick: () => {
        dialog.close();
        if (root === W.ws.root) Promise.resolve(onOpen(hit)).catch(showError);
      } }, h('div', { class: 'r-path' }, `${hit.pageTitle} · ${name}`), markedText(hit.excerpt, hit.name));
    }));
  }).catch((error) => {
    if (dialog.el.isConnected) status.textContent = `Não foi possível buscar backlinks. ${error.message || error}`;
  });
}
