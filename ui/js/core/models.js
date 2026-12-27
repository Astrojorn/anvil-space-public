import { api } from './api.js';
import { scratchpadDir, modelFolder } from './objects.js';
import { newBoard, serializeBoard, uid } from './format.js';
import * as W from './workspace.js';

export const styleKeys = ['color', 'borderColor', 'borderStyle', 'size', 'align', 'sw', 'hexBorder'];
const file = scratchpadDir + '/catalog.json';
export const modelPath = name => W.splitPath(W.join(scratchpadDir, name));

export async function catalog() {
  const raw = await api.stat(file) ? await api.readText(file) : '';
  const { pinned = [], usage = {} } = raw ? JSON.parse(raw) : {};
  return { raw, pinned, usage };
}

export function updateCatalog(root, change) {
  return W.runObjectOperation(async () => {
    if (root !== W.ws.root) throw new Error('O workspace mudou.');
    const { raw, pinned, usage } = await catalog();
    const state = { pinned, usage };
    change(state);
    await api.writeText(file, JSON.stringify(state), raw || undefined);
    return {};
  });
}

export function recordUse(root, name) {
  return updateCatalog(root, ({ usage }) => {
    usage[name] = { count: (usage[name]?.count || 0) + 1, last: Date.now() };
  });
}

export async function savePreset(kind, card, title) {
  const board = newBoard(title);
  board.meta = { scratchpad: true, modelKind: kind };
  const size = kind === 'size';
  const props = size ? {} : Object.fromEntries(styleKeys.filter(k => card.props[k] != null).map(k => [k, card.props[k]]));
  board.cards.push({ id: uid(), type: 'rectangle', x: 0, y: 0, w: size ? card.w : 120,
    h: size ? card.h : 80, body: '', props });
  const root = W.ws.root;
  await W.runObjectOperation(async () => {
    if (root !== W.ws.root) throw new Error('O workspace mudou.');
    const path = W.boardFile(modelPath(uid('modelo')));
    if (await api.stat(path)) throw new Error('Modelo já existente.');
    await api.writeText(path, serializeBoard(board));
    return {};
  });
}

export function categories(entries, state) {
  const byId = new Map(entries.filter(e => e.is_dir && modelFolder(e.name)).map(e => [e.name, e]));
  const pinned = state.pinned.map(id => byId.get(id)).filter(Boolean).slice(0, 6);
  const count = e => state.usage[e.name]?.count || 0;
  const last = e => state.usage[e.name]?.last || 0;
  const all = [...byId.values()].sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
  const recent = all.filter(count).sort((a, b) => last(b) - last(a));
  const frequent = [...recent].sort((a, b) => count(b) - count(a));
  return { pinned, frequent: frequent.slice(0, 6), recent: recent.slice(0, 6), all, fresh: all.filter(e => !count(e) && !pinned.includes(e)).slice(0, 6) };
}
