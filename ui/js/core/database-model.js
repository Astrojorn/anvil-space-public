import { t } from '../i18n.js';
import { uid } from './format.js';
import { normalizePageName as normalize } from './page-references.js';

export const NAME = { id: 'name', name: t('Nome'), type: 'text' };
export const PROPERTY_TYPES = {
  text: t('Texto'), number: t('Número'), date: t('Data'), checkbox: t('Caixa de seleção'),
  select: t('Seleção'), multi: t('Seleção múltipla'), url: 'URL', relation: t('Relação'), rollup: t('Resumo'),
};
export const ROLLUPS = { values: t('Mostrar valores'), count: t('Contar registros'), sum: t('Somar'), average: t('Calcular média') };
export const CHOICE_COLORS = {
  neutral: t('Neutro'), red: t('Vermelho'), orange: t('Laranja'), yellow: t('Amarelo'), green: t('Verde'),
  teal: t('Turquesa'), blue: t('Azul'), purple: t('Roxo'), pink: t('Rosa'),
};
const choiceTones = ['blue', 'green', 'purple', 'orange', 'teal', 'pink', 'yellow', 'red'];
export const isChoiceField = (field) => field?.type === 'select' || field?.type === 'multi';
export const sameChoice = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'accent' }) === 0;

export function choiceColor(field, label) {
  const saved = Object.hasOwn(field.optionColors || {}, label) && field.optionColors[label];
  if (saved && Object.hasOwn(CHOICE_COLORS, saved)) return saved;
  const index = field.options?.indexOf(label) ?? -1;
  return index >= 0 ? choiceTones[index % choiceTones.length] : 'neutral';
}

export function addChoice(field, label) {
  const name = label.trim();
  if (!name) return '';
  const options = field.options || [];
  const existing = options.find((value) => sameChoice(value, name));
  if (existing) return existing;
  field.options = [...options, name];
  field.optionColors = { ...field.optionColors, [name]: choiceColor(field, name) };
  return name;
}
export const FILTERS = {
  contains: t('Contém'), equals: t('É igual a'), notEquals: t('É diferente de'),
  greater: t('Maior que'), less: t('Menor que'), empty: t('Está vazio'), filled: t('Está preenchido'),
};
const numberFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const recordMaps = new WeakMap();

export const VIEW_LAYOUTS = { table: t('Tabela'), board: 'Kanban', gallery: t('Galeria') };
export const newView = () => ({ layout: 'table', group: '', filters: [], match: 'all', sort: [], hidden: [], columnWidths: {} });
export const newDatabase = (name = t('Nova base de dados')) => ({ version: 1, name, properties: [], records: [], view: newView() });
export const newQuery = () => ({ version: 1, name: '', source: '', property: '', view: newView() });
export const newRecord = () => ({ id: uid('r'), name: '', content: '', values: {} });
export function selectDatabaseView(data, id) {
  if (id === data.view.id) return;
  const target = data.views.find((view) => view.id === id);
  if (!target) return;
  data.views = data.views.map((view) => view.id === data.view.id ? data.view : view);
  data.view = target;
}

export const databaseBody = (data) => `# ${data.name.replace(/[\r\n]+/g, ' ') || 'Consulta de dados'}\n\n\`\`\`json\n${JSON.stringify(data.views ? { ...data, views: data.views.map((view) => view.id === data.view.id ? data.view : view) } : data, null, 2)}\n\`\`\``;
const viewFrom = (source) => {
  const view = { ...newView(), ...source };
  if (!Object.hasOwn(VIEW_LAYOUTS, view.layout)) view.layout = 'table';
  view.name = String(view.name || VIEW_LAYOUTS[view.layout]);
  if (!view.columnWidths || typeof view.columnWidths !== 'object' || Array.isArray(view.columnWidths)) view.columnWidths = {};
  for (const key of ['filters', 'sort', 'hidden']) {
    if (!Array.isArray(view[key])) view[key] = [];
  }
  view.filters = view.filters.filter((item) => item && typeof item.field === 'string' && typeof item.value === 'string');
  view.sort = view.sort.filter((item) => item && typeof item.field === 'string');
  return view;
};

function viewsFrom(data) {
  const view = viewFrom({ id: 'default', ...data.view });
  const views = new Map([[view.id, view]]);
  if (Array.isArray(data.views)) for (const saved of data.views) {
    if (typeof saved?.id === 'string' && !views.has(saved.id)) views.set(saved.id, viewFrom(saved));
  }
  const ordered = Array.isArray(data.views) ? [...new Set(data.views.map((saved) => saved?.id))] : [];
  return { view, views: [...ordered.filter((id) => views.has(id)).map((id) => views.get(id)),
    ...[...views].filter(([id]) => !ordered.includes(id)).map(([, item]) => item)] };
}

function readBody(card) {
  const body = card.body.trim();
  const payload = body.match(/^#[^\n]*\n\n```json\n([\s\S]*)\n```$/);
  return JSON.parse(payload ? payload[1] : body);
}

export function readDatabase(card) {
  try {
    const data = readBody(card);
    if (data?.version !== 1 || typeof data.name !== 'string'
        || !Array.isArray(data.properties) || !Array.isArray(data.records)
        || !data.properties.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && Object.hasOwn(PROPERTY_TYPES, p.type))
        || !data.records.every((r) => r && typeof r.id === 'string' && typeof r.name === 'string' && r.values && !Array.isArray(r.values) && typeof r.values === 'object')) return null;
    return { ...data, ...viewsFrom(data) };
  } catch { return null; }
}

export function readQuery(card) {
  try {
    const data = readBody(card);
    if (data?.version !== 1 || typeof data.name !== 'string' || typeof data.source !== 'string'
        || typeof data.property !== 'string') return null;
    return { ...data, ...viewsFrom(data) };
  } catch { return null; }
}

export const fieldById = (data, id) => id === NAME.id ? NAME : data.properties.find((field) => field.id === id);
export const byName = (a, b) => collator.compare(a.name, b.name);
export const isGroupedField = (field) => ['checkbox', 'select'].includes(field?.type);
export const isEmpty = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

export function availableProperties(databases) {
  const fields = new Map();
  for (const { data } of databases) {
    for (const field of data.properties) if (!fields.has(field.id)) fields.set(field.id, field);
  }
  return [...fields.values()].sort(byName);
}

export function rawValue(record, field) {
  if (field.id === NAME.id) return record.name;
  const value = Object.hasOwn(record.values, field.id) ? record.values[field.id] : undefined;
  if (field.type === 'checkbox') return value === true;
  if (field.type === 'number') return Number.isFinite(value) ? value : undefined;
  if (field.type === 'multi' || field.type === 'relation') return Array.isArray(value) ? value : [];
  return typeof value === 'string' ? value : undefined;
}

export function relatedRecords(record, field, catalog) {
  const database = catalog.get(field.target);
  const ids = rawValue(record, field);
  if (!database || !ids.length) return [];
  let rows = recordMaps.get(database.data);
  if (!rows) {
    rows = new Map(database.data.records.map((item) => [item.id, item]));
    recordMaps.set(database.data, rows);
  }
  return ids.map((id) => rows.get(id)).filter(Boolean);
}

export function fieldValue(database, record, field, catalog) {
  if (!field) return undefined;
  if (field.type === 'relation') return relatedRecords(record, field, catalog).map(({ name }) => name || t('Sem nome'));
  if (field.type !== 'rollup') return rawValue(record, field);
  const relation = fieldById(database.data, field.relation);
  if (relation?.type !== 'relation') return undefined;
  const rows = relatedRecords(record, relation, catalog);
  if (field.aggregate === 'count') return rows.length;
  const destination = catalog.get(relation.target);
  const targetField = destination && fieldById(destination.data, field.field);
  if (!targetField || ['relation', 'rollup'].includes(targetField.type)) return undefined;
  const values = rows.flatMap((row) => rawValue(row, targetField) ?? []).filter((value) => !isEmpty(value));
  if (field.aggregate === 'values') return values;
  const numbers = values.filter(Number.isFinite);
  if (!numbers.length) return undefined;
  const sum = numbers.reduce((total, value) => total + value, 0);
  return field.aggregate === 'average' ? sum / numbers.length : sum;
}

export function propertyText(value) {
  if (Array.isArray(value)) return value.map(propertyText).join(', ');
  if (typeof value === 'boolean') return value ? t('Sim') : t('Não');
  if (typeof value === 'number') return numberFormat.format(value);
  return value ?? '';
}

function matchValue(value, filter) {
  if (filter.operator === 'empty') return isEmpty(value);
  if (filter.operator === 'filled') return !isEmpty(value);
  const values = Array.isArray(value) ? value : [value];
  const term = normalize(filter.value);
  const equals = (item) => typeof item === 'boolean' ? filter.value === String(item)
    : typeof item === 'number' ? filter.value !== '' && item === Number(filter.value)
    : !isEmpty(item) && normalize(String(item)) === term;
  switch (filter.operator) {
    case 'equals': return values.some(equals);
    case 'notEquals': return !values.some(equals);
    case 'greater': return values.some((item) => !isEmpty(item) && (typeof item === 'number' ? item > Number(filter.value) : item > filter.value));
    case 'less': return values.some((item) => !isEmpty(item) && (typeof item === 'number' ? item < Number(filter.value) : item < filter.value));
    default: return values.some((item) => normalize(propertyText(item)).includes(term));
  }
}

function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return collator.compare(propertyText(a), propertyText(b));
}

export function queryRecords(databases, fields, view, catalog, search = '') {
  const configured = new Set(fields.map(({ id }) => id));
  const filters = view.filters.filter((filter) => configured.has(filter.field));
  const sorts = view.sort.filter((sort) => configured.has(sort.field));
  const term = normalize(search.trim());
  const rows = [];
  for (const database of databases) {
    const fieldsById = new Map([NAME, ...database.data.properties].map((field) => [field.id, field]));
    for (const record of database.data.records) {
      let cache;
      const value = (id) => {
        cache ||= new Map();
        if (!cache.has(id)) cache.set(id, fieldValue(database, record, fieldsById.get(id), catalog));
        return cache.get(id);
      };
      if (term && !normalize(record.content).includes(term) && !fields.some((field) => normalize(propertyText(value(field.id))).includes(term))) continue;
      const matches = (filter) => matchValue(value(filter.field), filter);
      if (filters.length && !(view.match === 'any' ? filters.some(matches) : filters.every(matches))) continue;
      rows.push({ database, record, value });
    }
  }
  if (sorts.length) rows.sort((a, b) => {
    for (const { field, direction } of sorts) {
      const left = a.value(field), right = b.value(field);
      if (isEmpty(left) !== isEmpty(right)) return isEmpty(left) ? 1 : -1;
      const order = compare(left, right);
      if (order) return direction === 'desc' ? -order : order;
    }
    return 0;
  });
  return rows;
}

export function incomingRelations(catalog, databaseId, recordId) {
  const result = [];
  for (const database of catalog.values()) {
    const fields = database.data.properties.filter((field) => field.type === 'relation' && field.target === databaseId);
    for (const field of fields) for (const record of database.data.records) {
      if (rawValue(record, field).includes(recordId)) result.push({ database, field, record });
    }
  }
  return result;
}

export function setRecordValue(record, field, value) {
  if (isEmpty(value) || (field.type === 'checkbox' && !value)) delete record.values[field.id];
  else Object.defineProperty(record.values, field.id, { value, enumerable: true, configurable: true, writable: true });
}
