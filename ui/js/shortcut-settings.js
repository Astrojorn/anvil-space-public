import { t } from './i18n.js';
import { commands, tools } from './core/registry.js';
import { h } from './core/util.js';

const command = (id, label) => [commands.get(id)?.keys || [], label || commands.get(id)?.title];
const row = (keys, label) => h('div', { class: 'key' },
  h('div', { class: 'key-chords' }, [].concat(keys).map((key) => h('kbd', {}, key.replace(/^Escape$/, 'Esc')))),
  h('span', {}, t(label)));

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

  return h('section', {}, h('h3', {}, t('Atalhos')),
    h('div', { class: 'shortcut-categories' }, categories.map(([title, rows]) =>
      h('div', { class: 'shortcut-category', role: 'group', 'aria-label': t(title) },
        h('h4', {}, t(title)), h('div', { class: 'keys' }, rows.map(([keys, label]) => row(keys, label)))))));
}
