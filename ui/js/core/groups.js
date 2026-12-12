import { cardsTouch } from './layout.js';
import { uid } from './format.js';

export const validSyncId = (id) => /^sync_[a-z0-9]{8}$/.test(id);
export const isSyncedPath = (path) => Boolean(path[0]?.startsWith('.') && validSyncId(path[0].slice(1)));

export function blockBounds(cards) {
  if (!cards.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...cards.map((card) => card.x));
  const y = Math.min(...cards.map((card) => card.y));
  return {
    x, y,
    w: Math.max(...cards.map((card) => card.x + card.w)) - x,
    h: Math.max(...cards.map((card) => card.y + card.h)) - y,
  };
}

export function insideFrame(card, frame) {
  const x = card.x + card.w / 2, y = card.y + card.h / 2;
  return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
}

export function expandGroups(cards, ids) {
  const expanded = new Set(ids);
  const groups = new Set(cards.filter((card) => expanded.has(card.id) && card.props.groupId)
    .map((card) => card.props.groupId));
  if (groups.size) {
    for (const card of cards) {
      if (groups.has(card.props.groupId)) expanded.add(card.id);
    }
  }
  return expanded;
}

export function canContact(card) {
  return card.w > 0 && card.h > 0 && !['arrow', 'line', 'frame', 'banner', 'divider'].includes(card.type);
}

export function contactPairs(cards) {
  if (cards.length < 2) return [];
  const bounds = blockBounds(cards);
  const [axis, length] = bounds.w >= bounds.h ? ['x', 'w'] : ['y', 'h'];
  const ordered = [...cards].sort((a, b) => a[axis] - b[axis]);
  const pairs = [];
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    for (let j = i + 1; j < ordered.length && ordered[j][axis] - a[axis] - a[length] < 1e-6; j++) {
      const b = ordered[j];
      if (cardsTouch(a, b)) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function connectedByContact(cards) {
  if (cards.length < 2 || !cards.every(canContact)) return false;
  const adjacency = new Map(cards.map((card) => [card, []]));
  for (const [a, b] of contactPairs(cards)) {
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }
  const visited = new Set([cards[0]]);
  for (const card of visited) for (const neighbor of adjacency.get(card)) visited.add(neighbor);
  return visited.size === cards.length;
}

export function contactsInBoard(cards) {
  const groups = new Map();
  for (const card of cards) {
    const key = card.props.contactId;
    if (!key || !canContact(card)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  return [...groups.values()].flatMap(contactPairs);
}

export function remapContact(card, contacts) {
  const id = card.props.contactId;
  if (!id) return;
  if (!contacts.has(id)) contacts.set(id, uid('contato'));
  card.props.contactId = contacts.get(id);
}

export function remapGroup(card, groups) {
  remapContact(card, groups);
  const id = card.props.groupId;
  if (!id) return;
  if (!groups.has(id)) groups.set(id, uid('grupo'));
  card.props.groupId = groups.get(id);
}

