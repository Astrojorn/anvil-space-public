// The overlay lives in the same scrollable content as the rows.
export function mountOutlineThreads(tree) {
  const svg = (name) => document.createElementNS('http://www.w3.org/2000/svg', name);
  const layer = svg('svg');
  layer.setAttribute('class', 'outline-threads');
  layer.setAttribute('aria-hidden', 'true');
  const guides = svg('path'), active = svg('path');
  active.setAttribute('class', 'outline-thread-active');
  layer.append(guides, active);
  tree.prepend(layer);

  let entries = [];
  let paths = new Map();
  let parents = new Map();
  let hovered, focused;
  let dirty = true, width, height;

  function showPath() {
    const segments = [];
    for (let item = hovered || focused; paths.has(item); item = parents.get(item)) segments.push(paths.get(item));
    active.setAttribute('d', segments.join(' '));
  }

  function render() {
    const nextWidth = tree.clientWidth, nextHeight = tree.clientHeight;
    if (!nextWidth || (!dirty && nextWidth === width && nextHeight === height)) return;
    const bounds = tree.getBoundingClientRect();
    const scale = bounds.width / nextWidth;
    if (!scale) return;
    dirty = false;
    width = nextWidth;
    height = nextHeight;
    const points = new Map();
    parents = new Map();
    paths = new Map();
    const position = (marker) => {
      const rect = marker.getBoundingClientRect();
      return { x: (rect.left - bounds.left) / scale + Math.min(9, rect.width / scale / 2),
        y: (rect.top + rect.height / 2 - bounds.top) / scale,
        numbered: marker.hasAttribute('data-numbered') };
    };
    const trunks = new Map();
    const elbows = [];
    for (const { marker, parent } of entries) {
      if (!parent) continue;
      const from = points.get(parent) || position(parent);
      const to = points.get(marker) || position(marker);
      points.set(parent, from);
      points.set(marker, to);
      const sign = Math.sign(to.x - from.x);
      const finish = to.x - (to.numbered ? sign * Math.min(7, Math.abs(to.x - from.x)) : 0);
      const start = { x: from.x, y: from.y + (from.numbered ? 6 : 0) };
      const radius = Math.max(0, Math.min(6, Math.abs(finish - from.x), (to.y - start.y) / 2));
      const bend = from.x + sign * radius;
      const end = to.y - radius;
      const turn = 'Q' + from.x + ' ' + to.y + ' ' + bend + ' ' + to.y + 'H' + finish;
      trunks.set(parent, { start, end });
      elbows.push('M' + from.x + ' ' + end + turn);
      paths.set(marker, 'M' + start.x + ' ' + start.y + 'V' + end + turn);
      parents.set(marker, parent);
    }
    guides.setAttribute('d', [...trunks.values()].map(({ start, end }) => 'M' + start.x + ' ' + start.y + 'V' + end).join(' ') + ' ' + elbows.join(' '));
    showPath();
  }

  const markerOf = (target) => target?.closest?.('.outline-topic')?.querySelector('.outline-topic-marker:not([hidden])');
  const onPointer = ({ target }) => {
    const next = markerOf(target);
    if (next === hovered) return;
    hovered = next;
    showPath();
  };
  tree.addEventListener('pointerover', onPointer);
  tree.addEventListener('pointerleave', () => { hovered = undefined; showPath(); });
  tree.addEventListener('focusin', ({ target }) => { focused = markerOf(target); showPath(); });
  tree.addEventListener('focusout', ({ relatedTarget }) => { focused = tree.contains(relatedTarget) ? markerOf(relatedTarget) : undefined; showPath(); });

  return {
    render,
    setEntries(next) { entries = next; dirty = true; },
  };
}

