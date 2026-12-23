import { centerOf, clipToRect } from './layout.js';
import { t } from '../i18n.js';

export const LINE_TOOLS = {
  arrow: { label: t('Seta reta'), icon: 'arrow', head: true, curved: false },
  straight: { label: t('Linha reta'), icon: 'line', head: false, curved: false },
  context: { label: t('Ligação de contexto'), icon: 'link', head: false, curved: false, context: true },
  curve: { label: t('Linha moldável'), icon: 'line-curve', head: false, curved: true },
};

export const isLine = (card) => card.type === 'line' || card.type === 'arrow';
export const isCurved = (card) => card.props.route === 'curve';
export const isLineSmooth = (card) => card.props.smooth !== 'false';
export const hasLineHead = (card) => card.props.head === 'arrow' || (card.type === 'arrow' && card.props.head !== 'none');
const at = ({ x, y }, dx, dy) => ({ x: x + dx, y: y + dy });

function readPoints(value) {
  if (!value) return [];
  try {
    const points = JSON.parse(value);
    if (Array.isArray(points) && points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
      return points.map(([x, y]) => ({ x, y }));
    }
  } catch { /* a geometria pode ter sido editada à mão */ }
  return [];
}

const round = (value) => Number(value.toFixed(3));
export const encodeLinePoints = (points, x, y) => JSON.stringify(points.map((p) => [round(p.x - x), round(p.y - y)]));
export const localLinePoints = (card) => readPoints(card.props.points);

export function freeLineGeometry(points) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x = round(minX), y = round(minY);
  return { x, y, w: Math.max(1, round(maxX - minX)), h: Math.max(1, round(maxY - minY)), points: encodeLinePoints(points, x, y) };
}

export function worldLinePoints(card, lookup) {
  const points = localLinePoints(card);
  if (card.type === 'line') return points.map((p) => at(p, card.x, card.y));
  const from = lookup(card.props.from), to = lookup(card.props.to);
  if (!from || !to) return [];
  return attachLineEndpoints(card, from, to, points.map((p) => at(p, from.x, from.y)));
}

export function attachLineEndpoints(card, from, to, bends) {
  const curve = isCurved(card);
  return [clipToRect(from, (curve && bends[0]) || centerOf(to)), ...bends,
    clipToRect(to, (curve && bends.at(-1)) || centerOf(from), hasLineHead(card) ? 7 : 5)];
}

function controls(points, i) {
  const a = points[i], b = points[i + 1];
  const before = points[i - 1] || a, after = points[i + 2] || b;
  const limit = Math.hypot(b.x - a.x, b.y - a.y) / 3;
  function tangent(p, x, y) {
    const length = Math.hypot(x, y);
    const scale = length ? Math.min(1 / 6, limit / length) : 0;
    return at(p, x * scale, y * scale);
  }
  return [tangent(a, b.x - before.x, b.y - before.y), tangent(b, a.x - after.x, a.y - after.y)];
}

export function linePath(points, curved, smooth = true) {
  if (points.length < 2) return '';
  const coord = (p) => `${round(p.x)} ${round(p.y)}`;
  const start = `M${coord(points[0])}`;
  if (!curved || points.length === 2) return `${start} L${coord(points.at(-1))}`;
  if (!smooth) return start + points.slice(1).map((point) => ` L${coord(point)}`).join('');
  return start + points.slice(1).map((end, i) => {
    const [a, b] = controls(points, i);
    return ` C${coord(a)} ${coord(b)} ${coord(end)}`;
  }).join('');
}

function segmentDistance(a, b, p) {
  const x = b.x - a.x, y = b.y - a.y;
  const length = x * x + y * y;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / length)) : 0;
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y);
}

function curveDistance(points, i, target) {
  const a = points[i], b = points[i + 1];
  const [c, d] = controls(points, i);
  let previous = a, closest = Infinity;
  for (let sample = 1; sample <= 12; sample++) {
    const t = sample / 12, u = 1 - t;
    const mix = (key) => u**3 * a[key] + 3 * u*u * t * c[key] + 3 * u * t*t * d[key] + t**3 * b[key];
    const current = { x: mix('x'), y: mix('y') };
    closest = Math.min(closest, segmentDistance(previous, current, target));
    previous = current;
  }
  return closest;
}

export function insertionIndex(points, target, smooth = true) {
  let index = 1, closest = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const distance = smooth ? curveDistance(points, i, target) : segmentDistance(points[i], points[i + 1], target);
    if (distance < closest) { closest = distance; index = i + 1; }
  }
  return index;
}
