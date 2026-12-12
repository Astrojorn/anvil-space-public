import { markdownTableAt } from './markdown.js';

export const tableColors = [
  ['', 'Sem cor'], ['red', 'Vermelho'], ['orange', 'Laranja'], ['yellow', 'Amarelo'],
  ['green', 'Verde'], ['teal', 'Turquesa'], ['blue', 'Azul'], ['purple', 'Roxo'], ['pink', 'Rosa'],
];

const colors = new Set(tableColors.map(([value]) => value));
const color = (value) => colors.has(value) ? value : '';
const column = () => ({ color: '', align: '' });
const row = (width) => ({ color: '', cells: Array(width).fill('') });

export function newTable() {
  return {
    version: 1,
    columns: Array.from({ length: 3 }, column),
    rows: Array.from({ length: 3 }, () => row(3)),
  };
}

export function parseTable(body) {
  try {
    const data = JSON.parse(body);
    if (data?.version === 1 && data.columns?.length && data.rows?.length) {
      const columns = data.columns.map((item) => ({
        ...item, color: color(item?.color), align: ['center', 'right'].includes(item?.align) ? item.align : '',
      }));
      const rows = data.rows.map((item) => ({
        ...item, color: color(item?.color),
        cells: columns.map((_, index) => typeof item?.cells?.[index] === 'string' ? item.cells[index] : ''),
      }));
      return { ...data, columns, rows };
    }
  } catch { /* Older cards can contain Markdown instead of JSON. */ }
  return tableFromMarkdown(body);
}

export const readTable = (body) => parseTable(body) || newTable();

export function tableFromMarkdown(body) {
  if (!body?.includes('|')) return null;
  const lines = body.trim().replace(/\r\n?/g, '\n').split('\n');
  const table = markdownTableAt(lines, 0);
  if (!table || table.end !== lines.length || lines.slice(2).some((line) => !line.includes('|'))
      || table.rows.some((cells) => !cells.length || cells.length > table.head.length)) return null;
  return {
    version: 1,
    columns: table.align.map((align) => ({ color: '', align })),
    rows: [table.head, ...table.rows].map((cells) => ({
      color: '', cells: table.head.map((_, index) => cells[index] || ''),
    })),
  };
}

export function insertTableAxis(table, axis, index, copy) {
  if (axis === 'row') {
    table.rows.splice(index, 0, copy === undefined
      ? row(table.columns.length) : { ...table.rows[copy], cells: [...table.rows[copy].cells] });
  } else {
    table.columns.splice(index, 0, copy === undefined ? column() : { ...table.columns[copy] });
    for (const item of table.rows) item.cells.splice(index, 0, copy === undefined ? '' : item.cells[copy]);
  }
}

export function removeTableAxis(table, axis, index) {
  if (axis === 'row') {
    if (table.rows.length > 1) table.rows.splice(index, 1);
  } else if (table.columns.length > 1) {
    table.columns.splice(index, 1);
    for (const item of table.rows) item.cells.splice(index, 1);
  }
}

export function moveTableAxis(table, axis, from, to) {
  const move = (items) => items.splice(to, 0, items.splice(from, 1)[0]);
  if (axis === 'row') {
    move(table.rows);
  } else {
    move(table.columns);
    for (const item of table.rows) move(item.cells);
  }
}

