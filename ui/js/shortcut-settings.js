import { t } from './i18n.js';
import { commands, tools } from './core/registry.js';
import { h, icon } from './core/util.js';

const command = (id, label) => [commands.get(id)?.keys || [], label || commands.get(id)?.title];
const row = (keys, label) => h('div', { class: 'key' },
  h('div', { class: 'key-chords' }, [].concat(keys).map((key) => h('kbd', {}, key.replace(/^Escape$/, 'Esc')))),
  h('span', {}, t(label)));

function normalize(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bcontrol\b/g, 'ctrl').replace(/\bescape\b/g, 'esc')
    .replace(/\bdel\b/g, 'delete').replace(/\bspacebar\b/g, 'espaco')
    .replace(/\s*\+\s*/g, '+').trim();
}

function shortcutList(categories) {
  const input = h('input', { class: 'field', type: 'search', spellcheck: 'false',
    placeholder: t('Buscar por nome, tecla ou combinação…'), 'aria-label': t('Buscar atalho') });
  const capture = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false' }, t('Detectar teclas'));
  const bar = h('div', { class: 'shortcut-search' },
    h('div', { class: 'settings-search' }, h('span', { html: icon('search', 17) }), input), capture);
  const empty = h('p', { class: 'muted', role: 'status', hidden: true }, t('Nenhum atalho encontrado.'));
  const groups = categories.map(([title, rows]) => {
    const items = rows.map(([keys, label]) => ({
      el: row(keys, label),
      text: normalize(t(title) + ' ' + t(label)),
      chords: [].concat(keys).flatMap(key => normalize(key).split(' / ')),
    }));
    const el = h('div', { class: 'shortcut-category', role: 'group', 'aria-label': t(title) },
      h('h4', {}, t(title)), h('div', { class: 'keys' }, items.map(item => item.el)));
    return { el, items };
  });
  const list = h('div', { class: 'shortcut-categories' }, groups.map(group => group.el), empty);

  function filter() {
    const query = normalize(input.value);
    const terms = query.split(/[+\s]+/).filter(Boolean);
    const combination = terms.length > 1 && terms.some(term => ['ctrl', 'shift', 'alt', 'meta'].includes(term));
    input.toggleAttribute('data-escape-local', !!input.value);
    list.closest('.shortcut-settings').toggleAttribute('data-filtered', !!query);
    for (const group of groups) {
      for (const { el, text, chords } of group.items) {
        el.hidden = !!query && !chords.some(chord => {
          const keys = chord.split('+');
          if (combination) {
            return chord === query || (keys.length === terms.length && keys.every(key => terms.includes(key)));
          }
          return chord === query || (terms.length && terms.every(term =>
            keys.includes(term) || (term.length > 1 && (chord.includes(term) || text.includes(term)))));
        });
      }
      group.el.hidden = group.items.every(item => item.el.hidden);
    }
    empty.hidden = groups.some(group => !group.el.hidden);
    const pane = list.closest('.settings-content');
    if (pane) pane.scrollTop = 0;
  }
  input.addEventListener('input', filter);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !input.value) return;
    event.preventDefault();
    event.stopPropagation();
    input.value = '';
    filter();
  });

  function listen(active) {
    capture.setAttribute('aria-pressed', String(active));
    capture.toggleAttribute('data-escape-local', active);
    capture.textContent = t(active ? 'Pressione as teclas…' : 'Detectar teclas');
  }
  capture.addEventListener('click', () => {
    capture.focus();
    listen(!capture.hasAttribute('data-escape-local'));
  });
  capture.addEventListener('blur', () => listen(false));
  capture.addEventListener('keydown', event => {
    if (!capture.hasAttribute('data-escape-local') || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') { listen(false); return; }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key) || event.repeat) return;
    const key = { ' ': 'Espaço', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[event.key]
      || (event.key.length === 1 ? event.key.toUpperCase() : event.key);
    input.value = [event.ctrlKey && 'Ctrl', event.metaKey && 'Meta', event.altKey && 'Alt',
      event.shiftKey && 'Shift', key].filter(Boolean).join('+');
    filter();
    input.focus({ preventScroll: true });
    input.select();
  });
  return h('div', { class: 'shortcut-browser' }, bar, list);
}

export function shortcutSettings() {
  const toolKeys = [...tools.values()].filter((tool) => tool.plugin === 'core' && tool.key)
    .sort((a, b) => a.order - b.order)
    .map((tool) => [tool.key.toUpperCase(), tool.label.replace(/ \([A-Z]\)$/, '')]);
  const categories = [
    ['Ferramentas', toolKeys],
    ['Canvas e zoom', [
      command('escape', 'Cancelar e voltar para Selecionar'),
      ['Botão direito, botão do meio ou Espaço + arrastar', 'Mover o canvas'],
      ['Botão esquerdo + arrastar no fundo', 'Selecionar blocos com o retângulo'],
      ['Duplo clique no fundo', 'Criar uma nota'],
      ['Shift+roda', 'Rolar na horizontal'], ['Ctrl+roda', 'Alternar entre a rolagem e o zoom da roda'],
      command('zoom-in'), command('zoom-out'), command('zoom-reset'), command('zoom-fit'),
    ]],
    ['Seleção e blocos', [
      command('select-all'), command('edit', 'Editar bloco selecionado'), command('task-next'),
      command('delete'), command('duplicate'), command('undo'), command('redo'),
      ['Ctrl+X', 'Recortar seleção'], ['Ctrl+C', 'Copiar seleção ou imagem'], ['Ctrl+V', 'Colar conteúdo'],
      ['Shift+clique', 'Adicionar ou remover um bloco da seleção'],
      ['Shift+arrastar', 'Mover somente o bloco sob o cursor'],
      ['Ctrl+arrastar', 'Duplicar a seleção ao soltar'],
      ['Alt+arrastar', 'Mover a seleção sem grade ou encaixe'],
      ['Setas', 'Mover a seleção em meia grade'], ['Shift+setas', 'Mover a seleção em duas grades'],
      ['Enter', 'Concluir linha moldável em desenho'],
      [['Backspace', 'Delete'], 'Remover ponto da linha moldável'],
    ]],
    ['Edição de conteúdo', [
      ['Ctrl+K', 'Editar link do texto selecionado'], ['Alt+F10', 'Focar barra de formatação'],
      ['Ctrl+V', 'Inserir URL no texto selecionado ou imagem em Tópicos'],
      ['Enter', 'Continuar uma lista em Nota ou criar outro item em Tópicos'],
      ['Shift+Enter', 'Quebrar linha no item de Tópicos'],
      ['Tab / Shift+Tab', 'Aumentar ou reduzir o nível de um tópico'],
      ['::', 'Inserir emoji'],
      ['/', 'Abrir comandos do editor de Tópicos'], ['[[', 'Buscar um Space para vincular'],
      ['Ctrl+Enter', 'Concluir edição de um bloco de código'],
      ['Tab', 'Inserir recuo ao editar código'],
    ]],
    ['Spaces e abas', [
      command('tab-picker'), command('tab-close'), command('tab-prev'), command('tab-next'),
      ['Ctrl+duplo clique em um bloco Space', 'Abrir o Space na guia atual se ela estiver solta e desafixada'],
      [['←', '→', 'Home', 'End'], 'Navegar com foco na barra de abas'],
      ['Delete', 'Fechar a aba em foco'],
      [['↓', 'Shift+F10', 'Menu'], 'Abrir a lista da pilha ou as ações da aba em foco'],
    ]],
    ['Busca, grafo e configurações', [
      command('search', 'Buscar no workspace'),
      [['↑', '↓', 'Enter'], 'Percorrer e abrir resultados da busca'],
      ['Setas', 'Mudar o ponto em foco no grafo'],
      [['Enter', 'Espaço'], 'Abrir o Space em foco no grafo'],
      ['Esc', 'Fechar configurações do grafo ou voltar para o canvas'],
      command('settings', 'Abrir configurações'), command('reload'),
    ]],
  ];

  return h('section', { class: 'shortcut-settings' }, h('h3', {}, t('Atalhos')), shortcutList(categories));
}
