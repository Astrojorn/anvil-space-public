// ui.js — "casca" da interface: barra superior, barra de ferramentas, zoom,
// busca, configurações, editor de documentos e exportação.
import { themeColors } from './core/palette.js';
import { t } from './i18n.js';
import { bus } from './core/bus.js';
import { downloadFile, h, $, icon, toast, debounce, nowParts, writeClipboardText } from './core/util.js';
import { api, isTauri, searchLocation } from './core/api.js';
import { renderMarkdown } from './core/markdown.js';
import { parseBoard, serializeBoard, slugify } from './core/format.js';
import { isSyncedPath } from './core/groups.js';
import * as W from './core/workspace.js';
import { ws } from './core/workspace.js';
import * as C from './canvas.js';
import { tools, commands, cardTypes } from './core/registry.js';
import { pluginState } from './core/plugins.js';
import { modal, menu, closeMenu, askText } from './dialogs.js';
import { enhanceTextFormat } from './cards/text-format.js';
import { enhanceVisualEditor } from './cards/visual-editor.js';
import { editBoardIcon, openBoardPicker, boardIconGlyph } from './board-dialogs.js';
import { followFolderLink, openObjects } from './object-dialogs.js';
import { initGraphView } from './graph-view.js';
import { initBoardOutline } from './board-outline.js';
import { enhancePageLinks } from './page-links.js';
import { pagePackageEntries } from './export-page.js';
import { clipboardImagePng } from './cards/image-crop.js';
import { pageImage } from './export-png.js';
import { exportPageCode, importPageCode } from './page-sharing.js';
import { maxInputLength as codeInputLimit } from './page-codec.js';
import { showBacklinks, showSearch } from './search-dialog.js';
import { historyControls, setupWindowBar, windowBarSettings } from './window-bar.js';
import { appearanceStyles } from './appearance.js';
import { spellingSettings } from './spell/settings.js';
import { mountSettingsNavigation } from './settings-navigation.js';
import { workspaceStorageSettings } from './workspace-storage.js';
import { initScratchpadDrop, toggleScratchpad } from './scratchpad.js';
import { shortcutSettings } from './shortcut-settings.js';
import { backupSettings } from './backup-settings.js';
import { mcpSettings } from './mcp-settings.js';
import { appUpdateSettings, isInstallingUpdate } from './app-updates.js';
import { applyStyle, selectedStyle } from './core/themes.js';
import { LINE_TOOLS } from './core/lines.js';
import { activityPageAt, flushActivity, isFavorite, toggleFavorite } from './core/activity.js';
import { initWorkspacePanel } from './workspace-panel.js';

const refs = {};

// =============================================================== tema

const TAB_WIDTHS = [120, 160, 192, 224, 256, 304];
const tabWidth = () => TAB_WIDTHS.includes(Number(ws.settings.tabWidth)) ? Number(ws.settings.tabWidth) : W.DEFAULTS.tabWidth;

export function applyTheme() {
  applyStyle(document.documentElement, selectedStyle(ws.settings));
  document.documentElement.toggleAttribute('data-contrast-text-selection', ws.settings.contrastTextSelection !== false);
  document.documentElement.style.setProperty('--board-tab-width', `${tabWidth()}px`);
}

// =============================================================== ferramentas

function availableInDraft(tool) {
  return tool.plugin === 'core' && tool.id !== 'scratchpad' && (!tool.action || tool.id === 'space-reference')
    && !['doc', 'database', 'database-query'].includes(tool.create?.cardType);
}

export function activateTool(id) {
  const t = tools.get(id);
  if (!t || (ws.syncedDraft && !availableInDraft(t))) return;
  if (t.run) { t.run(); return; }
  C.setTool(C.state.tool === id && id !== 'select' ? 'select' : id);
}

export function cancelCanvasTool() {
  const tool = refs.toolbar.querySelector('.tool.on:not([data-tool="select"])');
  const active = document.activeElement;
  C.setTool('select');
  C.select([]);
  if (!tool) return;
  if (tool.matches(':hover')) {
    tool.dataset.cancelHover = '';
    tool.addEventListener('pointerleave', () => delete tool.dataset.cancelHover, { once: true });
  }
  if (active === tool) refs.toolbar.querySelector('[data-tool="select"]')?.focus({ preventScroll: true });
}

let metadataTool = 'tag';

function buildToolbar() {
  const bar = refs.toolbar;
  bar.replaceChildren();
  const available = [...tools.values()].filter((t) => !ws.syncedDraft || availableInDraft(t));
  const metadata = ['tag', 'rating'].map((id) => available.find((tool) => tool.id === id)).filter(Boolean);
  const spaces = available.filter((tool) => tool.toolbarGroup === 'board');
  const main = available.filter((t) => !t.menu && (!t.toolbarGroup || t === metadata[0] || t === spaces[0]))
    .sort((a, b) => a.order - b.order);
  const translateTool = t;
  for (const t of main) {
    const lineTool = t.id === 'arrow';
    const formatTool = t.id === 'format-copy';
    const scratchpad = t.id === 'scratchpad';
    const metadataGroup = t.toolbarGroup === 'metadata';
    const options = metadataGroup ? metadata : t.toolbarGroup === 'board' ? spaces : null;
    const toolId = t.toolbarGroup || t.id;
    const label = metadataGroup ? translateTool('Tags e estrelas') : t.label;
    const active = options ? options.some((option) => option.id === C.state.tool) : C.state.tool === t.id;
    const button = h('button', {
      class: `tool${active ? ' on' : ''}`, dataset: { tool: toolId }, title: label, 'aria-label': label,
      'aria-haspopup': lineTool || formatTool || options ? 'menu' : scratchpad || t.id === 'image' ? 'dialog' : undefined,
      'aria-expanded': scratchpad ? 'false' : undefined,
      html: icon(lineTool ? LINE_TOOLS[C.state.lineVariant].icon : metadataGroup ? tools.get(metadataTool).icon : t.icon, 22),
      onClick: () => {
        delete button.dataset.cancelHover;
        if (options) {
          if (toolId === 'board') C.setTool('board');
          menu(button, options.map((option) => ({
            ...(option.id === 'board' ? { label: translateTool('Novo Space'), hint: 'B' } : { label: option.label }),
            icon: option.icon, active: C.state.tool === option.id,
            run: () => toolId === 'board' ? C.setTool(option.id) : activateTool(option.id),
          })), { side: 'right' });
          return;
        }
        if (scratchpad) { toggleScratchpad(button); return; }
        if (formatTool) {
          if (C.state.tool !== 'format-copy') C.setFormatTool('size');
          menu(button, [
            ...Object.entries(C.FORMAT_TOOLS).map(([id, option]) => ({
              label: translateTool(option.label), icon: option.icon,
              active: C.state.formatVariant === id, run: () => C.setFormatTool(id),
            })),
            ...(C.state.formatSource ? [{ sep: true }, {
              label: translateTool(C.state.formatVariant === 'eyedropper' ? 'Selecionar outra cor' : 'Escolher outro bloco de origem'),
              icon: 'reload', run: C.clearFormatSource,
            }] : []),
          ], { side: 'right' });
          return;
        }
        if (!lineTool) { activateTool(t.id); return; }
        C.setTool('arrow');
        menu(button, Object.entries(LINE_TOOLS).map(([id, option]) => ({
          label: option.label, icon: option.icon, active: C.state.lineVariant === id, run: () => C.setLineTool(id),
        })), { side: 'right' });
      },
    });
    if (lineTool || formatTool || scratchpad || options || t.id === 'image') button.addEventListener('keydown', keepButtonActivation);
    bar.append(button);
  }
  bar.append(h('div', { class: 'tool-sep' }));
  const more = h('button', { class: 'tool', 'data-more-tools': '', title: t('Mais'), 'aria-label': t('Mais'), html: icon('more', 22) });
  more.classList.toggle('on', !!tools.get(C.state.tool)?.menu);
  more.addEventListener('keydown', keepButtonActivation);
  more.addEventListener('click', () => {
    const extra = available.filter((t) => t.menu).sort((a, b) => a.order - b.order);
    menu(more, [
      ...extra.map((t) => ({ label: t.label, icon: t.icon, active: C.state.tool === t.id, run: () => activateTool(t.id) })),
      { sep: true },
      { label: t('Ajustar à tela'), icon: 'fit', hint: 'Ctrl+1', run: () => C.fitToContent() },
      ...(!ws.syncedDraft ? [{ label: t('Recarregar app e plugins'), icon: 'reload', hint: 'Ctrl+R',
        run: () => commands.get('reload')?.run() }] : []),
    ], { align: 'left' });
  });
  bar.append(more);
}

// =============================================================== barra superior

function buildTopbar() {
  const top = $('#topbar');
  refs.wsBtn = h('button', { class: 'ws-btn', title: t('Workspace') });
  const graph = h('button', {
    class: 'icon-btn graph-toggle', type: 'button', title: t('Grafo do workspace'), html: icon('graph', 21),
    'aria-label': t('Grafo do workspace'), 'aria-pressed': 'false', 'aria-controls': 'workspace-graph',
  });
  refs.graph = initGraphView({ app: $('#app'), panel: $('#workspace-graph'), toggle: graph, openNode: async ({ path, cardId }) => {
    await W.openBoard(path, { existingOnly: true });
    if (cardId && W.findCard(cardId)) { C.select([cardId]); C.centerOn(cardId); }
  } });
  graph.addEventListener('keydown', keepButtonActivation);
  refs.tabAdd = h('button', {
    class: 'board-tab-add', title: t('Abrir ou criar aba'), 'aria-label': t('Abrir ou criar aba'), html: icon('plus', 20),
    onClick: () => openBoardPicker({ anchor: refs.tabAdd, onOpen: (path) => activateBoard(path, true), onCreate: createBoardFromTabs }),
  });
  refs.tabAdd.addEventListener('keydown', keepButtonActivation);
  refs.crumbs = $('#board-path .crumbs');
  new ResizeObserver(showCurrentCrumb).observe(refs.crumbs);
  const status = buildSaveStatus();
  refs.undo = h('button', { class: 'icon-btn', title: t('Desfazer (Ctrl+Z)'), html: icon('undo', 20), onClick: () => W.undo() });
  refs.redo = h('button', { class: 'icon-btn', title: t('Refazer (Ctrl+Shift+Z)'), html: icon('redo', 20), onClick: () => W.redo() });
  for (const button of [refs.undo, refs.redo]) button.addEventListener('keydown', keepButtonActivation);
  const search = h('button', { class: 'icon-btn', title: t('Buscar (Ctrl+K)'), html: icon('search', 20), onClick: openSearch });
  refs.backlinks = h('button', { class: 'icon-btn', type: 'button', title: 'Backlinks', 'aria-label': 'Backlinks',
    'aria-haspopup': 'dialog', html: icon('link', 20), onClick: () => showBacklinks(refs.backlinks, openBacklink) });
  search.addEventListener('keydown', keepButtonActivation);
  refs.backlinks.addEventListener('keydown', keepButtonActivation);
  const share = h('button', { class: 'icon-btn', title: t('Exportar'), html: icon('share', 20) });
  refs.gear = h('button', { class: 'icon-btn', type: 'button', title: t('Configurações (Ctrl+,)'), 'aria-label': t('Configurações'),
    'aria-haspopup': 'dialog', html: icon('gear', 20), onClick: openSettings });
  refs.gear.addEventListener('keydown', keepButtonActivation);
  share.addEventListener('click', () => openExportMenu(share));
  refs.wsBtn.addEventListener('click', () => openWorkspaceMenu(refs.wsBtn));

  top.replaceChildren(
    h('div', { class: 'top-left' }, historyControls(), h('span', { class: 'top-sep' }), refs.wsBtn, graph),
    h('div', { class: 'top-right' }, status, refs.undo, refs.redo, search, refs.backlinks, share, refs.gear),
  );
  top.after(h('div', { id: 'tab-strip' }, refs.tabs, refs.tabAdd));
  setupWindowBar(top);
  renderTopbar();
}

function showCurrentCrumb() {
  refs.crumbs.scrollLeft = refs.crumbs.scrollWidth;
}

function renderTopbar() {
  if (ws.syncedDraft) return;
  refs.backlinks.disabled = !ws.board || isSyncedPath(ws.path);
  refs.wsBtn.title = ws.settings.name;
  refs.wsBtn.replaceChildren(h('span', { class: 'ws-name' }, ws.settings.name), h('span', { html: icon('down', 14), class: 'chev' }));
  refs.crumbs.replaceChildren();
  ws.titles.forEach((titleLabel, i) => {
    const last = i === ws.titles.length - 1;
    if (i) refs.crumbs.append(h('span', { class: 'crumb-sep', html: icon('right', 13) }));
    const path = ws.path.slice(0, i);
    const open = (anchor) => openPageActions(anchor, path, { rename: last });
    const crumb = h('button', {
      class: last ? 'crumb current' : 'crumb',
      'aria-current': last ? 'page' : null,
      'aria-haspopup': last ? 'menu' : null,
      title: last ? t('{title} · Ações da página', { title: titleLabel }) : titleLabel,
      onClick: () => last ? open(crumb) : activateBoard(path),
      onContextmenu(event) { event.preventDefault(); open(crumb); },
      onKeydown(event) {
        keepButtonActivation(event);
        if (isContextKey(event)) { event.preventDefault(); event.stopPropagation(); open(crumb); }
      },
      onDblclick: last ? () => { closeMenu(); renameCurrentBoard(); } : null,
    }, ws.icons[i] ? boardIconGlyph({ path, icon: ws.icons[i] }) : null, h('span', { class: 'crumb-title' }, titleLabel));
    refs.crumbs.append(crumb);
  });
  showCurrentCrumb();
  document.title = ws.board?.title ? `${ws.board.title} — Anvil Space` : 'Anvil Space';
}

async function renameCurrentBoard() {
  const board = ws.board;
  if (!board || ws.syncedDraft) return;
  const original = { root: ws.root, path: ws.path, originalTitle: board.title, originalSource: ws.diskSource };
  const title = await askText(t('Renomear página'), { initial: original.originalTitle, okLabel: t('Renomear') });
  if (!title) return;
  try { await W.renameBoardTitle(title, original); }
  catch (error) { toast(error.message || String(error), 'error'); }
}

function activateBoard(path, existingOnly = false) {
  return W.openBoard(path, { existingOnly }).then((board) => { refs.graph.close(false); return board; })
    .catch((err) => toast(t('Não foi possível abrir a página: {error}', { error: err.message || err }), 'error'));
}

export function switchTabBy(step) {
  if (ws.syncedDraft || ws.tabs.length < 2) return;
  const index = ws.tabs.findIndex((tab) => W.boardDir(tab.path) === W.boardDir());
  activateBoard(ws.tabs[(index + step + ws.tabs.length) % ws.tabs.length].path, true);
}
export function showTabPicker() { if (!ws.syncedDraft) refs.tabAdd.click(); }
export function closeCurrentTab() { if (!ws.syncedDraft) closeBoardTab(ws.path); }

function closeBoardTab(path) {
  return W.closeBoardTab(path).catch((err) => toast(t('Não foi possível fechar a aba: {error}', { error: err.message || err }), 'error'));
}

async function createBoardFromTabs() {
  const title = await askText(t('Novo Space'), { placeholder: t('Nome do Space'), okLabel: t('Criar') });
  if (!title) return;
  const at = C.viewportCenterWorld();
  const { w, h } = cardTypes.get('board').size;
  const grid = ws.settings.grid;
  const x = Math.round((at.x - w / 2) / grid) * grid;
  let y = Math.round((at.y - h / 2) / grid) * grid;
  const column = ws.board.cards.filter((card) => card.type !== 'frame' && card.type !== 'arrow'
    && card.x < x + w && card.x + card.w > x).sort((a, b) => a.y - b.y);
  for (const card of column) {
    if (card.y < y + h && card.y + card.h > y) y = Math.ceil((card.y + card.h + grid) / grid) * grid;
  }
  try { await W.createBoardTab(title, { x, y, w, h }); refs.graph.close(false); }
  catch (error) { toast(t('Não foi possível criar a página: {error}', { error: error.message || error }), 'error'); }
}

function showCurrentTab() {
  refs.tabs.querySelector('.board-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

let tabStructure;
let tabDrag, tabDropTarget;
const TAB_DRAG_TYPE = 'application/x-anvil-board-tab';

function clearTabDrop() {
  if (tabDropTarget) delete tabDropTarget.dataset.tabDrop;
  tabDropTarget = null;
}

function clearTabDrag() {
  clearTabDrop();
  if (tabDrag) delete tabDrag.element.dataset.tabDragging;
  tabDrag = null;
}

function tabDropMode(event, members) {
  const value = tabDrag;
  if (!value || members.includes(value.tab)) return null;
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const position = (event.clientX - left) / width;
  if (!value.grouped && members.length > 1 && position > .28 && position < .72) return 'stack';
  if (members.some((tab) => tab.pinned)) return null;
  return position >= .5 ? 'after' : 'before';
}

const tabMenuOptions = {
  keyboard: true, className: 'tab-stack-menu',
  minTop: () => Math.ceil($('#tab-strip').getBoundingClientRect().bottom) + 2,
};

function focusCurrentTab() {
  refs.tabs.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
}

function tabStackTargets(members) {
  const source = W.boardDir(members[0].path);
  return W.boardTabGroups().filter((group) => !group.some(({ path }) => W.boardDir(path) === source));
}

function chooseTabStack(anchor, members) {
  menu(anchor, [
    { header: t('Empilhar com') },
    ...tabStackTargets(members).map((group) => ({
      label: group[0].title, className: 'tab-stack-page', glyph: boardIconGlyph(group[0]),
      hint: group.length > 1 ? `${group.length} abas` : W.boardDir(group[0].path) || '/',
      run: () => W.stackBoardTabs(members[0].path, group[0].path).then(focusCurrentTab),
    })),
  ], tabMenuOptions);
}

function isContextKey(event) {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
}

function favoriteAction(path, anchor) {
  const page = activityPageAt(path);
  return {
    label: isFavorite(page?.id) ? t('Remover dos favoritos') : t('Favoritar página'), icon: 'star',
    async run() {
      try {
        const id = page?.id || (await W.readBoardInfo(path)).id;
        if (!id) throw new Error(t('A página não está disponível.'));
        toggleFavorite(id);
        anchor.focus({ preventScroll: true });
      } catch (error) { toast(error.message || String(error), 'error'); }
    },
  };
}

function openPageActions(anchor, path, { rename = false } = {}) {
  const title = ws.titles[path.length];
  menu(anchor, [
    favoriteAction(path, anchor),
    { label: t('Copiar título'), icon: 'copy', disabled: !title, async run() {
      try {
        await writeClipboardText(title);
        toast(t('Título copiado.'));
      } catch {
        toast(t('Não foi possível copiar.'), 'error');
      }
    } },
    { label: t('Alterar ícone da página…'), icon: 'image', run() {
      editBoardIcon({ path, title, icon: ws.icons[path.length] }, anchor);
    } },
    ...(rename ? [{ label: t('Renomear página…'), icon: 'edit', run: renameCurrentBoard }] : []),
  ], { keyboard: true });
}

function closeTabAction(tab) {
  const lastRoot = ws.tabs.length === 1 && !tab.path.length;
  return { label: t('Fechar aba'), icon: 'x', disabled: tab.pinned || lastRoot,
    run: () => closeBoardTab(tab.path).then(focusCurrentTab) };
}

function reorderTab(source, target, after, focus = true) {
  return W.reorderStackTab(source.path, target.path, after).then(() => {
    if (focus) focusCurrentTab();
  }).catch((error) => toast(error.message || String(error), 'error'));
}

function tabColorActions(tab) {
  return [
    { header: t('Cor da aba') },
    { swatches: themeColors.map(([value, label]) => ({
      label: t(label), color: value && 'var(--c-' + value + ')',
      active: (tab.color || '') === value,
      keepMenu: !!tab.stack,
      run: () => W.setBoardTabColor(tab.path, value).then(tab.stack ? undefined : focusCurrentTab),
    })) },
  ];
}

function stackTabActions(anchor, tab, members) {
  const index = members.indexOf(tab);
  return [
    { header: tab.title },
    ...tabColorActions(tab),
    ...(index > 0 ? [{ label: tab.dividerBefore ? t('Remover separador acima') : t('Inserir separador acima'),
      icon: 'divider', run: () => W.toggleStackDivider(tab.path) }] : []),
    ...(index < members.length - 1 ? [{ label: members[index + 1].dividerBefore ? t('Remover separador abaixo') : t('Inserir separador abaixo'),
      icon: 'divider', run: () => W.toggleStackDivider(members[index + 1].path) }] : []),
    closeTabAction(tab),
    { label: tab.pinned ? t('Desafixar guia') : t('Fixar guia'), icon: 'pin',
      run: () => W.toggleBoardTabPinned(tab.path).then(focusCurrentTab) },
    favoriteAction(tab.path, anchor),
    { label: t('Mover aba para cima'), icon: 'up', disabled: index <= 0,
      run: () => reorderTab(tab, members[index - 1], false) },
    { label: t('Mover aba para baixo'), icon: 'down', disabled: index >= members.length - 1,
      run: () => reorderTab(tab, members[index + 1], true) },
  ];
}

function openTabStack(anchor, members, tab, hoverRegion) {
  const grouped = members.length > 1;
  const canStack = tabStackTargets(members).length > 0;
  const byPath = new Map(members.map((member) => [W.boardDir(member.path), member]));
  const options = { ...tabMenuOptions, contextClassName: tabMenuOptions.className, reorder: (from, to, after) => {
    const source = byPath.get(from), target = byPath.get(to);
    if (source && target) W.reorderStackTab(source.path, target.path, after,
      from.startsWith(':divider:'), to.startsWith(':divider:')).catch(error => toast(error.message, 'error'));
  } };
  menu(anchor, [
    ...(grouped ? [
      { header: `${members.length} abas na pilha` },
      ...members.flatMap((item) => {
        const key = ':divider:' + W.boardDir(item.path);
        const row = {
          label: item.title, tabColor: item.color, className: 'tab-stack-page', glyph: boardIconGlyph(item),
          hint: item.pinned ? 'Fixada' : W.boardDir(item.path) || '/',
          active: item === tab,
          run: () => activateBoard(item.path, true).then(focusCurrentTab),
          reorderKey: W.boardDir(item.path),
          context: () => stackTabActions(anchor, item, members),
        };
        if (!item.dividerBefore) return [row];
        byPath.set(key, item);
        return [{
          label: t('Separador de abas'), className: 'tab-stack-divider', reorderKey: key,
          tooltip: t('Arraste para mover. Clique com o botão direito para excluir.'),
          context: () => [{ label: t('Excluir'), icon: 'trash', run: () => W.toggleStackDivider(item.path) }],
        }, row];
      }),
      { sep: true },
      { label: t('Retirar esta aba da pilha'), run: () => W.unstackBoardTab(tab.path).then(focusCurrentTab) },
      { label: t('Desempilhar todas'), run: () => W.unstackBoardTab(tab.path, true).then(focusCurrentTab) },
    ] : []),
    ...(!grouped || !hoverRegion ? tabColorActions(tab) : []),
    closeTabAction(tab),
    favoriteAction(tab.path, anchor),
    { label: tab.pinned ? t('Desafixar guia') : t('Fixar guia'), icon: 'pin',
      run: () => W.toggleBoardTabPinned(tab.path).then(focusCurrentTab) },
    ...(canStack ? [{ label: t('Empilhar com…'), icon: 'group', run: () => chooseTabStack(anchor, members) }] : []),
  ], { ...options, className: ['tab-stack-menu', grouped && 'tab-stack-list',
    hoverRegion && 'tab-stack-hover'].filter(Boolean).join(' '), hoverRegion });
  if (grouped) $('.tab-stack-list').dataset.stack = tab.stack;
}

function animateTabTitle(tab) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const title = tab.querySelector('.board-tab-title');
  const distance = title.scrollWidth - title.clientWidth;
  if (distance <= 1) return;
  title.classList.add('scrolling');
  title.animate([
    { transform: 'translateX(0)', offset: 0 },
    { transform: 'translateX(0)', offset: .13 },
    { transform: `translateX(-${distance}px)`, offset: .58 },
    { transform: `translateX(-${distance}px)`, offset: .72 },
    { transform: 'translateX(0)', offset: 1 },
  ], { duration: Math.max(2300, distance * 36), iterations: Infinity, easing: 'linear' });
}

function stopTabTitle(tab) {
  const title = tab.querySelector('.board-tab-title');
  title.getAnimations().forEach((animation) => animation.cancel());
  title.classList.remove('scrolling');
}

function closeTabStackHover() {
  if ($('.tab-stack-hover')) closeMenu();
}

function renderBoardTabs(change) {
  const list = refs.tabs;
  const openStack = change?.stack && $('.tab-stack-list');
  const keepStack = change?.stack && (change.openStack || openStack?.dataset.stack === change.stack);
  const stackScroll = openStack?.scrollTop || 0;
  const stackOnHover = !change?.openStack && openStack?.classList.contains('tab-stack-hover');
  const tabScroll = list.scrollLeft;
  const keepFocus = list.contains(document.activeElement);
  const current = W.boardDir();
  const groups = W.boardTabGroups();
  const representatives = groups.map(W.lastUsedTab);
  const next = JSON.stringify([ws.root, ...groups.map((group, index) => [
    representatives[index].path, group.map(({ path, title, icon, pinned, color, dividerBefore }) => [path, title, icon, !!pinned, color, !!dividerBefore]),
  ])]);
  if (tabStructure !== next) {
    tabStructure = next;
    if (openStack || keepStack) closeMenu();
    else closeTabStackHover();
    list.replaceChildren(...representatives.map((tab, index) => {
      const i = ws.tabs.indexOf(tab);
      const members = groups[index];
      const grouped = members.length > 1;
      const draggable = !members.some((member) => member.pinned);
      const { path, title } = tab;
      const key = W.boardDir(path);
      const active = key === current;
      return h('div', { class: `board-tab${active ? ' active' : ''}`, role: 'presentation', 'data-tab-color': tab.color,
        onPointerenter(event) {
          if (tabDrag) return;
          const region = event.currentTarget;
          animateTabTitle(region);
          if (grouped && event.pointerType === 'mouse' && !$('.menu:not(.tab-stack-hover), .modal-back')) {
            openTabStack($('.board-tab-label', region), members, tab, region);
          } else if (!grouped) closeTabStackHover();
        },
        onPointerleave: ({ currentTarget }) => stopTabTitle(currentTarget),
        onDragover(event) {
          const mode = tabDropMode(event, members);
          if (!mode) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          clearTabDrop();
          tabDropTarget = event.currentTarget;
          tabDropTarget.dataset.tabDrop = mode;
        },
        onDragleave(event) {
          if (tabDropTarget === event.currentTarget && !tabDropTarget.contains(event.relatedTarget)) clearTabDrop();
        },
        onDrop(event) {
          const mode = tabDropMode(event, members);
          if (!mode) return;
          event.preventDefault();
          const source = tabDrag.tab;
          clearTabDrag();
          const move = mode === 'stack' ? W.stackBoardTabs(source.path, path, { showStack: true })
            : W.reorderTabGroup(source.path, path, mode === 'after');
          move.catch((error) => toast(error.message || String(error), 'error'));
        },
        onContextmenu: (event) => {
          event.preventDefault();
          openTabStack(event.currentTarget.querySelector('.board-tab-label'), members, tab);
        },
      },
        grouped ? h('span', { class: 'board-tab-count', 'aria-hidden': 'true' }, members.length) : null,
        h('button', {
          class: 'board-tab-icon', tabindex: active ? 0 : -1, title: t('Alterar ícone da página'), 'aria-label': t('Alterar ícone de {title}', { title }),
          onClick: ({ currentTarget }) => editBoardIcon(tab, currentTarget),
        }, boardIconGlyph(tab)),
        h('button', {
          id: `board-tab-${i}`, class: 'board-tab-label', role: 'tab', dataset: { index: i },
          draggable: draggable ? 'true' : undefined,
          onDragstart: draggable && ((event) => {
            const element = event.currentTarget.closest('.board-tab');
            tabDrag = { tab, grouped, element };
            closeTabStackHover();
            stopTabTitle(element);
            element.dataset.tabDragging = '';
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData(TAB_DRAG_TYPE, key);
          }),
          onDragend: draggable && clearTabDrag,
          'aria-selected': String(active), 'aria-controls': 'viewport', tabindex: active ? 0 : -1,
          title: key ? `${title} · ${key}/` : title,
          'aria-haspopup': grouped ? 'menu' : undefined,
          'aria-label': grouped ? t('{title}, {count} abas na pilha', { title, count: members.length }) : undefined,
          onClick: () => {
            closeTabStackHover();
            activateBoard(path, true);
          },
          onKeydown(event) {
            if (!isContextKey(event) && (!grouped || event.key !== 'ArrowDown')) return;
            event.preventDefault();
            event.stopPropagation();
            openTabStack(event.currentTarget, members, tab);
          },
        }, h('span', { class: 'board-tab-title-clip' }, h('span', { class: 'board-tab-title' }, title))),
        tab.pinned ? h('button', {
          class: 'board-tab-close board-tab-pin', tabindex: -1, title: t('Guia fixada · Desafixar'),
          'aria-label': t('Desafixar guia {title}', { title }), html: icon('pin', 15),
          onClick: () => W.toggleBoardTabPinned(path).then(focusCurrentTab),
        }) : (ws.tabs.length > 1 || path.length) ? h('button', {
          class: 'board-tab-close', tabindex: -1, title: t('Fechar aba'), 'aria-label': t('Fechar aba {title}', { title }),
          html: icon('x', 14), onClick: () => closeBoardTab(path),
        }) : null);
    }));
  } else {
    for (const [i, tab] of [...list.children].entries()) {
      const active = W.boardDir(representatives[i].path) === current;
      const label = tab.querySelector('.board-tab-label');
      tab.classList.toggle('active', active);
      tab.querySelector('.board-tab-icon').tabIndex = label.tabIndex = active ? 0 : -1;
      label.setAttribute('aria-selected', String(active));
    }
  }
  const selected = list.querySelector('[aria-selected="true"]');
  if (selected) {
    $('#viewport').setAttribute('aria-labelledby', selected.id);
    if (keepFocus) selected.focus({ preventScroll: true });
    if (!keepStack && !change?.reorderedGroups) showCurrentTab();
  }
  if (keepStack || change?.reorderedGroups) list.scrollLeft = tabScroll;
  if (keepStack) {
    const index = groups.findIndex((group) => group.length > 1 && group[0].stack === change.stack);
    const region = list.children[index];
    if (region) {
      openTabStack($('.board-tab-label', region), groups[index], representatives[index], stackOnHover ? region : undefined);
      $('.tab-stack-list').scrollTop = stackScroll;
    }
  }
}

function keepButtonActivation(e) {
  if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
}

function onTabKey(e) {
  keepButtonActivation(e);
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !e.target.matches('[role="tab"]')) return;
  const order = [...refs.tabs.querySelectorAll('[role="tab"]')];
  const i = order.indexOf(e.target);
  const count = order.length;
  let next;
  switch (e.key) {
    case 'ArrowLeft': next = (i + count - 1) % count; break;
    case 'ArrowRight': next = (i + 1) % count; break;
    case 'Home': next = 0; break;
    case 'End': next = count - 1; break;
    case 'Delete': closeBoardTab(ws.tabs[Number(e.target.dataset.index)].path); break;
    default: return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (next !== undefined) activateBoard(ws.tabs[Number(order[next].dataset.index)].path, true);
}

const saveStates = {
  saved: ['Salvo', 'Todas as alterações da página foram salvas.'],
  saving: ['Salvando', 'O app está gravando as alterações.'],
  pending: ['Pendente', 'A página tem alterações ainda não salvas.'],
  error: ['Erro ao salvar', 'O app tentou gravar as alterações e encontrou um erro.'],
  syncing: ['Sincronizando', 'O app está fazendo backup ou transferindo dados da nuvem.'],
};
let backupActive = false;

function buildSaveStatus() {
  refs.saveDot = h('span', { class: 'dot', 'aria-hidden': 'true' });
  refs.saveDetail = h('p', { class: 'save-current', role: 'status' });
  const colors = { saved: 'Verde', saving: 'Amarelo', pending: 'Cinza', error: 'Vermelho', syncing: 'Roxo' };
  const rows = Object.entries(saveStates).map(([state, [label, help]]) => h('li', { 'data-status': state },
    h('span', { class: 'dot', 'data-state': state, 'aria-hidden': 'true' }),
    h('div', {}, h('strong', {}, t(colors[state]) + ' · ' + t(label)), h('p', {}, t(help)))));
  const popover = h('section', { id: 'save-status-popover', class: 'save-status-popover',
    popover: 'auto', 'aria-label': t('Legenda de status') }, refs.saveDetail, h('ul', {}, rows));
  const button = h('button', { class: 'save', id: 'save-state', type: 'button',
    popovertarget: popover.id, 'aria-label': t('Status'), onKeydown: keepButtonActivation,
    onClick({ currentTarget }) {
      closeMenu();
      const box = currentTarget.getBoundingClientRect();
      popover.style.top = box.bottom + 7 + 'px';
      popover.style.right = Math.max(8, window.innerWidth - box.right) + 'px';
    } }, refs.saveDot, h('span', {}, t('Status')));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !popover.matches(':popover-open')) return;
    event.preventDefault();
    event.stopPropagation();
    popover.hidePopover();
    button.focus({ preventScroll: true });
  }, true);
  refs.saveButton = button;
  return h('div', { class: 'save-slot' }, button, popover);
}

function renderSave(state) {
  const draft = Boolean(ws.syncedDraft);
  if (draft) state = 'pending';
  else if (backupActive && state !== 'error') state = 'syncing';
  const detail = draft ? t('Rascunho do grupo sincronizado')
    : state === 'error' && ws.saveError ? ws.saveError : t(saveStates[state][0]);
  refs.saveDot.dataset.state = state;
  refs.saveButton.title = detail;
  refs.saveButton.setAttribute('aria-description', detail);
  if (refs.saveDetail.textContent !== detail) refs.saveDetail.textContent = detail;
}

function renderHistory() {
  refs.undo.disabled = !W.canUndo();
  refs.redo.disabled = !W.canRedo();
}

async function renameWorkspace() {
  const name = await askText(t('Nome do workspace'), { initial: ws.settings.name, okLabel: t('Renomear') });
  if (!name || name === ws.settings.name) return;
  try { await W.saveSettings({ name }); }
  catch (error) { toast(error.message || String(error), 'error'); }
}

async function openWorkspaceMenu(anchor) {
  const { recents } = await W.readRecents();
  const others = [...new Set(recents)].filter(path => path !== ws.root);
  const displayPath = path => path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');
  menu(anchor, [
    { header: t('Workspace') },
    { label: ws.settings.name, icon: 'check', active: true, className: 'workspace-current',
      hint: h('span', { html: icon('edit', 16), 'aria-label': t('Renomear workspace…') }),
      tooltip: ws.settings.name + '\n' + t('Renomear workspace…'), run: renameWorkspace },
    ...others.map(path => {
      const name = W.workspaceLabel(path), folder = displayPath(path);
      return { label: name, hint: h('bdi', { dir: 'ltr' }, folder), tooltip: name + '\n' + folder, className: 'workspace-recent', icon: 'folder',
        run: () => switchWorkspace(path).catch(error => toast(error.message || String(error), 'error')) };
    }),
    { sep: true },
    { label: t('Objetos do workspace'), icon: 'note', run: () => showObjects(anchor) },
    { label: t('Lixeira'), icon: 'trash', run: () => showObjects(anchor, 'trash') },
    { label: t('Limpar mídia sem referências…'), icon: 'trash', run: () => confirmMediaCleanup() },
    { sep: true },
    ...(isTauri ? [
      { label: t('Novo workspace…'), icon: 'plus', run: createWorkspace },
      { label: t('Abrir pasta…'), icon: 'folder', run: () => pickWorkspace() },
    ] : []),
    { label: t('Renomear workspace…'), icon: 'edit', run: renameWorkspace },
    ...(isTauri ? [{ label: t('Mostrar pasta no sistema'), icon: 'share', run: () => api.reveal(ws.root) }] : []),
  ], { className: 'workspace-menu', keyboard: true });
}

function confirmMediaCleanup() {
  const dialog = modal({ title: t('Limpar mídia sem referências') });
  const cancel = h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar'));
  const clean = h('button', { class: 'btn danger', onClick: async () => {
    clean.disabled = true;
    try {
      const count = await W.cleanUnusedMedia();
      dialog.close();
      toast(count ? t('{count} arquivo(s) sem referência removido(s).', { count }) : t('Nenhum arquivo sem referência.'));
    } catch (error) { toast(error.message || String(error), 'error'); clean.disabled = false; }
  } }, t('Limpar'));
  dialog.body.append(h('p', {}, t('Remove do acervo os arquivos sem vínculo com páginas, grupos, histórico ou lixeira.')),
    h('div', { class: 'modal-actions' }, cancel, clean));
  cancel.focus();
}

function showObjects(anchor, mode) {
  openObjects({ anchor, mode, onLocate: async ({ card, path }) => {
    await W.openBoard(path, { existingOnly: true });
    C.select([card.id]);
    if (card.type !== 'arrow') C.centerOn(card.id);
  } });
}

async function createWorkspace() {
  const name = await askText(t('Novo workspace…'), { placeholder: t('Nome do workspace'), okLabel: t('Escolher local…') });
  if (name) await pickWorkspace(name);
}

async function pickWorkspace(name = null) {
  try {
    await W.flushNavigation();
    if (ws.syncedDraft) throw new Error(t('Aplique ou cancele a edição do grupo primeiro.'));
    const path = await api.pickFolder(name);
    if (path) await switchWorkspace(path);
  } catch (error) { toast(error.message || String(error), 'error'); }
}

let switchingWorkspace = false;

export async function switchWorkspace(path) {
  if (switchingWorkspace || path === ws.root) return;
  switchingWorkspace = true;
  try {
    await W.flushNavigation();
    if (ws.syncedDraft) throw new Error(t('Aplique ou cancele a edição do grupo primeiro.'));
    await W.flushBoardTasks();
    await W.flush();
    if (ws.dirty || ws.saveState === 'error') throw new Error(t('Não foi possível salvar a página atual.'));
    await W.flushTabSession();
    await flushActivity();
    await W.flushLogs();
    await W.rememberWorkspace(path);
    location.reload();
  } catch (error) {
    switchingWorkspace = false;
    throw error;
  }
}

// =============================================================== exportar

function download(name, text) {
  downloadFile(name, text instanceof Blob ? text : new Blob([text], { type: 'text/markdown;charset=utf-8' }));
}

const pageImageTitles = {
  save: { png: 'Exportar página como PNG', webp: 'Exportar página como WebP' },
  copy: { png: 'Copiar captura', webp: 'Copiar imagem WebP' },
};

function openPageImageDialog(anchor, action, format) {
  const board = ws.board;
  const copying = action === 'copy';
  const webp = format === 'webp';
  const formatName = webp ? 'WebP' : 'PNG';
  const name = (slugify(board.title).slice(0, 100) || 'pagina') + '.' + format;
  let closed = false;
  const dialog = modal({ title: t(pageImageTitles[action][format]), trapFocus: true, onClose() {
    closed = true;
    anchor.focus({ preventScroll: true });
  } });
  const background = h('select', { class: 'field', id: 'page-image-background' },
    h('option', { value: 'grid' }, t('Grade do app')),
    h('option', { value: 'transparent' }, t('Transparente')));
  const status = h('p', { class: 'muted small', role: 'status' });

  async function capture() {
    await W.flushBoardTasks();
    if (closed || ws.board !== board) throw new Error(t('Abra a página que deseja capturar.'));
    return pageImage(board, $('#world-scale'), ws.settings, { background: background.value, mime: 'image/' + format });
  }

  const label = copying ? t('Copiar') : isTauri ? t('Salvar como…') : t('Baixar {format}', { format: formatName });
  const submit = h('button', { class: 'btn primary', async onClick() {
    submit.disabled = background.disabled = true;
    status.textContent = t('Preparando imagem…');
    try {
      if (copying && !api.copyImage) {
        if (!navigator.clipboard?.write || !globalThis.ClipboardItem) {
          throw new Error(t('A área de transferência não está disponível.'));
        }
        const image = capture();
        const png = webp ? image.then((blob) => clipboardImagePng(blob)) : image;
        const formats = { 'image/png': png };
        if (webp && ClipboardItem.supports?.('web image/webp')) formats['web image/webp'] = image;
        await navigator.clipboard.write([new ClipboardItem(formats)]);
      } else {
        const image = await capture();
        if (closed) return;
        if (copying) await api.copyImage(image);
        else if (isTauri) {
          status.textContent = t('Escolha onde salvar a imagem.');
          if (!await api.savePageImage(name, image)) {
            status.textContent = '';
            return;
          }
        } else download(name, image);
      }
      if (copying) toast(t('Imagem copiada.'));
      else if (isTauri) toast(t('{format} salvo.', { format: formatName }));
      dialog.close();
    } catch (error) {
      status.textContent = (copying ? t('Não foi possível copiar.') : t('Não foi possível exportar.')) + ' ' + (error.message || error);
    } finally {
      if (!closed) {
        submit.disabled = background.disabled = false;
        submit.focus({ preventScroll: true });
      }
    }
  } }, label);
  dialog.body.append(h('label', { for: 'page-image-background' }, t('Fundo')), background, status,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar')), submit));
  background.focus();
}

const codePreviewLimit = 256 * 1024;

function sharePageCode() {
  const path = [...ws.path];
  const title = ws.board.title;
  const controller = new AbortController();
  const dialog = modal({ title: t('Compartilhar página por código'), wide: true, trapFocus: true,
    className: 'page-sharing', onClose: () => controller.abort() });
  const status = h('p', { class: 'muted', role: 'status' }, t('Preparando a página…'));
  const field = h('textarea', { class: 'field mono', 'aria-label': t('Código da página'), readonly: true, hidden: true, spellcheck: 'false' });
  let code;
  const copy = h('button', { class: 'btn primary', disabled: true, async onClick() {
    copy.disabled = true;
    try {
      // Pass the promise to the clipboard immediately so large codes do not
      // have to be read into a textarea or lose the click's activation.
      if (field.hidden && navigator.clipboard.write && globalThis.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': code })]);
      } else await navigator.clipboard.writeText(field.hidden ? await code.text() : field.value);
      status.textContent = t('Código copiado.');
    } catch {
      if (!field.hidden) {
        field.focus();
        field.select();
        status.textContent = t('Código selecionado. Use Ctrl+C para copiar.');
      } else status.textContent = t('Não foi possível copiar. Use Baixar código para salvar o arquivo.');
    } finally { copy.disabled = false; }
  } }, t('Copiar código'));
  const file = h('button', { class: 'btn', disabled: true,
    onClick: () => download((slugify(title) || 'pagina') + '.tela.txt', code) }, t('Baixar código'));
  dialog.body.append(status, field, h('div', { class: 'modal-actions' }, file, copy));
  (async () => {
    try {
      await W.flushBoardTasks();
      await W.flush();
      if (ws.saveState === 'error') throw new Error(t('Salve a página antes de compartilhar.'));
      code = await exportPageCode(path, { asBlob: true, signal: controller.signal });
      if (code.size <= codePreviewLimit) {
        field.value = await code.text();
        field.hidden = false;
      }
      copy.disabled = file.disabled = false;
      status.textContent = t('Código pronto. Copie ou baixe o arquivo para importar a página no Anvil Space.');
    } catch (error) { if (!controller.signal.aborted) status.textContent = error.message || String(error); }
  })();
}

function importSharedPage() {
  const parent = [...ws.path];
  const at = C.viewportCenterWorld();
  const title = ws.board.title;
  const controller = new AbortController();
  let committing = false, staged;
  const dialog = modal({ title: t('Importar página por código'), wide: true, trapFocus: true,
    className: 'page-sharing', canClose: () => !committing, onClose: () => controller.abort() });
  const hint = h('p', { class: 'muted' }, t('A página será criada dentro de “{title}”.', { title }));
  const field = h('textarea', { class: 'field mono', 'aria-label': t('Código da página'), spellcheck: 'false', placeholder: t('Cole o código aqui…') });
  const status = h('p', { class: 'muted', role: 'status' });
  const clear = h('button', { type: 'button', class: 'btn', hidden: true, onClick() {
    staged = null;
    clear.hidden = true;
    field.hidden = false;
    field.focus();
    status.textContent = '';
  } }, t('Limpar código'));

  function stage(input, label) {
    if ((typeof input === 'string' ? input.length : input.size) > codeInputLimit) throw new Error(t('O arquivo de código é grande demais.'));
    staged = input;
    field.value = '';
    field.hidden = true;
    clear.hidden = false;
    status.textContent = label;
    submit.focus();
  }
  field.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (text.length <= codePreviewLimit) return;
    event.preventDefault();
    try { stage(text, t('Código colado.')); }
    catch (error) { status.textContent = error.message; }
  });

  const file = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': t('Arquivo do código'), hidden: true,
    onChange: () => {
      try {
        const selected = file.files[0];
        if (selected) stage(selected, t('Arquivo selecionado · {name}', { name: selected.name }));
      } catch (error) { status.textContent = error.message || String(error); }
      finally { file.value = ''; }
    },
  });
  const openFile = h('button', { type: 'button', class: 'btn', onClick: () => file.click() }, t('Carregar arquivo'));
  const submit = h('button', { type: 'button', class: 'btn primary', async onClick() {
    submit.disabled = openFile.disabled = clear.disabled = field.readOnly = true;
    status.textContent = t('Validando código…');
    try {
      const path = await importPageCode(staged ?? field.value, parent, at, {
        signal: controller.signal,
        onProgress(message) { committing = true; status.textContent = message; },
      });
      committing = false;
      dialog.close();
      await activateBoard(path, true);
      toast(t('Página importada.'));
    } catch (error) {
      committing = false;
      if (controller.signal.aborted) return;
      status.textContent = error.message || String(error);
      submit.disabled = openFile.disabled = clear.disabled = field.readOnly = false;
    }
  } }, t('Importar página'));
  dialog.body.append(hint, field, status, file, h('div', { class: 'modal-actions' }, clear, openFile, submit));
  field.focus();
}

function openExportMenu(anchor) {
  menu(anchor, [
    { label: t(pageImageTitles.copy.png), icon: 'copy', run: () => openPageImageDialog(anchor, 'copy', 'png') },
    { label: t(pageImageTitles.copy.webp), icon: 'copy', run: () => openPageImageDialog(anchor, 'copy', 'webp') },
    { label: t(pageImageTitles.save.png), icon: 'image', run: () => openPageImageDialog(anchor, 'save', 'png') },
    { label: t(pageImageTitles.save.webp), icon: 'image', run: () => openPageImageDialog(anchor, 'save', 'webp') },
    { sep: true },
    { label: t('Compartilhar página por código'), icon: 'copy', run: sharePageCode },
    { label: t('Importar página por código'), icon: 'doc', run: importSharedPage },
    { sep: true },
    ...(isTauri ? [{ label: t('Exportar página com mídias (.zip)'), icon: 'share', run: async () => {
      try {
        const path = ws.path;
        const title = ws.board.title;
        await W.flushBoardTasks();
        await W.flush();
        if (ws.saveState === 'error') throw new Error(t('Salve a página antes de exportar.'));
        if (await api.savePageZip(`${slugify(title).slice(0, 100)}.zip`, await pagePackageEntries(path))) {
          toast(t('ZIP salvo.'));
        }
      } catch (error) { toast(t('Não foi possível exportar: {error}', { error: error.message || error }), 'error'); }
    } }] : []),
    { label: t('Baixar esta página (.md)'), icon: 'doc', run: () => download(`${slugify(ws.board.title)}.md`, serializeBoard(ws.board)) },
    { label: t('Copiar página como Markdown'), icon: 'copy', run: async () => { try { await navigator.clipboard.writeText(serializeBoard(ws.board)); toast(t('Copiado.')); } catch { toast(t('Não foi possível copiar.'), 'error'); } } },
    { sep: true },
    { label: t('Ver log de hoje'), icon: 'note', run: async () => { await W.flushLogs(); openDocModal({ path: `logs/${nowParts().date}.md`, readonly: true, title: t('Log de hoje') }); } },
    ...(isTauri ? [{ label: t('Mostrar pasta no sistema'), icon: 'folder', run: () => api.reveal(ws.root) }] : []),
  ], { align: 'right' });
}

// =============================================================== busca

export function openSearch() {
  if (ws.syncedDraft) return;
  showSearch(goToHit);
}

async function revealSyncedReference(path) {
  const syncId = path[0].slice(1);
  const current = { path: ws.path, cards: ws.board.cards };
  const references = ({ cards }) => cards.find((card) => card.type === 'synced' && card.props.syncId === syncId);
  const host = references(current) ? current : (await W.listBoards({ includeCards: true })).find(references);
  if (!host) throw new Error(t('Nenhuma referência deste grupo está disponível nas páginas do workspace.'));
  await W.openBoard(host.path, { existingOnly: true });
  refs.graph.close(false);
  revealCard(references(ws.board));
}

function revealCard(card) {
  if (!card) return;
  C.select([card.id]);
  C.centerOn(card.id);
}

async function revealDocumentInPage(path, options) {
  const card = ws.board.cards.find((item) => item.type === 'doc' && (W.validTopicId(item.props.topicId)
    ? W.topicFile(item.props.topicId) === path : W.join(ws.path, item.props.ref) === path));
  if (card) {
    revealCard(card);
    if (await C.revealDocument(card.id, options)) return;
  }
  await openDocModal({ path, ...options });
}

async function goToHit(hit) {
  const { kind, board, name, topicId } = searchLocation(hit.path);
  if (topicId) return revealDocumentInPage(hit.path, { line: hit.line });
  if (isSyncedPath(board) && (kind === 'page' || kind === 'document')) {
    await revealSyncedReference(board);
    if (kind === 'document') await openDocModal({ path: hit.path });
    return;
  }
  if (kind === 'page') {
    let cardId = hit.cardId;
    let cardIndex = -1;
    if (!cardId) parseBoard(await api.readText(hit.path), (card, first, last, index) => {
      if (hit.line >= first && hit.line <= last) { cardId = card.id; cardIndex = index; }
    });
    await W.openBoard(board, { existingOnly: true });
    refs.graph.close(false);
    revealCard(W.findCard(cardId) || ws.board.cards[cardIndex]);
  } else if (kind === 'document') {
    await W.openBoard(board, { existingOnly: true });
    refs.graph.close(false);
    await revealDocumentInPage(hit.path, { line: hit.line });
  } else await openDocModal({ path: hit.path, readonly: true, title: name });
}

async function openBacklink(hit) {
  if (isSyncedPath(hit.path)) {
    await revealSyncedReference(hit.path);
    if (hit.kind === 'document') return openDocModal({ path: hit.file, linkIndex: hit.linkIndex });
    return;
  }
  await W.openBoard(hit.path, { existingOnly: true });
  refs.graph.close(false);
  if (hit.kind === 'document') return revealDocumentInPage(hit.file, { linkIndex: hit.linkIndex });
  revealCard(W.findCard(hit.cardId) || ws.board.cards[hit.cardIndex]);
}

// =============================================================== documento

export async function openDocModal({ card = null, path = null, readonly = false, title = '', sourceId = ws.board?.meta.syncSourceId, linkIndex } = {}) {
  const topicId = card?.props.topicId || (path && searchLocation(path).topicId);
  const full = topicId ? W.topicFile(topicId) : card ? W.docFullPath(card.props.ref) : path;
  let doc;
  try { doc = await W.readDoc(full); } catch (e) { toast(t('Não foi possível abrir: {error}', { error: e }), 'error'); return; }
  let dirty = false;
  let visualEditor;
  const status = h('span', { class: 'muted small' }, readonly ? t('somente leitura') : t('Salvo'));
  const save = async () => {
    if (!dirty || readonly) return;
    dirty = false;
    status.textContent = t('Salvando…');
    try {
      const next = { ...doc, title: titleInput.value, text: visualEditor?.source ?? ta.value };
      if (topicId) await W.writeTopic(topicId, next);
      else await W.writeDoc(full, next);
      status.textContent = t('Salvo');
    } catch (e) { status.textContent = t('Erro ao salvar'); dirty = true; W.log('error', `doc ${full}: ${e}`); }
  };
  const later = debounce(save, 600);
  let formatting;
  const m = modal({ title: '', wide: true, className: 'doc', onClose: async () => {
    formatting?.dispose();
    visualEditor?.dispose();
    later.cancel();
    await save();
  } });
  const titleInput = h('input', { class: 'doc-title', value: doc.title || title, placeholder: t('Título'), readonly });
  const ta = h('textarea', { class: 'doc-text mono', spellcheck: 'false', readonly, placeholder: t('Escreva em Markdown…') });
  ta.value = doc.text;
  const preview = h('div', { class: 'md doc-preview' });
  const paint = () => { preview.innerHTML = renderMarkdown(visualEditor?.source ?? ta.value) || '<p class="placeholder">' + t('Pré-visualização') + '</p>'; };
  paint();
  const touch = () => { dirty = true; status.textContent = t('Editando…'); paint(); later(); };
  ta.addEventListener('input', touch);
  titleInput.addEventListener('input', () => {
    dirty = true; later();
    if (card) {
      const c = W.findCard(card.id);
      if (c) { c.body = titleInput.value; W.commit('renomear documento'); }
    }
  });
  preview.addEventListener('click', (e) => {
    const target = e.target.closest('a[data-wiki], a[data-ext]');
    if (!target) return;
    e.preventDefault();
    if (!target.dataset.wiki) { api.openUrl(target.getAttribute('href')); return; }
    const boardPath = card ? ws.path : W.splitPath(full).slice(0, -2);
    followFolderLink(target.dataset.wiki, boardPath, { anchor: target, sourceId, beforeOpen: async () => {
      await save();
      if (dirty) throw new Error(t('Salve o documento antes de abrir a página.'));
      m.close();
    } }).catch((error) => toast(error.message || String(error), 'error'));
  });
  m.head.replaceWith(h('div', { class: 'doc-head' }, titleInput, status));
  m.body.append(h('div', { class: 'doc-split' }, ta, preview));
  if (!readonly) {
    if (!ws.settings.showMarkdownSource) visualEditor = enhanceVisualEditor(ta);
    enhancePageLinks(ta);
    formatting = enhanceTextFormat(ta, { visualEditor });
  }
  setTimeout(() => {
    const link = preview.querySelectorAll('a[data-wiki]')[linkIndex];
    if (!link) { ta.focus(); return; }
    link.classList.add('reference-target');
    link.scrollIntoView({ block: 'center' });
    link.focus({ preventScroll: true });
  }, 30);
}

// =============================================================== configurações

let settingsCategory = 0;

function openSettings() {
  if (ws.syncedDraft) return;
  const m = modal({ title: t('Configurações'), full: true, className: 'settings', canClose: () => !isInstallingUpdate(), onClose: () => refs.gear?.focus() });
  const content = h('div', { class: 'settings-content', id: 'settings-content' });
  const row = (label, desc, control) => {
    if (control.matches('select, [role=switch]')) control.setAttribute('aria-label', label);
    return h('div', { class: 'row' }, h('div', { class: 'row-l' }, h('div', { class: 'row-t' }, label),
      desc ? h('div', { class: 'row-d' }, desc) : null), h('div', { class: 'row-c' }, control));
  };
  const toggle = (key, label) => {
    const b = h('button', { class: `switch${ws.settings[key] ? ' on' : ''}`, role: 'switch',
      'aria-label': label, 'aria-checked': String(!!ws.settings[key]) });
    b.addEventListener('click', async () => {
      await W.saveSettings({ [key]: !ws.settings[key] });
      b.classList.toggle('on', ws.settings[key]);
      b.setAttribute('aria-checked', String(!!ws.settings[key]));
    });
    return b;
  };
  const select = (key, opts, parse = (v) => v) => {
    const selected = key === 'tabWidth' ? tabWidth() : ws.settings[key];
    const s = h('select', { class: 'field sm' }, opts.map(([v, l]) => h('option', { value: v, selected: String(selected) === String(v) }, l)));
    s.addEventListener('change', async () => { await W.saveSettings({ [key]: parse(s.value) }); applyTheme(); });
    return s;
  };

  const plugins = pluginState.list;
  const storage = workspaceStorageSettings();
  const versionLabel = () => h('span', { class: 'settings-version muted' }, isTauri ? t('Versão…') : t('Modo navegador'));
  const version = versionLabel(), aboutVersion = versionLabel();
  if (isTauri) {
    const showVersion = (label) => { version.textContent = aboutVersion.textContent = label; };
    window.__TAURI__.app.getVersion()
      .then((value) => showVersion(t('Versão {value}', { value })))
      .catch(() => showVersion(t('Versão indisponível')));
  }
  const brand = h('div', { class: 'settings-brand' },
    h('img', { src: './data/anvil-space.png', width: 64, height: 64, alt: '' }),
    h('strong', {}, 'Anvil Space'),
    version);
  const workspaceLabel = h('span', { title: ws.settings.name }, ws.settings.name);
  content.append(
    h('section', {}, h('h3', {}, t('Workspace')), brand,
      row(t('Nome'), null, h('div', { class: 'workspace-rename' },
        workspaceLabel,
        h('button', { type: 'button', class: 'btn', onClick: async () => {
          await renameWorkspace();
          workspaceLabel.textContent = workspaceLabel.title = ws.settings.name;
        } }, t('Renomear')))),
      row(t('Pasta'), t('Páginas, documentos, mídias, logs e Anvil Mods ficam nesta pasta.'), h('code', { class: 'path' }, ws.root)),
      isTauri ? row(t('Abrir no sistema'), null, h('button', { class: 'btn', onClick: () => api.reveal(ws.root) }, t('Mostrar pasta'))) : null,
      storage.panel),
    h('section', {}, h('h3', {}, t('Canvas')),
      row(t('Mostrar grade'), null, toggle('showGrid')),
      row(t('Alinhar à grade'), null, toggle('snap')),
      row(t('Encaixar cards'), t('Alinha bordas e centros e move cards que se encostam. Segure Alt antes de arrastar para mover apenas a seleção.'), toggle('snapCards')),
      row(t('Tamanho da grade'), null, select('grid', [[12, '12 px'], [24, '24 px'], [48, '48 px']], Number)),
      row(t('Roda do mouse dá zoom'), t('Desligado: a roda move o canvas e Ctrl+roda dá zoom.'), toggle('scrollZoom'))),
    h('section', {}, h('h3', {}, t('Aparência')),
      appearanceStyles(),
      row(t('Mostrar ícone do Space no banner'), null, toggle('showBannerIcon')),
      isTauri ? windowBarSettings(row) : null,
      row(t('Largura das abas'), null, select('tabWidth', TAB_WIDTHS.map((width) => [width, `${width} px`]), Number))),
    h('section', {}, h('h3', {}, t('Editor')),
      row(t('Mostrar fonte Markdown'), t('Exibe a sintaxe de formatação durante a edição.'),
        toggle('showMarkdownSource', t('Mostrar fonte Markdown'))),
      row(t('Seleção de texto em alto contraste'), t('Mantém o trecho selecionado visível sobre fundos coloridos.'),
        toggle('contrastTextSelection', t('Seleção de texto em alto contraste')))),
    h('section', {}, h('h3', {}, t('Anvil Mods')),
      h('p', { class: 'muted small' }, t('Anvil Mods são plugins de terceiros. Coloque o manifesto plugin.json em uma subpasta de plugins/ e recarregue (Ctrl+R).')),
      plugins.length
        ? h('div', { class: 'plist' }, plugins.map((p) => h('div', { class: 'plugin' },
          h('div', {}, h('b', {}, p.name), p.version ? h('span', { class: 'muted' }, ` v${p.version}`) : null, p.description ? h('div', { class: 'row-d' }, p.description) : null, p.error ? h('div', { class: 'err small' }, p.error) : null),
          h('div', { class: 'plugin-actions' },
            h('span', { class: `badge ${p.status}` }, {
              ok: t('ativo'), disabled: t('desligado'), error: t('erro'), legacy: t('formato antigo · requer migração'),
            }[p.status])))))
        : h('div', { class: 'muted small' }, t('Nenhum mod instalado.')),
      h('div', { class: 'modal-actions left' }, h('button', { class: 'btn', onClick: () => commands.get('reload')?.run() }, t('Recarregar agora')))),
    shortcutSettings(),
  );
  const spelling = spellingSettings();
  const backup = backupSettings(switchWorkspace);
  content.append(backup.panel, mcpSettings(row(t('Som de atividade do MCP'),
    t('Tocar um som quando uma operação do MCP começar.'), toggle('mcpSound'))), spelling.panel,
    h('section', {}, h('h3', {}, t('Sobre')), aboutVersion, appUpdateSettings(),
      row(t('Feedback'), t('O formulário público abre no GitHub. Use dados de exemplo.'),
        h('button', { class: 'btn', type: 'button',
          onClick: () => api.openUrl('https://github.com/Astrojorn/anvil-space-public/issues/new/choose') }, t('Enviar feedback')))));
  mountSettingsNavigation(m, content, settingsCategory, (index, searching) => {
    if (!searching) settingsCategory = index;
    if (!spelling.panel.hidden) spelling.open();
    if (!backup.panel.hidden) backup.open();
    if (index === 0 && !storage.panel?.hidden) storage.open();
  });
}

// =============================================================== zoom

function buildZoom() {
  const z = $('#zoombar');
  refs.zoomLabel = h('button', { class: 'zoom-label', title: t('Voltar a 100%'), onClick: () => C.resetZoom() }, '100%');
  z.replaceChildren(
    h('button', { class: 'icon-btn', title: t('Reduzir'), html: icon('minus', 18), onClick: () => C.zoomBy(1 / 1.2) }),
    refs.zoomLabel,
    h('button', { class: 'icon-btn', title: t('Ampliar'), html: icon('plus', 18), onClick: () => C.zoomBy(1.2) }),
    h('button', { class: 'icon-btn', title: t('Ajustar à tela (Ctrl+1)'), html: icon('fit', 18), onClick: () => C.fitToContent() }),
  );
}

// =============================================================== init

export function initUI() {
  initScratchpadDrop($('#viewport'));
  refs.toolbar = $('#toolbar');
  refs.tabs = $('#board-tabs');
  refs.tabs.addEventListener('keydown', onTabKey);
  refs.tabs.addEventListener('scroll', closeTabStackHover);
  buildTopbar();
  new ResizeObserver(showCurrentTab).observe(refs.tabs);
  buildToolbar();
  buildZoom();
  initBoardOutline();
  initWorkspacePanel(refs.toolbar, {
    async openPage(page, cardId) {
      refs.graph.close(false);
      if (ws.board?.id !== page.id) await W.openBoard(page.path, { existingOnly: true });
      if (cardId && W.findCard(cardId)) { C.select([cardId]); C.centerOn(cardId); }
    },
    renameSpace: renameCurrentBoard,
    workspaces: isTauri ? { rename: renameWorkspace, open: switchWorkspace, pick: () => pickWorkspace(), create: createWorkspace } : null,
  });
  renderSave(ws.saveState);
  renderHistory();

  const rebuild = debounce(buildToolbar, 30);
  bus.on('registry:changed', rebuild);
  bus.on('plugins:loaded', rebuild);
  bus.on('tool:changed', (id) => {
    const tool = tools.get(id);
    for (const b of refs.toolbar.querySelectorAll('.tool[data-tool]')) b.classList.toggle('on', b.dataset.tool === (tool?.toolbarGroup || id));
    if (tool?.toolbarGroup === 'metadata' && metadataTool !== id) {
      metadataTool = id;
      const button = refs.toolbar.querySelector('[data-tool="metadata"]');
      if (button) button.innerHTML = icon(tool.icon, 22);
    }
    const lineTool = refs.toolbar.querySelector('[data-tool="arrow"]');
    if (lineTool && lineTool.dataset.variant !== C.state.lineVariant) {
      lineTool.dataset.variant = C.state.lineVariant;
      lineTool.innerHTML = icon(LINE_TOOLS[C.state.lineVariant].icon, 22);
    }
    refs.toolbar.querySelector('[data-more-tools]')?.classList.toggle('on', !!tools.get(id)?.menu);
  });
  bus.on('save:state', renderSave);
  bus.on('backup:transfer', (active) => { backupActive = active; renderSave(ws.saveState); });
  bus.on('history:changed', renderHistory);
  bus.on('synced:editing', renderSyncedEditor);
  bus.on('board:opened', renderTopbar);
  bus.on('board:titled', renderTopbar);
  bus.on('tabs:changed', renderBoardTabs);
  bus.on('board:icon-changed', renderTopbar);
  bus.on('settings:changed', () => {
    applyTheme();
    renderTopbar();
    const name = document.querySelector('.workspace-rename span');
    if (name) name.textContent = name.title = ws.settings.name;
  });
  bus.on('view:changed', (v) => {
    const label = `${Math.round(v.zoom * 100)}%`;
    if (refs.zoomLabel.textContent !== label) refs.zoomLabel.textContent = label;
  });
  bus.on('doc:open', ({ card, path, sourceId, readonly }) =>
    openDocModal({ card, path, sourceId, readonly: readonly || Boolean(ws.syncedDraft) }));
  $('#viewport').addEventListener('click', (event) => {
    const link = event.target.closest('a[data-wiki], a[data-ext]');
    if (!link) return;
    event.preventDefault();
    if (link.hasAttribute('data-ext')) {
      api.openUrl(link.getAttribute('href')).catch((error) => toast(error.message || String(error), 'error'));
      return;
    }
    followFolderLink(link.dataset.wiki, ws.path, { anchor: link, sourceId: ws.board?.meta.syncSourceId })
      .catch((error) => toast(error.message || String(error), 'error'));
  });
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);
}

function renderSyncedEditor(draft) {
  const topbar = $('#topbar');
  $('.top-left', topbar).inert = Boolean(draft);
  $('#tab-strip').inert = Boolean(draft);
  for (const child of $('.top-right', topbar).children) {
    if (child !== refs.undo && child !== refs.redo && !child.classList.contains('save-slot')) child.inert = Boolean(draft);
  }
  renderSave(ws.saveState);
  buildToolbar();
  const bar = $('.synced-editor-bar');
  if (!draft) {
    bar?.remove();
    refs.crumbs.classList.remove('hidden');
    return;
  }
  refs.crumbs.classList.add('hidden');

  const cancel = h('button', { type: 'button', class: 'btn', onClick: () => finish(false) }, t('Cancelar'));
  const apply = h('button', { type: 'button', class: 'btn primary', onClick: () => finish(true) }, t('Aplicar'));
  for (const button of [cancel, apply]) button.addEventListener('keydown', keepButtonActivation);
  $('#board-path').append(h('div', { class: 'synced-editor-bar', role: 'group', 'aria-label': t('Edição do grupo sincronizado') },
    h('span', { html: icon('sync', 16), 'aria-hidden': 'true' }),
    h('span', { class: 'synced-editor-label' }, t('Editando grupo sincronizado')), cancel, apply));

  async function finish(save) {
    if (apply.disabled) return;
    const viewport = $('#viewport');
    if (viewport.contains(document.activeElement)) document.activeElement.blur();
    cancel.disabled = apply.disabled = true;
    try { await W.finishSyncedDraft(save); }
    catch (error) {
      toast(error.message || String(error), 'error');
      cancel.disabled = apply.disabled = false;
      (save ? apply : cancel).focus();
    }
  }
}

export { openSettings };
