// @ts-check

// Geometria de encaixe no canvas. As posições estão em coordenadas do board.

import { isCardLocked } from './format.js';

/** @typedef {import('./format.js').Rect} Rect */
/** @typedef {import('./format.js').Fields} Fields */
/** @typedef {Pick<Rect, 'x' | 'y'>} Point */
/** @typedef {Pick<Rect, 'w' | 'h'>} Size */
/** @typedef {Rect & {id: string, type?: string, props?: Fields}} LayoutCard */
/** @typedef {'x' | 'y'} Axis */
/**
 * @template {LayoutCard} T
 * @typedef {{card: T, y: number}} CardMove
 */
/**
 * @template {LayoutCard} T
 * @typedef {{offset: number, at: number, target: T}} SnapGuide
 */
/**
 * @template {LayoutCard} T
 * @typedef {{y: number, upper: T, lower: T}} InsertionSlot
 */

/** @param {Rect} card */
const endX = (card) => card.x + card.w;
/** @param {Rect} card */
const endY = (card) => card.y + card.h;
/**
 * @param {Rect} a
 * @param {Rect} b
 */
const overlapX = (a, b) => a.x < endX(b) && b.x < endX(a);
/** @param {LayoutCard} card */
const canStack = (card) => card.type !== 'frame' && card.type !== 'arrow' && card.type !== 'line' && card.w > 0 && card.h > 0;
/**
 * @param {Rect} a
 * @param {Rect} b
 */
const sharesColumn = (a, b) => Math.min(endX(a), endX(b)) - Math.max(a.x, b.x) >= Math.min(a.w, b.w) / 2;

// Compensa arredondamentos das coordenadas decimais após o arraste.
/** @param {number} gap */
const edgesTouch = (gap) => Math.abs(gap) < 1e-6;

/** @param {Rect} a
 * @param {Rect} b
 */
export function cardsTouch(a, b) {
  const overlapWidth = Math.min(endX(a), endX(b)) - Math.max(a.x, b.x);
  const overlapHeight = Math.min(endY(a), endY(b)) - Math.max(a.y, b.y);
  return (overlapWidth > 1e-6 && (edgesTouch(endY(a) - b.y) || edgesTouch(endY(b) - a.y)))
    || (overlapHeight > 1e-6 && (edgesTouch(endX(a) - b.x) || edgesTouch(endX(b) - a.x)));
}

// Intersecta a expansão contínua com os cards antes de aplicar o novo tamanho.
/**
 * @param {LayoutCard} card
 * @param {Size} desired
 * @param {readonly LayoutCard[]} cards
 */
export function limitCardGrowth(card, desired, cards) {
  const dx = Math.max(0, desired.w - card.w);
  const dy = Math.max(0, desired.h - card.h);
  const right = endX(card), bottom = endY(card);
  let end = 1;
  for (const obstacle of cards) {
    if (obstacle.id === card.id || obstacle.type === 'arrow' || obstacle.type === 'line' || obstacle.w <= 0 || obstacle.h <= 0) continue;
    const obstacleRight = endX(obstacle), obstacleBottom = endY(obstacle);
    if (obstacle.type === 'frame' && obstacle.x <= card.x && obstacle.y <= card.y && obstacleRight >= right && obstacleBottom >= bottom) continue;
    if (obstacleRight <= card.x || obstacleBottom <= card.y) continue;
    if (obstacle.x >= right + dx || obstacle.y >= bottom + dy) continue;
    if (!(dx && obstacleRight > right) && !(dy && obstacleBottom > bottom)) continue;
    const x = dx ? (obstacle.x - right) / dx : 0;
    const y = dy ? (obstacle.y - bottom) / dy : 0;
    end = Math.min(end, Math.max(0, x, y));
  }
  return {
    w: Math.max(card.w, Math.floor(card.w + dx * end + 1e-6)),
    h: Math.max(card.h, Math.floor(card.h + dy * end + 1e-6)),
    blocked: end < 1,
  };
}

/** @param {Rect} card */
export const centerOf = (card) => ({ x: card.x + card.w / 2, y: card.y + card.h / 2 });

/**
 * @param {Rect} card
 * @param {Point} toward
 * @param {number} [pad]
 */
export function clipToRect(card, toward, pad = 5) {
  const { x, y } = centerOf(card);
  const dx = toward.x - x, dy = toward.y - y;
  if (!dx && !dy) return { x, y };
  const tx = dx ? (card.w / 2 + pad) / Math.abs(dx) : Infinity;
  const ty = dy ? (card.h / 2 + pad) / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: x + dx * t, y: y + dy * t };
}

/**
 * @param {Rect} source
 * @param {Rect} target
 */
function follows(source, target) {
  const overlapHeight = Math.min(endY(source), endY(target)) - Math.max(source.y, target.y);
  return (edgesTouch(target.y - endY(source)) && sharesColumn(source, target))
    || (edgesTouch(target.x - endX(source)) && overlapHeight >= Math.min(source.h, target.h) / 2);
}

/**
 * @param {readonly LayoutCard[]} cards
 * @param {Iterable<string>} anchors
 */
export function attachedCardIds(cards, anchors) {
  const candidates = new Map(cards
    .filter((card) => canStack(card) && !isCardLocked(card))
    .map((card) => [card.id, card]));
  const attached = new Set(anchors);
  // A iteração também visita os descendentes adicionados ao conjunto.
  for (const id of attached) {
    const source = candidates.get(id);
    if (!source) continue;
    for (const [childId, child] of candidates) {
      if (!attached.has(childId) && follows(source, child)) attached.add(childId);
    }
  }
  return attached;
}

/**
 * @template {LayoutCard} T
 * @param {Rect} inserted
 * @param {readonly T[]} cards
 * @param {number} [minimumShift]
 * @returns {CardMove<T>[] | null}
 */
function planColumnShift(inserted, cards, minimumShift = 0) {
  const column = cards.filter((card) => canStack(card) && overlapX(inserted, card));
  column.sort((a, b) => a.y - b.y);

  const placed = [inserted];
  const moves = [];
  let furthest = endY(inserted);
  for (const card of column) {
    if (card.y >= furthest) break;
    let y = card.y;
    let active = 0;
    for (const blocker of placed) {
      const bottom = endY(blocker);
      // A coluna está ordenada por y. Um bloqueador que já ficou acima
      // deste card também estará acima de todos os próximos.
      if (bottom <= card.y) continue;
      placed[active++] = blocker;
      if (card.y < bottom && overlapX(card, blocker)) {
        y = Math.max(y, card.y + minimumShift, bottom);
      }
    }
    placed.length = active;
    if (y === card.y) continue;
    if (isCardLocked(card) || card.props?.groupId) return null;
    moves.push({ card, y });
    const moved = { ...card, y };
    placed.push(moved);
    furthest = Math.max(furthest, endY(moved));
  }
  return moves;
}

/**
 * @template {LayoutCard} T
 * @param {Rect} source
 * @param {readonly T[]} cards
 * @returns {Point & {moves: CardMove<T>[]}}
 */
export function planTaskInsertion(source, cards) {
  const copy = { x: source.x, y: endY(source), w: source.w, h: source.h };
  const moves = planColumnShift(copy, cards.filter((card) => card.y > source.y), copy.h);
  if (moves) return { x: copy.x, y: copy.y, moves };

  // Sem deslocar a sequência, use o primeiro espaço livre na coluna.
  const column = cards.filter((card) => canStack(card) && overlapX(copy, card)).sort((a, b) => a.y - b.y);
  for (const card of column) {
    if (card.y >= endY(copy)) break;
    copy.y = Math.max(copy.y, endY(card));
  }
  return { x: copy.x, y: copy.y, moves: [] };
}

/**
 * @template {LayoutCard} T
 * @param {Rect} rect
 * @param {readonly T[]} column
 * @param {number} mark
 * @param {number} tolerance
 * @returns {InsertionSlot<T> | null}
 */
function slotNear(rect, column, mark, tolerance) {
  let upper;
  for (const card of column) {
    if (endY(card) <= mark + tolerance && (!upper || endY(card) > endY(upper))) upper = card;
  }
  if (!upper) return null;
  const y = endY(upper);
  let lower;
  for (const card of column) {
    if (card.y >= y - 1e-6 && sharesColumn(upper, card) && (!lower || card.y < lower.y)) lower = card;
  }
  if (!lower || lower.y < mark - tolerance || lower.y >= y + rect.h) return null;
  return { y, upper, lower };
}

/**
 * @template {LayoutCard} T
 * @param {Rect} rect
 * @param {readonly T[]} targets
 * @param {number} pointerY
 * @param {SnapGuide<T> | null | undefined} guide
 * @param {number} zoom
 * @returns {InsertionSlot<T> | null}
 */
export function findVerticalInsertion(rect, targets, pointerY, guide, zoom) {
  const column = targets.filter((card) => canStack(card) && sharesColumn(rect, card));
  const atPointer = slotNear(rect, column, pointerY, 8 / zoom);
  if (atPointer) return atPointer;
  if (!guide || !column.includes(guide.target)) return null;
  if (!edgesTouch(guide.at - guide.target.y) && !edgesTouch(guide.at - endY(guide.target))) return null;
  const slot = slotNear(rect, column, guide.at, 1e-6);
  if (!slot) return null;
  const belowUpper = edgesTouch(rect.y - slot.y);
  const aboveLower = edgesTouch(guide.at - slot.lower.y) && edgesTouch(endY(rect) - guide.at);
  return belowUpper || aboveLower ? slot : null;
}

/**
 * @template {LayoutCard} T
 * @param {Rect} card
 * @param {readonly T[]} targets
 * @returns {CardMove<T>[] | null}
 */
export function planDropInsertion(card, targets) {
  return planColumnShift(card, targets.filter((target) => target.y >= card.y - 1e-6));
}

/**
 * @template {LayoutCard} T
 * @param {Rect} rect
 * @param {readonly T[]} targets
 * @param {Axis} axis
 * @param {number} tolerance
 * @param {number} reach
 * @returns {SnapGuide<T> | null}
 */
function snapAxis(rect, targets, axis, tolerance, reach) {
  const [size, cross, depth] = axis === 'x' ? /** @type {const} */ (['w', 'y', 'h']) : /** @type {const} */ (['h', 'x', 'w']);
  const start = rect[axis], end = start + rect[size];
  const center = (start + end) / 2;
  let best = null;
  for (const target of targets) {
    const gap = Math.max(target[cross] - (rect[cross] + rect[depth]), rect[cross] - (target[cross] + target[depth]), 0);
    if (gap > reach) continue;
    const near = target[axis], far = near + target[size];
    const points = [[start, near], [center, (near + far) / 2], [end, far]];
    if (gap <= tolerance) points.push([end, near], [start, far]);
    for (const [from, at] of points) {
      const offset = at - from;
      const distance = Math.abs(offset);
      if (distance <= tolerance && (!best || distance < Math.abs(best.offset))) best = { offset, at, target };
    }
  }
  return best;
}

/**
 * @template {LayoutCard} T
 * @param {Rect} rect
 * @param {readonly T[]} targets
 * @param {number} zoom
 */
export function findCardSnap(rect, targets, zoom) {
  const tolerance = 8 / zoom;
  const reach = 64 / zoom;
  return {
    x: snapAxis(rect, targets, 'x', tolerance, reach),
    y: snapAxis(rect, targets, 'y', tolerance, reach),
  };
}
