import { api } from './api.js';
import { t } from '../i18n.js';
import { parseBoard, uid } from './format.js';
import { blockBounds, validSyncId } from './groups.js';
import * as W from './workspace.js';

const supported = new Set(['note', 'text', 'title', 'todo', 'quote', 'hex-color', 'code', 'board', 'doc', 'image', 'image-frame', 'banner', 'frame', 'link', 'bookmark', 'button-mark', 'rectangle', 'divider', 'draw', 'line']);

export const SYNC_REFERENCE = 'tela:sync:';
export const canSyncCards = (cards) => cards.length > 0 && cards.every(({ type }) => supported.has(type));

export function syncedPath(id) {
  if (!validSyncId(id)) throw new Error(t('Referência de grupo sincronizado inválida.'));
  return [`.${id}`];
}

export async function readSyncedBoard(id) {
  return parseBoard(await api.readText(W.boardFile(syncedPath(id))));
}

export const syncedInsets = { side: 12, top: 42 };
export const syncedMinimum = ({ w, h }) => ({
  w: Math.max(224, w + 2 * syncedInsets.side + 2),
  h: Math.max(112, h + syncedInsets.top + syncedInsets.side + 2),
});

export function syncedInstance(syncId, board, at) {
  const bounds = blockBounds(board.cards.filter(({ type }) => type !== 'arrow'));
  return {
    id: uid('c'), type: 'synced', body: board.title, props: { syncId },
    x: at?.x ?? bounds.x - 12, y: at?.y ?? bounds.y - 42,
    ...syncedMinimum(bounds),
  };
}
