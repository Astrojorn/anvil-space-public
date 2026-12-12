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
  if (!segmenters.has(locale)) {
    let segmenter;
    try { segmenter = new Intl.Segmenter(locale, { granularity: 'word' }); }
    catch { segmenter = new Intl.Segmenter('pt-BR', { granularity: 'word' }); }
    segmenters.set(locale, segmenter);
  }
  const segmenter = segmenters.get(locale);
  const lines = text.split('\n');
  const code = markdownCodeLines(lines);
  const result = [];
  let offset = 0;
  for (const [i, line] of lines.entries()) {
    if (!code[i]) {
      const spans = [...line.matchAll(exclusions)];
      let next = 0;
      for (const part of segmenter.segment(line)) {
        if (!part.isWordLike) continue;
        const { index, segment: word } = part;
        while (next < spans.length && spans[next].index + spans[next][0].length <= index) next++;
        if (next < spans.length && spans[next].index < index + word.length) continue;
        result.push({ word, start: offset + index, end: offset + index + word.length });
      }
    }
    offset += line.length + 1;
  }
  return result;
}

function occurrences(root) {
  const runs = textRuns(root);
  const input = mirrors.get(root);
  const locale = state.active[0];
  if (input) {
    if (root.textContent !== input.value) return [];
    return wordTokens(input.value, locale).map((hit) => ({
      ...hit, root, input, range: wordRange(runs, hit.start, hit.end),
    })).filter(({ range }) => range);
  }
  return runs.flatMap((entry) => entry.skipped ? [] : wordTokens(entry.node.data, locale).map((hit) => ({
    ...hit, root, range: wordRange([entry], entry.start + hit.start, entry.start + hit.end),
    caret: { text: entry.node.data, offset: hit.start, approximate: entry.start + hit.start },
  })));
}

const roots = '.md, .txt, .title-text, .visual-editor-mirror';

async function scan() {
  if (!active) return;
  const turn = revision, dictionary = epoch;
  const viewport = document.querySelector('#viewport');
  const bounds = viewport.getBoundingClientRect();
  const visible = (element) => element.checkVisibility?.({ visibilityProperty: true }) !== false && element.getClientRects().length;
  const intersects = ({ left, right, top, bottom }) =>
    left < bounds.right && right > bounds.left && top < bounds.bottom && bottom > bounds.top;
  const cardTypes = ':is([data-type="note"], [data-type="text"], [data-type="title"], [data-type="todo"], [data-type="quote"], [data-type="doc"])';
  const focus = document.activeElement;
  const candidates = [...viewport.querySelectorAll(`.card${cardTypes}`)]
    .filter((card) => card.contains(focus) || intersects(card.getBoundingClientRect()))
    .flatMap((card) => [...card.querySelectorAll(roots)]);
  document.querySelectorAll('.modal-box .visual-editor-mirror').forEach((element) => candidates.push(element));
  const matches = [...new Set(candidates)].filter(visible).flatMap(occurrences);
  const pending = [...new Set(matches.map(({ word }) => word))].filter((word) => !cache.has(word) && !ignored.has(word));
  try {
    const chunks = [];
    for (let i = 0; i < pending.length; i += 4096) chunks.push(pending.slice(i, i + 4096));
    const batches = await Promise.all(chunks.map((words) => api.spellCheckWords(words)));
    if (dictionary !== epoch) return;
    if (cache.size + pending.length > 16000 && pending.length < 16000) cache.clear();
    const errors = new Set(batches.flat());
    for (const word of pending) cache.set(word, errors.has(word));
  } catch { return; }
  if (turn !== revision) return;
  issues = matches.filter(({ word, root }) => root.isConnected && !ignored.has(word) && cache.get(word));
  showSpellRanges(issues.map(({ range }) => range));
}

const scheduled = debounce(scan, 300);
function schedule() { revision++; if (active) scheduled(); }
function update(status) {
  state = status;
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
  if (!active || !event.target.closest) return;
  const input = event.target.closest('textarea');
  const root = input?.parentElement.querySelector('.visual-editor-mirror') || event.target.closest(roots);
  if (!root) return;
  const point = { x: event.clientX, y: event.clientY };
  const hit = atPoint(root, point.x, point.y);
  if (!hit) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const captured = epoch;
  const edit = views.get(root) || views.get(root.closest('.title-content'));
  let suggestions;
  try { suggestions = await api.spellSuggest(hit.word, 5); } catch { suggestions = []; }
  if (captured !== epoch || !root.isConnected || hit.range.toString() !== hit.word) return;
  const replace = (value) => {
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
      ignored.add(hit.word);
      issues = issues.filter(({ word }) => word !== hit.word);
      showSpellRanges(issues.map(({ range }) => range));
    } },
  ], { point, preserveFocus: Boolean(input), className: 'spell-menu' });
}

export function initSpell() {
  if (!isTauri || !highlightSupported() || typeof Intl.Segmenter !== 'function') return;
  const listener = window.__TAURI__?.event?.listen;
  Promise.all(['spell-loading', 'spell-ready'].map((event) => listener?.(event, ({ payload }) => update(payload))))
    .then(() => api.spellStatus()).then(update).catch(() => {});
  bus.on('view:changed', schedule);
  bus.on('board:opened', schedule);
  document.addEventListener('input', schedule, true);
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('contextmenu', context, true);
  const observer = new MutationObserver(schedule);
  observer.observe(document.querySelector('#viewport'), { childList: true, subtree: true });
  observer.observe(document.querySelector('#overlay-root'), { childList: true, subtree: true });
}
