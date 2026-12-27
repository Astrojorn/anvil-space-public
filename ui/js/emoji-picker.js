import { t } from './i18n.js';
import { h, icon } from './core/util.js';

const RECENT_KEY = 'tela:recent-emojis:v1';
const CATEGORIES = [
  ['recent', t('Recentes'), ''],
  ['Smileys & Emotion', t('Rostos e emoções'), '😀'],
  ['People & Body', t('Pessoas e corpo'), '👋'],
  ['Animals & Nature', t('Animais e natureza'), '🐾'],
  ['Food & Drink', t('Comida e bebida'), '🍎'],
  ['Travel & Places', t('Viagens e lugares'), '🚆'],
  ['Activities', t('Atividades'), '⚽'],
  ['Objects', t('Objetos'), '💡'],
  ['Symbols', t('Símbolos'), '🔣'],
  ['Flags', t('Bandeiras'), '🏳️'],
  ['Component', t('Tons de pele e cabelo'), '✋🏽'],
];
const DEFAULT_CATEGORY = CATEGORIES[1][0];
const plainText = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

let catalogRequest;
function loadCatalog() {
  catalogRequest ??= fetch(new URL('../data/emoji-catalog.json', import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error(t('Catálogo indisponível.'));
      return response.json();
    })
    .then(({ groups }) => new Map(Object.entries(groups).map(([group, entries]) => [group,
      entries.map(([emoji, name, keywords]) => ({ emoji, name, search: plainText(`${name} ${keywords}`) })),
    ])))
    .catch((error) => { catalogRequest = null; throw error; });
  return catalogRequest;
}

function recentEmojis() {
  try {
    const values = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(values) ? values.filter((value) => typeof value === 'string').slice(0, 24) : [];
  } catch { return []; }
}

export function rememberEmoji(value) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([value, ...recentEmojis().filter((emoji) => emoji !== value)].slice(0, 24))); }
  catch { /* atalhos recentes dependem de armazenamento local */ }
}

// Share the lazy local catalog and ranking with the inline editor.
function matchesFor(entries, input) {
  const term = plainText(input);
  const words = term.split(/\s+/);
  const matches = entries.filter(({ emoji, search }) => emoji === input || words.every(word => search.includes(word)));
  const preferred = term === 'coracao' || term === 'heart' ? '❤️' : input;
  const exact = matches.findIndex(({ emoji, name }) => emoji === preferred || plainText(name) === term);
  if (exact > 0) matches.unshift(matches.splice(exact, 1)[0]);
  return matches;
}

let inlineEntries;
export async function inlineEmojis(query) {
  if (!inlineEntries) inlineEntries = [...(await loadCatalog()).values()].flat();
  if (query) return matchesFor(inlineEntries, query).slice(0, 64);
  const recent = recentEmojis().map(value => inlineEntries.find(entry => entry.emoji === value)).filter(Boolean);
  return [...new Set([...recent, ...inlineEntries.slice(0, 48)])].slice(0, 48);
}

function isSingleEmoji(value) {
  return /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value)
    && [...new Intl.Segmenter().segment(value)].length === 1;
}

function navigateGrid(event) {
  const grid = event.currentTarget;
  const buttons = [...grid.children];
  const index = buttons.indexOf(event.target);
  if (index === -1) return;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -index, End: buttons.length - 1 - index };
  if (!Object.hasOwn(moves, event.key)) return;
  event.preventDefault();
  const next = Math.min(buttons.length - 1, Math.max(0, index + moves[event.key]));
  buttons[index].tabIndex = -1;
  buttons[next].tabIndex = 0;
  buttons[next].focus();
}

export function createEmojiPicker(onChoose, current) {
  const query = h('input', { class: 'field', type: 'search', placeholder: t('Buscar ou colar um emoji'), 'aria-label': t('Buscar emojis') });
  const results = h('div', { class: 'emoji-results', 'aria-busy': 'true' });
  const categoryBar = h('div', { class: 'emoji-categories', role: 'group', 'aria-label': t('Categorias de emojis') });
  const view = h('div', { class: 'emoji-picker' }, query, results, categoryBar);
  let selected = DEFAULT_CATEGORY;
  let catalog;
  let lookup;
  let failed = false;

  function section(title, entries) {
    return h('section', { class: 'emoji-section' }, h('h3', {}, title),
      entries.length ? h('div', { class: 'board-emoji-grid', onKeydown: navigateGrid }, entries.map(({ emoji, name }, i) => h('button', {
        class: 'board-emoji-option', type: 'button', tabindex: i === 0 ? 0 : -1,
        title: name, 'aria-label': name, 'aria-pressed': String(emoji === current), onClick: () => onChoose(emoji),
      }, emoji))) : h('p', { class: 'muted small' }, t('Nenhum emoji usado ainda.')));
  }

  const categoryButtons = new Map(CATEGORIES.map(([key, label, emoji]) => [key, h('button', {
    class: 'emoji-category', type: 'button', title: label, 'aria-label': label, 'aria-pressed': 'false', onClick: () => {
      selected = key;
      query.value = '';
      render();
    },
  }, emoji || h('span', { html: icon('clock', 19), 'aria-hidden': 'true' }))]));
  categoryBar.append(...categoryButtons.values());

  function render() {
    const input = query.value.trim();
    for (const [key, button] of categoryButtons) button.setAttribute('aria-pressed', String(!input && key === selected));
    results.scrollTop = 0;
    if (!catalog) {
      const message = failed ? t('O catálogo não abriu. Cole um emoji e pressione Enter.') : t('Carregando emojis…');
      results.replaceChildren(h('p', { class: 'muted', role: 'status' }, message));
      return;
    }
    if (input) {
      const matches = matchesFor([...lookup.values()], input);
      results.replaceChildren(matches.length ? section(t('Resultados'), matches) : h('p', { class: 'muted', role: 'status' }, t('Nenhum emoji encontrado.')));
      return;
    }
    const recent = recentEmojis().map((emoji) => lookup.get(emoji) || { emoji, name: emoji });
    const group = CATEGORIES.find(([key]) => key === selected);
    results.replaceChildren(...[
      (selected === 'recent' || (selected === DEFAULT_CATEGORY && recent.length)) ? section(t('Recentes'), recent) : null,
      selected !== 'recent' ? section(group[1], catalog.get(selected) || []) : null,
    ].filter(Boolean));
  }

  query.addEventListener('input', render);
  query.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const options = results.querySelectorAll('.board-emoji-option');
      const target = options[event.key === 'ArrowDown' ? 0 : options.length - 1];
      if (!target) return;
      event.preventDefault();
      target.parentElement.querySelector('[tabindex="0"]').tabIndex = -1;
      target.tabIndex = 0;
      target.focus();
      return;
    }
    if (event.key !== 'Enter') return;
    const value = query.value.trim();
    if (isSingleEmoji(value)) onChoose(value);
    else if (value) results.querySelector('.board-emoji-option')?.click();
  });
  render();
  loadCatalog().then((groups) => {
    catalog = groups;
    lookup = new Map([...groups.values()].flat().map((entry) => [entry.emoji, entry]));
  }, () => { failed = true; }).finally(() => {
    results.setAttribute('aria-busy', 'false');
    render();
  });
  return { view, focus: () => query.focus() };
}
