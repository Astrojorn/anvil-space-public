// workspace.js — estado do workspace aberto, boards, documentos, assets, logs,
// histórico (desfazer/refazer) e salvamento automático. Tudo vira arquivo .md.
import { api, isTauri } from './api.js';
import { bus } from './bus.js';
import { t } from '../i18n.js';
import { isSyncedPath, validSyncId } from './groups.js';
import { nowParts, toast } from './util.js';
import { isAnimatedImage, makeMotionFrame, mediaPath, mediaReferences } from './media.js';
import { isThemeColor } from './palette.js';
import { randomPageBorderColor } from './page-border.js';
import { assertStorageReady, recoverStorage, storageTransaction } from './storage-journal.js';
import {
  parseBoard, serializeBoard, newBoard, parseFrontmatter, stringifyFrontmatter, slugify, uid, isBookmarkCard,
  parseWorkspace, serializeWorkspace, parseDoc, serializeDoc, logHeader, logLine,
} from './format.js';

export const DEFAULTS = {
  name: t('Meu espaço de trabalho'),
  grid: 24,
  snap: true,
  snapCards: true,
  showGrid: true,
  theme: 'auto',
  tabWidth: 160,
  scrollZoom: false,
  mcpSound: true,
  showMarkdownSource: false,
  contrastTextSelection: true,
  showBannerIcon: true,
  trashRetentionDays: 0,
};

export const ws = {
  root: '',
  settings: { ...DEFAULTS },
  path: [],        // pastas a partir da raiz, ex.: ['tarefas']
  icons: [],
  titles: [],      // títulos dos boards do breadcrumb (raiz … atual)
  tabs: [],        // boards abertos, na ordem da barra de abas
  board: null,
  objectBusy: false,
  syncedDraft: null,
  mtime: 0,
  dirty: false,
  saveState: 'saved', // 'saved' | 'pending' | 'saving' | 'error'
  saveError: '',
};

export const join = (...p) => p.flat().filter(Boolean).join('/');
export const boardDir = (path = ws.path) => join(path);
export const boardFile = (path = ws.path) => join(path, 'board.md');
export const splitPath = (path) => String(path || '').split('/').filter(Boolean);
export const within = (path, parent) => parent.every((part, i) => path[i] === part);

// ---------------------------------------------------------------- logs (.md por dia)

const logQueue = [];
let logTimer;

export function log(level, msg) {
  const { date, time } = nowParts();
  logQueue.push({ date, time, level, msg });
  (level === 'error' ? console.error : console.log)('[tela]', msg);
  clearTimeout(logTimer);
  logTimer = setTimeout(flushLogs, 400);
}

export async function flushLogs() {
  if (!logQueue.length || !ws.root) return;
  const q = logQueue.splice(0);
  const byDate = new Map();
  for (const e of q) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(logLine(e.time, e.level, e.msg));
  }
  for (const [date, lines] of byDate) {
    try {
      const path = `logs/${date}.md`;
      const exists = await api.stat(path);
      await api.appendText(path, (exists ? '' : logHeader(date)) + lines.join(''));
    } catch (e) {
      console.error('[tela] falha ao gravar log', e);
    }
  }
}

// ---------------------------------------------------------------- workspace

const LEGACY_MODS_GUIDE = `# Plugins do Anvil Space

Cada plugin é uma pasta aqui dentro:

\`\`\`
plugins/
  meu-plugin/
    plugin.md   ← nome, versão, descrição (e \`enabled: false\` para desligar)
    plugin.js   ← \`export default function (tela) { ... }\`
\`\`\`

Para instalar ou atualizar: copie/edite a pasta e **recarregue o app (Ctrl+R / F5)**.
Veja \`plugins-example/\` no repositório e a seção "Plugins" do SPEC.md.
`;

const MODS_GUIDE = `# Anvil Mods

## English

Anvil Mods are third-party plugins. Copy the mod folder with its \`plugin.json\` manifest to
\`plugins/<id>/\` in this workspace, then press Ctrl+R or F5. Look for the mod in
**Settings → Anvil Mods** and its card in the canvas **More** menu.

Use \`template: "clock"\` for a clock or \`template: "label"\` with a \`text\` field for a label.
Set \`enabled\` to \`false\` and reload to disable a mod. Legacy \`plugin.js\` scripts stay inactive.

## Português do Brasil

Anvil Mods são plugins de terceiros. Copie a pasta do mod com o manifesto \`plugin.json\`
para \`plugins/<id>/\` neste workspace e use Ctrl+R ou F5. Confira **Configurações → Anvil Mods**
e encontre o bloco no menu **Mais** do canvas.

Use \`template: "clock"\` para relógios ou \`template: "label"\` com o campo \`text\` para etiquetas.
Para desativar, use \`enabled: false\` e recarregue. Scripts \`plugin.js\` antigos permanecem inativos.
`;

async function updateModsGuide() {
  const path = 'plugins/LEIA-ME.md';
  const stat = await api.stat(path);
  if (!stat) {
    await api.writeText(path, MODS_GUIDE);
  } else if (!stat.is_dir && stat.size <= 2048) {
    const previous = await api.readText(path);
    if (previous.replace(/\r\n/g, '\n').trimEnd() === LEGACY_MODS_GUIDE.trimEnd()) {
      await api.writeText(path, MODS_GUIDE, previous);
    }
  }
}

export async function initWorkspace(rootPath) {
  const info = await api.wsOpen(rootPath);
  visits.length = 0;
  visitIndex = -1;
  ws.root = info.root;
  try { await recoverStorage(); }
  catch (error) {
    const failure = new Error(t('Não foi possível recuperar os arquivos deste workspace. {error}', { error: error.message || error }));
    failure.name = 'StorageRecoveryError';
    throw failure;
  }
  const wsFile = await api.stat('workspace.md');
  if (!wsFile) {
    ws.settings = { ...DEFAULTS, ...(isTauri && info.name ? { name: info.name } : {}) };
    if (!await api.stat('board.md')) await seedWelcome();
    await api.mkdir('logs');
    await api.writeText('workspace.md', serializeWorkspace(ws.settings));
  } else {
    ws.settings = { ...DEFAULTS, ...parseWorkspace(await api.readText('workspace.md')) };
  }
  cacheWorkspaceName();
  try { await updateModsGuide(); }
  catch (error) { log('warn', 'guia de Anvil Mods: ' + (error.message || error)); }
  log('info', `workspace aberto: ${ws.root}`);
}

async function seedWelcome() {
  const b = newBoard(t('Meu canvas'));
  b.cards = [
    {
      id: uid('c'), type: 'text', x: 96, y: 96, w: 480, h: 72, props: { size: 'l' },
      body: t('Bem-vindo ao Anvil Space'),
    },
    {
      id: uid('c'), type: 'note', x: 96, y: 192, w: 480, h: 288, props: {},
      body: [
        t('Tudo aqui é salvo em arquivos **.md** na pasta do workspace.'),
        '',
        t('- **Dois cliques** no vazio criam uma nota'),
        t('- Barra à esquerda (ou **N T B I D F C P A**) cria cards'),
        t('- **Ctrl+K** busca · **Ctrl+Z** desfaz · **Ctrl+R** recarrega Anvil Mods'),
        t('- Arraste o fundo com o **botão direito** para mover o canvas · **Ctrl+roda** dá zoom'),
        '',
        t('- [ ] Experimente marcar esta tarefa'),
      ].join('\n'),
    },
  ];
  await api.writeText('board.md', serializeBoard(b));
}

// Recent workspaces are paths. Remember the last name read from each
// workspace.md so switching workspaces never needs to open another folder.
function cacheWorkspaceName() {
  try { localStorage.setItem('anvil.workspaceName:' + ws.root, ws.settings.name); }
  catch { /* The name on disk remains authoritative. */ }
}

export function workspaceLabel(path) {
  try {
    const name = localStorage.getItem('anvil.workspaceName:' + path);
    if (name) return name;
  } catch { /* Storage can be unavailable. */ }
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
}

let settingsQueue = Promise.resolve();

function applyWorkspaceName(name) {
  if (typeof name !== 'string' || !name.trim() || name === ws.settings.name) return;
  ws.settings.name = name;
  cacheWorkspaceName();
  bus.emit('settings:changed', ws.settings);
}

export function saveSettings(patch) {
  const save = settingsQueue.then(async () => {
    const previous = await api.readText('workspace.md');
    const { meta, body } = parseFrontmatter(previous);
    const next = { ...ws.settings, ...meta, ...patch };
    const content = body.replace(/^(\s*# )([^\n]*)/, (line, prefix, title) =>
      title === meta.name ? prefix + next.name : line);
    await api.writeText('workspace.md', stringifyFrontmatter({ tela: 1, kind: 'workspace', ...next }) + content, previous);
    Object.assign(ws.settings, patch);
    if (next.name !== ws.settings.name) applyWorkspaceName(next.name);
    else {
      if ('name' in patch) cacheWorkspaceName();
      bus.emit('settings:changed', ws.settings);
    }
  });
  settingsQueue = save.catch(() => {});
  return save;
}

// ---------------------------------------------------------------- boards

const SESSION_FILE = '.tela-session.json';
const tabsKey = () => `tela:tabs:v1:${ws.root}`;
const pendingTabsKey = () => `${tabsKey()}:pending`;
const pendingBoardTasks = new Set();
let navigation = Promise.resolve();
let savedSession;
let tabVisit = 0;
let sessionWrites = Promise.resolve();

function queueNavigation(task, { duringDraft = false } = {}) {
  const result = navigation.then(() => {
    if (ws.syncedDraft && !duringDraft) throw new Error(t('Aplique ou cancele a edição do grupo primeiro.'));
    return task();
  });
  navigation = result.catch(() => {});
  return result;
}

export function trackBoardTask(task) {
  pendingBoardTasks.add(task);
  const done = () => pendingBoardTasks.delete(task);
  task.then(done, done);
  return task;
}

export const flushNavigation = () => navigation;

export async function flushBoardTasks() {
  while (pendingBoardTasks.size) await Promise.allSettled([...pendingBoardTasks]);
}

async function saveBeforeBoardChange() {
  do {
    await flushBoardTasks();
    await flush();
    if (ws.saveState === 'error') throw new Error(ws.saveError || t('Não foi possível salvar a página atual.'));
  } while (pendingBoardTasks.size || ws.dirty);
}

export async function flushBeforeAppUpdate() {
  return flushBeforeExit('Conclua a operação atual antes de atualizar.');
}

export async function flushBeforeExit(busyMessage = 'Conclua a operação atual antes de fechar.') {
  await flushNavigation();
  if (ws.objectBusy || ws.syncedDraft) throw new Error(t(busyMessage));
  assertStorageReady();
  await saveBeforeBoardChange();
  await flushTabSession();
  await flushLogs();
}

export function boardTabGroups() {
  const groups = new Map();
  for (const tab of ws.tabs) {
    const key = tab.stack || tab;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tab);
  }
  return [...groups.values()].sort((a, b) => Number(b.some((tab) => tab.pinned)) - Number(a.some((tab) => tab.pinned)));
}

export function lastUsedTab(tabs) {
  return tabs.reduce((last, tab) => (tab.lastOpened || 0) > (last?.lastOpened || 0) ? tab : last, null)
    || tabs.find((tab) => tab.pinned) || tabs[0];
}

function persistTabs(change) {
  const stacks = boardTabGroups().filter((group) => {
    delete group[0].dividerBefore;
    if (group.length > 1) return true;
    delete group[0].stack;
    return false;
  }).map((group) => group.map(({ path }) => path));
  const separators = ws.tabs.filter(tab => tab.dividerBefore).map(tab => tab.path);
  const colors = ws.tabs.filter(tab => tab.color).map(({ path, color }) => ({ path, color }));
  const pinned = ws.tabs.filter((tab) => tab.pinned).map(({ path }) => path);
  const recent = ws.tabs.filter((tab) => tab.lastOpened)
    .sort((a, b) => a.lastOpened - b.lastOpened).map(({ path }) => path);
  const snapshot = JSON.stringify({ paths: ws.tabs.map((tab) => tab.path), active: ws.path, recent,
    ...(separators.length ? { separators } : {}),
    ...(colors.length ? { colors } : {}),
    ...(pinned.length ? { pinned } : {}),
    ...(stacks.length ? { stacks } : {}),
  });
  const root = ws.root;
  const pending = pendingTabsKey();
  try {
    localStorage.setItem(tabsKey(), snapshot);
    localStorage.setItem(pending, snapshot);
  } catch { /* a navegação também funciona sem armazenamento da interface */ }
  bus.emit('tabs:changed', change);
  sessionWrites = sessionWrites.then(async () => {
    if (ws.root !== root) return;
    if (savedSession !== snapshot) {
      try {
        await api.writeTabSession(snapshot + '\n');
        savedSession = snapshot;
      } catch (error) {
        log('error', `falha ao salvar as abas: ${error}`);
        return;
      }
    }
    try {
      if (localStorage.getItem(pending) === snapshot) localStorage.removeItem(pending);
    } catch { /* ignora */ }
  });
  return sessionWrites;
}

export const flushTabSession = () => sessionWrites;

function tabFor(path) {
  const key = boardDir(path);
  return ws.tabs.find((tab) => boardDir(tab.path) === key);
}

function boardIcon(meta) {
  if (typeof meta.iconImage === 'string' && (/^assets\/[^/\\]+\.png$/i.test(meta.iconImage)
    || (mediaPath(meta.iconImage) && meta.iconImage.endsWith('.png')))) {
    return { image: meta.iconImage };
  }
  return typeof meta.iconEmoji === 'string' && meta.iconEmoji ? { emoji: meta.iconEmoji } : null;
}

export async function readBoardInfo(path) {
  const { meta } = parseFrontmatter(await api.readText(boardFile(path)));
  return { path, id: meta.id, title: String(meta.title || path.at(-1) || 'Meu canvas'), icon: boardIcon(meta) };
}

export async function listBoards({ includeCards = false } = {}) {
  const boards = [];
  async function visit(path) {
    let entries;
    try {
      entries = await api.list(boardDir(path));
      if (!entries.some((entry) => !entry.is_dir && entry.name === 'board.md')) return;
      if (includeCards) {
        const board = parseBoard(await api.readText(boardFile(path)));
        boards.push({ path, id: board.id, title: board.title, meta: board.meta, cards: board.cards });
      } else boards.push(await readBoardInfo(path));
    } catch { return; }
    for (const entry of entries) {
      if (entry.is_dir && validTabPath([entry.name])) await visit([...path, entry.name]);
    }
  }
  await visit([]);
  return boards;
}

function updateTabTitle(path, title) {
  const tab = tabFor(path);
  if (tab) {
    tab.title = title;
    bus.emit('tabs:changed');
  }
}

function validTabPath(path) {
  return Array.isArray(path) && path.every((p) => typeof p === 'string' && p && p !== '.' && p !== '..' && !/[\\/:\0]/.test(p));
}

export async function resolveBoardReference(card, from = ws.path) {
  const { ref, target, targetId } = card.props;
  const path = target === '/' ? [] : target ? splitPath(target) : [...from, ref];
  if ((!target && !ref) || !validTabPath(path) || path.some((part, index) => part.startsWith('.') && !(index === 0 && isSyncedPath(path)))) {
    throw new Error(t('Página indisponível.'));
  }
  try {
    const info = await readBoardInfo(path);
    if (!targetId || info.id === targetId) return info;
  } catch (error) { if (!targetId) throw error; }
  const found = (await listBoards()).find((board) => board.id === targetId);
  if (!found) throw new Error(t('Página indisponível.'));
  return found;
}

export function runObjectOperation(task) {
  return queueNavigation(async () => {
    ws.objectBusy = true;
    bus.emit('objects:busy', true);
    try {
      await saveBeforeBoardChange();
      const { changes = [], relocations = [], history = false, ids = [], forget = [], bookmark, retiredMedia = [], undoBase } = await task();
      const remap = (path) => {
        const relocation = relocations.find(({ from }) => within(path, from));
        return relocation ? relocation.to && [...relocation.to, ...path.slice(relocation.from.length)] : path;
      };
      for (const path of [...forget, ...changes.filter(() => !history)]) boardHistories.delete(boardDir(path));
      if (forget.some((path) => boardDir(path) === boardDir())) useBoardHistory(false);
      if (relocations.length) {
        ws.tabs = ws.tabs.flatMap((tab) => {
          const path = remap(tab.path);
          return path ? [{ ...tab, path }] : [];
        });
        for (const key of boardHistories.keys()) {
          if (relocations.some(({ from }) => within(splitPath(key), from))) boardHistories.delete(key);
        }
      }
      const current = remap(ws.path);
      if (!current) {
        let fallback = ws.path.slice(0, -1);
        while (fallback.length && !await api.stat(boardFile(fallback))) fallback = fallback.slice(0, -1);
        await (await loadBoard(fallback, { existingOnly: true })).session;
      } else if (current !== ws.path || changes.some((path) => boardDir(path) === boardDir())) {
        if (history && current === ws.path) {
          const file = boardFile();
          const stat = await api.stat(file).catch(() => null);
          const source = await api.readText(file);
          // Keep the parsed board and the exact revision used by autosave together.
          Object.assign(ws, { board: parseBoard(source), diskSource: source, mtime: stat?.mtime || ws.mtime });
          if (bookmark) {
            preserveBookmarkInHistory(hist, bookmark);
            hist.stack[hist.idx] = snapshot();
          } else record();
          bus.emit('board:changed', { reason: 'objects' });
        } else {
          await (await loadBoard(current, { existingOnly: true })).session;
          if (undoBase && changes.some((path) => boardDir(path) === boardDir())) {
            hist.stack.unshift(JSON.stringify(undoBase));
            hist.idx++;
            bus.emit('history:changed');
          }
        }
      } else if (relocations.length) await persistTabs();
      if (bookmark) {
        for (const path of changes) {
          if (boardDir(path) === boardDir()) continue;
          const history = boardHistories.get(boardDir(path));
          if (history) preserveBookmarkInHistory(history, bookmark);
        }
      }
      if (retiredMedia.length) {
        try { await api.collectMedia([...new Set(retiredMedia)], retainedMedia()); }
        catch (error) { log('warn', `não foi possível limpar mídia sem referência: ${error}`); }
      }
      bus.emit('objects:changed');
      return ids;
    } finally {
      ws.objectBusy = false;
      bus.emit('objects:busy', false);
    }
  });
}

export async function restoreBoardTabs() {
  let saved;
  savedSession = undefined;
  try {
    if (await api.stat(SESSION_FILE)) {
      const text = await api.readText(SESSION_FILE);
      const session = JSON.parse(text);
      if (Array.isArray(session?.paths)) {
        saved = session;
        savedSession = text.trim();
      }
    }
  } catch (error) {
    log('warn', `falha ao ler a sessão de abas: ${error}`);
  }
  try {
    const pending = JSON.parse(localStorage.getItem(pendingTabsKey()) || 'null');
    if (Array.isArray(pending?.paths)) saved = pending;
  } catch { /* sessão pendente ilegível */ }
  if (!saved) {
    try { saved = JSON.parse(localStorage.getItem(tabsKey()) || 'null'); } catch { /* sessão antiga ou ilegível */ }
  }
  const paths = new Map();
  for (const path of Array.isArray(saved?.paths) ? saved.paths : []) {
    if (validTabPath(path) && !isSyncedPath(path)) paths.set(boardDir(path), path);
  }
  const tabs = await Promise.all([...paths.values()].map(async (path) => {
    try { return await readBoardInfo(path); } catch { return null; }
  }));
  ws.tabs = tabs.filter(Boolean);
  tabVisit = 0;
  for (const path of Array.isArray(saved?.recent) ? saved.recent.filter(validTabPath) : []) {
    const tab = tabFor(path);
    if (tab) tab.lastOpened = ++tabVisit;
  }
  for (const entry of Array.isArray(saved?.colors) ? saved.colors : []) {
    if (!validTabPath(entry?.path) || !isThemeColor(entry.color)) continue;
    const tab = tabFor(entry.path);
    if (tab) tab.color = entry.color;
  }
  for (const path of Array.isArray(saved?.pinned) ? saved.pinned.filter(validTabPath) : []) {
    const tab = tabFor(path);
    if (tab) tab.pinned = true;
  }
  for (const paths of Array.isArray(saved?.stacks) ? saved.stacks : []) {
    if (!Array.isArray(paths)) continue;
    const members = [...new Set(paths.filter(validTabPath).map(tabFor))].filter((tab) => tab && !tab.stack);
    if (members.length < 2) continue;
    const stack = uid('abas');
    for (const tab of members) tab.stack = stack;
  }
  for (const path of Array.isArray(saved?.separators) ? saved.separators.filter(validTabPath) : []) {
    const tab = tabFor(path);
    if (tab?.stack) tab.dividerBefore = true;
  }
  const active = validTabPath(saved?.active) ? tabFor(saved.active) : null;
  await openBoard((active || ws.tabs[0])?.path || []);
}

function parentInfo(path) {
  return Promise.all(path.map(async (_, i) => {
    const fallback = i ? path[i - 1] : 'Meu canvas';
    try {
      const { meta } = parseFrontmatter(await api.readText(boardFile(path.slice(0, i))));
      return { title: meta.title !== undefined && meta.title !== '' ? String(meta.title) : fallback, icon: boardIcon(meta) };
    } catch { return { title: fallback, icon: null }; }
  }));
}

// Session navigation is independent from undo and tab recency.
const visits = [];
let visitIndex = -1;

export function canNavigate(step) {
  return !ws.syncedDraft && !!visits[visitIndex + step];
}

export function navigateVisit(step) {
  return queueNavigation(async () => {
    while (canNavigate(step)) {
      const index = visitIndex + step;
      const path = visits[index];
      const stat = await api.stat(boardFile(path));
      if (stat && !stat.is_dir && boardDir(path) !== boardDir()) {
        return loadBoard(path, { existingOnly: true, reuseCurrentTab: true, visit: index });
      }
      // Discard deleted Spaces without recreating them.
      visits.splice(index, 1);
      if (index < visitIndex) visitIndex--;
      bus.emit('visits:changed');
    }
  }).then(result => result && finishBoardLoad(result));
}

async function loadBoard(path, { visit = null, keepHistory = false, existingOnly = false, closing = null, reuseCurrentTab = false } = {}) {
  await saveBeforeBoardChange();
  const file = boardFile(path);
  async function readBoard() {
    const stat = await api.stat(file);
    if (stat && !stat.is_dir) {
      const source = await api.readText(file);
      return { board: parseBoard(source), stat, source };
    }
    if (existingOnly || stat?.is_dir) throw new Error(t('Página indisponível: {file}', { file }));
    const board = newBoard(path.at(-1) || t('Meu canvas'));
    const source = serializeBoard(board);
    await api.writeText(file, source);
    return { board, stat: await api.stat(file), source };
  }
  const [{ board, stat, source }, parents] = await Promise.all([readBoard(), parentInfo(path)]);
  await saveBeforeBoardChange();
  const current = reuseCurrentTab && !closing && !ws.syncedDraft ? tabFor(ws.path) : null;
  const tab = tabFor(path);
  ws.path = path;
  ws.board = board;
  ws.mtime = stat?.mtime || 0;
  ws.diskSource = source;
  ws.titles = [...parents.map(parent => parent.title), board.title];
  ws.icons = [...parents.map(parent => parent.icon), boardIcon(board.meta)];
  if (closing) removeTab(closing);
  const info = { title: board.title, icon: boardIcon(board.meta), lastOpened: ++tabVisit };
  if (tab) Object.assign(tab, info);
  else if (current && !current.pinned && !current.stack) {
    const index = ws.tabs.indexOf(current);
    removeTab(current);
    ws.tabs.splice(index, 0, { path, ...info });
  } else ws.tabs.push({ path, ...info });
  if (visit !== null) visitIndex = visit;
  else if (visitIndex < 0 || boardDir(visits[visitIndex]) !== boardDir(path)) {
    visits.splice(visitIndex + 1, Infinity, [...path]);
    if (visits.length > 100) visits.shift();
    visitIndex = visits.length - 1;
  }
  useBoardHistory(keepHistory);
  setSaveState('saved');
  bus.emit('board:opened', board);
  return { board, session: persistTabs() };
}

async function finishBoardLoad({ board, session }) {
  await session;
  return board;
}

export function openBoard(path, options) {
  return queueNavigation(() => {
    if (isSyncedPath(path)) throw new Error(t('Abra o editor por uma referência do grupo sincronizado.'));
    if (ws.board && boardDir() === boardDir(path) && !options?.keepHistory) return { board: ws.board, session: sessionWrites };
    return loadBoard(path, options);
  }).then(finishBoardLoad);
}

export function beginSyncedDraft(syncId, instanceId) {
  const origin = ws.board;
  return queueNavigation(async () => {
    if (!validSyncId(syncId) || ws.board !== origin || findCard(instanceId)?.props.syncId !== syncId) return;
    await saveBeforeBoardChange();
    const path = ['.' + syncId];
    const source = await api.readText(boardFile(path));
    await saveBeforeBoardChange();
    if (ws.board !== origin || findCard(instanceId)?.props.syncId !== syncId) return;
    const board = parseBoard(source);
    ws.syncedDraft = {
      syncId, instanceId, source, initial: serializeBoard(board), origin, path: ws.path, history: hist,
    };
    ws.board = board;
    ws.path = path;
    hist = { stack: [snapshot()], idx: 0 };
    bus.emit('synced:editing', ws.syncedDraft);
    bus.emit('history:changed');
    bus.emit('board:opened', board);
  });
}

// Resolve the original parent by ID even when editing a copy in another Space.
// Only the staged copy receives targets, so failed saves leave a retryable draft.
async function applySyncedChildren(board, file, current) {
  const sourceId = board.meta.syncSourceId;
  const parents = sourceId ? (await listBoards()).filter(({ id }) => id === sourceId) : [];
  if (parents.length !== 1 || parents[0].path.some(part => part.startsWith('.'))) {
    throw new Error(t('Não foi possível identificar o Space de origem do grupo.'));
  }
  const parent = parents[0].path;
  const staged = structuredClone(board);
  await storageTransaction(async (tx) => {
    for (const card of staged.cards) {
      if (card.type !== 'board' || card.props.pendingChild !== true) continue;
      const title = card.body.trim() || t('Novo Space');
      const folder = await uniqueName(boardDir(parent), slugify(title));
      const child = newBoard(title);
      const path = [...parent, folder];
      await tx.create(boardFile(path), serializeBoard(child));
      delete card.props.pendingChild;
      card.props.target = boardDir(path);
      card.props.targetId = child.id;
    }
    if ((await readBoardInfo(parent)).id !== sourceId || await api.readText(file) !== current) {
      throw new Error(t('O grupo foi alterado fora do editor. Cancele e abra a edição novamente.'));
    }
    await tx.write(file, serializeBoard(staged), current);
  });
  return staged;
}

export function finishSyncedDraft(apply) {
  return queueNavigation(async () => {
    const draft = ws.syncedDraft;
    if (!draft) return;
    ws.objectBusy = true;
    bus.emit('objects:busy', true);
    try {
      await flushBoardTasks();
      let board = ws.board;
      if (apply) {
        const file = boardFile();
        const next = serializeBoard(board);
        const current = await api.readText(file);
        if (next === draft.initial) board = parseBoard(current);
        else if (next !== current) {
          if (current !== draft.source) throw new Error(t('O grupo foi alterado fora do editor. Cancele e abra a edição novamente.'));
          assertStorageReady();
          if (board.cards.some(card => card.type === 'board' && card.props.pendingChild === true)) {
            board = await applySyncedChildren(board, file, current);
          } else await api.writeText(file, next, current);
        }
      }
      ws.board = draft.origin;
      ws.path = draft.path;
      hist = draft.history;
      ws.syncedDraft = null;
      if (apply) bus.emit('synced:changed', { syncId: draft.syncId, board });
      bus.emit('synced:editing', null);
      bus.emit('history:changed');
      bus.emit('board:opened', ws.board);
    } finally {
      ws.objectBusy = false;
      bus.emit('objects:busy', false);
    }
    bus.emit('synced:finished', draft.instanceId);
  }, { duringDraft: true });
}

export function createBoardTab(title, rect) {
  return queueNavigation(async () => {
    await saveBeforeBoardChange();
    const folder = await createChildBoard(title);
    const path = [...ws.path, folder];
    addCard({ ...rect, type: 'board', body: title, props: { ref: folder } });
    commit('criar board');
    return loadBoard(path, { existingOnly: true });
  }).then(finishBoardLoad);
}

export function setBoardIcon(path, { emoji, file }) {
  return queueNavigation(async () => {
    await saveBeforeBoardChange();
    const active = boardDir() === boardDir(path);
    const filename = boardFile(path);
    const source = active ? ws.diskSource : await api.readText(filename);
    const { meta, body } = active ? { meta: ws.board.meta } : parseFrontmatter(source);
    const next = { ...meta };
    delete next.iconEmoji;
    delete next.iconImage;
    if (emoji) next.iconEmoji = emoji;
    if (file) next.iconImage = await saveAsset(file, path);

    if (active) {
      ws.board.meta = next;
      scheduleSave();
      await flush();
      if (ws.saveState === 'error') {
        ws.board.meta = meta;
        throw new Error(t('Não foi possível salvar o ícone no board.'));
      }
    } else await api.writeText(filename, stringifyFrontmatter(next) + body, source);

    const tab = tabFor(path);
    const icon = boardIcon(next);
    if (path.length <= ws.path.length && path.every((part, i) => ws.path[i] === part)) ws.icons[path.length] = icon;
    if (tab) {
      tab.icon = icon;
      bus.emit('tabs:changed');
    }
    bus.emit('board:icon-changed', { path, icon });
  });
}

export function stackBoardTabs(sourcePath, targetPath, { showStack = false } = {}) {
  return queueNavigation(() => {
    const source = tabFor(sourcePath);
    const target = tabFor(targetPath);
    if (!source || !target || source === target || (source.stack && source.stack === target.stack)) return;
    const stack = target.stack || source.stack || uid('abas');
    const groups = boardTabGroups();
    const members = groups.find((group) => group.includes(source));
    if (showStack) {
      const destination = groups.find((group) => group.includes(target));
      const tabs = ws.tabs.filter((tab) => !members.includes(tab));
      tabs.splice(tabs.indexOf(destination.at(-1)) + 1, 0, ...members);
      ws.tabs = tabs;
    }
    target.stack = stack;
    for (const tab of members) tab.stack = stack;
    return persistTabs(showStack ? { stack, openStack: true } : undefined);
  });
}

export function reorderTabGroup(path, targetPath, after) {
  return queueNavigation(() => {
    const source = tabFor(path), target = tabFor(targetPath);
    const groups = boardTabGroups();
    const from = groups.find((group) => group.includes(source));
    const to = groups.find((group) => group.includes(target));
    if (!from || !to || from === to || [...from, ...to].some((tab) => tab.pinned)) return;
    groups.splice(groups.indexOf(from), 1);
    groups.splice(groups.indexOf(to) + Number(after), 0, from);
    ws.tabs = groups.flat();
    return persistTabs({ reorderedGroups: true });
  });
}

export function toggleStackDivider(path) {
  return queueNavigation(() => {
    const tab = tabFor(path);
    if (!tab?.stack || ws.tabs.find(item => item.stack === tab.stack) === tab) return;
    if (tab.dividerBefore) delete tab.dividerBefore;
    else tab.dividerBefore = true;
    return persistTabs({ stack: tab.stack, openStack: true });
  });
}

export function reorderStackTab(path, targetPath, after, movingDivider = false, ontoDivider = false) {
  return queueNavigation(() => {
    const source = tabFor(path), target = tabFor(targetPath);
    if (!source?.stack || source.stack !== target?.stack || (source === target && movingDivider === ontoDivider)) return;
    // Treat gaps as rows during a drag, never as tabs in the stored session.
    const rows = ws.tabs.filter(tab => tab.stack === source.stack)
      .flatMap(tab => tab.dividerBefore ? [{ divider: tab }, tab] : [tab]);
    const from = movingDivider ? rows.find(row => row.divider === source) : source;
    const to = ontoDivider ? rows.find(row => row.divider === target) : target;
    if (!from || !to) return;
    rows.splice(rows.indexOf(from), 1);
    const at = rows.indexOf(to) + Number(after);
    if (movingDivider && (!at || at === rows.length || rows[at].divider || rows[at - 1].divider)) return;
    rows.splice(at, 0, from);
    const members = [];
    for (const [i, row] of rows.entries()) {
      if (row.divider) continue;
      if (members.length && rows[i - 1].divider) row.dividerBefore = true;
      else delete row.dividerBefore;
      members.push(row);
    }
    let index = 0;
    ws.tabs = ws.tabs.map((tab) => tab.stack === source.stack ? members[index++] : tab);
    return persistTabs({ stack: source.stack });
  });
}

function detachDivider(tab) {
  if (!tab.dividerBefore) return;
  const next = ws.tabs.slice(ws.tabs.indexOf(tab) + 1).find(item => item.stack === tab.stack);
  if (next) next.dividerBefore = true;
  delete tab.dividerBefore;
}

export function unstackBoardTab(path, all = false) {
  return queueNavigation(() => {
    const stack = tabFor(path)?.stack;
    if (!stack) return;
    for (const tab of ws.tabs) {
      if (tab.stack === stack && (all || boardDir(tab.path) === boardDir(path))) {
        detachDivider(tab);
        delete tab.stack;
      }
    }
    return persistTabs();
  });
}

export function setBoardTabColor(path, color) {
  return queueNavigation(() => {
    const tab = tabFor(path);
    if (!tab || !isThemeColor(color) || (tab.color || '') === color) return;
    if (color) tab.color = color;
    else delete tab.color;
    return persistTabs(tab.stack ? { stack: tab.stack } : undefined);
  });
}

export function toggleBoardTabPinned(path) {
  return queueNavigation(() => {
    const tab = tabFor(path);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    return persistTabs();
  });
}

function removeTab(tab) {
  detachDivider(tab);
  ws.tabs.splice(ws.tabs.indexOf(tab), 1);
  boardHistories.delete(boardDir(tab.path));
}

export function closeBoardTab(path) {
  return queueNavigation(async () => {
    const tab = tabFor(path);
    if (!tab || tab.pinned || (ws.tabs.length === 1 && !tab.path.length)) return;
    if (boardDir() === boardDir(path)) {
      const next = lastUsedTab(ws.tabs.filter((other) => other !== tab));
      await (await loadBoard(next?.path || [], { existingOnly: !!next, closing: tab })).session;
    } else {
      removeTab(tab);
      await persistTabs();
    }
  });
}

/** Relê o board do disco se outro programa o alterou (ex.: editado em outro editor .md). */
export function checkExternalChange(force = false) {
  return queueNavigation(async () => {
    await settingsQueue;
    const pending = settingsQueue;
    const config = await api.readText('workspace.md');
    if (pending === settingsQueue) applyWorkspaceName(parseWorkspace(config).name);
    if (!ws.board || ws.syncedDraft || ws.dirty || pendingBoardTasks.size) return false;
    const st = await api.stat(boardFile());
    if (ws.dirty || pendingBoardTasks.size || !st || (!force && st.mtime <= ws.mtime)) return false;
    if (await api.readText(boardFile()) === ws.diskSource || ws.dirty || pendingBoardTasks.size) return false;
    await loadBoard(ws.path, { keepHistory: true, existingOnly: true });
    bus.emit('board:changed', { reason: 'external' });
    log('info', `board recarregado (alterado fora do app): ${boardFile()}`);
    return true;
  });
}

let saveTimer;
let writing = Promise.resolve();
let writingBoard = false;

function setSaveState(s, error = '') {
  if (ws.saveState === s && ws.saveError === error) return;
  ws.saveState = s;
  ws.saveError = error;
  bus.emit('save:state', s);
}

export function scheduleSave() {
  if (ws.syncedDraft) return;
  ws.dirty = true;
  if (!writingBoard && ws.saveState !== 'error') setSaveState('pending');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 350);
}

export function flush() {
  clearTimeout(saveTimer);
  writing = writing.then(async () => {
    if (!ws.dirty || !ws.board) return;
    ws.dirty = false;
    const file = boardFile();
    writingBoard = true;
    const previousError = ws.saveError;
    setSaveState('saving');
    try {
      const source = serializeBoard(ws.board);
      await api.writeText(file, source, ws.diskSource);
      ws.diskSource = source;
      const stat = await api.stat(file).catch(() => null);
      ws.mtime = stat?.mtime || ws.mtime;
      setSaveState(ws.dirty ? 'pending' : 'saved');
    } catch (e) {
      ws.dirty = true;
      const detail = e?.message || String(e);
      const conflict = detail.includes('Sua edição continua aberta');
      const shown = conflict ? t('O conteúdo mudou em disco. Sua edição continua aberta.') : detail;
      if (conflict && shown !== previousError) toast(shown, 'error');
      setSaveState('error', shown);
      log('error', `falha ao salvar ${file}: ${e}`);
    } finally { writingBoard = false; }
  });
  return writing;
}

export function renameBoardTitle(title, {
  root = ws.root, path = ws.path, originalTitle = ws.board?.title, originalSource = ws.diskSource,
} = {}) {
  return queueNavigation(async () => {
    if (!ws.board || ws.root !== root || boardDir() !== boardDir(path)) {
      throw new Error(t('O Space aberto mudou. Abra a renomeação novamente.'));
    }
    if (!title || title === originalTitle) return;
    ws.objectBusy = true;
    bus.emit('objects:busy', true);
    try {
      await saveBeforeBoardChange();
      assertStorageReady();
      const file = boardFile(path);
      const parentPath = path.slice(0, -1);
      const originalId = parseFrontmatter(originalSource ?? '').meta.id;
      const { source, latest, renamed, parentEdit, stat } = await storageTransaction(async (tx) => {
        // Publish the journal before reading either board so MCP mutations cannot
        // slip between the reads and the two writes.
        const source = await api.readText(file);
        if (originalId && parseFrontmatter(source).meta.id !== originalId) {
          throw new Error(t('O Space aberto mudou. Abra a renomeação novamente.'));
        }
        const latest = source === ws.diskSource ? ws.board : parseBoard(source);
        if (latest.title !== originalTitle && latest.title !== title) {
          throw new Error(t('O título do Space mudou em disco. Abra a renomeação novamente.'));
        }
        const renamed = latest.title === title ? source : serializeBoard({ ...latest, title });
        let parentEdit;
        if (path.length) {
          const parentFile = boardFile(parentPath);
          const parent = parseBoard(await api.readText(parentFile));
          const refs = parent.cards.filter((card) => card.type === 'board'
            && !card.props.target && card.props.ref === path.at(-1) && card.body !== title);
          if (refs.length) {
            for (const card of refs) card.body = title;
            parentEdit = { path: parentPath, board: parent };
          }
        }
        if (renamed !== source) await tx.write(file, renamed);
        if (parentEdit) await tx.write(boardFile(parentPath), serializeBoard(parentEdit.board));
        const stat = await api.stat(file).catch(() => null);
        return { source, latest, renamed, parentEdit, stat };
      });
      const refreshed = source !== ws.diskSource;
      Object.assign(ws, { board: latest, diskSource: renamed });
      latest.title = title;
      ws.mtime = stat?.mtime || ws.mtime;
      ws.titles[ws.titles.length - 1] = title;
      updateTabTitle(path, title);
      if (refreshed) {
        useBoardHistory(false);
        bus.emit('board:changed', { reason: 'external' });
      }
      bus.emit('board:titled', title);
      if (parentEdit) bus.emit('board:background-edit', parentEdit);
    } finally {
      ws.objectBusy = false;
      bus.emit('objects:busy', false);
    }
  });
}

// ---------------------------------------------------------------- histórico

const boardHistories = new Map();
let hist = { stack: [], idx: -1 };
const snapshot = () => JSON.stringify(ws.board.cards);

function preserveBookmarkInHistory(history, current) {
  history.stack = history.stack.map((text) => {
    const cards = JSON.parse(text);
    const previous = cards.find((card) => card.id === current.id && isBookmarkCard(card));
    if (!previous || (previous.props.url && previous.props.url !== current.props.url)
        || (!previous.props.url && !previous.props.preview)) return text;
    if (!previous.props.bookmarkTitle) previous.body = current.automaticTitle ?? current.body;
    for (const key of ['url', 'preview', 'previewRevision', 'siteIcon', 'bookmarkPending']) {
      previous.props[key] = current.props[key];
    }
    return JSON.stringify(cards);
  });
}

function retainedMedia() {
  const refs = new Set();
  for (const { stack } of boardHistories.values()) {
    for (const state of stack) for (const ref of mediaReferences(state)) refs.add(ref);
  }
  return [...refs];
}

export function retainsLegacyPreview(path, preview, exceptId) {
  return (boardHistories.get(boardDir(path))?.stack || []).some((state) =>
    JSON.parse(state).some((card) => isBookmarkCard(card) && card.id !== exceptId && card.props.preview === preview));
}

export async function cleanUnusedMedia() {
  let total = 0;
  await runObjectOperation(async () => {
    assertStorageReady();
    total = await api.collectMedia(await api.listMedia(), retainedMedia());
    return {};
  });
  return total;
}

function useBoardHistory(keepHistory) {
  const key = boardDir();
  const previous = boardHistories.get(key);
  const cards = snapshot();
  const comparable = (cards) => serializeBoard({ ...ws.board, cards });
  const matches = previous && (keepHistory || comparable(JSON.parse(previous.stack[previous.idx])) === comparable(ws.board.cards));
  hist = matches ? previous : { stack: [cards], idx: 0 };
  boardHistories.set(key, hist);
  bus.emit('history:changed');
}

export const canUndo = () => hist.idx > 0;
export const canRedo = () => hist.idx < hist.stack.length - 1;

function recordState(history, state) {
  if (history.stack[history.idx] === state) return false;
  history.stack.length = history.idx + 1;
  history.stack.push(state);
  if (history.stack.length > 200) history.stack.shift();
  history.idx = history.stack.length - 1;
  return true;
}

function record() {
  if (recordState(hist, snapshot())) bus.emit('history:changed');
}

/** Chame depois de qualquer mudança feita pelo usuário. */
export function commit(label = 'editar') {
  record();
  scheduleSave();
  bus.emit('board:changed', { reason: 'commit', label });
}

export function applyContentSize(card, { w, h }) {
  if (card.w === w && card.h === h) return;
  Object.assign(card, { w, h });
  hist.stack[hist.idx] = snapshot();
  scheduleSave();
  bus.emit('board:changed', { reason: 'content-size' });
}

export function editBoardCards(path, edit, label) {
  const root = ws.root;
  return queueNavigation(async () => {
    if (root !== ws.root) throw new Error('O workspace mudou.');
    if (boardDir(path) === boardDir()) {
      if (edit(ws.board.cards) !== false) commit(label);
      await flush();
      if (ws.saveState === 'error') throw new Error(t('Não foi possível salvar a página.'));
      return ws.board;
    }
    assertStorageReady();
    const file = boardFile(path);
    const source = await api.readText(file);
    const board = parseBoard(source);
    const before = JSON.stringify(board.cards);
    if (edit(board.cards) === false) return board;
    await api.writeText(file, serializeBoard(board), source);
    const key = boardDir(path);
    let history = boardHistories.get(key);
    if (history?.stack[history.idx] !== before) {
      history = { stack: [before], idx: 0 };
      boardHistories.set(key, history);
    }
    recordState(history, JSON.stringify(board.cards));
    bus.emit('board:background-edit', { board, path });
    return board;
  });
}

function restore() {
  ws.board.cards = JSON.parse(hist.stack[hist.idx]);
  scheduleSave();
  bus.emit('history:changed');
  bus.emit('board:changed', { reason: 'history' });
}

export function undo() { if (!ws.objectBusy && canUndo()) { hist.idx--; restore(); } }
export function redo() { if (!ws.objectBusy && canRedo()) { hist.idx++; restore(); } }

// ---------------------------------------------------------------- cards: operações

export function findCard(id) { return ws.board.cards.find((c) => c.id === id); }

export function addCard(partial, { preservePageBorder = false } = {}) {
  const card = { id: uid('c'), type: 'note', x: 0, y: 0, w: 288, h: 192, props: {}, body: '', ...partial };
  if (card.type === 'board' && !preservePageBorder && !Object.hasOwn(card.props, 'borderColor')) {
    card.props = { ...card.props, borderColor: randomPageBorderColor() };
  }
  card.props = { ...card.props, createdAt: Date.now() };
  ws.board.cards.push(card);
  return card;
}

export function removeCards(ids) {
  const set = new Set(ids);
  // setas ligadas a cards removidos também saem
  for (const c of ws.board.cards) {
    if (c.type === 'arrow' && (set.has(c.props.from) || set.has(c.props.to))) set.add(c.id);
  }
  const removed = ws.board.cards.filter((c) => set.has(c.id));
  ws.board.cards = ws.board.cards.filter((c) => !set.has(c.id));
  return removed;
}

// ---------------------------------------------------------------- boards filhos (pastas)

async function uniqueName(dir, base, ext = '') {
  let name = `${base}${ext}`;
  for (let n = 2; await api.stat(join(dir, name)); n++) name = `${base}-${n}${ext}`;
  return name;
}

export async function createChildBoard(title) {
  if (ws.syncedDraft) throw new Error(t('Crie páginas fora do editor de grupo.'));
  const dir = boardDir();
  const folder = await uniqueName(dir, slugify(title));
  const child = newBoard(title);
  await api.writeText(join(dir, folder, 'board.md'), serializeBoard(child));
  log('info', `board criado: ${join(dir, folder)}`);
  return folder;
}

export async function renameChildBoard(folder, title) {
  if (ws.syncedDraft) return;
  const path = [...ws.path, folder];
  const f = boardFile(path);
  try {
    const b = parseBoard(await api.readText(f));
    b.title = title;
    await api.writeText(f, serializeBoard(b));
    updateTabTitle(path, title);
    bus.emit('board:background-edit', { board: b, path });
  } catch (e) { log('error', `falha ao renomear board ${folder}: ${e}`); }
}

export async function trashChildBoard(folder) {
  try {
    const dest = await api.trash(join(boardDir(), folder));
    log('info', `board movido para a lixeira: ${join(boardDir(), folder)} → ${dest}`);
  } catch (e) { log('error', `falha ao apagar board ${folder}: ${e}`); }
}

// ---------------------------------------------------------------- documentos (.md avulsos)

export async function createDoc(title) {
  if (ws.syncedDraft) throw new Error(t('Crie documentos fora do editor de grupo.'));
  const dir = join(boardDir(), 'docs');
  const name = await uniqueName(dir, slugify(title), '.md');
  await api.writeText(join(dir, name), serializeDoc({ title, text: '' }));
  log('info', `documento criado: ${join(dir, name)}`);
  return `docs/${name}`;
}

const topicDirectory = 'topics';
export const validTopicId = (id) => /^topic_[a-z0-9]{8}$/.test(id || '');
export function topicFile(id) {
  if (!validTopicId(id)) throw new Error(t('Referência de tópico inválida.'));
  return join(topicDirectory, id + '.md');
}

export async function createTopic(title, text = '') {
  const id = uid('topic');
  await writeTopic(id, { title, text });
  return id;
}

export const readTopic = (id) => readDoc(topicFile(id));
export async function writeTopic(id, doc, previous) {
  const root = ws.root;
  const source = await writeDoc(topicFile(id), doc, previous);
  if (ws.root === root) bus.emit('topic:changed', { id, doc });
  return source;
}

export async function listTopics() {
  if (!(await api.stat(topicDirectory))) return [];
  const entries = await api.list(topicDirectory);
  const ids = entries.filter(({ is_dir, name }) => !is_dir && name.endsWith('.md') && validTopicId(name.slice(0, -3)))
    .map(({ name }) => name.slice(0, -3));
  const topics = [];
  for (let i = 0; i < ids.length; i += 16) {
    const found = await Promise.allSettled(ids.slice(i, i + 16).map(async (id) => ({ id, title: (await readTopic(id)).title })));
    for (const item of found) if (item.status === 'fulfilled') topics.push(item.value);
  }
  return topics.sort((a, b) => a.title.localeCompare(b.title));
}

export const docFullPath = (rel) => join(boardDir(), rel);
export async function readDoc(fullPath) {
  const diskSource = await api.readText(fullPath);
  const source = diskSource.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const { body } = parseFrontmatter(source);
  const lineOffset = source.slice(0, source.length - body.length).split('\n').length - 1
    + Number(body.startsWith('\n'));
  return { ...parseDoc(source), lineOffset, diskSource };
}
export async function writeDoc(fullPath, doc, previous) {
  const source = serializeDoc(doc);
  await api.writeText(fullPath, source, previous);
  return source;
}

export async function retitleDoc(rel, title) {
  if (ws.syncedDraft) return;
  try {
    const full = docFullPath(rel);
    const d = await readDoc(full);
    d.title = title;
    await writeDoc(full, d);
  } catch (e) { log('error', `falha ao renomear doc ${rel}: ${e}`); }
}

// ---------------------------------------------------------------- assets (imagens)

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jxl: 'image/jxl', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' };
const urlCache = new Map();
const bannerAssets = new Map();
const BANNER_CACHE_BYTES = 48 * 1024 * 1024;
const assetType = (path) => MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
export const isJpegXL = (file) => file.type === MIME.jxl || /\.jxl$/i.test(file.name);
export const isImageFile = (file) => file.type.startsWith('image/') || isJpegXL(file);
export function clipboardImages(data) {
  const files = [...(data?.files || [])].filter(isImageFile);
  return files.length ? files : [...(data?.items || [])].filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile()).filter((file) => file && isImageFile(file));
}
export const isImageAsset = (ref) => assetType(ref).startsWith('image/');
const assetFile = (rel, path) => mediaPath(rel) || join(boardDir(path), rel);
export const readAssetImage = (rel, path = ws.path) => api.readImage(assetFile(rel, path), assetType(rel));
const posterRequests = new Map();
let posterQueue = Promise.resolve();

function pruneBannerAssets() {
  let bytes = 0;
  let count = 0;
  for (const asset of [...bannerAssets.values()].reverse()) {
    if (!asset.url || asset.users) continue;
    bytes += asset.size;
    count++;
    if (bytes <= BANNER_CACHE_BYTES && count <= 12) continue;
    URL.revokeObjectURL(asset.url);
    if (asset.motionURL) URL.revokeObjectURL(asset.motionURL);
    bannerAssets.delete(asset.key);
  }
}

export async function acquireBannerAsset(rel, path = ws.path) {
  const root = ws.root;
  const file = assetFile(rel, path);
  const entry = await api.stat(file);
  if (ws.root !== root || !entry || entry.is_dir) throw new Error(t('Imagem indisponível.'));
  const key = JSON.stringify([root, file, entry.size, entry.mtime]);
  let asset = bannerAssets.get(key);
  if (!asset) {
    asset = { key, size: entry.size, users: 0, url: null };
    asset.ready = api.readImage(file, assetType(file)).then(async (blob) => {
      asset.size = blob.size;
      asset.animated = await isAnimatedImage(blob);
      asset.url = URL.createObjectURL(blob);
      return asset.url;
    }).catch((error) => { bannerAssets.delete(key); throw error; });
  }
  bannerAssets.delete(key);
  bannerAssets.set(key, asset);
  asset.users++;
  function release() {
    asset.users--;
    pruneBannerAssets();
  }
  function motionFrame(image) {
    // Animações leves continuam rodando. As maiores compartilham uma prévia por arquivo.
    if (!asset.animated || (asset.size < 2 * 1024 * 1024
        && image.naturalWidth * image.naturalHeight < 1024 * 768)) return null;
    asset.motionFrame ||= Promise.resolve().then(() => makeMotionFrame(image)).then((blob) => {
      if (!blob || bannerAssets.get(key) !== asset) return null;
      asset.size += blob.size;
      asset.motionURL = URL.createObjectURL(blob);
      return asset.motionURL;
    }).catch(() => null);
    return asset.motionFrame;
  }
  try { return { url: await asset.ready, bytes: entry.size, motionFrame, release }; }
  catch (error) { release(); throw error; }
}

export function requestAssetPoster(rel, path = ws.path) {
  const file = assetFile(rel, path);
  const root = ws.root;
  const key = JSON.stringify([root, file]);
  if (!posterRequests.has(key)) {
    const task = posterQueue.then(() => ws.root === root && api.readPoster(file)).catch(() => null);
    posterQueue = task;
    posterRequests.set(key, task.finally(() => posterRequests.delete(key)));
  }
  return posterRequests.get(key);
}

export async function saveAsset(file) {
  const dot = file.name.lastIndexOf('.');
  const type = Object.keys(MIME).find((extension) => MIME[extension] === file.type);
  const ext = isJpegXL(file) ? 'jxl'
    : type || (dot > 0 ? file.name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '') || 'png';
  const ref = await api.putMedia(file, ext);
  if (file.size >= 1024 * 1024) requestAssetPoster(ref);
  return ref;
}

export async function assetURL(rel, path = ws.path) {
  const full = assetFile(rel, path);
  const key = JSON.stringify([ws.root, full]);
  if (urlCache.has(key)) return urlCache.get(key);
  const url = `data:${assetType(rel)};base64,${await api.readB64(full)}`;
  urlCache.set(key, url);
  return url;
}

// ---------------------------------------------------------------- recentes (config do app, em .md)

export async function readRecents() {
  try {
    const text = await api.configRead();
    const { meta, body } = parseFrontmatter(text);
    const list = body.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim()).filter(Boolean);
    return { last: meta.last ? String(meta.last) : '', recents: list };
  } catch { return { last: '', recents: [] }; }
}

export async function rememberWorkspace(root) {
  await api.rememberWorkspace(root);
}
