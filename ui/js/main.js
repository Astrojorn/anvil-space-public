// main.js — ponto de entrada. Ordem: núcleo → workspace → plugins → abre o board.
import { t } from './i18n.js';
import { initSpell } from './spell/checker.js';
import { scheduleAppUpdateCheck } from './app-updates.js';
import { loadInterfaceLanguage } from './i18n.js';
import { api, isTauri } from './core/api.js';
import { bus } from './core/bus.js';
import { $, h, matchKeys, toast } from './core/util.js';
import * as W from './core/workspace.js';
import { ws } from './core/workspace.js';
import { purgeExpiredTrash } from './core/objects.js';
import { initActivity, flushActivity } from './core/activity.js';
import { loadPlugins, registerLegacyPluginCards } from './core/plugins.js';
import * as registry from './core/registry.js';
import { registerBuiltins } from './cards/builtin.js';
import * as C from './canvas.js';
import { initUI, applyTheme, openSearch, openSettings, activateTool, cancelCanvasTool, switchTabBy, showTabPicker, closeCurrentTab } from './ui.js';

const { commands, tools } = registry;
const typing = (t) => !!t?.closest?.('textarea, input, select, [contenteditable="true"]');

function registerCoreCommands(tela) {
  const cmd = (id, title, keys, run) => tela.registerCommand({ id, title, keys, run });
  cmd('undo', t('Desfazer'), ['Ctrl+Z'], () => W.undo());
  cmd('redo', t('Refazer'), ['Ctrl+Shift+Z', 'Ctrl+Y'], () => W.redo());
  cmd('duplicate', t('Duplicar'), ['Ctrl+D'], () => C.duplicateSelection());
  cmd('task-next', t('Adicionar tarefa abaixo'), ['Ctrl+Enter'], (event) => {
    if (!event.repeat) C.insertTaskAfter(event.target.closest?.('.card[data-id]')?.dataset.id);
  });
  cmd('select-all', t('Selecionar tudo'), ['Ctrl+A'], () => C.selectAll());
  cmd('delete', t('Apagar seleção'), ['Delete', 'Backspace'], () => C.deleteSelection());
  cmd('search', t('Buscar'), ['Ctrl+K', 'Ctrl+F'], () => openSearch());
  cmd('tab-picker', t('Abrir seletor de Spaces'), ['Ctrl+T'], showTabPicker);
  cmd('tab-close', t('Fechar aba atual'), ['Ctrl+W'], closeCurrentTab);
  cmd('tab-prev', t('Aba anterior'), ['Ctrl+PageUp', 'Ctrl+Shift+Tab'], () => switchTabBy(-1));
  cmd('tab-next', t('Próxima aba'), ['Ctrl+PageDown', 'Ctrl+Tab'], () => switchTabBy(1));
  cmd('settings', t('Configurações'), ['Ctrl+,'], () => openSettings());
  cmd('zoom-in', t('Ampliar'), ['Ctrl+='], () => C.zoomBy(1.2));
  cmd('zoom-out', t('Reduzir'), ['Ctrl+-'], () => C.zoomBy(1 / 1.2));
  cmd('zoom-reset', t('Zoom 100%'), ['Ctrl+0'], () => C.resetZoom());
  cmd('zoom-fit', t('Ajustar à tela'), ['Ctrl+1'], () => C.fitToContent());
  cmd('escape', t('Cancelar / selecionar'), ['Escape'], cancelCanvasTool);
  cmd('edit', t('Editar card'), ['Enter', 'F2'], () => { if (C.selection.size === 1) C.editCard([...C.selection][0]); });
  cmd('reload', t('Recarregar app e mods'), ['Ctrl+R', 'F5'], async () => {
    if (ws.syncedDraft) return;
    await W.flushNavigation();
    await W.flushBoardTasks();
    await W.flush();
    await W.flushTabSession();
    await flushActivity();
    await W.flushLogs();
    location.reload();
  });
  const directions = { left: t('esquerda'), right: t('direita'), up: t('cima'), down: t('baixo') };
  for (const [name, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]]) {
    const key = `Arrow${name[0].toUpperCase()}${name.slice(1)}`;
    cmd(`nudge-${name}`, t('Mover {direction}', { direction: directions[name] }), [key], () => C.nudgeSelection(dx * ws.settings.grid / 2, dy * ws.settings.grid / 2));
    cmd(`nudge-${name}-big`, t('Mover {direction} (grande)', { direction: directions[name] }), [`Shift+${key}`], () => C.nudgeSelection(dx * ws.settings.grid * 2, dy * ws.settings.grid * 2));
  }
}

function onKeyDown(e) {
  if (e.defaultPrevented || e.isComposing || (e.metaKey && /^Win/i.test(navigator.platform)) || ws.objectBusy || $('#app').dataset.view === 'graph') return;
  if (typing(e.target)) {
    // Esc sai do campo; o resto é do campo
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (document.querySelector('.modal-back')) return;
  if (e.target.closest?.('a[data-wiki], a[data-ext]') && e.key === 'Enter') return;
  for (const c of commands.values()) {
    for (const k of [].concat(c.keys || [])) {
      if (matchKeys(e, k)) { e.preventDefault(); c.run(e); return; }
    }
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    const k = e.key.toLowerCase();
    const t = [...tools.values()].find((x) => x.key === k);
    if (t) { e.preventDefault(); activateTool(t.id); }
  }
}

function fatal(err) {
  console.error(err);
  document.body.append(h('div', { class: 'fatal' },
    h('h2', {}, t('Não foi possível iniciar o Anvil Space')),
    h('pre', {}, String(err?.stack || err)),
    h('button', { class: 'btn primary', onClick: () => location.reload() }, t('Tentar de novo'))));
}

async function boot() {
  loadInterfaceLanguage();
  const core = {
    registerCardType: (def) => registry.registerCardType({ ...def, plugin: 'core' }),
    registerTool: (def) => registry.registerTool({ ...def, plugin: 'core' }),
    registerCommand: registry.registerCommand,
  };
  registerLegacyPluginCards();
  registerBuiltins(core);
  registerCoreCommands(core);
  C.initCanvas();

  // 1) descobre qual workspace abrir
  let root;
  if (isTauri) {
    const { last } = await W.readRecents();
    root = last || (await api.defaultWorkspace());
  } else root = await api.defaultWorkspace();

  try { await W.initWorkspace(root); }
  catch (e) {
    if (e.name === 'StorageRecoveryError') throw e;
    if (!isTauri) throw e;
    const fallback = await api.defaultWorkspace();
    toast(t('Não abriu "{root}" ({error}). Usando {fallback}.', { root, error: e, fallback }), 'error', 6000);
    await W.initWorkspace(fallback);
  }
  if (isTauri) await W.rememberWorkspace(ws.root).catch((error) => {
    W.log('error', `falha ao gravar workspace recente: ${error}`);
  });

  // 2) plugins (antes de abrir o board, para os tipos de card existirem)
  applyTheme();
  await loadPlugins();

  // 3) interface e primeiro board
  initUI();
  initSpell();
  await initActivity();
  await W.restoreBoardTabs();

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('focus', () => { W.checkExternalChange().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) W.flush(); });
  window.addEventListener('beforeunload', () => { W.flush(); W.flushLogs(); });
  window.addEventListener('error', (e) => W.log('error', `erro não tratado: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => W.log('error', `promessa rejeitada: ${e.reason}`));

  $('#app').classList.add('ready');
  bus.emit('app:ready');
  scheduleAppUpdateCheck();
  const sweepTrash = () => purgeExpiredTrash().catch((error) => W.log('warn', `lixeira: falha na exclusão automática: ${error}`));
  void sweepTrash();
  window.setInterval(sweepTrash, 60 * 60 * 1000);
}

// Cancel the WebView menu after the canvas and editors handle their own menus.
window.addEventListener('contextmenu', event => event.preventDefault());
boot().catch(fatal);
