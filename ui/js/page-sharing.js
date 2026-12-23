import { t } from './i18n.js';
import { api } from './core/api.js';
import { databaseBody, readDatabase, readQuery } from './core/database-model.js';
import { parseBoard, parseDoc, serializeBoard, serializeDoc, slugify, uid } from './core/format.js';
import { isSyncedPath } from './core/groups.js';
import { markdownCodeLines } from './core/markdown.js';
import { parseTable } from './core/table.js';
import { randomPageBorderColor } from './core/page-border.js';
import { storageTransaction } from './core/storage-journal.js';
import * as W from './core/workspace.js';
import { pagePackageEntries } from './export-page.js';

import { entryKind, isSafe, maxContent, maxFiles } from './page-codec.js';

function runCodec(payload, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./page-code-worker.js', import.meta.url), { type: 'module' });
    function finish(callback, value) {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      callback(value);
    }
    const abort = () => finish(reject, signal.reason);
    worker.onmessage = ({ data }) => {
      if (data.error) finish(reject, new Error(data.error));
      else finish(resolve, data.result);
    };
    worker.onerror = () => finish(reject, new Error(t('Não foi possível iniciar o processamento do código da página.')));
    worker.onmessageerror = () => finish(reject, new Error(t('Não foi possível ler o resultado do código da página.')));
    signal?.addEventListener('abort', abort, { once: true });
    try { worker.postMessage(payload); } catch (error) { finish(reject, error); }
  });
}

const boardName = 'board.md';

export async function exportPageCode(origin, { asBlob = false, signal } = {}) {
  if (!origin.every(isSafe)) throw new Error(t('O caminho da página contém um nome incompatível com o compartilhamento.'));
  const files = [];
  let size = 0;
  for (const item of await pagePackageEntries(origin, { portable: true, signal, maxEntries: maxFiles, maxText: maxContent })) {
    signal?.throwIfAborted();
    const path = W.splitPath(item.name);
    const name = isSyncedPath(path) || (item.name.startsWith('.tela/media/') || /^topics\/topic_[a-z0-9]{8}\.md$/.test(item.name)) ? item.name
      : W.within(path, origin) ? W.join('pages', path.slice(origin.length)) : '';
    const kind = entryKind(name)?.kind;
    if (!kind) continue;
    const asText = kind === 'board' || kind === 'document' || kind === 'topic';
    if (item.text === undefined) {
      const stat = await api.stat(item.source);
      if (!stat || stat.is_dir) continue;
      const lowerBound = asText || api.kind === 'browser' ? stat.size : Math.ceil(stat.size / 3) * 4;
      if (size + lowerBound > maxContent) throw new Error(t('O código é grande demais. Use a exportação em ZIP.'));
    }
    const value = item.text ?? await (asText ? api.readText(item.source) : api.readB64(item.source));
    size += value.length;
    if (size > maxContent || files.length >= maxFiles) throw new Error(t('O código é grande demais. Use a exportação em ZIP.'));
    files.push({ name, value });
  }
  const result = await runCodec({ origin, files }, signal);
  return asBlob ? result : result.text();
}

function rebaseText(text, mapping) {
  if (!text.includes('[[/')) return text;
  const lines = text.split('\n');
  const code = markdownCodeLines(lines);
  return lines.map((line, i) => code[i] ? line : line.replace(/\x60[^\x60]*\x60|\[\[\/([^\]\r\n]*)\]\]/g, (match, name) => {
    if (name === undefined || !mapping.has(name)) return match;
    return '[[/' + mapping.get(name) + ']]';
  })).join('\n');
}

function budget() {
  let start = performance.now();
  return () => {
    if (performance.now() - start < 12) return null;
    return new Promise((resolve) => setTimeout(() => { start = performance.now(); resolve(); }, 0));
  };
}

async function rewriteBoard(entry, mappings, yieldToUi) {
  const { board, ids } = entry;
  const { pages, boardIds, syncs, databases, boardsByGroup, topics } = mappings;
  board.id = entry.newId;
  if (boardIds.has(board.meta.syncSourceId)) board.meta.syncSourceId = boardIds.get(board.meta.syncSourceId);
  else delete board.meta.syncSourceId;
  board.intro = rebaseText(board.intro, pages);
  for (const [index, card] of board.cards.entries()) {
    if (index % 128 === 0) {
      const pause = yieldToUi();
      if (pause) await pause;
    }
    card.id = ids.get(card.id);
    const props = card.props;
    if (card.type === 'arrow') {
      if (ids.has(props.from)) props.from = ids.get(props.from);
      if (ids.has(props.to)) props.to = ids.get(props.to);
    }
    if (card.type === 'board' && props.target && pages.has(props.target === '/' ? '' : props.target)) {
      props.target = pages.get(props.target === '/' ? '' : props.target);
      props.targetId = mappings.idsByPath.get(props.target);
    }
    if (card.type === 'synced' && syncs.has(props.syncId)) {
      const local = boardsByGroup.get(props.syncId).ids;
      props.syncId = syncs.get(props.syncId);
      if (props.syncConnections) {
        try {
          const pairs = Object.entries(JSON.parse(props.syncConnections)).filter(([id]) => ids.has(id))
            .map(([id, ends]) => [ids.get(id), Object.fromEntries(['from', 'to']
              .filter((end) => local.has(ends?.[end])).map((end) => [end, local.get(ends[end])]))]);
          props.syncConnections = JSON.stringify(Object.fromEntries(pairs));
        } catch { delete props.syncConnections; }
      }
    }
    if (card.type === 'doc' && topics.has(props.topicId)) props.topicId = topics.get(props.topicId);
    if (card.type === 'database') {
      const data = readDatabase(card);
      if (data) {
        let changed = false;
        for (const record of data.records) if (topics.has(record.topicId)) {
          record.topicId = topics.get(record.topicId);
          changed = true;
        }
        if (changed) card.body = databaseBody(data);
      }
    }
    if (card.type === 'database-query') {
      const query = readQuery(card);
      if (query && databases.has(query.source)) {
        query.source = databases.get(query.source);
        card.body = databaseBody(query);
      }
    } else if (card.type === 'table' && card.body.includes('[[')) {
      const table = parseTable(card.body);
      if (table) {
        for (const row of table.rows) row.cells = row.cells.map((cell) => rebaseText(cell, pages));
        card.body = JSON.stringify(table);
      }
    } else if (['text', 'title', 'note', 'todo', 'frame', 'quote'].includes(card.type)) {
      card.body = rebaseText(card.body, pages);
    }
  }
}

export async function importPageCode(code, parent, at, { signal, onProgress } = {}) {
  const root = W.ws.root;
  const { origin, files } = await runCodec({ code }, signal);
  const mainTitle = files.get('pages/board.md').board.title;
  const yieldToUi = budget();
  let destination;
  await W.runObjectOperation(() => storageTransaction(async (tx) => {
    signal?.throwIfAborted();
    onProgress?.(t('Gravando página…'));
    if (W.ws.root !== root) throw new Error(t('O workspace mudou durante a importação.'));
    const source = parseBoard(await api.readText(W.boardFile(parent)));
    const stem = slugify(mainTitle).slice(0, 74);
    const base = isSafe(stem) ? stem : 'pagina';
    let folder = base;
    const siblings = new Set((await api.list(W.boardDir(parent))).map(({ name }) => name.toLowerCase()));
    for (let n = 2; siblings.has(folder.toLowerCase()); n++) folder = base + '-' + n;
    if (await api.stat(W.join(parent, folder))) throw new Error(t('O destino da página já existe. Tente importar novamente.'));
    destination = [...parent, folder];

    const pages = new Map(), boardIds = new Map(), idsByPath = new Map(), syncs = new Map(), databases = new Map(), boardsByGroup = new Map();
    const reserved = new Set();
    const topics = new Map();
    for (const entry of files.values()) {
      if (entry.kind === 'topic') {
        let id = uid('topic');
        while (reserved.has(id) || await api.stat(W.topicFile(id))) id = uid('topic');
        reserved.add(id);
        topics.set(entry.id, id);
      }
      if (entry.kind !== 'board') continue;
      entry.newId = uid('b');
      boardIds.set(entry.board.id, entry.newId);
      entry.ids = new Map();
      for (const [index, card] of entry.board.cards.entries()) {
        if (index % 128 === 0) {
          const pause = yieldToUi();
          if (pause) await pause;
        }
        const id = uid('c');
        entry.ids.set(card.id, id);
        if (card.type === 'database') databases.set(card.id, id);
      }
      if (entry.root === 'pages') {
        entry.path = [...destination, ...entry.directory.slice(1)];
        pages.set(W.join(origin, entry.directory.slice(1)), W.boardDir(entry.path));
        idsByPath.set(W.boardDir(entry.path), entry.newId);
      } else {
        const old = entry.root.slice(1);
        let id = uid('sync');
        while (reserved.has(id) || await api.stat('.' + id)) id = uid('sync');
        reserved.add(id);
        syncs.set(old, id);
        boardsByGroup.set(old, entry);
        entry.path = ['.' + id];
      }
    }

    for (const entry of files.values()) {
      if (entry.kind !== 'media') continue;
      const extension = entry.ref.split('.').at(-1);
      const saved = await api.putMedia(entry.bytes, extension, entry.ref);
      if (saved !== entry.ref) throw new Error(t('Uma mídia do código chegou corrompida.'));
      delete entry.bytes;
    }
    const creates = [];
    for (const entry of files.values()) {
      const pause = yieldToUi();
      if (pause) await pause;
      if (entry.kind === 'board') {
        await rewriteBoard(entry, { pages, boardIds, idsByPath, syncs, databases, boardsByGroup, topics }, yieldToUi);
        creates.push({ path: W.boardFile(entry.path), text: serializeBoard(entry.board) });
        delete entry.board;
      } else if (entry.kind === 'topic') {
        const doc = parseDoc(entry.value);
        creates.push({ path: W.topicFile(topics.get(entry.id)), text: serializeDoc({ ...doc, text: rebaseText(doc.text, pages) }) });
      } else if (entry.kind === 'asset' || entry.kind === 'document') {
        const target = files.get(W.join(entry.directory, boardName));
        const path = W.join(target.path, entry.leaf);
        if (entry.kind === 'asset') creates.push({ path, data: entry.value });
        else {
          const doc = parseDoc(entry.value);
          creates.push({ path, text: serializeDoc({ ...doc, text: rebaseText(doc.text, pages) }) });
        }
      }
    }
    await tx.createAll(creates);
    const card = { id: uid('c'), type: 'board', body: mainTitle, x: Math.round(at.x), y: Math.round(at.y),
      w: 240, h: 96, props: { ref: folder, borderColor: randomPageBorderColor() } };
    const column = source.cards.filter((item) => item.type !== 'frame' && item.type !== 'arrow'
      && item.x < card.x + card.w && item.x + item.w > card.x).sort((a, b) => a.y - b.y);
    for (const item of column) {
      if (item.y < card.y + card.h && item.y + item.h > card.y) card.y = item.y + item.h + 24;
    }
    source.cards.push(card);
    await tx.write(W.boardFile(parent), serializeBoard(source));
    return { changes: [parent], history: true };
  }));
  return destination;
}
