// Rust supplies the positions and connections for both graph views.
import { t } from './i18n.js';
import { api } from './core/api.js';
import { bus } from './core/bus.js';
import { clamp, h, icon, debounce, toast } from './core/util.js';
import * as W from './core/workspace.js';
import { graphPoints } from './graph-points.js';
import { graphPng } from './graph-png.js';
import { graphSpatial } from './graph-spatial.js';

const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
const samePath = (a, b) => W.boardDir(a) === W.boardDir(b);
const motionKey = 'tela:graph-motion';
const viewKey = 'tela:graph-view';
const drawerKey = 'tela:graph-drawer-pinned';
const defaultView = 'points';
const defaultMotion = 'on';
const defaultOptions = { local: false, distance: 100, repulsion: 100, cluster: 100 };

export function initGraphView({ app, panel, toggle, openNode }) {
  let active = false;
  let request = 0;
  let graphRead = Promise.resolve();
  let data;
  let pointMatches = null;
  let localNodes = null, overviewCamera;
  let view = defaultView;
  let draggedCanvas = false;
  let pointGesture, pointsHome;
  let positions = [];
  let matches = [], matchSet = new Set(), searchText = [];
  let revealAfterLoad = false;
  let focusIndex = -1;
  let current = -1;
  let hovered = -1;
  let drag;
  let size = { width: 0, height: 0 };
  const camera = { x: 0, y: 0, scale: 1 };
  const options = { ...defaultOptions };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let motionMode = defaultMotion;
  try { motionMode = localStorage.getItem(motionKey) || motionMode; } catch { /* use o padrão do grafo */ }
  if (!['system', 'on', 'off'].includes(motionMode)) motionMode = defaultMotion;
  const allowsMotion = () => motionMode === 'on' || (motionMode === 'system' && !reducedMotion.matches);
  const syncMotion = () => { panel.dataset.motion = String(allowsMotion()); };
  syncMotion();
  try {
    const stored = localStorage.getItem(viewKey);
    if (stored === 'spatial') view = stored;
  } catch { /* use o padrão */ }
  let rotateGesture;
  let spatialIdleTimer, spatialCursor, timelineEnabled = false;
  let spatialIdlePaused = true, spatialKeyboard = false;
  let spatialGroup = -1, spatialHome, graphClick, spatialFlight = 0, spatialZoomTarget;
  const spatialView = () => view === 'spatial';

  const stageLabel = () => spatialView() ? t('Mapa Universo 3D') : t('Mapa de páginas');

  const heading = h('h1', { id: 'graph-drawer-title' }, t('Grafo do workspace'));
  const caption = h('p', { class: 'graph-caption' });
  const status = h('p', { class: 'graph-status muted', role: 'status' });
  const query = h('input', { type: 'search', class: 'field graph-search', placeholder: t('Buscar no grafo…'), 'aria-label': t('Buscar no grafo') });
  const local = h('button', { class: 'graph-option', type: 'button', 'aria-pressed': 'false', onClick: () => {
    options.local = !options.local;
    local.setAttribute('aria-pressed', String(options.local));
    setLocalView(true);
  } }, t('Página atual'));
  const viewButton = h('button', { class: 'graph-option graph-view-button', type: 'button',
    onClick: () => switchView('points') }, t('Pontos'));
  const spatialButton = h('button', { class: 'graph-option graph-view-button', type: 'button',
    onClick: () => switchView('spatial') }, t('Universo 3D'));
  const timelineButton = h('button', { class: 'graph-option graph-timeline', type: 'button',
    'aria-pressed': 'false', disabled: true, onClick() {
      timelineEnabled = !timelineEnabled;
      timelineButton.setAttribute('aria-pressed', String(timelineEnabled));
      if (timelineEnabled) fit();
      drawPoints();
    } }, t('Animar criação'));
  const save = h('button', { class: 'graph-option graph-save', type: 'button', disabled: true,
    title: t('Salvar grafo como PNG'), 'aria-label': t('Salvar grafo como PNG'),
    onClick: saveGraph }, h('span', { html: icon('download', 17), 'aria-hidden': 'true' }), t('Salvar PNG'));
  const fitButton = h('button', { class: 'graph-zoom-fit', title: t('Ajustar grafo à tela'), 'aria-label': t('Ajustar grafo à tela'), onClick: fit });
  const zoomControls = h('div', { class: 'graph-zoom', role: 'group', 'aria-label': t('Zoom do grafo') },
    h('button', { title: t('Reduzir grafo'), 'aria-label': t('Reduzir grafo'), html: icon('minus', 17), onClick: () => zoom(1 / 1.25) }),
    fitButton,
    h('button', { title: t('Ampliar grafo'), 'aria-label': t('Ampliar grafo'), html: icon('plus', 17), onClick: () => zoom(1.25) }));
  const legend = h('p', { class: 'graph-legend' });

  const labels = h('input', { type: 'checkbox', onChange: drawPoints });
  const motion = h('select', { onChange: () => {
    motionMode = motion.value;
    syncMotion();
    try { localStorage.setItem(motionKey, motionMode); } catch { /* mantém a escolha na sessão */ }
    if (spatialView()) syncSpatialMotion();
    else drawPoints();
  } }, [['system', 'Sistema'], ['on', 'Ativada'], ['off', 'Desativada']].map(([value, text]) =>
    h('option', { value, selected: value === motionMode }, t(text))));
  const sliders = new Map();
  const slider = (label, key, min, max) => {
    const input = h('input', { type: 'range', min, max, step: 5, value: options[key], 'aria-label': label });
    const value = h('output', {}, `${input.value}%`);
    input.addEventListener('input', () => { value.textContent = `${input.value}%`; });
    input.addEventListener('change', () => { options[key] = Number(input.value); refresh({ keepCamera: !spatialView() }); });
    sliders.set(key, input);
    return h('label', { class: 'graph-slider' }, h('span', {}, label), value, input);
  };
  const settings = h('details', { class: 'graph-settings' },
    h('summary', { class: 'graph-option' },
      h('span', { html: icon('gear', 17), 'aria-hidden': 'true' }), t('Ajustes do grafo'),
      h('span', { class: 'graph-settings-chevron', html: icon('down', 14), 'aria-hidden': 'true' })),
    h('div', { class: 'graph-settings-body' },
      h('label', { class: 'graph-setting-row' }, t('Animação'), motion),
      h('label', { class: 'graph-check graph-spatial-option' }, labels, t('Rótulos dos objetos')),
      slider(t('Distância'), 'distance', 45, 180),
      slider(t('Agrupamento'), 'cluster', 0, 180),
      slider(t('Repulsão'), 'repulsion', 20, 200),
      h('button', { type: 'button', class: 'graph-option', onClick: () => { settings.open = false; refresh(); } }, t('Recarregar grafo')),
      h('button', { type: 'button', class: 'graph-option', onClick: resetGraph }, t('Restaurar padrão'))));
  let pinned = false;
  try { pinned = localStorage.getItem(drawerKey) === 'true'; } catch { /* mantém o modo temporário */ }
  let drawerOpen = false, pointerInside = false, keyboardOpen = false, closeTimer;
  const handle = h('button', { class: 'activity-handle', type: 'button',
    title: t('Painel do grafo'), 'aria-label': t('Painel do grafo'), 'aria-controls': 'graph-drawer',
    'aria-expanded': 'false' });
  const pin = h('button', { class: 'graph-option graph-pin', type: 'button',
    'aria-label': t('Fixar painel do grafo'), html: icon('pin', 17), onClick: () => {
      pinned = !pinned;
      try { localStorage.setItem(drawerKey, String(pinned)); } catch { /* mantém a escolha na sessão */ }
      syncPin();
      if (!pinned && !pointerInside && !keyboardOpen) dismissDrawer();
    } });
  const drawer = h('aside', { id: 'graph-drawer', 'aria-labelledby': heading.id, 'aria-hidden': 'true', inert: true },
    h('header', { class: 'graph-drawer-head' }, h('div', { class: 'graph-heading' }, heading, caption), pin),
    h('div', { class: 'graph-controls' }, query,
      h('div', { class: 'graph-view-options', role: 'group', 'aria-label': t('Visualização do grafo') }, viewButton, spatialButton),
      h('div', { class: 'graph-view-options' }, local, timelineButton)),
    h('div', { class: 'graph-drawer-actions' },
      h('div', { class: 'graph-drawer-zoom' }, h('span', {}, t('Zoom do grafo')), zoomControls), save, settings),
    legend);
  const dock = h('div', { class: 'graph-dock' }, handle, h('div', { class: 'graph-drawer-clip' }, drawer));

  function setDrawerOpen(open) {
    clearTimeout(closeTimer);
    drawerOpen = open;
    dock.classList.toggle('graph-dock-open', open);
    drawer.inert = !open;
    drawer.setAttribute('aria-hidden', String(!open));
    handle.setAttribute('aria-expanded', String(open));
    if (!open) keyboardOpen = false;
  }

  function syncPin() {
    panel.classList.toggle('graph-drawer-pinned', pinned);
    pin.title = t(pinned ? 'Desafixar painel do grafo' : 'Fixar painel do grafo');
    pin.setAttribute('aria-pressed', String(pinned));
    if (pinned && active) setDrawerOpen(true);
  }

  function dismissDrawer() {
    clearTimeout(closeTimer);
    if (!pinned && !pointerInside && !keyboardOpen) closeTimer = setTimeout(() => setDrawerOpen(false), 220);
  }

  dock.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    pointerInside = true;
    clearTimeout(closeTimer);
  });
  dock.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    pointerInside = false;
    dismissDrawer();
  });
  handle.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') setDrawerOpen(true); });
  handle.addEventListener('click', (event) => {
    if (pinned) return;
    if (event.detail && (!event.pointerType || event.pointerType === 'mouse')) setDrawerOpen(true);
    else {
      setDrawerOpen(!drawerOpen);
      keyboardOpen = drawerOpen;
    }
  });
  dock.addEventListener('focusin', (event) => {
    if (drawerOpen && event.target.matches(':focus-visible')) {
      clearTimeout(closeTimer);
      keyboardOpen = true;
    }
  });
  dock.addEventListener('focusout', (event) => {
    if (dock.contains(event.relatedTarget)) return;
    keyboardOpen = false;
    dismissDrawer();
  });
  panel.addEventListener('pointerdown', (event) => {
    if (drawerOpen && !pinned && !dock.contains(event.target)) {
      pointerInside = false;
      setDrawerOpen(false);
    }
  });

  const stage = h('div', { class: 'graph-stage', tabindex: 0, role: 'application' });
  const canvas = h('canvas', { class: 'graph-points', 'aria-hidden': 'true' });
  const spaceCanvas = h('canvas', { class: 'graph-spatial', 'aria-hidden': 'true' });
  const surface = h('div', { class: 'graph-surface' }, canvas, spaceCanvas, stage, status);
  const points = graphPoints(canvas, panel);
  const spatial = graphSpatial(spaceCanvas, panel);
  panel.append(dock, surface);
  syncPin();
  syncView();

  function syncView() {
    panel.dataset.graphView = view;
    viewButton.setAttribute('aria-pressed', String(!spatialView()));
    spatialButton.setAttribute('aria-pressed', String(spatialView()));
    stage.setAttribute('aria-label', stageLabel());
  }

  function clearData() {
    endPointGesture();
    endPanGesture();
    points.clear();
    spatial.clear();
    clearTimeout(spatialIdleTimer);
    spatialCursor = undefined;
    spatialIdlePaused = true;
    spatialKeyboard = false;
    timelineEnabled = false;
    timelineButton.disabled = true;
    timelineButton.setAttribute('aria-pressed', 'false');
    cancelCameraFlight();
    pointsHome = spatialHome = graphClick = rotateGesture = undefined;
    spatialGroup = -1;
    stage.removeAttribute('data-spatial-hit');
    data = null;
    pointMatches = localNodes = null;
    overviewCamera = undefined;
    positions = [];
    matches = [];
    matchSet.clear();
    searchText = [];
    hovered = focusIndex = current = -1;
    legend.replaceChildren();
    save.disabled = true;
  }

  function switchView(next) {
    if (view === next) return;
    clearData();
    view = next;
    try { localStorage.setItem(viewKey, view); } catch { /* mantém a escolha na sessão */ }
    syncView();
    panel.classList.add('graph-loading');
    refresh();
  }

  async function saveGraph() {
    if (!data?.nodes.length || !size.width || !size.height || save.disabled) return;
    save.disabled = true;
    try {
      const mode = view;
      const raster = mode === 'spatial' ? spatial.snapshot() : points.snapshot();
      const png = await graphPng(raster);
      const name = mode === 'spatial' ? 'grafo-universo-3d.png' : 'grafo-pontos.png';
      if (api.kind === 'tauri') {
        if (await api.savePageImage(name, png, { graph: true })) toast(t('PNG do grafo salvo.'));
      } else {
        const url = URL.createObjectURL(png);
        const link = h('a', { href: url, download: name });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (error) {
      toast(t('Não foi possível salvar o grafo.') + ' ' + (error.message || error), 'error');
    } finally {
      save.disabled = !active || !data?.nodes.length || panel.getAttribute('aria-busy') === 'true';
    }
  }

  function drawPoints() {
    if (!data) return;
    if (spatialView()) {
      spatial.update({ camera, size, focus: focusIndex, hover: hovered, current, visible: pointMatches, local: localNodes,
        group: spatialGroup, animated: allowsMotion(), timeline: timelineEnabled,
        interacting: Boolean(spatialFlight || rotateGesture || drag), objectLabels: labels.checked });
    } else points.update(camera, size, focusIndex, hovered, current, pointMatches, allowsMotion(), options, localNodes);
  }

  function moveCamera() {
    fitButton.textContent = `${Math.round(camera.scale * 100)}%`;
    drawPoints();
  }

  function zoom(amount, x = size.width / 2, y = size.height / 2) {
    if (spatialView()) {
      if (!data?.nodes.length) return;
      const scale = clamp((spatialZoomTarget ?? camera.scale) * amount, 0.0001, 4);
      if (scale === (spatialZoomTarget ?? camera.scale)) return;
      const factor = scale / camera.scale;
      flyCamera({ x: x - (x - camera.x) * factor, y: y - (y - camera.y) * factor, scale },
        { x, y, duration: 240 });
      if (spatialFlight) spatialZoomTarget = scale;
      return;
    }
    cancelCameraFlight();
    const scale = clamp(camera.scale * amount, 0.015, 4);
    const factor = scale / camera.scale;
    camera.x = x - (x - camera.x) * factor;
    camera.y = y - (y - camera.y) * factor;
    camera.scale = scale;
    moveCamera();
  }

  function fit({ animatePoints = false } = {}) {
    pointsHome = undefined;
    if (!data?.nodes.length || !size.width || !size.height) return;
    if (options.local && localNodes?.size) {
      flyCamera(frameSelection(localNodes, spatialView() ? spatial.position : (index) => positions[index]));
      return;
    }
    if (spatialView()) {
      cancelCameraFlight();
      spatialGroup = -1;
      spatialHome = undefined;
      const { width, height } = spatial.fit();
      const scale = clamp(Math.min((size.width - 80) / (width + 24),
        (size.height - 80) / (height + 24)), 0.0001, 3.8);
      Object.assign(camera, { scale, x: size.width / 2, y: size.height / 2 });
      moveCamera();
      return;
    }
    const target = frameSelection(positions.keys(), (index) => positions[index]);
    if (animatePoints && (camera.x !== target.x || camera.y !== target.y || camera.scale !== target.scale)) {
      flyCamera(target);
      return;
    }
    cancelCameraFlight();
    Object.assign(camera, target);
    moveCamera();
  }

  function frameSelection(indices, locate) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const index of indices) {
      const { x, y } = locate(index);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const scale = clamp(Math.min((size.width - 60) / (right - left + 34),
      (size.height - 60) / (bottom - top + 34)), 0.015, 3.8);
    return { scale, x: size.width / 2 - (left + right) * scale / 2, y: size.height / 2 - (top + bottom) * scale / 2 };
  }

  function setLocalView(animate) {
    if (!data?.nodes.length) return;
    pointsHome = spatialHome = undefined;
    spatialGroup = -1;
    if (!options.local || current < 0) {
      localNodes = null;
      findMatches();
      updateLegend();
      const home = overviewCamera;
      overviewCamera = undefined;
      if (home) flyCamera(home);
      else if (animate) fit();
      return;
    }
    overviewCamera ||= { ...camera };
    const spaces = new Set([current]);
    for (const { source, target } of data.edges) {
      if (source === current) spaces.add(target);
      if (target === current) spaces.add(source);
    }
    localNodes = new Set(spaces);
    if (spatialView()) {
      for (let i = 0; i < positions.length; i++) {
        if (spaces.has(positions[i].orbitParent)) localNodes.add(i);
      }
    }
    findMatches();
    updateLegend();
    setFocus(current);
    const target = frameSelection(localNodes, spatialView() ? spatial.position : (index) => positions[index]);
    if (animate) flyCamera(target);
    else {
      Object.assign(camera, target);
      moveCamera();
    }
  }

  function cancelCameraFlight() {
    cancelAnimationFrame(spatialFlight);
    spatialFlight = 0;
    spatialZoomTarget = undefined;
  }

  function flyCamera(target, anchor) {
    cancelCameraFlight();
    if (!allowsMotion()) {
      Object.assign(camera, target);
      moveCamera();
      return;
    }
    const from = { ...camera };
    const centerX = anchor?.x ?? size.width / 2, centerY = anchor?.y ?? size.height / 2;
    const fromX = (centerX - from.x) / from.scale, fromY = (centerY - from.y) / from.scale;
    const toX = (centerX - target.x) / target.scale, toY = (centerY - target.y) / target.scale;
    const start = performance.now();
    function step(now) {
      if (!allowsMotion()) {
        cancelCameraFlight();
        Object.assign(camera, target);
        moveCamera();
        return;
      }
      const t = clamp((now - start) / (anchor?.duration ?? 580), 0, 1);
      const progress = anchor ? 1 - (1 - t) ** 3 : t * t * (3 - 2 * t);
      const scale = from.scale * (target.scale / from.scale) ** progress;
      Object.assign(camera, { scale, x: centerX - (fromX + (toX - fromX) * progress) * scale,
        y: centerY - (fromY + (toY - fromY) * progress) * scale });
      if (t < 1) spatialFlight = requestAnimationFrame(step);
      else {
        spatialFlight = 0;
        spatialZoomTarget = undefined;
      }
      moveCamera();
    }
    spatialFlight = requestAnimationFrame(step);
  }

  function focusSpaceGroup(index) {
    spatialHome ||= { ...camera };
    spatialGroup = spatial.owner(index);
    flyCamera(spatial.groupView(index, size, camera.scale, spatialHome.scale));
  }

  function leaveSpaceGroup() {
    if (!spatialHome) return;
    const home = spatialHome;
    spatialHome = undefined;
    spatialGroup = -1;
    flyCamera(home);
    drawPoints();
  }

  function isSelectable(index) {
    return matchSet.has(index) || ((!localNodes || localNodes.has(index)) && spatialView() && spatialGroup >= 0 && spatial.inSystem(index, spatialGroup));
  }

  function setFocus(index, reveal = false) {
    if (!isSelectable(index)) return;
    const node = data.nodes[index];
    focusIndex = index;
    stage.setAttribute('aria-label', stageLabel() + ' · ' + node.label);
    if (reveal) {
      if (spatialView()) focusSpaceGroup(index);
      else {
        pointsHome ||= { ...camera };
        const scale = clamp(camera.scale * 1.35, 0.015, 4);
        flyCamera({ scale, x: size.width / 2 - node.x * scale, y: size.height / 2 - node.y * scale });
      }
      stage.focus({ preventScroll: true });
    }
    moveCamera();
  }

  async function navigate(index) {
    const node = data?.nodes[index];
    if (!node || !active || !isSelectable(index)) return;
    try { await openNode(node); close(); }
    catch (error) { toast(t('Não foi possível abrir no grafo: {error}', { error: error.message || error }), 'error'); }
  }

  function findMatches() {
    if (!data) return;
    const term = normalize(query.value.trim());
    matches = [];
    const found = matchSet = new Set();
    data.nodes.forEach((node, i) => {
      const hit = (!localNodes || localNodes.has(i))
        && (!term || (searchText[i] ??= normalize(node.label + ' ' + W.boardDir(node.path))).includes(term));
      if (hit) { matches.push(i); found.add(i); }
    });
    pointMatches = found.size !== data.nodes.length ? found : null;
    if (!found.has(hovered)) hovered = -1;
    if (!found.has(focusIndex)) {
      focusIndex = -1;
      stage.setAttribute('aria-label', stageLabel());
      if (matches.length) setFocus(matches[0]);
    }
    updateMatchStatus(term);
    drawPoints();
  }

  function updateMatchStatus(term) {
    status.textContent = term && !matches.length ? (view === 'points' ? t('Nenhuma página encontrada.') : t('Nenhuma página ou objeto encontrado.')) : '';
    legend.classList.toggle('graph-filtered', !!term);
    if (term) legend.dataset.matches = `${matches.length} ${matches.length === 1 ? 'resultado' : 'resultados'}`;
  }

  function drawPageGraph(graph, keepCamera) {
    endPointGesture();
    const previous = data?.nodes[focusIndex];
    const incident = Array.from({ length: graph.nodes.length }, () => []);
    graph.edges.forEach(({ source, target }, i) => {
      incident[source].push(i);
      if (target !== source) incident[target].push(i);
    });
    if (spatialView()) {
      spatial.setData(graph, incident);
      cancelCameraFlight();
      spatialHome = graphClick = undefined;
      spatialGroup = -1;
      queueSpatialIdle();
    } else { cancelCameraFlight(); points.setData(graph, incident); }
    data = graph;
    searchText = [];
    positions = graph.nodes;
    focusIndex = hovered = -1;
    current = positions.findIndex((node) => node.kind === 'folder' && samePath(node.path, W.ws.path));
    const localActive = options.local;
    options.local = false;
    localNodes = null;
    overviewCamera = undefined;
    updateLegend();
    findMatches();
    const restored = previous ? positions.findIndex((node) => node.kind === previous.kind
      && node.cardId === previous.cardId && samePath(node.path, previous.path)) : current;
    if (restored >= 0) setFocus(restored);
    if (!keepCamera || localActive) fit();
    options.local = localActive;
    if (localActive) setLocalView(false);
  }

  function updateLegend() {
    const indices = localNodes ?? positions.keys();
    let folders = 0, objects = 0;
    for (const index of indices) {
      if (positions[index].kind === 'folder') folders++;
      else objects++;
    }
    const connections = localNodes ? data.edges.filter(({source, target}) => localNodes.has(source) && localNodes.has(target)).length
      : data.edges.length;
    legend.replaceChildren(
      h('span', {}, h('i', { class: 'graph-key-folder', 'aria-hidden': 'true' }), folders === 1 ? t('{count} página', { count: folders }) : t('{count} páginas', { count: folders })),
      spatialView() && h('span', {}, h('i', { class: 'graph-key-spatial-object', 'aria-hidden': 'true' }),
        objects === 1 ? t('{count} objeto', { count: objects }) : t('{count} objetos', { count: objects })),
      h('span', {}, connections === 1 ? t('{count} conexão', { count: connections }) : t('{count} conexões', { count: connections })),
      h('span', { class: 'graph-help' }, spatialView() ? t('Clique para aproximar · Arraste para girar · Dois cliques para abrir') : t('Clique para aproximar · Dois cliques para abrir') + ' · ' + t('Clique no fundo para ver o mapa inteiro')));
  }

  async function refresh({ keepCamera = false } = {}) {
    const latest = ++request;
    caption.textContent = W.ws.board?.title || W.ws.settings.name;
    panel.setAttribute('aria-busy', 'true');
    save.disabled = true;
    status.textContent = t('Carregando grafo…');
    try {
      const read = graphRead.then(async () => {
        if (latest !== request || !active) return;
        await W.flush();
        if (latest !== request || !active) return;
        if (W.ws.saveState === 'error') throw new Error(t('Salve a página antes de atualizar o grafo.'));
        return api.graph([...W.ws.path], { ...options, local: false, pagesOnly: !spatialView(), spatial: spatialView() });
      });
      graphRead = read.catch(() => {});
      const graph = await read;
      if (latest !== request || !active) return;
      if (graph?.nodes.length) drawPageGraph(graph, keepCamera && Boolean(data?.nodes.length));
      else clearData();
      if (!graph) status.textContent = t('O grafo em Rust está disponível no app desktop.');
      else if (!graph.nodes.length) status.textContent = t('Nenhuma página encontrada no workspace.');
    } catch (error) {
      if (latest === request && active) status.textContent = t('Não foi possível carregar o grafo. {error}', { error: error.message || error });
    } finally {
      if (latest === request) {
        panel.setAttribute('aria-busy', 'false');
        save.disabled = !data?.nodes.length;
        timelineButton.disabled = !spatialView() || !data?.nodes.length;
        panel.classList.remove('graph-loading');
        if (revealAfterLoad && matches.length && document.activeElement === query) setFocus(matches[0], true);
        revealAfterLoad = false;
      }
    }
  }

  function resetGraph() {
    clearData();
    view = defaultView;
    try { localStorage.removeItem(viewKey); } catch { /* usa o padrão nesta sessão */ }
    syncView();
    Object.assign(options, defaultOptions);
    local.setAttribute('aria-pressed', String(options.local));
    labels.checked = false;
    motionMode = motion.value = defaultMotion;
    try { localStorage.removeItem(motionKey); } catch { /* usa o padrão nesta sessão */ }
    syncMotion();
    for (const [key, input] of sliders) {
      input.value = String(options[key]);
      input.dispatchEvent(new Event('input'));
    }
    query.value = '';
    hovered = -1;
    settings.open = false;
    settings.querySelector('summary').focus({ preventScroll: true });
    refresh();
  }

  function open() {
    active = true;
    clearData();
    app.dataset.view = 'graph';
    toggle.setAttribute('aria-pressed', 'true');
    panel.classList.remove('hidden');
    setDrawerOpen(pinned);
    panel.classList.add('graph-loading');
    size = { width: surface.clientWidth, height: surface.clientHeight };
    refresh();
  }

  function close(focus = true) {
    if (!active) return;
    active = false;
    clearData();
    refreshActive.cancel();
    revealAfterLoad = false;
    request++;
    delete app.dataset.view;
    toggle.setAttribute('aria-pressed', 'false');
    panel.classList.add('hidden');
    panel.classList.remove('graph-loading');
    panel.setAttribute('aria-busy', 'false');
    settings.open = false;
    pointerInside = false;
    setDrawerOpen(false);
    if (focus) toggle.focus({ preventScroll: true });
  }

  toggle.addEventListener('click', () => active ? close() : open());
  reducedMotion.addEventListener('change', () => {
    syncMotion();
    if (spatialView()) syncSpatialMotion();
    else drawPoints();
  });
  const refreshActive = debounce(() => { if (active) refresh(); }, 200);
  for (const event of ['objects:changed', 'board:changed', 'board:opened', 'board:titled']) {
    bus.on(event, () => { if (active) refreshActive(); });
  }
  new ResizeObserver(() => {
    if (!active) return;
    const width = surface.clientWidth, height = surface.clientHeight;
    if (width === size.width && height === size.height) return;
    cancelCameraFlight();
    if (overviewCamera) {
      overviewCamera.x += (width - size.width) / 2;
      overviewCamera.y += (height - size.height) / 2;
    }
    for (const home of [spatialHome, pointsHome]) {
      if (!home) continue;
      home.x += (width - size.width) / 2;
      home.y += (height - size.height) / 2;
    }
    camera.x += (width - size.width) / 2;
    camera.y += (height - size.height) / 2;
    size = { width, height };
    moveCamera();
  }).observe(surface);

  query.addEventListener('input', findMatches);
  query.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (panel.classList.contains('graph-loading')) revealAfterLoad = true;
    else if (matches.length) setFocus(matches[0], true);
  });
  function nodeAt(event, bounds = stage.getBoundingClientRect()) {
    if (spatialView()) {
      return spatial.hit(event.clientX - bounds.left, event.clientY - bounds.top);
    }
    const { x, y } = graphPoint(event.clientX, event.clientY, bounds);
    return points.hit(x, y, camera.scale, pointMatches);
  }

  stage.addEventListener('click', (event) => {
    if (draggedCanvas) return;
    if (event.detail > 1) return;
    const index = nodeAt(event);
    graphClick = index < 0 ? undefined : { index, x: event.clientX, y: event.clientY };
    if (index < 0) {
      if (spatialView()) leaveSpaceGroup();
      else if (data?.nodes.length) {
        focusIndex = hovered = -1;
        stage.setAttribute('aria-label', stageLabel());
        const home = pointsHome;
        pointsHome = undefined;
        if (home) flyCamera(home);
        else fit({ animatePoints: true });
      }
      return;
    }
    setFocus(index, true);
    stage.focus({ preventScroll: true });
  });
  function syncSpatialMotion() {
    queueSpatialIdle();
    drawPoints();
  }

  function queueSpatialIdle() {
    clearTimeout(spatialIdleTimer);
    if (!spatialIdlePaused) {
      spatialIdlePaused = true;
      spatial.pause(true);
    }
    if (!spatialCursor || rotateGesture || drag || spatialKeyboard || !allowsMotion()) return;
    spatialIdleTimer = setTimeout(() => {
      if (!active || !spatialView() || !spatialCursor || drag || rotateGesture || spatialKeyboard || !allowsMotion()) return;
      if (spatial.hit(spatialCursor.x, spatialCursor.y) >= 0) return;
      spatialIdlePaused = false;
      spatial.pause(false);
    }, 1000);
  }

  function rememberSpatialCursor(event, rect = stage.getBoundingClientRect()) {
    spatialKeyboard = false;
    spatialCursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    queueSpatialIdle();
  }

  stage.addEventListener('pointermove', (event) => {
    const bounds = stage.getBoundingClientRect();
    const index = !drag && !pointGesture && !rotateGesture ? nodeAt(event, bounds) : -1;
    if (spatialView()) {
      if (event.pointerType === 'mouse') rememberSpatialCursor(event, bounds);
      stage.toggleAttribute('data-spatial-hit', index >= 0);
    }
    if (index !== hovered) {
      hovered = index;
      drawPoints();
    }
  });
  stage.addEventListener('pointerenter', (event) => {
    if (spatialView() && event.pointerType === 'mouse') rememberSpatialCursor(event);
  });
  stage.addEventListener('focusin', () => {
    if (spatialView() && stage.matches(':focus-visible')) {
      spatialKeyboard = true;
      queueSpatialIdle();
    }
  });
  stage.addEventListener('focusout', () => {
    if (!spatialView()) return;
    spatialKeyboard = false;
    queueSpatialIdle();
  });
  stage.addEventListener('pointerleave', () => {
    stage.removeAttribute('data-spatial-hit');
    if (spatialView()) {
      spatialCursor = undefined;
      queueSpatialIdle();
    }
    hovered = -1;
    drawPoints();
  });
  stage.addEventListener('dblclick', (event) => {
    if (draggedCanvas) return;
    const click = graphClick;
    const index = click && Math.hypot(event.clientX - click.x, event.clientY - click.y) < 12
      ? click.index : nodeAt(event);
    navigate(index);
  });
  stage.addEventListener('keydown', (event) => {
    if (spatialView()) {
      spatialKeyboard = true;
      queueSpatialIdle();
    }
    const index = focusIndex;
    if (index < 0) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(index);
      return;
    }
    const direction = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
    if (!direction) return;
    event.preventDefault();
    const locate = spatialView() ? spatial.position : (index) => positions[index];
    const from = locate(index);
    let best = Infinity, target = -1;
    for (const i of matches) {
      const point = locate(i);
      const dx = point.x - from.x, dy = point.y - from.y;
      const forward = dx * direction[0] + dy * direction[1];
      if (forward <= 0) continue;
      const cost = (dx * dx + dy * dy) / forward;
      if (cost < best) { best = cost; target = i; }
    }
    setFocus(target, true);
  });
  stage.addEventListener('wheel', (event) => {
    if (event.metaKey) return;
    event.preventDefault();
    const bounds = surface.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    zoom(Math.exp(-delta * 0.0014), event.clientX - bounds.left, event.clientY - bounds.top);
  }, { passive: false });
  function graphPoint(clientX, clientY, bounds) {
    return { x: (clientX - bounds.left - camera.x) / camera.scale, y: (clientY - bounds.top - camera.y) / camera.scale };
  }

  stage.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    draggedCanvas = false;
    if (spatialView() && event.pointerType === 'mouse') rememberSpatialCursor(event);
    if (spatialView() && event.button === 0 && !event.shiftKey) {
      rotateGesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
      queueSpatialIdle();
      drawPoints();
      stage.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button === 0 && view === 'points') {
      const index = nodeAt(event);
      if (index >= 0) {
        pointGesture = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY };
        stage.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
    }
    drag = { id: event.pointerId, x: event.clientX - camera.x, y: event.clientY - camera.y,
      startX: event.clientX, startY: event.clientY };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('panning');
    if (spatialView()) { queueSpatialIdle(); drawPoints(); }
    event.preventDefault();
  });
  stage.addEventListener('pointermove', (event) => {
    if (rotateGesture?.id === event.pointerId) {
      const dx = event.clientX - rotateGesture.x, dy = event.clientY - rotateGesture.y;
      if (!draggedCanvas && Math.hypot(dx, dy) < 4) return;
      if (!draggedCanvas) cancelCameraFlight();
      draggedCanvas = true;
      Object.assign(rotateGesture, { x: event.clientX, y: event.clientY });
      stage.classList.add('panning');
      spatial.rotate(dx, dy);
      return;
    }
    if (pointGesture?.pointer === event.pointerId) {
      const dx = event.clientX - pointGesture.x, dy = event.clientY - pointGesture.y;
      if (!draggedCanvas) {
        if (Math.hypot(dx, dy) < 4) return;
        cancelCameraFlight();
        draggedCanvas = true;
        hovered = -1;
        setFocus(pointGesture.index);
        stage.focus({ preventScroll: true });
        stage.classList.add('panning');
      }
      points.dragTo(pointGesture.index, dx / camera.scale, dy / camera.scale);
      return;
    }
    if (event.pointerId !== drag?.id) return;
    if (!draggedCanvas) {
      draggedCanvas = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 4;
      if (!draggedCanvas) return;
      cancelCameraFlight();
    }
    camera.x = event.clientX - drag.x;
    camera.y = event.clientY - drag.y;
    moveCamera();
  });
  function endPointGesture(event) {
    if (!pointGesture || (event && event.pointerId !== pointGesture.pointer)) return;
    const { pointer } = pointGesture;
    pointGesture = undefined;
    points.releaseDrag();
    stage.classList.remove('panning');
    if (stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
  }

  window.addEventListener('pointerup', endPointGesture);
  window.addEventListener('pointercancel', endPointGesture);
  function endPanGesture(event) {
    const pointer = rotateGesture?.id ?? drag?.id;
    if (pointer == null || (event && event.pointerId !== pointer)) return;
    rotateGesture = drag = undefined;
    stage.classList.remove('panning');
    if (stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
    if (spatialView()) {
      if (event?.type === 'pointerup' && event.pointerType === 'mouse') rememberSpatialCursor(event);
      else queueSpatialIdle();
      drawPoints();
    }
  }

  window.addEventListener('pointerup', endPanGesture);
  window.addEventListener('pointercancel', endPanGesture);
  window.addEventListener('blur', () => {
    endPointGesture();
    spatialCursor = undefined;
    endPanGesture();
    queueSpatialIdle();
  });
  document.addEventListener('visibilitychange', () => {
    if (active && spatialView() && !document.hidden) syncSpatialMotion();
  });
  stage.addEventListener('lostpointercapture', (event) => {
    endPointGesture(event);
    endPanGesture(event);
  });
  stage.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    if (!active || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('.modal-back')) return;
    if (event.key === 'Escape') {
      if (drawerOpen && settings.open && dock.contains(document.activeElement)) {
        settings.open = false;
        settings.querySelector('summary').focus();
      } else if (drawerOpen && !pinned) {
        handle.focus({ preventScroll: true });
        setDrawerOpen(false);
      } else if (spatialView() && spatialHome) leaveSpaceGroup();
      else close();
    }
  });
  return { close };
}
