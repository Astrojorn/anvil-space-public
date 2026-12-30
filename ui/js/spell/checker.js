import { api, isTauri } from '../core/api.js';
import { bus } from '../core/bus.js';
import { markdownCodeLines } from '../core/markdown.js';
import { debounce, toast } from '../core/util.js';
import { editRange } from '../cards/note-editor.js';
import { menu } from '../dialogs.js';
import { highlightSupported, showSpellRanges, textRuns, wordRange } from './highlight.js';
import { t } from '../i18n.js';

const views = new WeakMap();
const mirrors = new WeakMap();
const cache = new Map();
const ignored = new Set();
const segmenters = new Map();
const exclusions = /\[\[[^\]\n]*\]\]|(`+)[^`\n]+\1|(?:[a-z][\w+.-]*:\/\/|www\.)[^\s<>()]+|[^\s<>@]+@[^\s<>@]+|\]\([^\s)]+\)|<\/?[a-z][^>\n]*>/gi;
let state, active = false, revision = 0, epoch = 0, issues = [];
const preferenceKey = 'anvi:spell-enabled';
let enabled = true;
try { enabled = localStorage.getItem(preferenceKey) !== 'false'; }
catch { /* Mantém o padrão se o armazenamento estiver indisponível. */ }

export const observeSpellView = (view, edit) => { if (isTauri) views.set(view, edit); };
export const observeSpellMirror = (mirror, input) => { if (isTauri) mirrors.set(mirror, input); };
export const spellingEnabled = () => active;
export const spellingPreference = () => enabled;

export function saveSpellingPreference(value) {
  localStorage.setItem(preferenceKey, String(value));
  enabled = value;
  if (state) update(state);
}

export function wordTokens(text, locale = 'pt-BR') {
  return Array.from(tokens(text, locale));
}

function* tokens(text, locale) {
  if (!segmenters.has(locale)) {
    let segmenter;
    try { segmenter = new Intl.Segmenter(locale, { granularity: 'word' }); }
    catch { segmenter = new Intl.Segmenter('pt-BR', { granularity: 'word' }); }
    segmenters.set(locale, segmenter);
  }
  const segmenter = segmenters.get(locale);
  const lines = text.split('\n');
  const code = markdownCodeLines(lines);
  let offset = 0;
  for (const [i, line] of lines.entries()) {
    if (!code[i]) {
      // Bound regex work on pasted data and keep UTF-16 offsets intact.
      const plain = line.length > 512 ? line.replace(/\S{513,}/g, part => ' '.repeat(part.length)) : line;
      const spans = [...plain.matchAll(exclusions)];
      let next = 0;
      for (const part of segmenter.segment(plain)) {
        if (!part.isWordLike || part.segment.length > 128) continue;
        const { index, segment: word } = part;
        while (next < spans.length && spans[next].index + spans[next][0].length <= index) next++;
        if (next < spans.length && spans[next].index < index + word.length) continue;
        yield { word, start: offset + index, end: offset + index + word.length };
      }
    }
    offset += line.length + 1;
  }
}

// Keep ranges only for errors. A live Range per correct word slows down DOM edits.
function* occurrences(root) {
  const runs = textRuns(root);
  const input = mirrors.get(root);
  const locale = state.active[0];
  if (input) {
    if (root.textContent !== input.value) return;
    for (const hit of tokens(input.value, locale)) yield { ...hit, root, input, runs };
    return;
  }
  for (const entry of runs) {
    if (entry.skipped) continue;
    for (const hit of tokens(entry.node.data, locale)) yield { ...hit, root, entry };
  }
}

function materialize({ runs, entry, ...hit }) {
  const offset = entry?.start ?? 0;
  const range = wordRange(runs ?? [entry], offset + hit.start, offset + hit.end);
  if (!range || range.toString() !== hit.word) return null;
  const caret = entry && { text: entry.node.data, offset: hit.start, approximate: offset + hit.start };
  return { ...hit, range, caret };
}

let composing = false;
const roots = '.md, .txt, .title-text, .todo-text, .table-cell-value, .spell-value, .visual-editor-mirror';

async function scan() {
  if (!active || composing) return;
  const turn = revision, dictionary = epoch;
  const viewport = document.querySelector('#viewport');
  const bounds = viewport.getBoundingClientRect();
  const visible = (element) => element.checkVisibility?.({ visibilityProperty: true }) !== false && element.getClientRects().length;
  const intersects = ({ left, right, top, bottom }) =>
    left < bounds.right && right > bounds.left && top < bounds.bottom && bottom > bounds.top;
  const cardTypes = ':is([data-type="note"], [data-type="text"], [data-type="title"], [data-type="todo"], [data-type="quote"], [data-type="doc"], [data-type="table"], [data-type="database"], [data-type="database-query"])';

  const candidates = [...viewport.querySelectorAll(`.card:not(.outside-canvas)${cardTypes}`)]
    .filter((card) => intersects(card.getBoundingClientRect()))
    .flatMap((card) => [...card.querySelectorAll(roots)]);
  document.querySelectorAll('.modal-box .visual-editor-mirror').forEach((element) => candidates.push(element));
  const next = [];
  const batch = [];
  const stale = () => turn !== revision || dictionary !== epoch || composing;
  async function checkBatch() {
    const pending = [...new Set(batch.map(hit => hit.word))].filter(word => !cache.has(word));
    const errors = new Set(batch.filter(hit => cache.get(hit.word)).map(hit => hit.word));
    for (let i = 0; i < pending.length; i += 512) {
      const results = await api.spellCheckWords(pending.slice(i, i + 512));
      if (stale()) return;
      for (const word of results) errors.add(word);
    }
    for (const word of pending) {
      if (cache.size >= 16000) cache.delete(cache.keys().next().value);
      cache.set(word, errors.has(word));
    }
    for (const hit of batch) {
      if (!errors.has(hit.word) || !hit.root.isConnected || ignored.has(hit.word)) continue;
      const issue = materialize(hit);
      if (issue) next.push(issue);
      if (next.length >= 4096) break;
    }
    batch.length = 0;
  }
  let since = performance.now();
  try {
    for (const root of new Set(candidates)) {
      if (!visible(root) || (!root.closest('.modal-box') && !intersects(root.getBoundingClientRect()))) continue;
      for (const hit of occurrences(root)) {
        if (!ignored.has(hit.word)) batch.push(hit);
        if (batch.length >= 1024) {
          await checkBatch();
          if (stale()) return;
          if (next.length >= 4096) break;
        }
        if (performance.now() - since >= 8) {
          await new Promise(resolve => setTimeout(resolve, 0));
          if (stale()) return;
          since = performance.now();
        }
      }
      if (next.length >= 4096) break;
    }
    if (batch.length) await checkBatch();
  } catch {
    if (!stale()) {
      issues = [];
      showSpellRanges([]);
    }
    return;
  }
  if (stale()) return;
  issues = next;
  showSpellRanges(issues.map(({ range }) => range));
}

const scheduled = debounce(scan, 300);
function schedule() { revision++; if (active) scheduled(); }
function update(status) {
  if (state?.workspace !== status.workspace) ignored.clear();
  state = status;
  document.dispatchEvent(new CustomEvent('spell-status', { detail: status }));
  active = enabled && !status.loading && !status.error && status.active.length > 0;
  epoch++;
  revision++;
  cache.clear();
  issues = [];
  showSpellRanges([]);
  bus.emit('spell:state', status);
  if (active) scheduled();
}

function atPoint(root, x, y) {
  return issues.find((hit) => hit.root === root && hit.range.toString() === hit.word &&
    [...hit.range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom));
}

async function context(event) {
  if (!active || composing || !event.target.closest) return;
  const input = event.target.closest('textarea');
  const root = input?.parentElement.querySelector('.visual-editor-mirror') || event.target.closest(roots);
  if (!root) return;
  const point = { x: event.clientX, y: event.clientY };
  const hit = atPoint(root, point.x, point.y);
  if (!hit) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const captured = epoch;
  const openCell = () => {
    root.click();
    const field = document.activeElement;
    if (!field?.matches('.table-cell-editor, .db-inline-input') || field.value !== root.textContent) return;
    field.setSelectionRange(hit.start, hit.end);
    return field;
  };
  const edit = root.matches('.table-cell-value, .spell-value') ? openCell :
    views.get(root) || views.get(root.closest('.title-content'));
  let suggestions;
  try { suggestions = await api.spellSuggest(hit.word, 5); } catch { suggestions = []; }
  if (captured !== epoch || !root.isConnected || hit.range.toString() !== hit.word) return;
  const replace = (value) => {
    if (captured !== epoch || !root.isConnected || hit.range.toString() !== hit.word) return;
    let field = hit.input, { start, end } = hit;
    if (!field && edit) {
      field = edit({ ...hit.caret, clientX: point.x, clientY: point.y });
      if (!field) return;
      const tokens = wordTokens(field.value, state.active[0]).filter(({ word }) => word === hit.word);
      const token = tokens.find((item) => item.start <= field.selectionStart && item.end >= field.selectionStart);
      if (!token && tokens.length !== 1) return;
      ({ start, end } = token || tokens[0]);
    }
    if (!field?.isConnected || field.value.slice(start, end) !== hit.word) return;
    field.focus({ preventScroll: true });
    editRange(field, start, end, value);
  };
  menu(input || root, [
    ...(hit.input || edit ? suggestions.map((word) => ({ label: word, run: () => replace(word) })) : []),
    { label: t('Adicionar ao dicionário'), run: async () => {
      try { await api.spellAddPersonal(hit.word); if (captured === epoch) update(state); }
      catch (error) { toast(t('Não foi possível adicionar a palavra.') + ' ' + error, 'error'); }
    } },
    { label: t('Ignorar nesta sessão'), run: () => {
      if (ignored.size >= 4096) ignored.delete(ignored.values().next().value);
      ignored.add(hit.word);
      issues = issues.filter(({ word }) => word !== hit.word);
      showSpellRanges(issues.map(({ range }) => range));
    } },
  ], { point, preserveFocus: Boolean(input), className: 'spell-menu' });
}

export function initSpell() {
  if (!isTauri) return;
  if (!highlightSupported() || typeof Intl.Segmenter !== 'function') {
    if (enabled) toast(t('Destaque ortográfico indisponível neste sistema.'), 'warn');
    return;
  }
  const listener = window.__TAURI__?.event?.listen;
  Promise.all(['spell-loading', 'spell-ready'].map((event) => listener?.(event, ({ payload }) => update(payload))))
    .then(() => api.spellStatus()).then(update).catch(() => {});
  bus.on('view:changed', schedule);
  bus.on('board:opened', schedule);
  document.addEventListener('input', (event) => { if (!event.isComposing) schedule(); }, true);
  document.addEventListener('compositionstart', () => { composing = true; revision++; }, true);
  const resume = () => { composing = false; schedule(); };
  document.addEventListener('compositionend', resume, true);
  document.addEventListener('blur', () => { if (composing) resume(); }, true);
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('contextmenu', context, true);
  const observer = new MutationObserver(schedule);
  observer.observe(document.querySelector('#viewport'), { childList: true, subtree: true });
  observer.observe(document.querySelector('#overlay-root'), { childList: true, subtree: true });
}
