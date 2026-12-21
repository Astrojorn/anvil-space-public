import { clamp } from './core/util.js';
import { t } from './i18n.js';
import { graphColors } from './graph-points.js';

const nodeLimit = 4500;
const depthBands = 8;
const edgeLimit = 5200;
const linkLimit = 220;
const hitCell = 32;
const initialPitch = -0.55;

export function graphSpatial(canvas, panel) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let nodes = [], coordinates = [], edges = [], incident = [], owned = [], sample = [], links = [];
  let extent = 1, yaw = 0.38, pitch = initialPitch, frame = 0, lastTurn;
  let state, paused = true, palette;
  let labelMetrics, emphasisCache, filterSample, hitGrid = new Map();
  const frontBatches = [];
  let center = [0, 0, 0];
  let discRadius = 1, discHeight = 0;
  let branchColors, parentSpaces, childSpaces;
  let historyRank, historyStarted, historyDuration = 0;
  let revealed = Infinity;

  function setData(graph, adjacency) {
    const incoming = graph.spatialPositions;
    if (graph.nodes.length !== (incoming?.length ?? 0)
        || incoming?.some((point) => point.length !== 3 || !point.every(Number.isFinite))) {
      throw new Error(t('O desktop não forneceu coordenadas válidas para o Universo 3D.'));
    }
    nodes = graph.nodes;
    incident = adjacency;
    links = graph.edges;
    historyRank = emphasisCache = filterSample = undefined;
    historyDuration = clamp(nodes.length * 36, 4200, 14500);
    labelMetrics = [];
    hitGrid.clear();
    coordinates = incoming || [];
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const [x, y, z] of coordinates) {
      min[0] = Math.min(min[0], x); max[0] = Math.max(max[0], x);
      min[1] = Math.min(min[1], y); max[1] = Math.max(max[1], y);
      min[2] = Math.min(min[2], z); max[2] = Math.max(max[2], z);
    }
    center = coordinates.length ? min.map((value, dim) => (value + max[dim]) / 2) : [0, 0, 0];
    extent = discRadius = 1;
    discHeight = 0;
    for (const [x, y, z] of coordinates) {
      const planar = Math.hypot(x - center[0], z - center[2]);
      const height = Math.abs(y - center[1]);
      discRadius = Math.max(discRadius, planar);
      discHeight = Math.max(discHeight, height);
      extent = Math.max(extent, Math.hypot(planar, height));
    }
    const folders = [];
    const objects = [];
    owned = Array.from({ length: nodes.length }, () => null);
    parentSpaces = new Int32Array(nodes.length).fill(-1);
    childSpaces = Array.from({ length: nodes.length }, () => null);
    for (const { source, target, kind } of graph.edges) {
      if (kind !== 'folder') continue;
      parentSpaces[target] = source;
      (childSpaces[source] ||= []).push(target);
    }
    const branches = new Map();
    branchColors = new Uint8Array(nodes.length);
    nodes.forEach((node, index) => {
      const branch = node.path[0];
      if (branch !== undefined) {
        if (!branches.has(branch)) branches.set(branch, branches.size % graphColors.length);
        branchColors[index] = branches.get(branch);
      }
      (node.kind === 'folder' ? folders : objects).push(index);
      if (node.orbitParent !== undefined) (owned[node.orbitParent] ||= []).push(index);
    });
    const folderBudget = Math.min(folders.length, Math.max(nodeLimit / 2, nodeLimit - objects.length));
    sample = [...thin(folders, folderBudget), ...thin(objects, nodeLimit - folderBudget)];
    edges = thin(graph.edges, edgeLimit);
    const css = getComputedStyle(panel);
    const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    palette = {
      background: color('--spatial-bg', '#141820'),
      text: color('--spatial-text', '#f0ecdf'),
      accent: color('--spatial-focus', '#ffe1a1'),
      hub: color('--spatial-hub', '#b0b5c0'),
      edge: color('--spatial-link', '#c0c9db'),
      colors: graphColors.map((name) => color('--spatial-' + name, '#a3b5d8')),
    };
  }

  function rankHistory() {
    const dates = nodes.map(({ created }) => {
      const value = typeof created === 'string' && /^\d{11,14}$/.test(created)
        ? Number(created) : Date.parse(created);
      return Number.isFinite(value) ? value : Infinity;
    });
    const chronological = Array.from(nodes.keys()).sort((a, b) => dates[a] - dates[b] || a - b);
    historyRank = new Uint32Array(nodes.length);
    chronological.forEach((index, order) => { historyRank[index] = order; });
  }

  function thin(items, limit) {
    if (items.length <= limit) return items;
    return Array.from({ length: limit }, (_, i) => items[Math.floor(i * items.length / limit)]);
  }

  function axes() {
    return [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  }

  function project(index, [sinY, cosY, sinP, cosP]) {
    const [x, y, z] = coordinates[index];
    const dx = x - center[0], dy = y - center[1], dz = z - center[2];
    const side = dx * cosY - dz * sinY;
    const forward = dx * sinY + dz * cosY;
    const depth = forward * cosP + dy * sinP;
    const perspective = 1 / (1 - 0.32 * depth / extent);
    return { x: side * perspective, y: (dy * cosP - forward * sinP) * perspective, depth, perspective };
  }

  function paint(now, turn = true) {
    frame = 0;
    if (!state || !palette || !ctx) return;
    const { camera, size, focus, hover, current, group, visible, local, animated, objectLabels, timeline, interacting } = state;
    const moving = animated && !interacting && (timeline || (!paused && !visible))
      && nodes.length > 1 && !document.hidden;
    if (timeline) {
      if (!historyRank) rankHistory();
      historyStarted ??= now;
    } else historyStarted = undefined;
    revealed = timeline ? Math.min(nodes.length, 1 + Math.floor(
      (now - historyStarted) / historyDuration * nodes.length)) : Infinity;
    if (moving && turn) {
      const elapsed = now - (lastTurn ?? now - 33);
      if (elapsed < 30) { schedule(); return; }
      const before = group >= 0 ? project(group, axes()) : null;
      yaw = (yaw + Math.min(elapsed, 45) * 0.00015) % (Math.PI * 2);
      if (before) {
        const after = project(group, axes());
        camera.x += (before.x - after.x) * camera.scale;
        camera.y += (before.y - after.y) * camera.scale;
      }
      lastTurn = now;
    } else lastTurn = undefined;
    if (!size.width || !size.height) return;
    // Keep the interactive surface bounded on high-DPI monitors.
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5, 8192 / Math.max(size.width, size.height),
      Math.sqrt(3_000_000 / (size.width * size.height)));
    const width = Math.round(size.width * ratio), height = Math.round(size.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, size.width, size.height);

    const appeared = (index) => index >= 0 && (!timeline || historyRank[index] < revealed);
    const candidate = group >= 0 ? group : hover >= 0 ? owner(hover) : focus;
    const emphasis = appeared(candidate) ? candidate : -1;
    const inGroup = (index) => group >= 0 && inSystem(index, group);
    const isVisible = (index) => (!local || local.has(index)) && (!visible || visible.has(index) || inGroup(index));
    if (emphasisCache?.index !== emphasis) {
      const references = emphasis >= 0 ? incident[emphasis].slice(0, linkLimit).map((index) => links[index]) : [];
      const children = emphasis >= 0 ? thin(owned[emphasis] || [], linkLimit) : [];
      const relatives = new Set(emphasis < 0 ? [] : [emphasis, ...children]);
      for (const { source, target } of references) { relatives.add(source); relatives.add(target); }
      const parent = nodes[emphasis]?.orbitParent;
      if (parent !== undefined) relatives.add(parent);
      emphasisCache = { index: emphasis, references, children, relatives };
    }
    const { references, children, relatives } = emphasisCache;
    const basis = axes();
    if (filterSample?.visible !== visible) filterSample = { visible, nodes: visible ? thin([...visible], nodeLimit) : sample };
    const indices = new Set(filterSample?.nodes ?? sample);
    for (const index of relatives) if (isVisible(index)) indices.add(index);
    if (current >= 0 && isVisible(current)) indices.add(current);
    if (focus >= 0 && isVisible(focus)) indices.add(focus);

    const projected = new Map();
    const shown = [];
    hitGrid.clear();
    for (const index of indices) {
      if (!appeared(index) || (local && !local.has(index))) continue;
      const position = project(index, basis);
      const node = nodes[index];
      const folder = node.kind === 'folder';
      const hub = folder && node.path.length <= 1;
      const radius = (node.radius || 6) * position.perspective * Math.sqrt(camera.scale) * (hub ? 0.68 : 0.49);
      const point = { index, depth: position.depth, x: camera.x + position.x * camera.scale,
        y: camera.y + position.y * camera.scale, radius: clamp(radius, folder ? 2.7 : 1.35, hub ? 18 : folder ? 12 : 7) };
      projected.set(index, point);
      const margin = point.radius + 18;
      if (point.x < -margin || point.y < -margin || point.x > size.width + margin || point.y > size.height + margin) continue;
      shown.push(point);
      const cell = Math.floor(point.x / hitCell) + ':' + Math.floor(point.y / hitCell);
      if (!hitGrid.has(cell)) hitGrid.set(cell, []);
      hitGrid.get(cell).push(point);
    }

    function line(from, to) {
      const a = projected.get(from), b = projected.get(to);
      if (!a || !b) return;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.strokeStyle = palette.edge;
    ctx.lineWidth = 0.85;
    ctx.globalAlpha = group >= 0 ? 0.08 : 0.21;
    ctx.beginPath();
    for (const { source, target } of edges) line(source, target);
    ctx.stroke();
    ctx.globalAlpha = group >= 0 ? 0.035 : 0.105;
    ctx.beginPath();
    for (const index of indices) {
      const parent = nodes[index].orbitParent;
      if (parent !== undefined) line(parent, index);
    }
    ctx.stroke();
    if (emphasis >= 0) {
      ctx.globalAlpha = group >= 0 ? 0.39 : 0.29;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = group >= 0 ? 1.18 : 0.95;
      ctx.beginPath();
      for (const { source, target } of references) line(source, target);
      const parent = nodes[emphasis].orbitParent;
      if (parent !== undefined) line(parent, emphasis);
      for (const child of children) line(emphasis, child);
      ctx.stroke();
    }

    const labels = [];
    frontBatches.length = 0;
    const marked = [];
    for (const point of shown) {
      const { index, x, y, radius, depth } = point;
      const node = nodes[index];
      const focused = index === emphasis;
      const folder = node.kind === 'folder';
      const hub = folder && node.path.length <= 1;
      const colorIndex = branchColors[index];
      const color = palette.colors[colorIndex];
      const band = Math.round((clamp(depth / extent, -1, 1) + 1) * (depthBands - 1) / 2);
      const lit = group < 0 || inGroup(index);
      const alpha = (0.27 + 0.73 * band / (depthBands - 1)) * (folder ? 1 : 0.92) * (lit ? 1 : 0.40);
      if (focused || hub || index === current || index === focus) {
        marked.push({ point, color, focused: focused || index === focus, alpha,
          hollow: folder, halo: focused && (hover >= 0 || group >= 0) });
      } else {
        const key = ((band * palette.colors.length + colorIndex) * 2 + Number(folder)) * 2 + Number(lit);
        (frontBatches[key] ??= { color, alpha, points: [] }).points.push(point);
      }
      if (focused || index === focus || (lit && (index === current || hub || (folder && camera.scale > 0.9)
          || (objectLabels && !folder)))) labels.push(point);
    }
    for (const batch of frontBatches) {
      if (!batch) continue;
      ctx.globalAlpha = batch.alpha;
      ctx.fillStyle = batch.color;
      ctx.beginPath();
      for (const { x, y, radius } of batch.points) {
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    marked.sort((a, b) => a.point.depth - b.point.depth);
    for (const { point: { x, y, radius }, color, focused, alpha, hollow, halo: hasHalo } of marked) {
      ctx.globalAlpha = focused ? 1 : alpha;
      ctx.fillStyle = color;
      if (hasHalo) {
        const halo = ctx.createRadialGradient(x, y, radius * 0.45, x, y, radius + 12);
        halo.addColorStop(0, palette.accent);
        halo.addColorStop(1, 'transparent');
        ctx.globalAlpha = 0.37;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
      }
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      if (hollow) {
        ctx.fillStyle = palette.background;
        ctx.fill();
        ctx.strokeStyle = focused ? palette.accent : palette.hub;
        ctx.lineWidth = focused ? 2 : 1.2;
        ctx.stroke();
      } else {
        ctx.fill();
        ctx.strokeStyle = focused ? palette.accent : color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const placed = [];
    // Keep the active label first, then hubs and foreground objects whose labels fit.
    labels.sort((a, b) => priority(b.index) - priority(a.index) || b.depth - a.depth);
    function priority(index) {
      return index === emphasis ? 3 : index === current ? 2 : Number(nodes[index].kind === 'folder' && nodes[index].path.length <= 1);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    for (const { index, x, y, radius } of labels.slice(0, 48)) {
      if (!labelMetrics[index]) {
        const label = nodes[index].label;
        const text = label.length > 32 ? label.slice(0, 31) + '…' : label;
        labelMetrics[index] = { text, half: ctx.measureText(text).width / 2 + 4 };
      }
      const { text, half } = labelMetrics[index];
      const top = y + radius + 7;
      const left = x - half, right = x + half;
      if (left < 0 || right > size.width || top < 0 || top > size.height - 15) continue;
      if (placed.some((box) => left < box.right && right > box.left && Math.abs(top - box.top) < 16)) continue;
      placed.push({ left, right, top });
      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.background;
      ctx.fillStyle = palette.text;
      ctx.strokeText(text, x, top);
      ctx.fillText(text, x, top);
    }
    if (moving || (timeline && revealed < nodes.length && !document.hidden)) schedule();
  }

  function owner(index) { return nodes[index]?.orbitParent ?? index; }

  function inSystem(index, group) {
    const center = owner(index);
    return center === group || parentSpaces?.[center] === group;
  }

  function groupView(index, size, scale, overviewScale) {
    const group = owner(index);
    const basis = axes();
    const anchor = project(group, basis);
    let left = anchor.x, right = anchor.x, top = anchor.y, bottom = anchor.y;
    const members = [...(owned[group] || []), ...(childSpaces[group] || [])];
    for (const child of childSpaces[group] || []) {
      for (const object of owned[child] || []) members.push(object);
    }
    for (const child of members) {
      const { x, y } = project(child, basis);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const fitted = Math.min(size.width * 0.62 / (right - left + 24), size.height * 0.72 / (bottom - top + 24));
    const next = clamp(Math.max(scale * 1.30, Math.min(fitted, Math.max(overviewScale, 0.02) * 3)), 0.0001, 4);
    const centerX = next > fitted ? anchor.x : (left + right) / 2;
    const centerY = next > fitted ? anchor.y : (top + bottom) / 2;
    return { scale: next, x: size.width / 2 - centerX * next, y: size.height / 2 - centerY * next };
  }

  function schedule() { if (!frame) frame = requestAnimationFrame(paint); }
  return {
    setData,
    update(next) { state = next; schedule(); },
    pause(value) { paused = value; lastTurn = undefined; schedule(); },
    rotate(dx, dy) {
      yaw = (yaw + dx * 0.009) % (Math.PI * 2);
      pitch = clamp(pitch + dy * 0.008, -1.4, 1.4);
      schedule();
    },
    fit() {
      yaw = 0.38; pitch = initialPitch; lastTurn = undefined;
      return { width: discRadius * 2.55,
        height: 2.55 * (discRadius * Math.abs(Math.sin(pitch)) + discHeight * Math.cos(pitch)) };
    },
    owner, inSystem, groupView,
    position(index) { return project(index, axes()); },
    hit(x, y) {
      let nearest = -1, best = Infinity, front = -1, depth = -Infinity;
      const col = Math.floor(x / hitCell), row = Math.floor(y / hitCell);
      for (let i = col - 1; i <= col + 1; i++) {
        for (let j = row - 1; j <= row + 1; j++) {
          for (const point of hitGrid.get(i + ':' + j) ?? []) {
            if (state?.visible && !state.visible.has(point.index) && !inSystem(point.index, state.group)) continue;
            const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
            if (distance <= point.radius ** 2 && point.depth > depth) {
              front = point.index;
              depth = point.depth;
            }
            if (distance <= Math.max(10, point.radius + 4) ** 2 && distance < best) {
              best = distance;
              nearest = point.index;
            }
          }
        }
      }
      return front >= 0 ? front : nearest;
    },
    snapshot() {
      cancelAnimationFrame(frame);
      paint(performance.now(), false);
      return canvas;
    },
    clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTurn = historyStarted = undefined;
      revealed = Infinity;
      state = undefined;
      paused = true;
      nodes = []; coordinates = []; edges = []; incident = []; owned = []; sample = []; links = [];
      hitGrid.clear();
      frontBatches.length = 0;
      labelMetrics = historyRank = emphasisCache = filterSample = undefined;
      branchColors = parentSpaces = childSpaces = undefined;
      canvas.width = canvas.height = 1;
    },
  };
}
