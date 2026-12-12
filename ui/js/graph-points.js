// Canvas keeps large page graphs out of the DOM. The base layer is cached during camera movement.
export const graphColors = ['violet', 'blue', 'green', 'amber', 'rose', 'teal'];
const bucketSize = 36;
const edgeBudget = 2200;
const pointGap = 2;
const maxPointRadius = 15;
const pointRadius = (radius, scale) => Math.max(0.64 + radius * 0.06, radius * Math.min(0.88, scale));

export function graphPoints(canvas, panel) {
  const cache = document.createElement('canvas');
  const lineCache = document.createElement('canvas');
  const mask = document.createElement('canvas');
  const highlight = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const base = cache.getContext('2d');
  const lines = lineCache.getContext('2d');
  const stencil = mask.getContext('2d');
  const overlay = highlight.getContext('2d');
  let nodes, edges, incident, overviewEdges, buckets, edgePaths, ranked, shown, baseFocus, local;
  let frame = 0, settle = 0, pending, cached, painted, ratio = 1;
  let motion, excluded, selectedAt = 0, lastFrame, colors, labels;

  function setData(graph, adjacency) {
    nodes = graph.nodes;
    edges = graph.edges;
    const stride = Math.max(1, Math.ceil(edges.length / edgeBudget));
    overviewEdges = graph.overviewEdges ?? [...edges.keys()].filter((index) => index % stride === 0);
    incident = adjacency;
    motion = excluded = undefined;
    local = null;
    buckets = new Map();
    nodes.forEach(({ x, y }, index) => {
      const key = Math.floor(x / bucketSize) + ':' + Math.floor(y / bucketSize);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(index);
    });
    ranked = Array.from(nodes.keys()).sort((a, b) => nodes[b].radius - nodes[a].radius);
    labels = [];
    colors = palette();
    buildPaths();
  }

  function buildPaths() {
    edgePaths = { folder: new Path2D(), reference: new Path2D() };
    for (const index of overviewEdges) {
      const { source, target, kind } = edges[index];
      if ((!local || (local.has(source) && local.has(target))) && !excluded?.has(source) && !excluded?.has(target)) {
        addEdge(edgePaths[kind], source, target);
      }
    }
    cached = undefined;
  }

  function queuePaint() {
    if (!frame) frame = requestAnimationFrame(() => paint());
  }

  function dragTo(index, dx, dy) {
    if (!nodes?.[index]) return;
    if (motion?.index !== index || !motion.held) {
      const linked = new Set();
      for (const at of incident[index]) {
        const { source, target } = edges[at];
        linked.add(source === index ? target : source);
        if (linked.size === 64) break;
      }
      motion = { index, linked, held: true, x: 0, y: 0, followX: 0, followY: 0, bumps: new Map() };
      if (nodes.length <= 2500 && edges.length <= 12000) {
        excluded = new Set([index, ...linked]);
        buildPaths();
      }
    }
    motion.targetX = dx;
    motion.targetY = dy;
    queuePaint();
  }

  function releaseDrag() {
    if (!motion?.held) return;
    Object.assign(motion, { held: false, targetX: 0, targetY: 0 });
    queuePaint();
  }

  function stepMotion(now, scale, animated, options, visible) {
    if (!motion) return false;
    const elapsed = Math.min(36, now - (lastFrame ?? now - 16));
    const ease = (ms) => animated ? 1 - Math.exp(-elapsed / ms) : 1;
    const anchorStep = ease(motion.held ? 21 : 67);
    motion.x += (motion.targetX - motion.x) * anchorStep;
    motion.y += (motion.targetY - motion.y) * anchorStep;
    const pull = 0.48 + 0.29 * options.cluster / 180;
    const followX = motion.x * pull, followY = motion.y * pull;
    const followerStep = ease(motion.held ? 82 : 95);
    motion.followX += (followX - motion.followX) * followerStep;
    motion.followY += (followY - motion.followY) * followerStep;

    const pushes = new Map();
    if (Math.max(Math.hypot(motion.x, motion.y), Math.hypot(motion.followX, motion.followY)) * scale > 0.8) {
      collectPushes(pushes, motion.index, scale, options.repulsion, visible);
      for (const index of motion.linked) {
        if (!visible || visible.has(index)) collectPushes(pushes, index, scale, options.repulsion, visible);
      }
    }
    let repaintBase = false, bumpMoving = false;
    for (const [index] of pushes) {
      if (motion.bumps.has(index)) continue;
      if (motion.bumps.size >= 96) break;
      motion.bumps.set(index, { x: 0, y: 0 });
      if (excluded && !excluded.has(index)) { excluded.add(index); repaintBase = true; }
    }
    if (repaintBase) buildPaths();
    for (const [index, bump] of motion.bumps) {
      const target = pushes.get(index) || { x: 0, y: 0 };
      const step = pushes.has(index) ? 1 : ease(95);
      bump.x += (target.x - bump.x) * step;
      bump.y += (target.y - bump.y) * step;
      if (Math.hypot(target.x - bump.x, target.y - bump.y) * scale > 0.25) bumpMoving = true;
      else if (!pushes.has(index)) motion.bumps.delete(index);
    }
    const leaderMoving = Math.hypot(motion.targetX - motion.x, motion.targetY - motion.y) * scale > 0.3;
    const followersMoving = Math.hypot(followX - motion.followX, followY - motion.followY) * scale > 0.25;
    const moving = leaderMoving || followersMoving || bumpMoving
      || (!motion.held && Math.hypot(motion.followX, motion.followY) * scale > 0.3);
    if (!moving && !motion.held) {
      motion = undefined;
      if (excluded) { excluded = undefined; buildPaths(); }
    }
    return moving;
  }

  function collectPushes(pushes, index, scale, repulsion, visible) {
    const mover = displayPoint(index);
    const gap = 2 + 6 * repulsion / 100;
    const radius = pointRadius(nodes[index].radius, scale);
    const addContact = (other, point) => {
      const dx = point.x - mover.x, dy = point.y - mover.y;
      const distance = Math.hypot(dx, dy);
      const overlap = (radius + pointRadius(nodes[other].radius, scale) + gap) / scale - distance;
      if (overlap <= (pushes.get(other)?.overlap ?? 0)) return;
      const length = Math.hypot(motion.x, motion.y) || 1;
      const unitX = distance > 0.01 ? dx / distance : motion.x / length;
      const unitY = distance > 0.01 ? dy / distance : motion.y / length;
      pushes.set(other, { x: unitX * overlap, y: unitY * overlap, overlap });
    };
    if (index === motion.index) {
      for (const other of motion.linked) {
        if (visible && !visible.has(other)) continue;
        const point = nodes[other];
        addContact(other, { x: point.x + motion.followX, y: point.y + motion.followY });
      }
    }
    const reach = Math.min(3 * bucketSize, (radius + pointRadius(maxPointRadius, scale) + gap) / scale);
    for (let x = Math.floor((mover.x - reach) / bucketSize); x <= Math.floor((mover.x + reach) / bucketSize); x++) {
      for (let y = Math.floor((mover.y - reach) / bucketSize); y <= Math.floor((mover.y + reach) / bucketSize); y++) {
        for (const other of buckets.get(x + ':' + y) ?? []) {
          if (other === index || other === motion.index || motion.linked.has(other)
            || (visible && !visible.has(other))) continue;
          addContact(other, nodes[other]);
        }
      }
    }
  }

  function displayPoint(index) {
    const node = nodes[index];
    if (!motion) return node;
    if (index === motion.index) return { x: node.x + motion.x, y: node.y + motion.y };
    if (motion.linked.has(index)) {
      const bump = motion.bumps.get(index);
      return { x: node.x + motion.followX + (bump?.x ?? 0), y: node.y + motion.followY + (bump?.y ?? 0) };
    }
    const bump = motion.bumps.get(index);
    return bump ? { x: node.x + bump.x, y: node.y + bump.y } : node;
  }

  function addEdge(path, source, target) {
    const a = nodes[source], b = nodes[target];
    path.moveTo(a.x, a.y);
    path.lineTo(b.x, b.y);
  }

  function hit(x, y, scale, visible) {
    if (!buckets) return -1;
    // Bound coarse-zoom queries even when many points share a screen pixel.
    const reach = Math.max(5 / scale, 27);
    let best = Infinity, found = -1;
    const consider = (index) => {
      if (visible && !visible.has(index)) return;
      if (shown && !shown.has(index) && !excluded?.has(index) && motion?.index !== index
        && !motion?.linked.has(index) && !motion?.bumps.has(index)) return;
      const node = displayPoint(index);
      const radius = Math.max(5, pointRadius(nodes[index].radius, scale) + 2) / scale;
      const distance = (node.x - x) ** 2 + (node.y - y) ** 2;
      if (distance <= radius * radius && distance < best) { best = distance; found = index; }
    };
    if (motion) {
      consider(motion.index);
      motion.linked.forEach(consider);
      motion.bumps.forEach((_, index) => consider(index));
    }
    const search = Math.min(reach, 2 * bucketSize);
    for (let i = Math.floor((x - search) / bucketSize); i <= Math.floor((x + search) / bucketSize); i++) {
      for (let j = Math.floor((y - search) / bucketSize); j <= Math.floor((y + search) / bucketSize); j++) {
        for (const index of buckets.get(i + ':' + j) ?? []) {
          if (motion?.index !== index && !motion?.linked.has(index) && !motion?.bumps.has(index)) consider(index);
        }
      }
    }
    return found;
  }

  function palette() {
    const css = getComputedStyle(panel);
    const value = (name) => css.getPropertyValue('--' + name).trim();
    return { background: value('graph-base'), edge: value('graph-edge'),
      reference: value('graph-reference'), accent: value('accent'),
      text: value('text-strong'), font: css.fontFamily,
      colors: graphColors.map((color) => value('graph-' + color)) };
  }

  function placeDots({ x, y, scale }, size, focus, current) {
    const cells = new Map(), paths = new Map();
    const screenCell = 8;
    let largest = 0;
    shown = new Set();
    const place = (index) => {
      if (index < 0 || (local && !local.has(index)) || shown.has(index) || excluded?.has(index)) return;
      const node = nodes[index];
      const band = Math.round(node.radius * 2) / 2, color = node.cluster % graphColors.length;
      const cx = x + node.x * scale, cy = y + node.y * scale;
      const radius = pointRadius(band, scale);
      if (cx < -radius || cx > size.width + radius || cy < -radius || cy > size.height + radius) return;
      const reach = radius + largest + pointGap;
      const col = Math.floor(cx / screenCell), row = Math.floor(cy / screenCell);
      for (let i = Math.floor((cx - reach) / screenCell); i <= Math.floor((cx + reach) / screenCell); i++) {
        for (let j = Math.floor((cy - reach) / screenCell); j <= Math.floor((cy + reach) / screenCell); j++) {
          for (const dot of cells.get(i + ':' + j) ?? []) {
            if ((cx - dot.x) ** 2 + (cy - dot.y) ** 2 < (radius + dot.radius + pointGap) ** 2) return;
          }
        }
      }
      const key = col + ':' + row;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push({ x: cx, y: cy, radius });
      largest = Math.max(largest, radius);
      shown.add(index);
      const id = color + ':' + band;
      if (!paths.has(id)) paths.set(id, { path: new Path2D(), color, band });
      const { path } = paths.get(id);
      path.moveTo(cx, cy);
      path.lineTo(cx + 0.001, cy);
    };
    place(focus);
    place(current);
    const margin = maxPointRadius / scale;
    const firstX = Math.floor((-x / scale - margin) / bucketSize);
    const lastX = Math.floor(((size.width - x) / scale + margin) / bucketSize);
    const firstY = Math.floor((-y / scale - margin) / bucketSize);
    const lastY = Math.floor(((size.height - y) / scale + margin) / bucketSize);
    if (local) {
      for (const index of local) place(index);
    } else if ((lastX - firstX + 1) * (lastY - firstY + 1) < buckets.size) {
      for (let col = firstX; col <= lastX; col++) {
        for (let row = firstY; row <= lastY; row++) {
          for (const index of buckets.get(col + ':' + row) ?? []) place(index);
        }
      }
    } else for (const index of ranked) place(index);
    return paths;
  }

  function drawBase(camera, size, colors, focus, current) {
    if (cache.width !== canvas.width || cache.height !== canvas.height) {
      cache.width = mask.width = lineCache.width = canvas.width;
      cache.height = mask.height = lineCache.height = canvas.height;
    }
    base.setTransform(1, 0, 0, 1, 0, 0);
    base.clearRect(0, 0, cache.width, cache.height);
    stencil.setTransform(1, 0, 0, 1, 0, 0);
    stencil.clearRect(0, 0, mask.width, mask.height);
    const { x, y, scale } = camera;
    lines.setTransform(1, 0, 0, 1, 0, 0);
    lines.clearRect(0, 0, lineCache.width, lineCache.height);
    lines.setTransform(ratio * scale, 0, 0, ratio * scale, x * ratio, y * ratio);
    lines.lineCap = 'butt';
    lines.lineWidth = (nodes.length > 1200 ? 0.65 : 1) / scale;
    for (const kind of ['folder', 'reference']) {
      lines.strokeStyle = kind === 'folder' ? colors.edge : colors.reference;
      lines.globalAlpha = nodes.length > 1200 ? 0.22 : 0.47;
      lines.setLineDash(kind === 'reference' && nodes.length <= 1200 ? [2 / scale, 3 / scale] : []);
      lines.stroke(edgePaths[kind]);
    }
    lines.setLineDash([]);
    const paths = placeDots(camera, size, focus, current);
    stencil.setTransform(ratio, 0, 0, ratio, 0, 0);
    stencil.lineCap = 'round';
    for (const { path, band } of paths.values()) {
      stencil.lineWidth = 2 * (pointRadius(band, scale) + pointGap);
      stencil.stroke(path);
    }
    lines.setTransform(1, 0, 0, 1, 0, 0);
    lines.globalAlpha = 1;
    lines.globalCompositeOperation = 'destination-out';
    lines.drawImage(mask, 0, 0);
    lines.globalCompositeOperation = 'source-over';
    base.setTransform(ratio, 0, 0, ratio, 0, 0);
    base.lineCap = 'round';
    for (const { path, color, band } of paths.values()) {
      base.strokeStyle = colors.colors[color];
      base.lineWidth = 2 * pointRadius(band, scale);
      base.stroke(path);
    }
    baseFocus = focus;
    cached = { ...camera };
  }

  function paint(exact = false) {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!pending || !nodes?.length) return;
    const { camera, size, focus, hover, current, visible, animated, options } = pending;
    const now = performance.now();
    const moving = stepMotion(now, camera.scale, animated, options, visible);
    const pulse = animated && focus >= 0 && selectedAt ? Math.min(1, (now - selectedAt) / 260) : 1;
    if (!(size.width && size.height)) return;
    ratio = Math.min(window.devicePixelRatio || 1, 2,
      Math.sqrt(4_500_000 / (size.width * size.height)), 8192 / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * ratio)), height = Math.max(1, Math.round(size.height * ratio));
    const resized = canvas.width !== width || canvas.height !== height;
    if (resized) { canvas.width = width; canvas.height = height; }
    if (resized || !cached || (focus >= 0 && focus !== baseFocus && !shown?.has(focus))
      || (exact && (cached.scale !== camera.scale || cached.x !== camera.x || cached.y !== camera.y))) {
      drawBase(camera, size, colors, focus, current);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, size.width, size.height);
    const factor = camera.scale / cached.scale;
    ctx.globalAlpha = visible ? 0.19 : motion && !excluded ? 0.48 : 1;
    const raster = [camera.x - cached.x * factor, camera.y - cached.y * factor, size.width * factor, size.height * factor];
    const emphasis = motion?.index ?? hover;
    if (emphasis < 0) ctx.drawImage(lineCache, ...raster);
    ctx.drawImage(cache, ...raster);
    ctx.globalAlpha = 1;
    const related = new Set();
    const project = (index) => {
      const node = displayPoint(index);
      return [camera.x + node.x * camera.scale, camera.y + node.y * camera.scale];
    };
    const movingDots = motion ? new Set([motion.index, ...motion.linked, ...motion.bumps.keys()]) : new Set();
    const maskMoving = (layer) => {
      layer.beginPath();
      for (const index of movingDots) {
        if (visible && !visible.has(index)) continue;
        const [x, y] = project(index);
        const radius = pointRadius(nodes[index].radius, camera.scale) + pointGap;
        layer.moveTo(x + radius, y);
        layer.arc(x, y, radius, 0, 2 * Math.PI);
      }
      layer.fill();
    };
    if (movingDots.size) { ctx.fillStyle = colors.background; maskMoving(ctx); }
    if (emphasis >= 0) {
      if (highlight.width !== canvas.width || highlight.height !== canvas.height) {
        highlight.width = canvas.width;
        highlight.height = canvas.height;
      }
      overlay.setTransform(ratio, 0, 0, ratio, 0, 0);
      overlay.clearRect(0, 0, size.width, size.height);
      overlay.beginPath();
      const linked = incident[emphasis];
      const stride = Math.max(1, Math.ceil(linked.length / edgeBudget));
      for (let i = 0; i < linked.length; i += stride) {
        const { source, target } = edges[linked[i]];
        if (visible && (!visible.has(source) || !visible.has(target))) continue;
        related.add(source);
        related.add(target);
        overlay.moveTo(...project(source));
        overlay.lineTo(...project(target));
      }
      overlay.strokeStyle = colors.colors[nodes[emphasis].cluster % graphColors.length];
      overlay.lineWidth = 1.4;
      overlay.stroke();
      overlay.globalCompositeOperation = 'destination-out';
      overlay.drawImage(mask, ...raster);
      if (movingDots.size) maskMoving(overlay);
      overlay.globalCompositeOperation = 'source-over';
      ctx.drawImage(highlight, 0, 0, size.width, size.height);
    }
    const foreground = new Set([focus, hover, current, emphasis, ...related]);
    motion?.linked.forEach((index) => foreground.add(index));
    motion?.bumps.forEach((_, index) => foreground.add(index));
    excluded?.forEach((index) => foreground.add(index));
    if (visible) for (const index of visible) foreground.add(index);
    for (const index of foreground) {
      if (index < 0 || (visible && !visible.has(index)) || (!shown.has(index) && !excluded?.has(index) && !movingDots.has(index))) continue;
      const node = nodes[index], [x, y] = project(index);
      const radius = pointRadius(node.radius, camera.scale);
      if (x < -radius || x > size.width + radius || y < -radius || y > size.height + radius) continue;
      const pop = index === focus ? Math.sin(Math.PI * pulse) * Math.min(2.4, radius * .45) : 0;
      ctx.beginPath();
      ctx.arc(x, y, radius + pop + Number(index === hover), 0, 2 * Math.PI);
      ctx.fillStyle = colors.colors[(related.has(index) ? nodes[emphasis].cluster : node.cluster) % graphColors.length];
      ctx.fill();
      if (index === focus || index === current) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 3 + pop, 0, 2 * Math.PI);
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 1.15;
        ctx.stroke();
        if (index === focus && pulse < 1) {
          ctx.beginPath();
          ctx.arc(x, y, radius + 3 + 10 * pulse, 0, 2 * Math.PI);
          ctx.globalAlpha = 0.65 * (1 - pulse);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    const drawn = [];
    ctx.font = '500 12px ' + colors.font;
    ctx.textAlign = 'left';
    ctx.strokeStyle = colors.background;
    ctx.fillStyle = colors.text;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    const candidates = new Set([hover, focus, current]);
    const labelLimit = Math.min(70, Math.max(12, Math.floor(size.width * size.height / 15000)));
    for (const index of visible && visible.size < shown.size ? visible : shown) {
      if (shown.has(index) && (!visible || visible.has(index))) candidates.add(index);
      if (candidates.size >= labelLimit) break;
    }
    for (const index of candidates) {
      if (index < 0 || (visible && !visible.has(index)) || (!shown.has(index) && !excluded?.has(index) && !movingDots.has(index))) continue;
      const node = nodes[index];
      const [x, y] = project(index);
      if (!labels[index]) {
        const text = node.label.length > 33 ? Array.from(node.label).slice(0, 32).join('') + '…' : node.label;
        labels[index] = { text, width: ctx.measureText(text).width };
      }
      const { text, width } = labels[index];
      const radius = pointRadius(node.radius, camera.scale);
      const baseline = y + 4;
      const rightOfDot = x + radius + 5;
      const left = rightOfDot + width + 4 <= size.width ? rightOfDot : x - radius - 5 - width;
      const right = left + width + 4;
      if (left < 0 || baseline < 13 || baseline > size.height
        || drawn.some(([start, end, line]) => left < end && right > start && Math.abs(line - baseline) < 15)) continue;
      drawn.push([left, right, baseline]);
      ctx.strokeText(text, left, baseline);
      ctx.fillText(text, left, baseline);
    }
    painted = pending;
    lastFrame = moving ? now : undefined;
    if (moving || pulse < 1) queuePaint();
  }

  function update(camera, size, focus, hover, current, visible, animated, options, scope) {
    if (!nodes) return;
    if (scope !== local) {
      local = scope;
      buildPaths();
    }
    if (focus !== pending?.focus) selectedAt = focus >= 0 ? performance.now() : 0;
    pending = { camera: { ...camera }, size, focus, hover, current, visible, animated, options };
    queuePaint();
    if (cached && (cached.x !== camera.x || cached.y !== camera.y || cached.scale !== camera.scale)) {
      clearTimeout(settle);
      settle = setTimeout(() => paint(true), 110);
    }
  }

  function clear() {
    cancelAnimationFrame(frame);
    clearTimeout(settle);
    frame = settle = 0;
    nodes = edges = incident = overviewEdges = buckets = edgePaths = ranked = shown = baseFocus = local = undefined;
    pending = cached = painted = motion = excluded = lastFrame = undefined;
    colors = labels = undefined;
    selectedAt = 0;
    canvas.width = cache.width = lineCache.width = mask.width = highlight.width = 1;
    canvas.height = cache.height = lineCache.height = mask.height = highlight.height = 1;
  }

  function snapshot() {
    if (pending !== painted || pending?.camera.scale !== cached?.scale
      || pending?.camera.x !== cached?.x || pending?.camera.y !== cached?.y) paint(true);
    return canvas;
  }

  return { setData, update, hit, clear, snapshot, dragTo, releaseDrag };
}
