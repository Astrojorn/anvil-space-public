import { blockBounds } from './groups.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const centerOf = (card, axis, size) => card[axis] + card[size] / 2;
export const BANNER_TOP_INSET = 8;
export function topBanner(cards) {
  return cards.reduce((top, card) => card.type === 'banner'
    && (!top || card.y < top.y || (card.y === top.y && card.x < top.x)) ? card : top, null);
}
const median = (values) => {
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
};

function centerRange(card, axis, size, viewport) {
  const center = centerOf(card, axis, size);
  const half = viewport / 2;
  // Oversized cards count when their center is visible on this axis.
  const slack = card[size] <= viewport ? half - card[size] / 2 : half;
  return [center - slack, center + slack];
}

function densestCenter(cards, width, height) {
  const preferredX = median(cards.map((card) => centerOf(card, 'x', 'w')));
  const preferredY = median(cards.map((card) => centerOf(card, 'y', 'h')));
  const ranges = cards.map((card) => {
    const [left, right] = centerRange(card, 'x', 'w', width);
    const [top, bottom] = centerRange(card, 'y', 'h', height);
    return { card, left, right, top, bottom };
  });
  const contains = (r, x, y) => r.left <= x && x <= r.right && r.top <= y && y <= r.bottom;
  let visible = ranges.filter((range) => contains(range, preferredX, preferredY));
  if (visible.length < ranges.length) {
    // Each rectangle describes viewport centers that show a card. Sweep the
    // interval boundaries to find the center shared by the most rectangles.
    const xs = new Set([preferredX, ...ranges.flatMap(({ left, right }) => [left, right])]);
    const events = ranges.flatMap((range) => [
      { y: range.top, step: 1, range }, { y: range.bottom, step: -1, range },
    ]);
    events.push({ y: preferredY, step: 0 });
    events.sort((a, b) => a.y - b.y || b.step - a.step);
    let best = { x: preferredX, y: preferredY, count: visible.length, distance: 0 };
    for (const x of xs) {
      let count = 0;
      for (const { y, step, range } of events) {
        if (range && (x < range.left || x > range.right)) continue;
        if (step > 0) count++;
        if (count >= best.count) {
          const distance = (x - preferredX) ** 2 + (y - preferredY) ** 2;
          if (count > best.count || distance < best.distance) best = { x, y, count, distance };
        }
        if (step < 0) count--;
      }
    }
    visible = ranges.filter((range) => contains(range, best.x, best.y));
  }

  const bounds = blockBounds(visible.map(({ card }) => card));
  return {
    x: clamp(centerOf(bounds, 'x', 'w'), Math.max(...visible.map((r) => r.left)), Math.min(...visible.map((r) => r.right))),
    y: clamp(centerOf(bounds, 'y', 'h'), Math.max(...visible.map((r) => r.top)), Math.min(...visible.map((r) => r.bottom))),
  };
}

export function titleSectionView(title, cards, { width, height }, zoom) {
  const padding = 24;
  const gap = 32 / zoom;
  const near = cards.filter((card) => card.y >= title.y + title.h - 8 / zoom
    && card.y < title.y + height / zoom && card.x < title.x + title.w + gap
    && card.x + card.w > title.x - gap && card.w > 0 && card.h > 0);
  const nextTitle = near.reduce((y, card) => card.type === 'title' ? Math.min(y, card.y) : y, Infinity);
  const content = near.filter((card) => card.y < nextTitle && !['arrow', 'banner', 'divider', 'frame'].includes(card.type));
  const bounds = blockBounds([title, ...content]);
  const titleX = width / 2 - centerOf(title, 'x', 'w') * zoom;
  const sectionX = width / 2 - centerOf(bounds, 'x', 'w') * zoom;
  const shift = Math.max(0, (width - title.w * zoom) / 2 - padding);
  const inset = Math.max(padding, Math.min(height * .24, height - padding - (bounds.y + bounds.h - title.y) * zoom));
  return { x: clamp(sectionX, titleX - shift, titleX + shift), y: inset - title.y * zoom };
}

export function openingView(cards, { width, height }) {
  const banner = topBanner(cards);
  if (banner) return { zoom: 1, x: width / 2 - centerOf(banner, 'x', 'w'), y: BANNER_TOP_INSET - banner.y };
  const objects = cards.filter((card) => card.type !== 'arrow' && card.w > 0 && card.h > 0);
  if (!objects.length) return { zoom: 1, x: 72, y: 72 };
  const content = objects.filter(({ type }) => type !== 'frame');
  const center = densestCenter(content.length ? content : objects, Math.max(1, width - 48), Math.max(1, height - 48));
  return { zoom: 1, x: width / 2 - center.x, y: height / 2 - center.y };
}
