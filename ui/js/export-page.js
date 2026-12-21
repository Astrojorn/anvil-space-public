import { t } from './i18n.js';
import { api } from './core/api.js';
import { readDatabase } from './core/database-model.js';
import { newBoard, parseBoard, serializeBoard, serializeWorkspace } from './core/format.js';
import { validSyncId } from './core/groups.js';
import { isImageType, mediaPath, mediaReferences } from './core/media.js';
import { syncedPath } from './core/synced-blocks.js';
import * as W from './core/workspace.js';

export async function pagePackageEntries(path, { portable = false, signal, maxEntries = Infinity, maxText = Infinity } = {}) {
  const entries = new Map();
  const pages = new Set();
  const media = new Set();
  const topics = new Set();
  const active = W.boardFile(path);
  const legacyPath = /^(?:assets|docs)\/[^/\\:\0]+$/;
  let totalText = 0, title;
  function add(name, entry) {
    if (entries.has(name)) return;
    totalText += entry.text?.length || 0;
    if (entries.size >= maxEntries || totalText > maxText) {
      throw new Error(t('O código é grande demais. Use a exportação em ZIP.'));
    }
    entries.set(name, { name, ...entry });
  }
  const text = (name, content) => add(name, { text: content });
  const file = (name) => add(name, { source: name });
  const collect = (source) => { for (const ref of mediaReferences(source)) media.add(ref); };

  async function addPage(dir) {
    signal?.throwIfAborted();
    const name = W.boardFile(dir);
    if (pages.has(name)) return;
    pages.add(name);
    const source = await api.readText(name);
    if (portable) text(name, source);
    else file(name);
    const board = parseBoard(source);
    if (name === active) title = board.title;
    collect(source);
    const resources = new Set();
    const documents = new Set();
    for (const card of board.cards) {
      const { type, props } = card;
      if (type === 'doc') {
        resources.add(props.ref);
        documents.add(props.ref);
        if (W.validTopicId(props.topicId)) topics.add(props.topicId);
      }
      if (type === 'database') for (const record of readDatabase(card)?.records || []) {
        if (W.validTopicId(record.topicId)) topics.add(record.topicId);
      }
      if (isImageType(type)) resources.add(props.src);
      if (type === 'bookmark' || type === 'button-mark') resources.add(props.preview);
    }
    resources.add(board.meta.iconImage);
    for (const value of resources) {
      signal?.throwIfAborted();
      if (!legacyPath.test(value || '')) continue;
      const path = W.join(dir, value);
      if (documents.has(value)) {
        const source = await api.readText(path).catch(() => undefined);
        if (source !== undefined) {
          collect(source);
          if (portable) text(path, source);
          else file(path);
        }
      } else file(path);
    }
    for (const { type, props } of board.cards) {
      if (type === 'synced' && validSyncId(props.syncId)) await addPage(syncedPath(props.syncId));
    }
  }

  async function addTree(dir) {
    signal?.throwIfAborted();
    const children = await api.list(W.boardDir(dir));
    if (!children.some((entry) => !entry.is_dir && entry.name === 'board.md')) return;
    await addPage(dir);
    for (const { name, is_dir } of children) {
      if (is_dir && !name.startsWith('.') && !/[\\/:\0]/.test(name)) await addTree([...dir, name]);
    }
  }

  await addTree(path);
  if (!pages.has(active)) await addPage(path);
  for (const id of topics) {
    signal?.throwIfAborted();
    const path = W.topicFile(id);
    const source = await api.readText(path).catch(() => undefined);
    if (source === undefined) continue;
    collect(source);
    if (portable) text(path, source);
    else file(path);
  }
  for (const ref of media) {
    signal?.throwIfAborted();
    const source = mediaPath(ref);
    if (!source) continue;
    if (ref.endsWith('.json')) collect(await api.readText(source));
    file(source);
  }
  if (!portable) {
    for (let i = 0; i < path.length; i++) {
      const parent = path.slice(0, i);
      const name = await W.readBoardInfo(parent).then((info) => info.title).catch(() => t('Meu canvas'));
      text(W.boardFile(parent), serializeBoard(newBoard(name)));
    }
    text('workspace.md', serializeWorkspace({ ...W.ws.settings, name: title }));
    text('.tela-session.json', JSON.stringify({ paths: [path], active: path }) + '\n');
  }
  return [...entries.values()];
}
