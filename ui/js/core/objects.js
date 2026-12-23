import { api } from './api.js';
import { bus } from './bus.js';
import { t } from '../i18n.js';
import { newBoard, parseBoard, serializeBoard, parseFrontmatter, stringifyFrontmatter, uid, isBookmarkCard, isCardLocked } from './format.js';
import * as W from './workspace.js';
import { blockBounds, expandGroups, insideFrame, isSyncedPath, remapContact, remapGroup } from './groups.js';
import { canSyncCards, readSyncedBoard, syncedInstance, syncedPath } from './synced-blocks.js';
import { storageTransaction } from './storage-journal.js';
import { isImageType, mediaPath, mediaReferences } from './media.js';

export const scratchpadDir = '.tela/scratchpad';
export const modelFolder = (name) => /^modelo_[a-z0-9]{8}$/.test(name);
const trashDir = '.trash';
export const trashRetentionOptions = [0, 7, 21, 30];
const dayMs = 86400000;
export const trashRetentionDays = () => trashRetentionOptions.includes(W.ws.settings.trashRetentionDays)
  ? W.ws.settings.trashRetentionDays : 0;
const keyOf = W.boardDir;
const inside = (a, b) => W.within(a, b);
const ownedFolder = (card) => card.type === 'board' && !card.props.target
  && /^[^./\\:][^/\\:]*$/.test(card.props.ref || '');
export function canTrash(card) {
  switch (card.type) {
    case 'board': return ownedFolder(card);
    case 'image':
    case 'image-frame':
    case 'banner':
    case 'audio': return !!card.props.src;
    case 'doc': return !!card.props.ref;
    case 'bookmark':
    case 'button-mark': return !!(card.props.url || card.props.preview);
    case 'synced': return !!card.props.syncId;
    case 'database': return true;
    default: return false;
  }
}
export function trashEntryCards(cards) {
  const objects = cards.filter(({ type }) => type !== 'arrow');
  return objects.length ? objects : cards;
}
const clone = (card) => ({ ...card, props: { ...card.props } });
const readBoard = async (path) => parseBoard(await api.readText(W.boardFile(path)));
const bookmarkFile = (card) => /^assets\/bookmark_[a-z0-9-]+\.json$/i.test(card.props.preview || '')
  ? card.props.preview : null;
const bookmarkPath = (card, path) => card.props.preview?.endsWith('.json') && mediaPath(card.props.preview)
  || (bookmarkFile(card) && W.join(path, bookmarkFile(card)));
const resource = (card) => {
  if (isBookmarkCard(card)) {
    const value = bookmarkFile(card);
    return value ? { key: 'preview', value } : null;
  }
  const key = card.type === 'doc' ? 'ref' : isImageType(card.type) ? 'src' : null;
  const value = key && card.props[key];
  return value && /^(?:docs|assets)\/[^/\\:]+$/.test(value) ? { key, value } : null;
};

export async function folderAlias(card, from) {
  if (card.type !== 'board' || !card.props.ref || card.props.target) return clone(card);
  const path = [...from, card.props.ref];
  const info = await W.readBoardInfo(path).catch(() => null);
  const copy = clone(card);
  delete copy.props.ref;
  copy.props.target = keyOf(path);
  if (info?.id) copy.props.targetId = String(info.id);
  return copy;
}

async function freePath(dir, name) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let path = W.join(dir, name);
  for (let n = 2; await api.stat(path); n++) path = W.join(dir, `${stem}-${n}${ext}`);
  return path;
}

const transaction = (run, options) => storageTransaction(run, {
  ...options, log: (failure) => W.log('error', `diário de arquivos: ${failure}`),
});

export async function readBookmarkPreview(card, path) {
  const file = bookmarkPath(card, path);
  if (!file) return null;
  return JSON.parse(await api.readText(file));
}

async function putSiteIcon(data) {
  const encoded = /^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/.exec(data || '')?.[1];
  if (encoded) return api.putMedia(new Blob([Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))],
    { type: 'image/png' }), 'png');
  if (!/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/.test(data || '')) return null;
  const image = new Image(64, 64);
  image.src = data;
  try { await image.decode(); } catch { return null; }
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const scale = 64 / Math.max(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return png ? api.putMedia(png, 'png') : null;
}

export async function loadButtonMarkIcon(source, url, { replace = false } = {}) {
  const preview = await api.fetchBookmark(url, { iconOnly: true });
  if (!preview.icon) return false;
  const draft = W.ws.syncedDraft;
  if (draft && keyOf(source.path) === keyOf(W.ws.path) && source.boardId === W.ws.board.id) {
    const card = W.findCard(source.id);
    if (card?.type !== 'button-mark' || card.props.url !== url || (!replace && card.props.siteIcon)) return false;
    const media = await putSiteIcon(preview.icon);
    if (!media || W.ws.syncedDraft !== draft || W.findCard(source.id) !== card) return false;
    card.props.siteIcon = media;
    W.commit('atualizar ícone do site');
    return true;
  }
  const ids = await W.runObjectOperation(() => transaction(async (tx) => {
    const { path, id, root, boardId } = source;
    const { ws } = W;
    if (ws.root !== root || ws.board.id !== boardId || keyOf(ws.path) !== keyOf(path)) return {};
    const board = await readBoard(path);
    const card = board.cards.find((card) => card.id === id && card.type === 'button-mark');
    if (!card || card.props.url !== url || (!replace && card.props.siteIcon)) return {};
    const media = await putSiteIcon(preview.icon);
    if (!media) return {};
    const old = card.props.siteIcon;
    if (old === media) return { ids: [id] };
    card.props.siteIcon = media;
    await tx.write(W.boardFile(path), serializeBoard(board));
    return { changes: [path], history: true, bookmark: card, ids: [id], retiredMedia: mediaPath(old) ? [old] : [] };
  }));
  return ids.length > 0;
}

export function saveBookmarkPreview(source, url, preview) {
  const { path, id, root, boardId, revision, draft } = source;
  const { ws } = W;
  async function save() {
    if (ws.root !== root || (draft && (ws.syncedDraft !== draft || keyOf(ws.path) !== keyOf(path)))) return {};
    const boardFile = W.boardFile(path);
    const disk = draft ? null : await api.readText(boardFile);
    const board = draft ? ws.board : parseBoard(disk);
    const card = board.id === boardId && board.cards.find((item) => item.id === id && item.type === 'bookmark');
    const matches = () => card && card.props.previewRevision === revision && (!card.props.url || card.props.url === url);
    if (!matches()) return {};

    const old = card.props.preview;
    const oldIcon = card.props.siteIcon;
    const file = bookmarkPath(card, path);
    const saved = file ? await api.readText(file).catch(() => null) : null;
    if (saved && (preview.limited || preview.imageUnavailable)) {
      const previous = await readBookmarkPreview(card, path).catch(() => null);
      if (previous?.url === url) {
        if (preview.limited && !previous.limited) throw new Error(t('O site não liberou uma nova prévia. A prévia salva foi mantida.'));
        if (preview.imageUnavailable && previous.image) throw new Error(t('Não foi possível atualizar a imagem. A prévia salva foi mantida.'));
      }
    }
    const { title, description, site, limited } = preview;
    const encoded = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(preview.image || '')?.[1];
    const image = encoded ? await api.putMedia(new Blob([Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))],
      { type: 'image/jpeg' }), 'jpg') : null;
    const snapshot = JSON.stringify({ url, title, description, image,
      ...(site && { site }), ...(limited && { limited: true }) });
    const icon = await putSiteIcon(preview.icon) || (card.props.url === url ? oldIcon : null);
    if (saved === snapshot && icon === (oldIcon || null) && !card.props.bookmarkPending) return {};
    const ref = await api.putMedia(new Blob([snapshot], { type: 'application/json' }), 'json');
    if (draft && (ws.syncedDraft !== draft || ws.board !== board || W.findCard(id) !== card || !matches())) return {};

    card.props.preview = ref;
    card.body = card.props.bookmarkTitle || preview.title;
    card.props.url = url;
    if (icon) card.props.siteIcon = icon;
    else delete card.props.siteIcon;
    delete card.props.bookmarkPending;
    card.props.previewRevision = uid('pv');
    if (draft) {
      W.commit('atualizar prévia do bookmark');
      return {};
    }
    await api.writeText(boardFile, serializeBoard(board), disk);
    return { changes: [path], history: true, bookmark: { ...card, automaticTitle: preview.title }, retiredMedia: [old, oldIcon].filter(mediaPath) };
  }
  return draft ? W.trackBoardTask(save()) : W.runObjectOperation(save);
}

function selectedCards(board, ids, deleting = false) {
  const requested = expandGroups(board.cards, ids);
  const objects = new Set(board.cards.filter((card) => card.type !== 'arrow' && requested.has(card.id)).map(({ id }) => id));
  return board.cards.filter((card) => {
    if (card.type !== 'arrow') return objects.has(card.id);
    const from = objects.has(card.props.from), to = objects.has(card.props.to);
    return deleting ? requested.has(card.id) || from || to : from && to;
  });
}

function position(cards, destination, at) {
  const placed = cards.filter((card) => card.type !== 'arrow');
  if (!placed.length) return;
  const x = Math.min(...placed.map((card) => card.x));
  const y = Math.min(...placed.map((card) => card.y));
  const body = destination.filter((card) => card.type !== 'arrow');
  const origin = at || {
    x: body.length ? Math.min(...body.map((card) => card.x)) : 72,
    y: body.length ? Math.max(...body.map((card) => card.y + card.h)) + W.ws.settings.grid : 72,
  };
  for (const card of placed) { card.x += origin.x - x; card.y += origin.y - y; }
}

async function transferResource(tx, item, from, to, move) {
  const state = await api.stat(from);
  if (!state || state.is_dir) throw new Error(t('Arquivo do objeto indisponível: {value}', { value: item.value }));
  if (move) await tx.rename(from, to);
  else await tx.copy(from, to);
}

export function transferObjects(source, ids, destination, { copy = false, at, modelTitle } = {}) {
  const root = W.ws.root;
  return W.runObjectOperation(() => transaction(async (tx) => {
    if (W.ws.root !== root) throw new Error(t('O workspace mudou.'));
    const same = keyOf(source) === keyOf(destination);
    const from = await readBoard(source);
    const to = modelTitle ? newBoard(modelTitle) : same ? from : await readBoard(destination);
    const originals = selectedCards(from, ids);
    if (!originals.length) throw new Error(t('Selecione ao menos um objeto do canvas.'));
    if (modelTitle) {
      if (originals.length > 256) throw new Error(t('Selecione até 256 blocos para salvar um modelo.'));
      to.meta.scratchpad = true;
    }
    if (isSyncedPath(destination) && originals.some(({ type }) => ['synced', 'database', 'database-query'].includes(type))) {
      throw new Error(t('Escolha uma página fora do grupo sincronizado.'));
    }
    if (!copy && originals.some(isCardLocked)) throw new Error(t('Destrave os objetos antes de movê-los para outra posição.'));
    for (const card of originals.filter(ownedFolder)) {
      if (!same && !copy && inside(destination, [...source, card.props.ref])) throw new Error(t('Escolha um destino fora da página que está sendo movida.'));
    }
    const originalIds = new Set(originals.map(({ id }) => id));
    const remaining = from.cards.filter((card) => !originalIds.has(card.id));
    const idMap = new Map(originals.map(({ id }) => [id, copy ? uid('c') : id]));
    const relocations = [];
    const resources = new Map();
    const incoming = [];
    const groups = new Map();
    for (const original of originals) {
      const card = copy ? await folderAlias(original, source) : clone(original);
      if (copy) remapGroup(card, groups);
      card.id = idMap.get(original.id);
      // Restaurações anteriores podem introduzir um ID igual em um board diferente.
      if (!same && to.cards.some(({ id }) => id === card.id)) throw new Error(t('Já existe um objeto com este ID na pasta de destino.'));
      if (card.type === 'arrow') {
        card.props.from = idMap.get(card.props.from);
        card.props.to = idMap.get(card.props.to);
      }
      if (!same && !copy && ownedFolder(card)) {
        const previous = [...source, card.props.ref];
        const next = await freePath(keyOf(destination), card.props.ref);
        await tx.rename(keyOf(previous), next);
        const path = W.splitPath(next);
        card.props.ref = path.at(-1);
        relocations.push({ from: previous, to: path });
      }
      const item = !same && resource(card);
      if (item) {
        if (!resources.has(item.value)) {
          const [dir, name] = W.splitPath(item.value);
          const file = await freePath(W.join(destination, dir), name);
          const inUse = remaining.some((other) => resource(other)?.value === item.value);
          await transferResource(tx, item, W.join(source, item.value), file, !copy && !inUse);
          resources.set(item.value, W.splitPath(file).slice(destination.length).join('/'));
        }
        card.props[item.key] = resources.get(item.value);
      }
      incoming.push(card);
    }
    if (!copy) from.cards = remaining;
    position(incoming, to.cards, at);
    to.cards.push(...incoming);
    const output = serializeBoard(to);
    if (modelTitle && new TextEncoder().encode(output).length > 2 * 1024 * 1024) {
      throw new Error(t('O conteúdo do modelo ultrapassa 2 MiB.'));
    }
    if (modelTitle) await tx.create(W.boardFile(destination), output);
    else await tx.write(W.boardFile(destination), output);
    if (!same && !copy) await tx.write(W.boardFile(source), serializeBoard(from));
    W.log('info', `${copy ? 'copiar' : 'mover'} ${incoming.length} objeto(s): /${keyOf(source)} → /${keyOf(destination)}`);
    return { changes: !same && !copy ? [source, destination] : [destination], relocations, history: same || keyOf(source).startsWith(scratchpadDir + '/'), ids: incoming.map(({ id }) => id) };
  }));
}

export function createSyncedGroup(source, ids) {
  return W.runObjectOperation(() => transaction(async (tx) => {
    if (isSyncedPath(source)) throw new Error(t('Crie o grupo sincronizado em um board do workspace.'));
    const board = await readBoard(source);
    const frame = ids.length === 1 ? board.cards.find((card) => card.id === ids[0] && card.type === 'frame') : null;
    const picked = selectedCards(board, frame
      ? board.cards.filter((card) => card.type !== 'arrow' && insideFrame(card, frame)).map(({ id }) => id)
      : ids);
    const cards = picked.filter(({ type }) => type !== 'arrow');
    if (!canSyncCards(cards) || cards.some(isCardLocked)) {
      throw new Error(t('Selecione blocos compatíveis e destravados para sincronizar.'));
    }
    const syncId = uid('sync');
    const path = syncedPath(syncId);
    const shared = newBoard(frame?.body.trim() || t('Grupo sincronizado'));
    shared.meta.syncSourceId = board.id;
    const bounds = blockBounds(cards);
    const resources = new Set();
    for (const original of picked) {
      const card = await folderAlias(original, source);
      delete card.props.groupId;
      if (card.type !== 'arrow') {
        card.x -= bounds.x;
        card.y -= bounds.y;
      }
      const file = resource(card);
      if (file && !resources.has(file.value)) {
        await transferResource(tx, file, W.join(source, file.value), W.join(path, file.value), false);
        resources.add(file.value);
      }
      shared.cards.push(card);
    }
    const instance = syncedInstance(syncId, shared, { x: bounds.x - 12, y: bounds.y - 42 });
    const replaced = new Set(picked.map(({ id }) => id));
    board.cards = board.cards.filter(({ id }) => !replaced.has(id));
    const connections = new Map();
    for (const arrow of board.cards.filter(({ type }) => type === 'arrow')) {
      for (const end of ['from', 'to']) {
        if (!replaced.has(arrow.props[end])) continue;
        if (!connections.has(arrow.id)) connections.set(arrow.id, {});
        connections.get(arrow.id)[end] = arrow.props[end];
        arrow.props[end] = instance.id;
      }
    }
    if (connections.size) instance.props.syncConnections = JSON.stringify(Object.fromEntries(connections));
    board.cards.push(instance);
    await tx.create(W.boardFile(path), serializeBoard(shared));
    await tx.write(W.boardFile(source), serializeBoard(board));
    return { changes: [source], history: true, ids: [instance.id] };
  }));
}

export function pasteSyncedGroup(destination, syncId, at) {
  return W.runObjectOperation(() => transaction(async (tx) => {
    if (isSyncedPath(destination)) throw new Error(t('Cole a referência em um board fora do grupo sincronizado.'));
    const shared = await readSyncedBoard(syncId);
    const board = await readBoard(destination);
    const instance = syncedInstance(syncId, shared, at);
    if (!at) position([instance], board.cards);
    board.cards.push(instance);
    await tx.write(W.boardFile(destination), serializeBoard(board));
    return { changes: [destination], history: true, ids: [instance.id] };
  }));
}

export function detachSyncedGroup(destination, id) {
  return W.runObjectOperation(() => transaction(async (tx) => {
    const board = await readBoard(destination);
    const instance = board.cards.find((card) => card.id === id && card.type === 'synced');
    if (!instance || isCardLocked(instance)) throw new Error(t('Selecione um grupo sincronizado destravado.'));
    const shared = await readSyncedBoard(instance.props.syncId);
    const source = syncedPath(instance.props.syncId);
    const members = shared.cards.filter(({ type }) => type !== 'arrow');
    const bounds = blockBounds(members);
    const idMap = new Map();
    const occupied = new Set(board.cards.map((card) => card.id));
    for (const card of shared.cards) {
      const next = occupied.has(card.id) ? uid('c') : card.id;
      occupied.add(next);
      idMap.set(card.id, next);
    }
    const groups = new Map();
    const resources = new Map();
    const detached = [];
    for (const original of shared.cards) {
      const card = await folderAlias(original, source);
      card.id = idMap.get(original.id);
      if (card.type === 'arrow') {
        card.props.from = idMap.get(card.props.from);
        card.props.to = idMap.get(card.props.to);
      } else {
        card.x += instance.x + 12 - bounds.x;
        card.y += instance.y + 42 - bounds.y;
        if (instance.props.groupId) {
          card.props.groupId = instance.props.groupId;
          remapContact(card, groups);
        } else remapGroup(card, groups);
      }
      const file = resource(card);
      if (file) {
        if (!resources.has(file.value)) {
          const [dir, name] = W.splitPath(file.value);
          const path = await freePath(W.join(destination, dir), name);
          await transferResource(tx, file, W.join(source, file.value), path, false);
          resources.set(file.value, `${dir}/${W.splitPath(path).at(-1)}`);
        }
        card.props[file.key] = resources.get(file.value);
      }
      detached.push(card);
    }

    let connections;
    try { connections = JSON.parse(instance.props.syncConnections || '{}'); } catch { connections = {}; }
    const fallback = idMap.get(members[0]?.id);
    const disconnected = new Set();
    for (const arrow of board.cards.filter(({ type }) => type === 'arrow')) {
      for (const end of ['from', 'to']) {
        if (arrow.props[end] !== id) continue;
        if (!fallback) disconnected.add(arrow.id);
        else arrow.props[end] = idMap.get(connections?.[arrow.id]?.[end]) || fallback;
      }
    }
    board.cards = board.cards.filter((card) => card.id !== id && !disconnected.has(card.id));
    board.cards.push(...detached);
    await tx.write(W.boardFile(destination), serializeBoard(board));
    return { changes: [destination], history: true, ids: members.map((card) => idMap.get(card.id)) };
  }));
}

export async function trashObjects(source, ids) {
  if (!W.ws.objectBusy && keyOf(source) === keyOf() && W.ws.board) {
    const cards = selectedCards(W.ws.board, ids, true);
    if (!cards.some(canTrash)) {
      if (!cards.length) return [];
      const removed = new Set(cards.map(({ id }) => id));
      W.ws.board.cards = W.ws.board.cards.filter(({ id }) => !removed.has(id));
      W.commit('apagar objetos');
      bus.emit('objects:changed');
      return [];
    }
  }
  return W.runObjectOperation(async () => {
    const retired = [];
    const path = W.join(trashDir, uid('objetos'));
    const result = await transaction(async (tx) => {
      const board = await readBoard(source);
      const cards = selectedCards(board, ids, true);
      if (!cards.length) return {};
      const archived = cards.filter(canTrash);
      const keep = new Set(archived.map(({ id }) => id));
      const removed = new Set(cards.map(({ id }) => id));
      const canRestoreArrow = (card) => [card.props.from, card.props.to].every((id) => keep.has(id) || !removed.has(id));
      const attachments = cards.filter((card) => card.type === 'arrow' && canRestoreArrow(card)
        && [card.props.from, card.props.to].some((id) => keep.has(id)));
      const beforeLocalDeletion = board.cards.filter((card) => !keep.has(card.id)
        && (card.type !== 'arrow' || (!keep.has(card.props.from) && !keep.has(card.props.to))));
      const currentIds = new Set(board.cards.map(({ id }) => id));
      for (const previous of archived.length ? await readTrash() : []) {
        if (previous.legacy) continue;
        const entries = trashEntryCards(previous.cards);
        if (entries.every(({ id }) => currentIds.has(id)) && entries.some(({ id }) => keep.has(id))) {
          retired.push(await retiredPath(tx, previous.path));
        }
      }
      board.cards = board.cards.filter(({ id }) => !removed.has(id));
      const relocations = [];
      const files = {}, folders = {};
      let movedFile = false;
      for (const card of archived) {
        if (ownedFolder(card)) {
          const from = [...source, card.props.ref];
          if (await api.stat(keyOf(from))) {
            folders[card.id] = `pastas/${relocations.length}`;
            await tx.rename(keyOf(from), W.join(path, folders[card.id]));
            relocations.push({ from, to: null });
          }
        }
        const item = resource(card);
        if (item && !Object.hasOwn(files, item.value) && await api.stat(W.join(source, item.value))) {
          const to = W.join('arquivos', item.value);
          const move = !board.cards.some((other) => resource(other)?.value === item.value);
          await transferResource(tx, item, W.join(source, item.value), W.join(path, to), move);
          files[item.value] = to;
          movedFile ||= move;
        }
      }
      if (archived.length) {
        const payload = { source, sourceId: board.id, date: new Date().toISOString(), cards: [...archived, ...attachments], files, folders };
        await tx.create(W.join(path, 'entry.md'), stringifyFrontmatter({ tela: 1, kind: 'trash-item' }) + JSON.stringify(payload));
        W.log('info', `${archived.length} objeto(s) na lixeira: /${keyOf(source)}`);
      }
      await tx.write(W.boardFile(source), serializeBoard(board));
      const history = !movedFile && !relocations.length;
      return {
        changes: [source], relocations, history, ids: archived.map(({ id }) => id),
        undoBase: !history && beforeLocalDeletion.length > board.cards.length ? beforeLocalDeletion : undefined,
      };
    }, { trash: path });
    await purgeRetired(retired);
    return result;
  });
}

export async function listObjects() {
  const [boards, media] = await Promise.all([W.listBoards(), api.listMedia()]);
  const objects = (await Promise.all(boards.map(async (info) => {
    const board = keyOf(info.path) === keyOf() ? W.ws.board : await readBoard(info.path);
    return board.cards.map((card) => ({ card, path: info.path, boardId: info.id, boardTitle: info.title }));
  }))).flat();
  const active = new Set(objects.map(({ card }) => card.id));
  const trash = (await readTrash()).filter((item) => item.legacy
    || trashEntryCards(item.cards).some(({ id }) => !active.has(id)));
  await Promise.all(trash.map(async (item) => { item.contents = await trashContents(item); }));
  return { boards, objects, trash, media };
}

async function readTrash() {
  const entries = await api.stat(trashDir) ? await api.list(trashDir) : [];
  return (await Promise.all(entries.map(async ({ name, mtime, is_dir }) => {
    const path = W.join(trashDir, name);
    // The directory mtime can predate a move. The native and browser
    // trash names encode the operation time in seconds and milliseconds.
    const stamp = name.match(/^(\d{10}|\d{13})-/)?.[1];
    const trashedAt = stamp ? Number(stamp) * (stamp.length === 10 ? 1000 : 1) : null;
    const legacy = { path, legacy: true, name, date: new Date(trashedAt ?? mtime ?? 0).toISOString(), trashedAt, is_dir };
    if (!name.startsWith('objetos_')) return legacy;
    try {
      const item = JSON.parse(parseFrontmatter(await api.readText(W.join(path, 'entry.md'))).body);
      if (!Array.isArray(item.cards) || !Array.isArray(item.source) || !item.folders || !item.files || !Number.isFinite(Date.parse(item.date))) return legacy;
      return { ...item, path, trashedAt: Date.parse(item.date) };
    } catch { return legacy; }
  }))).sort((a, b) => b.date.localeCompare(a.date));
}

async function trashContents(entry) {
  const folders = entry.legacy ? (entry.is_dir ? [entry.path] : [])
    : Object.values(entry.folders).map((folder) => W.join(entry.path, folder));
  return (await Promise.all(folders.map((folder) => archivedContents(W.splitPath(folder))))).flat();
}

async function archivedContents(path) {
  try {
    const board = await readBoard(path);
    const contained = (await Promise.all(board.cards.filter(ownedFolder)
      .map((card) => archivedContents([...path, card.props.ref])))).flat();
    return [...board.cards.map((card) => ({ card, path })), ...contained];
  } catch { return []; }
}

async function retiredPath(tx, path) {
  const retired = W.join(trashDir, `.retired-${uid('item')}`);
  await tx.rename(path, retired);
  return retired;
}

async function purgeRetired(paths) {
  for (const path of paths) {
    try { await api.purgeTrash(path); }
    catch (error) { W.log('error', `falha ao limpar entrada encerrada da lixeira: ${error}`); }
  }
}

async function restoreLegacy(tx, entry, path) {
  const base = entry.name.replace(/^\d+-(?:\d+-)?/, '');
  if (entry.is_dir && await api.stat(W.join(entry.path, 'board.md'))) {
    if (modelFolder(base)) {
      const model = await readBoard(W.splitPath(entry.path));
      if (model.meta.scratchpad) {
        const destination = W.join(scratchpadDir, uid('modelo'));
        await tx.rename(entry.path, destination);
        return null;
      }
    }
    const folder = await freePath(keyOf(path), base);
    const info = await W.readBoardInfo(W.splitPath(entry.path));
    await tx.rename(entry.path, folder);
    return { id: uid('c'), type: 'board', x: 0, y: 0, w: 240, h: 96, body: info.title, props: { ref: W.splitPath(folder).at(-1) } };
  }
  const isDoc = !entry.is_dir && base.endsWith('.md');
  const restored = await freePath(W.join(path, isDoc ? 'docs' : 'recuperados'), base);
  await tx.rename(entry.path, restored);
  if (!isDoc) return null;
  const doc = await W.readDoc(restored);
  return { id: uid('c'), type: 'doc', x: 0, y: 0, w: 240, h: 96, body: doc.title, props: { ref: `docs/${W.splitPath(restored).at(-1)}` } };
}

export function restoreObjects(entry) {
  return W.runObjectOperation(async () => {
    let retired;
    const result = await transaction(async (tx) => {
      const boards = await W.listBoards();
      const path = (entry.legacy ? null : boards.find(({ id }) => id === entry.sourceId)?.path) || [];
      const board = await readBoard(path);
      if (entry.legacy) {
        const card = await restoreLegacy(tx, entry, path);
        if (!card) return {};
        position([card], board.cards);
        board.cards.push(card);
      } else {
        const restoredFiles = new Map();
        const occupied = new Set(board.cards.map(({ id }) => id));
        for (const original of entry.cards) {
          if (occupied.has(original.id)) continue;
          const card = clone(original);
          const folder = entry.folders[card.id];
          if (folder) {
            const newPath = await freePath(keyOf(path), card.props.ref);
            await tx.rename(W.join(entry.path, folder), newPath);
            card.props.ref = W.splitPath(newPath).at(-1);
          }
          const item = resource(card);
          if (item && Object.hasOwn(entry.files, item.value)) {
            if (!restoredFiles.has(item.value)) {
              const [dir, name] = W.splitPath(item.value);
              const newPath = await freePath(W.join(path, dir), name);
              await transferResource(tx, item, W.join(entry.path, entry.files[item.value]), newPath, true);
              restoredFiles.set(item.value, `${dir}/${W.splitPath(newPath).at(-1)}`);
            }
            card.props[item.key] = restoredFiles.get(item.value);
          }
          board.cards.push(card);
        }
        retired = await retiredPath(tx, entry.path);
      }
      await tx.write(W.boardFile(path), serializeBoard(board));
      W.log('info', `restaurar objetos em /${keyOf(path)}`);
      return { changes: [path] };
    });
    if (retired) await purgeRetired([retired]);
    return result;
  });
}

export function purgeObjects(entry) {
  return purgeTrashEntries([entry]);
}

async function purgeTrashEntries(entries, { expired = false } = {}) {
  const root = W.ws.root;
  const errors = [];
  await W.runObjectOperation(async () => {
    if (W.ws.root !== root) return {};
    const candidates = expired ? entries.filter((entry) => trashExpired(entry, trashRetentionDays())) : entries;
    if (!candidates.length) return {};
    const boards = candidates.some((entry) => !entry.legacy) ? await W.listBoards() : [];
    const sourcePaths = new Map(boards.map(({ id, path }) => [id, path]));
    const forget = [], retiredMedia = [];
    for (const entry of candidates) {
      try {
        if (!await api.stat(entry.path)) continue;
        const contents = entry.contents ?? await trashContents(entry);
        const refs = mediaReferences(JSON.stringify([entry.cards, contents]));
        if (expired && !trashExpired(entry, trashRetentionDays())) continue;
        await api.purgeTrash(entry.path);
        const source = sourcePaths.get(entry.sourceId);
        if (source) forget.push(source);
        retiredMedia.push(...refs);
        W.log('info', `lixeira: exclusão definitiva de ${entry.path}`);
      } catch (error) {
        errors.push(error);
        W.log('error', `lixeira: falha ao excluir ${entry.path}: ${error}`);
      }
    }
    return { forget, retiredMedia };
  });
  if (errors.length) throw errors[0];
}

export function purgeSelectedTrash(entries) {
  return purgeTrashEntries([...new Map(entries.map((entry) => [entry.path, entry])).values()]);
}

function trashExpired(entry, days) {
  return days > 0 && Number.isFinite(entry.trashedAt) && entry.trashedAt <= Date.now() - days * dayMs;
}

let trashSweep = null;

export function purgeExpiredTrash() {
  if (!trashRetentionDays() || !W.ws.board || W.ws.syncedDraft) return Promise.resolve();
  if (trashSweep) return trashSweep;
  const root = W.ws.root;
  trashSweep = readTrash().then((entries) => {
    if (W.ws.root !== root) return;
    const candidates = entries.filter((entry) => trashExpired(entry, trashRetentionDays()));
    if (candidates.length) return purgeTrashEntries(candidates, { expired: true });
  }).finally(() => { trashSweep = null; });
  return trashSweep;
}
