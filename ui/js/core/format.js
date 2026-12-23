// @ts-check
import { t } from '../i18n.js';

// format.js — leitura e escrita do formato .md do Tela.
// Módulo puro (sem DOM, sem Tauri): roda no navegador e no Node (testes).
//
// board.md:
//   ---
//   tela: 1
//   kind: board
//   id: b_x1y2z3
//   title: tarefas
//   ---
//
//   # tarefas
//
//   (texto livre opcional — preservado em `intro`)
//
//   ::: card id=c_ab12 type=todo x=480 y=260 w=260 h=80
//   criar meu app pkms
//   :::

/** @typedef {{x: number, y: number, w: number, h: number}} Rect */
/** @typedef {string | number | boolean} Scalar */
/** @typedef {Record<string, Scalar | null | undefined>} Fields */
/** @typedef {Rect & {id: string, type: string, body: string, props: Fields}} Card */

/**
 * IDs e datas vindos de frontmatter legado podem ser valores escalares.
 * @typedef {{id: Scalar, title: string, created: Scalar, intro: string, meta: Fields, cards: Card[]}} Board
 */

/** @typedef {{title: string, text?: string, meta?: Fields}} MarkdownDoc */
/** @typedef {(card: Card, firstLine: number, lastLine: number, index: number) => void} OnCard */

/**
 * @typedef {{
 *   scanBoard: (text: string) => string,
 *   assembleBoard: (header: string, title: string, intro: string, entries: string) => string,
 * }} BoardCodec
 */

/**
 * Estrutura JSON retornada pelo leitor em crates/tela-format.
 * @typedef {{
 *   frontmatter: string, intro: string,
 *   cards: {attrs: string, body: string, firstLine: number, lastLine: number, unclosedEmpty: boolean}[],
 * }} BoardSource
 */

export const FORMAT_VERSION = 1;

/** @type {BoardCodec | undefined} */
let boardCodec;

// The web demo can install the optional codec. Native and unsupported
// browsers keep using the synchronous JS implementation.
/** @param {BoardCodec} [codec] */
export function setBoardCodec(codec) {
  boardCodec = codec;
}

// ---------- utilidades ----------

export function uid(prefix = 'c') {
  const r = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${prefix}_${r}`;
}

/** @param {unknown} s */
export function slugify(s) {
  const base = String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return base || 'sem-nome';
}

// ---------- frontmatter ----------

/** @param {Fields[string]} v */
function fmValue(v) {
  // números e booleanos reais saem crus; só *strings* que parecem número/bool precisam de aspas
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v);
  if (s === '' || /^[\s>!&*%@`#|'"\[\]{},-]|[:#]\s|\s$|\n/.test(s) || /^(true|false|null|~|-?\d+(\.\d+)?)$/i.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

/**
 * @param {string} raw
 * @returns {Scalar}
 */
function parseFmValue(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try { return /** @type {string} */ (JSON.parse(v)); } catch { return v; }
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

/**
 * Separa o frontmatter do corpo.
 * @param {string} text
 */
export function parseFrontmatter(text) {
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!t.startsWith('---\n')) return { meta: {}, body: t };
  const end = t.indexOf('\n---', 4);
  if (end === -1) return { meta: {}, body: t };
  const meta = frontmatterFields(t.slice(4, end));
  let rest = t.slice(end + 4);
  if (rest.startsWith('\n')) rest = rest.slice(1);
  return { meta, body: rest };
}

/**
 * @param {string} source
 * @returns {Fields}
 */
function frontmatterFields(source) {
  /** @type {Fields} */
  const meta = {};
  for (const line of source.split('\n')) {
    const m = line.match(/^([A-Za-z0-9_.-]+):\s?(.*)$/);
    if (m) meta[m[1]] = parseFmValue(m[2]);
  }
  return meta;
}

/** @param {Fields} meta */
export function stringifyFrontmatter(meta) {
  const lines = Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${fmValue(v)}`);
  return `---\n${lines.join('\n')}\n---\n`;
}

// ---------- atributos de card ----------

const ATTR_RE = /([A-Za-z_][\w-]*)=("(?:[^"\\]|\\.)*"|\S*)/g;

/**
 * @param {string} str
 * @returns {Record<string, string | undefined>}
 */
export function parseAttrs(str) {
  /** @type {Record<string, string | undefined>} */
  const out = {};
  for (const m of str.matchAll(ATTR_RE)) {
    let v = m[2];
    if (v.startsWith('"')) {
      try { v = /** @type {string} */ (JSON.parse(v)); } catch { v = v.slice(1, -1); }
    }
    out[m[1]] = v;
  }
  return out;
}

/** @param {Scalar} v */
function attrValue(v) {
  const s = String(v);
  return /^[^\s"=]+$/.test(s) ? s : JSON.stringify(s);
}

const CORE_KEYS = /** @type {const} */ (['id', 'type', 'x', 'y', 'w', 'h']);
const NUM_KEYS = new Set(['x', 'y', 'w', 'h']);

/**
 * @param {string} key
 * @returns {key is keyof Rect}
 */
const isCoordinate = (key) => NUM_KEYS.has(key);

/** @param {{props?: Fields} | null} [card] */
export const isCardLocked = (card) => card?.props?.locked === 'true' || card?.props?.locked === true;
/** @param {{type?: string} | null} [card] */
export const isBookmarkCard = (card) => card?.type === 'bookmark' || card?.type === 'button-mark';

/** @param {Partial<Card>} card */
export function formatAttrs(card) {
  const parts = [];
  for (const k of CORE_KEYS) {
    const value = card[k];
    if (value === undefined) continue;
    const attribute = isCoordinate(k) && card[k] !== undefined ? Math.round(card[k]) : value;
    parts.push(`${k}=${attrValue(attribute)}`);
  }
  for (const [k, v] of Object.entries(card.props || {})) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    parts.push(`${k}=${attrValue(v === true ? 'true' : v)}`);
  }
  return parts.join(' ');
}

// ---------- board ----------

/**
 * Escolhe uma cerca de dois-pontos mais longa que as do conteúdo.
 * @param {string} body
 */
function fenceFor(body) {
  let max = 2;
  for (const line of body.split('\n')) {
    const m = line.match(/^(:{3,})/);
    if (m) max = Math.max(max, m[1].length);
  }
  return ':'.repeat(max + 1);
}

/** @returns {Board & {id: string, created: string}} */
export function newBoard(title = t('Sem título')) {
  return {
    id: uid('b'),
    title,
    created: new Date().toISOString(),
    intro: '',
    meta: {},          // chaves desconhecidas do frontmatter, preservadas
    cards: [],
  };
}

/** @param {Board} board */
export function serializeBoard(board) {
  const meta = {
    tela: FORMAT_VERSION,
    kind: 'board',
    id: board.id,
    title: board.title,
    created: board.created,
    ...(board.meta || {}),
  };
  const header = stringifyFrontmatter(meta);
  if (boardCodec && header.isWellFormed?.() && board.title.isWellFormed?.() && (board.intro || '').isWellFormed?.()) {
    try {
      const entries = board.cards.map((card) => [formatAttrs(card), card.body || '']);
      return boardCodec.assembleBoard(header, board.title, board.intro || '', JSON.stringify(entries));
    } catch { /* Preserve JS string semantics if the bridge rejects an input. */ }
  }
  let out = header;
  out += `\n# ${board.title.replace(/\n/g, ' ')}\n\n`;
  if (board.intro && board.intro.trim()) out += `${board.intro.trim()}\n\n`;
  for (const c of board.cards) {
    const body = (c.body || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    const fence = fenceFor(body);
    out += `${fence} card ${formatAttrs(c)}\n`;
    if (body) out += `${body}\n`;
    out += `${fence}\n\n`;
  }
  return out.replace(/\n+$/, '\n');
}

const OPEN_RE = /^(:{3,})\s+card\s*(.*)$/;

/**
 * @param {Fields} meta
 * @returns {Board}
 */
function boardFromFields(meta) {
  const { tela, kind, id, title, created, ...extra } = meta;
  return {
    id: id || uid('b'),
    // Legacy files must have the same fallback in every interface language.
    title: title !== undefined ? String(title) : 'Sem título',
    created: created || new Date().toISOString(),
    intro: '',
    meta: extra,
    cards: [],
  };
}

/**
 * @param {Board} board
 * @param {Record<string, string | undefined>} attrs
 * @param {string} body
 * @param {number} firstLine
 * @param {number} lastLine
 * @param {OnCard} [onCard]
 */
function appendCard(board, attrs, body, firstLine, lastLine, onCard) {
  /** @type {Card} */
  const card = { id: attrs.id || uid('c'), type: attrs.type || 'note', props: {}, body, x: 0, y: 0, w: 0, h: 0 };
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'id' || k === 'type') continue;
    if (isCoordinate(k)) card[k] = Number(v) || 0;
    else card.props[k] = v;
  }
  board.cards.push(card);
  onCard?.(card, firstLine, lastLine, board.cards.length - 1);
}

/**
 * @param {string} text
 * @param {OnCard} [onCard]
 * @returns {Board}
 */
export function parseBoard(text, onCard) {
  /** @type {BoardSource | undefined} */
  let source;
  if (boardCodec && text.isWellFormed?.()) {
    try { source = JSON.parse(boardCodec.scanBoard(text)); }
    catch { /* The JS codec remains available if the binding fails. */ }
  }
  if (source) {
    const board = boardFromFields(frontmatterFields(source.frontmatter));
    board.intro = source.intro;
    for (const block of source.cards) {
      const attrs = parseAttrs(block.attrs);
      if (!block.unclosedEmpty || attrs.type) {
        appendCard(board, attrs, block.body, block.firstLine, block.lastLine, onCard);
      }
    }
    return board;
  }
  const { meta, body } = parseFrontmatter(text);
  const board = boardFromFields(meta);
  const lines = body.split('\n');
  const lineOffset = onCard ? (text.match(/\r\n|\r|\n/g)?.length || 0) + 1 - lines.length : 0;
  const introLines = [];
  let i = 0;

  // intro = tudo antes do primeiro card, menos o "# título" automático
  let seenTitle = false;
  for (; i < lines.length; i++) {
    if (OPEN_RE.test(lines[i])) break;
    if (!seenTitle && /^#\s/.test(lines[i])) { seenTitle = true; continue; }
    introLines.push(lines[i]);
  }
  board.intro = introLines.join('\n').trim();

  while (i < lines.length) {
    const open = lines[i].match(OPEN_RE);
    if (!open) { i++; continue; }
    const firstLine = lineOffset + i + 1;
    const fence = open[1];
    const attrs = parseAttrs(open[2]);
    const bodyLines = [];
    i++;
    let closed = false;
    for (; i < lines.length; i++) {
      if (lines[i] === fence) { closed = true; i++; break; }
      bodyLines.push(lines[i]);
    }
    if (!closed && bodyLines.length === 0 && !attrs.type) continue;
    appendCard(board, attrs, bodyLines.join('\n'), firstLine, lineOffset + i, onCard);
  }
  return board;
}

// ---------- documento (.md avulso) ----------

/** @param {MarkdownDoc} doc */
export function serializeDoc(doc) {
  const meta = { tela: FORMAT_VERSION, kind: 'doc', title: doc.title, ...(doc.meta || {}) };
  return `${stringifyFrontmatter(meta)}\n${(doc.text || '').replace(/\n+$/, '')}\n`;
}

/** @param {string} text */
export function parseDoc(text) {
  const { meta, body } = parseFrontmatter(text);
  const { tela, kind, title, ...extra } = meta;
  return { title: title !== undefined ? String(title) : '', meta: extra, text: body.replace(/^\n/, '').replace(/\n+$/, '') };
}

// ---------- workspace.md ----------

/** @param {Fields & {name: string}} ws */
export function serializeWorkspace(ws) {
  const meta = { tela: FORMAT_VERSION, kind: 'workspace', ...ws };
  return `${stringifyFrontmatter(meta)}\n# ${ws.name}\n\nConfigurações do workspace. Pode editar à mão; o Anvil Space relê ao abrir.\n`;
}

/** @param {string} text */
export function parseWorkspace(text) {
  const { meta } = parseFrontmatter(text);
  const { tela, kind, ...rest } = meta;
  return rest;
}

// ---------- logs ----------

/** @param {string} date */
export function logHeader(date) {
  return `${stringifyFrontmatter({ tela: FORMAT_VERSION, kind: 'log', date })}\n# Log ${date}\n\n`;
}

/**
 * @param {string} time
 * @param {string} level
 * @param {string} msg
 */
export function logLine(time, level, msg) {
  const clean = String(msg).replace(/\s*\n\s*/g, ' ⏎ ');
  return `- ${time} \`${level}\` ${clean}\n`;
}
