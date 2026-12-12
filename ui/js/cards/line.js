import { hasLineHead, isCurved, isLineSmooth, linePath, localLinePoints } from '../core/lines.js';

export function lineSvg(tag, attrs) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

export function paintLine(path, points, curved, head, smooth = true) {
  path.setAttribute('d', linePath(points, curved, smooth));
  if (head) path.setAttribute('marker-end', 'url(#arrowhead)');
  else path.removeAttribute('marker-end');
}

export const line = {
  type: 'line', label: 'Linha', icon: 'line', resizable: false,
  mount(el, _, ctx) {
    const shape = lineSvg('svg', { class: 'shape-line', 'aria-hidden': 'true' });
    const stroke = lineSvg('path', { class: 'line' });
    const hit = lineSvg('path', { class: 'hit' });
    shape.append(hit, stroke);
    el.append(shape);
    function update() {
      const { card } = ctx;
      paintLine(stroke, localLinePoints(card), isCurved(card), hasLineHead(card), isLineSmooth(card));
      hit.setAttribute('d', stroke.getAttribute('d'));
    }
    update();
    return { update };
  },
};
