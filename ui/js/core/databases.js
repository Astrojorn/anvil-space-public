import { bus } from './bus.js';
import { t } from '../i18n.js';
import { addChoice, fieldById, databaseBody, isChoiceField, rawValue, readDatabase, readQuery, setRecordValue } from './database-model.js';
import * as W from './workspace.js';

const pages = new Map();
let scanned = false;
let pending;
let generation = 0;

function indexPage(path, board) {
  const key = W.boardDir(path);
  const previous = pages.get(key);
  const cards = board.cards.filter(({ type }) => type === 'database');
  if (!cards.length) return pages.delete(key);
  const entries = new Map();
  let changed = previous?.size !== cards.length;
  for (const card of cards) {
    const last = previous?.get(card.id);
    if (last?.source === card.body && last.page === board.title) entries.set(card.id, last);
    else {
      changed = true;
      const data = last?.source === card.body ? last.data : readDatabase(card);
      entries.set(card.id, { id: card.id, path, page: board.title, source: card.body, data });
    }
  }
  if (changed) pages.set(key, entries);
  return changed;
}

function updatePage(path, board) {
  if (indexPage(path, board)) bus.emit('databases:changed');
}

for (const event of ['board:changed', 'board:opened', 'board:titled']) {
  bus.on(event, () => { if (W.ws.board) updatePage(W.ws.path, W.ws.board); });
}

bus.on('objects:changed', () => {
  scanned = false;
  generation++;
  bus.emit('databases:changed');
});

export async function databaseCatalog() {
  while (!scanned) {
    if (!pending) {
      const version = generation;
      pending = W.listBoards({ includeCards: true }).then((boards) => {
        if (version !== generation) return;
        const keys = new Set(boards.map(({ path }) => W.boardDir(path)));
        if (W.ws.board) keys.add(W.boardDir());
        for (const key of pages.keys()) if (!keys.has(key)) pages.delete(key);
        for (const board of boards) if (W.boardDir(board.path) !== W.boardDir()) indexPage(board.path, board);
        if (W.ws.board) indexPage(W.ws.path, W.ws.board);
        scanned = true;
      }).finally(() => { pending = null; });
    }
    await pending;
  }
  const result = new Map();
  for (const entries of pages.values()) {
    for (const entry of entries.values()) if (entry.data) result.set(entry.id, entry);
  }
  return result;
}

function editDatabaseCard(path, id, type, edit, label) {
  return W.editBoardCards(path, (cards) => {
    const card = cards.find((item) => item.id === id && item.type === type);
    if (!card) throw new Error(t('O bloco foi removido ou movido. Abra a página novamente.'));
    const data = type === 'database' ? readDatabase(card) : readQuery(card);
    if (!data) throw new Error(t('O conteúdo deste bloco está inválido.'));
    edit(data);
    const next = databaseBody(data);
    if (card.body === next) return false;
    card.body = next;
  }, label).then((board) => updatePage(path, board));
}

export async function editDatabase(id, edit, label) {
  const database = (await databaseCatalog()).get(id);
  if (!database) throw new Error(t('Base de dados indisponível.'));
  return editDatabaseCard(database.path, id, 'database', edit, label);
}

export const editQuery = (path, id, edit, label) => editDatabaseCard(path, id, 'database-query', edit, label);

export async function editRecord(databaseId, recordId, changes) {
  let topicId;
  await editDatabase(databaseId, (data) => {
    const row = data.records.find(({ id }) => id === recordId);
    if (!row) throw new Error(t('Este registro foi removido.'));
    if (changes.name !== undefined && changes.name !== row.name) {
      row.name = changes.name;
      topicId = row.topicId;
    }
    if (changes.topicId !== undefined) {
      row.topicId = changes.topicId;
      delete row.content;
    }
    if (changes.cover !== undefined) {
      if (changes.cover) row.cover = changes.cover;
      else delete row.cover;
    }
    if (changes.content !== undefined) row.content = changes.content;
    for (const [id, value] of Object.entries(changes.values || {})) {
      const field = fieldById(data, id);
      if (field && field.type !== 'rollup' && id !== 'name') setRecordValue(row, field, value);
    }
  }, 'editar registro');
  if (topicId) {
    const topic = await W.readTopic(topicId);
    await W.writeTopic(topicId, { ...topic, title: changes.name });
  }
}

export function changeChoiceField(databaseId, fieldId, change, label) {
  return editDatabase(databaseId, (data) => {
    const field = fieldById(data, fieldId);
    if (!isChoiceField(field)) throw new Error(t('A propriedade de seleção foi removida.'));
    change(field, data);
  }, label);
}

export async function saveRecordChoice(databaseId, recordId, fieldId, { id, remove, create }) {
  let result;
  await editDatabase(databaseId, (data) => {
    const field = fieldById(data, fieldId);
    if (!isChoiceField(field) && field?.type !== 'relation') throw new Error(t('A propriedade foi removida.'));
    const record = data.records.find(({ id }) => id === recordId);
    if (!record) throw new Error(t('Este registro foi removido.'));
    const name = create ? addChoice(field, id) : id;
    const before = rawValue(record, field);
    if (field.type === 'select') {
      const value = !remove ? name : before === name ? undefined : before;
      result = value ? [value] : [];
    } else {
      result = remove ? before.filter((value) => value !== name) : [...new Set([...before, name])];
    }
    setRecordValue(record, field, field.type === 'select' ? result[0] : result);
  }, 'editar seleção');
  return result;
}
