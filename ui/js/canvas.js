// canvas.js — canvas infinito: viewport (pan/zoom), cards, seleção, arrastar, redimensionar,
// criação por ferramenta, desenho livre, setas e barra flutuante de seleção.
import { themeColors } from './core/palette.js';
import { t } from './i18n.js';
import { bus } from './core/bus.js';
import { h, $, clamp, icon, toast, writeClipboardText } from './core/util.js';
import { styleKeys } from './core/models.js';
import { uid, isCardLocked } from './core/format.js';
import { api, isTauri } from './core/api.js';
import { mountCanvasColor } from './canvas-color.js';
import { isImageType, mediaPath } from './core/media.js';
import { renderMarkdown } from './core/markdown.js';
import { tableFromMarkdown } from './core/table.js';
import { applyCardBorder, borderColorOptions, cardBorderColor, PAGE_BORDER_STYLES, pageBorderStyle, supportsBlockBorder } from './core/page-border.js';
import * as W from './core/workspace.js';
import * as O from './core/objects.js';
import { ws } from './core/workspace.js';
import { visibleBannerCrop } from './cards/banner.js';
import { boardIconGlyph, editBoardIcon } from './board-dialogs.js';
import { cardTypes, tools } from './core/registry.js';
import { modal, menu } from './dialogs.js';
import { galleryMedia, openImageGallery } from './image-gallery.js';
import { openMoveDialog } from './object-dialogs.js';
import { clipboardImagePng, editImageCrop, imageFrameHeader, imageInset, resizeForImageCrop } from './cards/image-crop.js';
import { editImageFrameTitle, setImageFrameTitle } from './cards/image.js';
import { applyObjectColor, colorEditor, normalizeHex, rememberBorderColor } from './color-picker.js';
import { applyBannerPalette, createBannerBand, placeBannerBand } from './cards/banner-band.js';
import { createDividerBand, dividerIsInfinite, placeDividerBand, RECTANGLE_FILLS, rectangleFill } from './cards/shapes.js';
import { paintLine } from './cards/line.js';
import { TITLE_LEVELS, TEXT_ALIGNMENTS, supportsTextAlign, textAlign, titleLevel } from './cards/typography.js';
import { blockBounds, canContact, connectedByContact, contactsInBoard, expandGroups, insideFrame, isSyncedPath, remapGroup, validSyncId } from './core/groups.js';
import { BANNER_TOP_INSET, openingView, titleSectionView, topBanner } from './core/opening-view.js';
import { canSyncCards, SYNC_REFERENCE } from './core/synced-blocks.js';
import { attachedCardIds, clipToRect, findCardSnap, findVerticalInsertion, limitCardGrowth, planDropInsertion, planTaskInsertion } from './core/layout.js';
import { attachLineEndpoints, encodeLinePoints, freeLineGeometry, hasLineHead, insertionIndex, isCurved, isLine, isLineSmooth, LINE_TOOLS, worldLinePoints } from './core/lines.js';

export const view = { x: 0, y: 0, zoom: 1 };
export const selection = new Set();
export const state = { tool: 'select', lineVariant: 'arrow', formatVariant: 'size', formatSource: null };
export const FORMAT_TOOLS = {
  size: { label: t('Copiar tamanho'), icon: 'size' },
  colors: { label: t('Copiar cores'), icon: 'format-copy' },
  both: { label: t('Copiar tamanho e cores'), icon: 'format-copy' },
  ...(isTauri && navigator.userAgent.includes('Windows')
    ? { eyedropper: { label: t('Conta-gotas'), icon: 'eyedropper' } } : {}),
};

const els = {};
let nodes = new Map();            // id -> { el, body, def, ctrl, sig }
let activeScene;
const recentScenes = new Map();
const SCENE_BUDGET = 240;
const sceneKey = (path = ws.path) => JSON.stringify([ws.root, W.boardDir(path)]);
let spaceDown = false;
let interacting = false;           // arrastando/redimensionando/pan: esconde a barra de seleção
let clipboard;
let backgroundRightGesture = false;

const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

const COLORS = themeColors.map(([key]) => key);
const CONVERSION_GROUPS = [['text', 'title', 'note', 'todo', 'quote'], ['image', 'image-frame', 'banner'], ['bookmark', 'button-mark']];

const fallbackDef = {
  type: '?', label: t('Desconhecido'), resizable: true, size: { w: 288, h: 120 }, minSize: { w: 72, h: 48 },
  mount(el, card) {
    el.append(h('div', { class: 'unknown' }, h('b', {}, t('Tipo "{type}" não disponível', { type: card.type })), h('pre', {}, card.body || '')));
  },
};

// =============================================================== view

const snapOn = (ev) => ws.settings.snap && !(ev && ev.altKey);
const snapV = (v, ev) => (snapOn(ev) ? Math.round(v / ws.settings.grid) * ws.settings.grid : v);
const viewKey = () => `tela:view:${ws.root}|${W.boardDir()}`;
let saveViewTimer;
let pendingView;
let viewFrame = 0;
let wheelFrame = 0;
let wheelIdleTimer;
let bannerLimit;
let appliedZoom;
let appliedGrid;
let hasInfiniteDivider = false;
let bandLeft;
let bandWidth;
let bannerClipLeft;
let bannerClipWidth;
const BANNER_OVERSCAN = 192;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function stopViewAnimation() {
  if (!viewFrame) return;
  cancelAnimationFrame(viewFrame);
  viewFrame = 0;
  els.viewport.classList.remove('animating-view');
  if (!interacting && activeScene?.key === sceneKey() && activeScene.boardId === ws.board?.id) updateSelBar();
  clearTimeout(saveViewTimer);
  saveViewTimer = setTimeout(flushView, 400);
}

function bannerTop(zoom = view.zoom) {
  return bannerLimit ? BANNER_TOP_INSET - bannerLimit.y * zoom : Infinity;
}

function limitUpwardPan(y) {
  return Math.min(y, Math.max(bannerTop(), view.y));
}

function flushView() {
  clearTimeout(saveViewTimer);
  if (!pendingView) return;
  try { localStorage.setItem(pendingView.key, JSON.stringify(pendingView.view)); } catch { /* ignora */ }
  pendingView = null;
}

function updateBannerViewport() {
  if (!bannerLimit && !hasInfiniteDivider) return;
  const left = (-view.x - 2) / view.zoom;
  const width = (window.innerWidth + 4) / view.zoom;
  const style = els.banners.style;
  if (bannerLimit) {
    // Keep the gradient masks stationary in world space while the camera moves
    // within this margin. Only rebuild the clip when the viewport would expose it.
    const margin = BANNER_OVERSCAN / view.zoom;
    const clipWidth = width + 2 * margin;
    if (clipWidth !== bannerClipWidth || left < bannerClipLeft
        || left + width > bannerClipLeft + bannerClipWidth) {
      bannerClipLeft = left - margin;
      bannerClipWidth = clipWidth;
      style.setProperty('--banner-clip-left', String(bannerClipLeft) + 'px');
      style.setProperty('--banner-clip-width', String(bannerClipWidth) + 'px');
    }
  }
  if (!hasInfiniteDivider) return;
  if (left !== bandLeft) {
    style.setProperty('--banner-view-left', `${left}px`);
    bandLeft = left;
  }
  if (width !== bandWidth) {
    style.setProperty('--banner-view-width', `${width}px`);
    bandWidth = width;
  }
}

const gridPhase = (offset, step) => ((offset - step / 2) % step + step) % step - step;

// Skip layout for distant plain text on large boards. Keep the model and the
// complete scene for search, export and selection. Bounds use canvas units.
const layoutThreshold = 240;
let viewportWidth = 0, viewportHeight = 0;
function updateTextVisibility() {
  const candidates = activeScene?.textLayout;
  if (!candidates?.length || !viewportWidth || !viewportHeight) return;
  const { x, y, zoom } = view;
  const left = (-x - 320) / zoom, top = (-y - 320) / zoom;
  const right = (viewportWidth - x + 320) / zoom, bottom = (viewportHeight - y + 320) / zoom;
  for (const [card, node] of candidates) {
    const outside = card.x > right || card.y > bottom || card.x + card.w < left || card.y + card.h < top;
    const hide = outside && !selection.has(card.id) && !node.ctrl?.editing;
    if (node.offscreen === hide) continue;
    node.el.classList.toggle('outside-canvas', hide);
    node.offscreen = hide;
  }
}

export function applyView() {
  updateTextVisibility();
  if (wheelFrame) { cancelAnimationFrame(wheelFrame); wheelFrame = 0; }
  els.world.style.transform = `translate(${view.x}px, ${view.y}px)`;
  if (appliedZoom !== view.zoom) {
    appliedZoom = view.zoom;
    els.worldScale.style.zoom = view.zoom;
    els.worldScale.style.setProperty('--canvas-zoom', view.zoom);
  }
  updateBannerViewport();
  const g = ws.settings.grid * view.zoom;
  const vp = els.viewport;
  const showGrid = ws.settings.showGrid && g >= 7;
  const grid = showGrid ? '1' : '0';
  if (vp.dataset.grid !== grid) vp.dataset.grid = grid;
  if (showGrid) {
    if (appliedGrid !== g) {
      appliedGrid = g;
      els.grid.style.setProperty('--gs', `${g}px`);
    }
    els.grid.style.transform = `translate3d(${gridPhase(view.x, g)}px, ${gridPhase(view.y, g)}px, 0)`;
  }
  bus.emit('view:changed', view);
  pendingView = { key: viewKey(), view: { ...view } };
  if (viewFrame) return;
  if (!interacting) updateSelBar();
  clearTimeout(saveViewTimer);
  saveViewTimer = setTimeout(flushView, 400);
}

export function screenToWorld(cx, cy) {
  const r = els.viewport.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.zoom, y: (cy - r.top - view.y) / view.zoom };
}

export function viewportCenterWorld() {
  const r = els.viewport.getBoundingClientRect();
  return screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
}

export function zoomAt(factor, cx, cy) {
  stopViewAnimation();
  changeZoom(factor, cx, cy);
  applyView();
}

function changeZoom(factor, cx, cy) {
  const nz = clamp(view.zoom * factor, 0.1, 4);
  const f = nz / view.zoom;
  view.x = cx - (cx - view.x) * f;
  view.y = Math.min(cy - (cy - view.y) * f, bannerTop(nz));
  view.zoom = nz;
}

export function zoomBy(factor) {
  const r = els.viewport.getBoundingClientRect();
  zoomAt(factor, r.width / 2, r.height / 2);
}

export function resetZoom() {
  const r = els.viewport.getBoundingClientRect();
  zoomAt(1 / view.zoom, r.width / 2, r.height / 2);
}

export function fitToContent() {
  stopViewAnimation();
  const cs = ws.board.cards.filter((c) => c.type !== 'arrow');
  const r = els.viewport.getBoundingClientRect();
  if (!cs.length) { Object.assign(view, { x: 72, y: 72, zoom: 1 }); applyView(); return; }
  const x1 = Math.min(...cs.map((c) => c.x)), y1 = Math.min(...cs.map((c) => c.y));
  const x2 = Math.max(...cs.map((c) => c.x + c.w)), y2 = Math.max(...cs.map((c) => c.y + c.h));
  const pad = 100;
  const z = clamp(Math.min((r.width - pad * 2) / (x2 - x1), (r.height - pad * 2) / (y2 - y1), 1), 0.1, 1);
  view.zoom = z;
  view.x = (r.width - (x2 - x1) * z) / 2 - x1 * z;
  view.y = (r.height - (y2 - y1) * z) / 2 - y1 * z;
  applyView();
}

export function centerOn(id) {
  const c = W.findCard(id);
  if (!c) return;
  revealRect(c, nodes.get(id)?.el, { position: c.type === 'banner' ? 'banner' : 'center' });
}

function revealRect(rect, element, { position = 'center', cards = [] } = {}) {
  stopViewAnimation();
  stopWheelMotion();
  const r = els.viewport.getBoundingClientRect();
  const zoom = view.zoom;
  const center = { x: r.width / 2 - (rect.x + rect.w / 2) * zoom, y: r.height / 2 - (rect.y + rect.h / 2) * zoom };
  const target = position === 'title' ? titleSectionView(rect, cards, r, zoom) : center;
  if (position === 'banner') target.y = BANNER_TOP_INSET - rect.y * zoom;
  if (position === 'end') target.y = Math.max(24, r.height - 40 - rect.h * zoom) - rect.y * zoom;
  const animate = position !== 'center';
  const { x } = target;
  const titleAboveBanner = position === 'title' && bannerLimit && rect.y < bannerLimit.y;
  const y = titleAboveBanner ? target.y : Math.min(target.y, bannerTop(zoom));
  const from = { x: view.x, y: view.y };
  const distance = Math.hypot(x - from.x, y - from.y);
  function arrive() {
    viewFrame = 0;
    els.viewport.classList.remove('animating-view');
    Object.assign(view, { x, y });
    applyView();
    if (element) { element.classList.add('flash'); setTimeout(() => element.classList.remove('flash'), 1400); }
  }
  if (!animate || distance < 1) { arrive(); return; }
  const duration = reducedMotion.matches
    ? clamp(340 + distance * 0.06, 400, 650)
    : position === 'banner'
      ? clamp(520 + distance * 0.14, 620, 1200)
      : clamp(260 + distance * 0.2, 330, 1120);
  let elapsed = 0;
  let previousFrame;
  function step(now) {
    // Start on the first rendered frame and keep the path visible after a stall.
    elapsed += Math.min(50, now - (previousFrame ?? now));
    previousFrame = now;
    const progress = elapsed / duration;
    if (progress >= 1) { arrive(); return; }
    const eased = position === 'banner'
      ? progress * progress * (3 - 2 * progress)
      : progress ** 3 * (10 + progress * (-15 + 6 * progress));
    view.x = from.x + (x - from.x) * eased;
    view.y = from.y + (y - from.y) * eased;
    applyView();
    viewFrame = requestAnimationFrame(step);
  }
  clearTimeout(saveViewTimer);
  els.viewport.classList.add('animating-view');
  viewFrame = requestAnimationFrame(step);
}

function previewBlockRect({ member, element }) {
  const rect = element.getBoundingClientRect();
  return { ...member, ...screenToWorld(rect.left, rect.top), w: rect.width / view.zoom, h: rect.height / view.zoom };
}

export function outlineLandmarks() {
  const items = [];
  for (const card of ws.board?.cards || []) {
    if (card.type === 'title' || card.type === 'banner') {
      items.push({ ...card, reveal: () => revealRect(card, nodes.get(card.id)?.el, { position: card.type, cards: ws.board.cards }) });
    }
    if (card.type !== 'synced') continue;
    const blocks = nodes.get(card.id)?.ctrl?.previewBlocks?.() || [];
    for (const block of blocks) {
      const { member, element } = block;
      if (member.type !== 'title' && member.type !== 'banner') continue;
      items.push({
        ...previewBlockRect(block), id: card.id + '/' + member.id,
        reveal() {
          const cards = member.type === 'title' ? blocks.map(previewBlockRect) : [];
          revealRect(previewBlockRect(block), element, { position: member.type, cards });
        },
      });
    }
  }
  return items;
}

export function revealPageEnd() {
  const last = ws.board.cards.reduce((end, card) => card.type !== 'arrow' && card.w > 0 && card.h > 0
    && (!end || card.y > end.y || (card.y === end.y && card.x > end.x)) ? card : end, null);
  if (last) revealRect(last, nodes.get(last.id)?.el, { position: 'end' });
}

function restoreView(startup) {
  let v = null;
  if (!startup) {
    try { v = JSON.parse(localStorage.getItem(viewKey()) || 'null'); } catch { /* ignora */ }
  }
  const saved = v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.zoom >= 0.1 && v.zoom <= 4;
  Object.assign(view, saved ? { x: v.x, y: v.y, zoom: Number(v.zoom) }
    : openingView(ws.board.cards, els.viewport.getBoundingClientRect()));
  applyView();
}

// =============================================================== cards (DOM)

function makeCtx(id, band) {
  const scene = activeScene;
  const active = () => scene === activeScene && scene.key === sceneKey();
  const writable = () => active() && W.findCard(id);
  const ctx = {
    get card() { return scene.cards.get(id); },
    boardPath: scene.path,
    isActive: active,
    selectCard: () => { if (active()) select([id]); },
    insertTaskAfter: () => { if (active()) insertTaskAfter(id); },
    itemContext(event, open) {
      if (event.defaultPrevented || !active() || ws.objectBusy || state.tool !== 'select'
          || (typing(event.target) && event.target.type !== 'checkbox')) return;
      event.preventDefault();
      event.stopPropagation();
      open(event.button === 2 ? { x: event.clientX, y: event.clientY } : undefined);
    },
    mountDragGrips(host, label) {
      const name = t(label);
      const tooltip = t('Selecionar ou mover {label}', { label: name });
      host.append(h('button', { class: 'card-grip-top', type: 'button', title: tooltip,
        'aria-label': t('Selecionar {label}', { label: name }),
        onKeyDown(event) {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        },
        onClick(event) { if (!event.detail) ctx.selectCard(); },
      }), h('div', { class: 'card-grip-left', title: tooltip, 'aria-hidden': 'true' }));
    },
    setBody(v) { const c = writable(); if (c) c.body = v; },
    setProp(k, v) {
      const c = writable();
      if (!c) return;
      if (v === undefined || v === null || v === '' || v === false) delete c.props[k];
      else c.props[k] = v;
    },
    commit: (label) => { if (active()) W.commit(label); },
    resizeToFit(desired, { automatic = false } = {}) {
      const card = writable();
      if (!card || interacting || ws.objectBusy || isCardLocked(card)) return false;
      const base = { ...card, w: Math.min(card.w, desired.w), h: Math.min(card.h, desired.h) };
      const fit = limitCardGrowth(base, desired, ws.board.cards);
      if (fit.blocked) return false;
      if (automatic) W.applyContentSize(card, desired);
      else Object.assign(card, desired);
      return true;
    },
    ensureMinimumSize({ w, h }) {
      const card = writable();
      if (card) W.applyContentSize(card, { w: Math.max(w, card.w), h: Math.max(h, card.h) });
    },
    growToContent(desired) {
      const card = writable();
      if (!card || interacting || ws.objectBusy || isCardLocked(card)) return null;
      const fit = limitCardGrowth(card, desired, ws.board.cards);
      W.applyContentSize(card, fit);
      return fit;
    },
    refresh() { const n = scene.nodes.get(id), c = ctx.card; if (n && c) { n.sig = null; syncNode(n, c, true); } },
    assetURL: (src, path = scene.path) => W.assetURL(src, path),
    acquireBannerAsset: (src) => W.acquireBannerAsset(src, scene.path),
    requestAssetPoster: (src) => W.requestAssetPoster(src, scene.path),
    openUrl: (u) => api.openUrl(u),
    copyLink,
    openBoard: (folder) => W.openBoard([...scene.path, folder]),
    openDoc: () => { if (active()) bus.emit('doc:open', { card: ctx.card, readonly: Boolean(ws.syncedDraft) }); },
    workspace: W,
    md: renderMarkdown,
    h, icon, toast, log: W.log,
  };
  if (band) {
    ctx.setBannerPalette = (palette) => applyBannerPalette(band, palette);
  }
  return ctx;
}

function mountNode(n, card) {
  n.body.replaceChildren();
  try { n.ctrl = n.def.mount(n.body, card, makeCtx(card.id, n.band)) || {}; }
  catch (e) {
    n.ctrl = {};
    n.body.textContent = t('Erro ao exibir card ({type}): {error}', { type: card.type, error: e.message });
    W.log('error', `mount ${card.type}: ${e}`);
  }
}

function createNode(card) {
  const def = cardTypes.get(card.type) || fallbackDef;
  const el = h('div', { class: 'card', dataset: { id: card.id, type: card.type } });
  const body = h('div', { class: 'card-body' });
  el.append(body);
  if (card.type === 'rectangle' || card.type === 'divider') {
    const edges = card.type === 'divider' ? ['w', 'e'] : ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'];
    for (const edge of edges) el.append(h('div', { class: 'shape-resize', dataset: { edge } }));
  } else if (def.resizable !== false) el.append(h('div', { class: 'resize' }));
  const band = card.type === 'divider' ? createDividerBand() : card.type === 'banner' ? createBannerBand() : null;
  const n = { el, body, def, band, ctrl: null, sig: null };
  mountNode(n, card);
  n.sig = card.body + '\u0001' + JSON.stringify(card.props);
  return n;
}

function positionNode(n, card) {
  n.el.style.left = `${card.x}px`;
  n.el.style.top = `${card.y}px`;
  if (card.type === 'divider') placeDividerBand(n.band, card);
  else if (n.band) placeBannerBand(n.band, card.x, card.y, card.w, card.h);
}

function bannerIconVisible(card) {
  return card.props.bannerIcon == null ? ws.settings.showBannerIcon : card.props.bannerIcon === 'true';
}

function syncBannerIcon(node, card) {
  const icon = !ws.syncedDraft && bannerIconVisible(card) && ws.icons.at(-1);
  if (node.bannerIcon === icon) return;
  node.bannerIcon = icon;
  node.el.querySelector('.banner-space-icon')?.remove();
  if (icon) node.el.append(h('div', { class: 'banner-space-icon', 'aria-hidden': 'true' },
    boardIconGlyph({ path: ws.path, icon })));
}

function refreshBannerIcons() {
  if (!bannerLimit) return;
  for (const card of ws.board.cards) {
    const node = nodes.get(card.id);
    if (card.type === 'banner' && node) syncBannerIcon(node, card);
  }
}

function syncNode(n, card, force = false) {
  if (card.type === 'banner') {
    n.el.style.setProperty('--badge-size', Math.min(96, card.h * .44) + 'px');
    syncBannerIcon(n, card);
  }
  positionNode(n, card);
  const s = n.el.style;
  const width = `${card.w}px`, height = `${card.h}px`;
  if (s.width !== width || s.height !== height) {
    s.width = width;
    s.height = height;
    if (isImageCard(card) || card.type === 'synced') n.ctrl?.resized?.(card);
  }
  applyObjectColor(n.el, card.props.color);
  if (card.type === 'divider') n.el.classList.toggle('divider-infinite', dividerIsInfinite(card));
  if (supportsTextAlign(card)) n.el.dataset.align = textAlign(card);
  if (card.type === 'title') n.el.dataset.level = titleLevel(card);
  n.el.classList.toggle('format-source', isFormatSource(card));
  const locked = isCardLocked(card);
  n.el.classList.toggle('card-locked', locked);
  if (locked && !n.lock) {
    n.lock = h('span', { class: 'card-lock', role: 'img', 'aria-label': t('Objeto travado'), html: icon('lock', 13) });
    n.el.append(n.lock);
  } else if (!locked && n.lock) {
    n.lock.remove();
    n.lock = null;
  }
  applyCardBorder(n.el, card);
  const sig = card.body + '\u0001' + JSON.stringify(card.props);
  if (sig !== n.sig || force) {
    n.sig = sig;
    if (!n.ctrl?.editing) {
      if (n.ctrl?.update) n.ctrl.update(card);
      else mountNode(n, card);
    }
  }
}

function removeNode(n) {
  n.ctrl?.destroy?.();
  n.el.remove();
  n.band?.remove();
}

export function renderBoard() {
  activeScene.cards = new Map(ws.board.cards.map((card) => [card.id, card]));
  activeScene.textLayout = [];
  bannerLimit = topBanner(ws.board.cards);
  hasInfiniteDivider = false;
  const seen = new Set();
  let z = 1;
  for (const c of ws.board.cards) {
    if (c.type === 'arrow') continue;
    if (c.type === 'divider' && dividerIsInfinite(c)) hasInfiniteDivider = true;
    seen.add(c.id);
    let n = nodes.get(c.id);
    if (n?.el.dataset.type !== c.type) {
      if (n) removeNode(n);
      n = createNode(c);
      nodes.set(c.id, n);
      els.cards.append(n.el);
      if (n.band) els.banners.append(n.band);
    }
    syncNode(n, c);
    if (ws.board.cards.length >= layoutThreshold && (c.type === 'note' || c.type === 'text')
        && n.def.plugin === 'core' && !n.body.querySelector('a,button,input,[tabindex]')) {
      activeScene.textLayout.push([c, n]);
    } else if (n.offscreen) {
      n.el.classList.remove('outside-canvas');
      n.offscreen = false;
    }
    n.el.style.zIndex = c.type === 'frame' ? 0 : z++;
    if (n.band) n.band.style.zIndex = n.el.style.zIndex;
  }
  for (const [id, n] of nodes) {
    if (!seen.has(id)) { removeNode(n); nodes.delete(id); }
  }
  for (const id of [...selection]) if (!W.findCard(id)) selection.delete(id);
  markSelection();
  renderContacts();
  els.viewport.classList.toggle('empty', ws.board.cards.length === 0);
  updateBannerViewport();
}

export function clearNodes() {
  for (const n of nodes.values()) removeNode(n);
  nodes.clear();
  selection.clear();
}

function discardScene(scene) {
  for (const node of scene.nodes.values()) removeNode(node);
  scene.nodes.clear();
}

function pruneScenes() {
  const open = new Set(ws.tabs.map(({ path }) => sceneKey(path)));
  let budget = SCENE_BUDGET;
  let count = 0;
  for (const [key, scene] of [...recentScenes].reverse()) {
    if (open.has(key) && count < 3 && scene.cost <= budget) {
      budget -= scene.cost;
      count++;
    } else {
      discardScene(scene);
      recentScenes.delete(key);
    }
  }
}

function parkScene(scene) {
  if (scene.nodes.size > SCENE_BUDGET || !ws.tabs.some(({ path }) => sceneKey(path) === scene.key)) {
    discardScene(scene);
    return;
  }
  scene.cardLayer = document.createDocumentFragment();
  scene.bannerLayer = document.createDocumentFragment();
  for (const [id, node] of scene.nodes) {
    // Plugins continuam recebendo destroy ao sair da aba.
    if (node.def.plugin !== 'core' || node.ctrl?.editing) {
      removeNode(node);
      scene.nodes.delete(id);
      continue;
    }
    node.ctrl?.suspend?.();
    scene.cardLayer.append(node.el);
    if (node.band) scene.bannerLayer.append(node.band);
  }
  scene.cost = scene.cardLayer.querySelectorAll('.card').length + scene.cardLayer.querySelectorAll('img').length * 16;
  recentScenes.set(scene.key, scene);
  pruneScenes();
}

function switchScene(board) {
  const key = sceneKey();
  if (activeScene?.key === key && activeScene.boardId === board.id) return true;
  const retained = recentScenes.get(key);
  recentScenes.delete(key);
  if (activeScene?.key === key) discardScene(activeScene);
  else if (activeScene) parkScene(activeScene);
  if (retained?.boardId === board.id) {
    activeScene = retained;
    nodes = retained.nodes;
    els.cards.append(retained.cardLayer);
    els.banners.append(retained.bannerLayer);
    return true;
  }
  if (retained) discardScene(retained);
  nodes = new Map();
  activeScene = { key, boardId: board.id, nodes, path: ws.path };
  return false;
}

export function revealDocument(id, options) {
  return nodes.get(id)?.ctrl?.reveal?.(options);
}

export function editCard(id) {
  const n = nodes.get(id);
  if (n?.offscreen) {
    n.el.classList.remove('outside-canvas');
    n.offscreen = false;
  }
  n?.ctrl?.edit?.();
}

// =============================================================== setas

function renderArrows() {
  const g = els.arrows;
  const existing = new Map([...g.querySelectorAll('[data-arrow]')].map((node) => [node.dataset.arrow, node]));
  let previous;
  for (const a of ws.board.cards) {
    if (a.type !== 'arrow') continue;
    const points = worldLinePoints(a, W.findCard);
    if (points.length < 2) continue;
    const grp = existing.get(a.id) || svg('g', { class: 'arrow', 'data-arrow': a.id });
    if (!grp.firstChild) grp.append(svg('path', { class: 'hit' }), svg('path', { class: 'line' }));
    const [hit, stroke] = grp.children;
    grp.classList.toggle('selected', selection.has(a.id));
    grp.classList.toggle('context-link', a.props.context === 'true');
    applyObjectColor(grp, a.props.color);
    paintLine(stroke, points, isCurved(a), hasLineHead(a), isLineSmooth(a));
    hit.setAttribute('d', stroke.getAttribute('d'));
    const next = previous ? previous.nextSibling : g.firstChild;
    if (grp !== next) g.insertBefore(grp, next);
    existing.delete(a.id);
    previous = grp;
  }
  for (const node of existing.values()) node.remove();
  renderLineControls();
}

// =============================================================== seleção

export function select(ids = [], { add = false, includeGroup = true } = {}) {
  if (!add) selection.clear();
  for (const id of includeGroup ? expandGroups(ws.board?.cards || [], ids) : ids) selection.add(id);
  markSelection();
  bus.emit('selection:changed', selection);
}

function markSelection() {
  updateTextVisibility();
  const cutting = clipboard?.cut && clipboard.boardId === ws.board?.id ? clipboard.ids : [];
  for (const [id, n] of nodes) {
    n.el.classList.toggle('selected', selection.has(id));
    n.el.classList.toggle('card-cut', cutting.includes(id));
  }
  renderArrows();
  renderGroups();
  updateSelBar();
}

function renderGroups() {
  const groups = new Map();
  for (const card of ws.board.cards) {
    const group = card.props.groupId;
    if (!group || card.type === 'arrow') continue;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(card);
  }
  if (!groups.size && !els.groups.hasChildNodes()) return;
  els.groups.replaceChildren(...[...groups.values()].map((cards) => {
    const { x, y, w, h: height } = blockBounds(cards);
    const active = cards.some(({ id }) => selection.has(id));
    return h('div', { class: `canvas-group${active ? ' selected' : ''}`, style: {
      left: `${x - 8}px`, top: `${y - 8}px`, width: `${w + 16}px`, height: `${height + 16}px`,
    } });
  }));
}

function renderContacts() {
  const active = new Set();
  for (const [first, second] of contactsInBoard(ws.board.cards)) {
    active.add(first.id);
    active.add(second.id);
  }
  for (const [id, node] of nodes) node.el.toggleAttribute('data-connected', active.has(id));
}

function toggleContact(cards, connect) {
  if (ws.objectBusy || cards.some((card) => W.findCard(card.id) !== card || isCardLocked(card))) return;
  if (connect) {
    if (!connectedByContact(cards)) return;
    const ids = new Set(cards.map((card) => card.props.contactId).filter(Boolean));
    const contact = ids.values().next().value || uid('contato');
    const picked = new Set(cards);
    for (const card of ws.board.cards) {
      if (picked.has(card) || ids.has(card.props.contactId)) card.props.contactId = contact;
    }
  } else {
    for (const card of cards) delete card.props.contactId;
  }
  W.commit(connect ? 'conectar blocos' : 'desconectar blocos');
}

function toggleGroup(cards, id) {
  for (const card of cards) {
    if (id) card.props.groupId = id;
    else delete card.props.groupId;
  }
  W.commit(id ? 'agrupar blocos' : 'desagrupar blocos');
}

export function selectAll() {
  select(ws.board.cards.filter((c) => c.type !== 'arrow').map((c) => c.id));
}

export function deleteSelection() {
  if (!selection.size || ws.objectBusy) return;
  if (ws.syncedDraft) {
    if ([...selection].some((id) => isCardLocked(W.findCard(id)))) {
      toast(t('Destrave os objetos antes de apagá-los.'), 'error');
      return;
    }
    W.removeCards(selection);
    W.commit('apagar');
    select();
    return;
  }
  O.trashObjects(ws.path, [...selection]).then((archived) => {
    select();
    if (archived.length) toast(archived.length === 1 ? t('Movido para a lixeira.') : t('{count} objetos movidos para a lixeira.', { count: archived.length }));
  }).catch(showObjectError);
}

const showObjectError = (error) => toast(error.message || String(error), 'error');

function copySyncedReference(card, event) {
  const syncId = card.props.syncId;
  if (!validSyncId(syncId)) return;
  const marker = SYNC_REFERENCE + syncId;
  clipboard = { syncId, marker };
  if (event?.clipboardData) {
    event.preventDefault();
    event.clipboardData.setData('text/plain', marker);
  } else writeClipboardText(marker).catch(() => {});
  markSelection();
  toast(t('Referência copiada.'));
}

function setClipboard(cut, event) {
  if (!selection.size || ws.objectBusy || !ws.board || ws.syncedDraft) return;
  if (cut && [...selection].some((id) => isCardLocked(W.findCard(id)))) {
    event?.preventDefault();
    toast(t('Destrave os objetos antes de recortá-los.'), 'error');
    return;
  }
  const only = selection.size === 1 ? W.findCard([...selection][0]) : null;
  if (!cut && only?.type === 'synced') return copySyncedReference(only, event);
  const marker = `tela:objetos:${uid('clip')}`;
  clipboard = { cut, marker, boardId: ws.board.id, path: ws.path, ids: [...selection] };
  if (event?.clipboardData) {
    event.preventDefault();
    event.clipboardData.setData('text/plain', marker);
  } else writeClipboardText(marker).catch(() => {});
  markSelection();
  if (cut) return toast('Recortado. Cole na página de destino.');
  const hasSpace = ws.board.cards.some(c => selection.has(c.id) && c.type === 'board' && (c.props.ref || c.props.target));
  if (!hasSpace) return toast(t('Copiado.'));
  toast(only ? t('Space copiado como referência.') : t('Seleção copiada. Os Spaces serão colados como referências.'));
}

async function pasteObjects(path, at, entry = clipboard) {
  if (!entry || ws.objectBusy || ws.syncedDraft) return;
  try {
    let ids;
    if (entry.syncId) ids = await O.pasteSyncedGroup(path, entry.syncId, at);
    else {
      const original = await W.readBoardInfo(entry.path).catch(() => null);
      const source = original && (!original.id || original.id === entry.boardId) ? entry.path
        : (await W.listBoards()).find(({ id }) => id === entry.boardId)?.path;
      if (!source) throw new Error(t('A página de origem não está disponível.'));
      ids = await O.transferObjects(source, entry.ids, path, { copy: !entry.cut, at });
    }
    if (entry.cut && clipboard === entry) clipboard = null;
    if (W.boardDir(path) === W.boardDir()) select(ids);
    else { markSelection(); toast(t('Colado na página.')); }
  } catch (error) { showObjectError(error); }
}

function conversionTypes(card) {
  if (isCardLocked(card)) return [];
  if (card?.type === 'bookmark' && !card.props.url) return [];
  const types = (CONVERSION_GROUPS.find((group) => group.includes(card?.type)) || []).filter((type) => type !== card.type);
  if (['note', 'text'].includes(card?.type) && tableFromMarkdown(card.body)) types.push('table');
  return types;
}

function convertCard(id, type) {
  const card = W.findCard(id);
  if (ws.objectBusy || !conversionTypes(card).includes(type)) return;
  const def = cardTypes.get(type);
  if (type === 'table') card.body = JSON.stringify(tableFromMarkdown(card.body));
  if (card.type === 'image-frame' && isImageType(type)) {
    const mat = 2 * (imageInset(card.type) - imageInset(type));
    card.w -= mat;
    card.h -= mat + imageFrameHeader(card);
  }
  if (type === 'banner') card.props.imageHeight = String(card.h);
  if (card.type === 'banner') {
    card.h = Number(card.props.imageHeight) || card.h;
    delete card.props.imageHeight;
  }
  if (type === 'image-frame') {
    const mat = 2 * (imageInset(type) - imageInset(card.type));
    card.w += mat;
    card.h += mat + imageFrameHeader({ type, props: card.props });
  }
  if (type === 'button-mark') {
    card.props.bookmarkWidth = String(card.w);
    card.props.bookmarkHeight = String(card.h);
    card.w = Math.min(card.w, def.size.w);
    card.h = def.size.h;
  } else if (card.type === 'button-mark') {
    card.w = Number(card.props.bookmarkWidth) || def.size.w;
    card.h = Number(card.props.bookmarkHeight) || def.size.h;
    delete card.props.bookmarkWidth;
    delete card.props.bookmarkHeight;
  }
  card.type = type;
  card.w = Math.max(def.minSize.w, card.w);
  card.h = clamp(card.h, def.minSize.h + imageFrameHeader(card), def.maxSize?.h ?? Infinity);
  W.commit(`converter em ${def.label}`);
  if (type === 'button-mark' && !card.props.siteIcon) {
    refreshButtonMarkIcon(card);
  }
}

async function refreshButtonMarkIcon(card, replace = false) {
  const source = { path: ws.path, root: ws.root, boardId: ws.board.id, id: card.id };
  try {
    const task = O.loadButtonMarkIcon(source, card.props.url, { replace });
    const saved = await (ws.syncedDraft ? W.trackBoardTask(task) : task);
    if (replace) toast(saved ? t('Ícone do site atualizado.') : t('O site não forneceu um ícone disponível.'));
  } catch (error) {
    if (replace) toast(error.message || String(error), 'error');
  }
}

function conversionMenu(anchor, card, up = false) {
  menu(anchor, [
    { header: t('Converter em') },
    ...conversionTypes(card).map((type) => {
      const { label, icon } = cardTypes.get(type);
      return { label, icon, run: () => convertCard(card.id, type) };
    }),
  ], { up });
}

const isImageCard = (card) => isImageType(card?.type);

async function chooseBannerImage() {
  const choice = await openImageGallery({ banner: true });
  if (!choice) return null;
  const file = choice.files?.[0];
  if (file) {
    if (W.isJpegXL(file)) {
      const src = await W.saveAsset(file);
      return { ...await W.acquireBannerAsset(src), store: () => ({ src, assetName: file.name }) };
    }
    const url = URL.createObjectURL(file);
    return { url, release: () => URL.revokeObjectURL(url),
      store: async () => ({ src: await W.saveAsset(file), assetName: file.name }) };
  }
  const { image } = choice;
  return { ...await W.acquireBannerAsset(image.ref, image.path),
    store: async () => ({ src: await galleryMedia(image), assetName: image.name }) };
}

function cropCardImage(card, preview = null) {
  if (!isImageCard(card) || (!card.props.src && !preview) || ws.objectBusy || W.findCard(card.id) !== card) {
    preview?.release();
    return;
  }
  const board = ws.board;
  const { id, type, props: { src, crop } } = card;
  editImageCrop(preview || W.acquireBannerAsset(src), crop, async (value, img, store) => {
    if (board !== ws.board || ws.objectBusy) return;
    const current = W.findCard(id);
    if (current?.type !== type || current.props.src !== src) return;
    const adjust = type !== 'banner' && (value !== (current.props.crop || '') || (value && !current.props.cropBaseSize));
    if (store) {
      const replacement = await W.trackBoardTask(Promise.resolve().then(store));
      if (board !== ws.board || W.findCard(id) !== current || current.props.src !== src) return;
      current.props.src = replacement.src;
      if (replacement.assetName) current.props.assetName = replacement.assetName;
      else delete current.props.assetName;
      delete current.props.cropBaseSize;
    } else if (value === (current.props.crop || '') && !adjust && !(type === 'banner' && current.props.bannerPosition)) return;
    if (type === 'banner') delete current.props.bannerPosition;
    if (adjust) resizeForImageCrop(current, value, img, cardTypes.get(type).minSize);
    if (value) current.props.crop = value;
    else delete current.props.crop;
    W.commit(store ? 'trocar imagem do banner' : 'recortar imagem');
  }, type === 'banner' ? (img, reset) => visibleBannerCrop(img, reset ? { ...card, props: {} } : card) : null,
  type === 'banner' ? chooseBannerImage : null);
}

async function copyCardImage(card) {
  if (!card?.props.src || ws.objectBusy) return;
  try {
    if (!api.copyImage && (!navigator.clipboard?.write || !globalThis.ClipboardItem)) {
      throw new Error(t('A área de transferência não aceita imagens neste ambiente.'));
    }
    const { src, crop } = card.props;
    const png = W.readAssetImage(src).then((blob) => clipboardImagePng(blob, crop));
    const previous = clipboard;
    if (api.copyImage) await api.copyImage(await png);
    else await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    if (clipboard === previous) {
      clipboard = null;
      markSelection();
    }
    toast(t('Imagem copiada.'));
  } catch (error) {
    toast(t('Não foi possível copiar a imagem.') + ' ' + (error.message || error), 'error');
  }
}

function copyLink(url) {
  return copyCardText(() => url, t('Link copiado.'));
}

async function copyCardText(source, message = t('Copiado.')) {
  const previous = clipboard;
  try {
    const text = source();
    if (!text?.trim()) throw new Error();
    await writeClipboardText(text);
    if (clipboard === previous) {
      clipboard = null;
      markSelection();
    }
    toast(message);
  } catch {
    toast(t('Não foi possível copiar.'), 'error');
  }
}

function cardActions(anchor, up = false) {
  const cards = [...selection].map(W.findCard).filter(Boolean);
  const card = cards.length === 1 ? cards[0] : null;
  const folder = card?.type === 'board' ? card : null;
  const bookmarkUrl = card?.type === 'bookmark' ? nodes.get(card.id)?.ctrl?.bookmarkUrl
    : card?.type === 'button-mark' ? card.props.url : null;
  const pinnable = cards.filter(({ type }) => type !== 'arrow');
  const hasLocked = pinnable.some(isCardLocked);
  const unlock = pinnable.every(isCardLocked);
  const group = pinnable[0]?.props.groupId;
  const sameGroup = group && pinnable.every((item) => item.props.groupId === group);
  const contact = pinnable[0]?.props.contactId;
  const sameContact = contact && pinnable.every((item) => item.props.contactId === contact);
  const contactable = pinnable.length > 1 && pinnable.every(canContact);
  const frame = card?.type === 'frame' && !ws.syncedDraft;
  const canSync = canSyncCards(pinnable) && !isSyncedPath(ws.path);
  menu(anchor, [
    ...(sameGroup ? [{ label: t('Desagrupar blocos'), icon: 'group', run: () => toggleGroup(pinnable) }]
      : pinnable.length > 1 ? [{ label: t('Agrupar blocos'), icon: 'group', run: () => toggleGroup(pinnable, uid('grupo')) }] : []),
    ...(contactable && !sameContact ? [{ label: t('Conectar blocos'), icon: 'link',
      disabled: hasLocked || !connectedByContact(pinnable),
      run: () => toggleContact(pinnable, true),
    }] : []),
    ...(pinnable.some((item) => item.props.contactId) ? [{ label: t('Desconectar blocos'), icon: 'link', disabled: hasLocked,
      run: () => toggleContact(pinnable, false),
    }] : []),
    ...(frame ? [{ label: t('Gerar referência sincronizada'), icon: 'sync', disabled: hasLocked,
      run: async () => {
        try {
          const ids = await O.createSyncedGroup(ws.path, [card.id]);
          select(ids);
          copySyncedReference(W.findCard(ids[0]));
        } catch (error) { showObjectError(error); }
      },
    }] : []),
    ...(canSync && !frame ? [{ label: card ? t('Criar bloco sincronizado') : t('Criar grupo sincronizado'), icon: 'sync', disabled: hasLocked,
      run: () => O.createSyncedGroup(ws.path, pinnable.map(({ id }) => id)).then((ids) => select(ids)).catch(showObjectError),
    }] : []),
    ...(card?.type === 'synced' ? [
      { label: t('Copiar referência'), icon: 'sync', run: () => copySyncedReference(card) },
      { label: t('Desfazer sincronização'), icon: 'group', disabled: hasLocked,
        run: () => O.detachSyncedGroup(ws.path, card.id).then((ids) => select(ids)).catch(showObjectError) },
    ] : []),
    ...(pinnable.length ? [{ label: unlock ? t('Destravar') : t('Travar'), icon: unlock ? 'unlock' : 'lock', run: () => {
      for (const card of pinnable) {
        if (unlock) delete card.props.locked;
        else card.props.locked = 'true';
      }
      W.commit(unlock ? 'destravar' : 'travar');
    } }] : []),
    ...(isImageCard(card) && card.props.src ? [
      { label: t('Copiar imagem'), icon: 'copy', run: () => copyCardImage(card) },
      { label: t('Recortar imagem…'), icon: 'crop', run: () => cropCardImage(card) },
    ] : []),
    ...(card?.type === 'image-frame' ? [
      { label: card.props.imageTitle ? t('Editar título da moldura…') : t('Adicionar título à moldura…'), icon: 'text',
        run: () => editImageFrameTitle(card) },
      ...(card.props.imageTitle ? [{ label: t('Remover título da moldura'), icon: 'x', run: () => setImageFrameTitle(card, '') }] : []),
    ] : []),
    ...(card?.type === 'button-mark' && card.props.url ? [
      { label: t('Atualizar ícone do site'), icon: 'reload', run: () => refreshButtonMarkIcon(card, true) },
    ] : []),
    ...(cards.length ? [{ label: t('Cor personalizada…'), icon: 'rectangle', run: () => editObjectColor(cards) }] : []),
    ...(cards.length && cards.every(supportsBlockBorder) ? [
      { label: t('Borda…'), icon: 'rectangle', run: () => editBlockBorder(cards, selBarActions.querySelector('[data-block-border]') || anchor) },
    ] : []),
    ...(conversionTypes(card).length ? [{ label: t('Converter em…'), run: () => conversionMenu(anchor, card, up) }] : []),
    ...(!ws.syncedDraft ? [
      { label: t('Mover para página…'), icon: 'folder', disabled: hasLocked, run: () => openMoveDialog(ws.path, cards, anchor) },
      { label: t('Recortar'), hint: 'Ctrl+X', disabled: hasLocked, run: () => setClipboard(true) },
      { label: isImageCard(card) && card.props.src ? t('Copiar card') : t('Copiar'),
        hint: isImageCard(card) && card.props.src ? undefined : 'Ctrl+C', icon: 'copy', run: () => setClipboard(false) },
    ] : []),
    ...(bookmarkUrl ? [{ label: t('Copiar link'), icon: 'copy', run: () => copyLink(bookmarkUrl) }] : []),
    ...(['note', 'text', 'doc'].includes(card?.type) ? [{
      label: t('Copiar conteúdo em Markdown'), icon: 'copy',
      disabled: card.type === 'doc' ? !nodes.get(card.id)?.ctrl?.canCopySource : !card.body?.trim(),
      run: () => copyCardText(() => card.type === 'doc' ? nodes.get(card.id)?.ctrl?.copySource?.() : card.body),
    }] : []),
    { label: t('Duplicar'), icon: 'copy', hint: 'Ctrl+D', run: duplicateSelection },
    ...(!ws.syncedDraft && clipboard && (folder?.props.ref || folder?.props.target) ? [{ label: t('Colar na página'), icon: 'folder', run: async () => {
      try { await pasteObjects((await W.resolveBoardReference(folder)).path); } catch (error) { showObjectError(error); }
    } }] : []),
    { sep: true },
    { label: !ws.syncedDraft && cards.length && cards.every(O.canTrash) ? t('Mover para a lixeira') : t('Apagar'), icon: 'trash', hint: 'Del', run: deleteSelection },
  ], { up });
}

function duplicateCards(cards, place, beforeCommit = () => {}) {
  if (!cards.length) return;
  const board = ws.board;
  const source = ws.path;
  const add = (prepared) => {
    if (board !== ws.board || ws.objectBusy || cards.some((card) => W.findCard(card.id) !== card)) return;
    beforeCommit();
    addDuplicates(cards, prepared, place);
  };
  if (cards.some((card) => card.type === 'board' && card.props.ref && !card.props.target)) {
    Promise.all(cards.map((card) => O.folderAlias(card, source))).then(add).catch(showObjectError);
  } else add(cards);
}

function addDuplicates(cards, prepared, place) {
  const map = new Map();
  const groups = new Map();
  const created = [];
  for (const [i, c] of cards.entries()) {
    const { x, y } = place(c);
    const copy = W.addCard({ ...JSON.parse(JSON.stringify(prepared[i])), id: uid('c'), x, y }, { preservePageBorder: true });
    remapGroup(copy, groups);
    map.set(c.id, copy.id);
    created.push(copy.id);
  }
  for (const a of [...ws.board.cards]) {
    if (a.type === 'arrow' && map.has(a.props.from) && map.has(a.props.to)) {
      created.push(W.addCard({ type: 'arrow', x: 0, y: 0, w: 0, h: 0, props: { ...a.props, from: map.get(a.props.from), to: map.get(a.props.to) } }).id);
    }
  }
  W.commit('duplicar');
  select(created);
}

export function duplicateSelection() {
  const cards = [...selection].map(W.findCard).filter(Boolean);
  const tasks = cards.filter((c) => c.type === 'todo').sort((a, b) => a.y - b.y);
  const others = cards.filter((c) => c.type !== 'todo' && c.type !== 'arrow');
  duplicateCards([...tasks, ...others], (c) => {
    if (c.type !== 'todo' || c.props.groupId) return { x: c.x + 24, y: c.y + 24 };
    const { x, y, moves } = planTaskInsertion(c, ws.board.cards);
    for (const move of moves) move.card.y = move.y;
    return { x, y };
  });
}

export function insertTaskAfter(id) {
  const source = id ? W.findCard(id) : selection.size === 1 ? W.findCard([...selection][0]) : null;
  if (!source || source.type !== 'todo' || ws.objectBusy || !ws.board) return;
  const { x, y, moves } = planTaskInsertion(source, ws.board.cards);
  const { w, h, props: { color } } = source;
  const task = W.addCard({ type: 'todo', x, y, w, h, props: color ? { color } : {}, body: '' });
  for (const move of moves) move.card.y = move.y;
  W.commit('inserir tarefa abaixo');
  select([task.id]);
  const top = task.y * view.zoom + view.y;
  if (top < 0 || top + task.h * view.zoom > els.viewport.clientHeight) centerOn(task.id);
  editCard(task.id);
}

export function nudgeSelection(dx, dy) {
  let moved = false;
  for (const id of selection) {
    const c = W.findCard(id);
    if (c && c.type !== 'arrow' && !isCardLocked(c)) { c.x += dx; c.y += dy; moved = true; }
  }
  if (moved) W.commit('mover');
}

export function bringToFront() {
  const sel = ws.board.cards.filter((c) => selection.has(c.id));
  ws.board.cards = [...ws.board.cards.filter((c) => !selection.has(c.id)), ...sel];
  W.commit('trazer para frente');
}

// =============================================================== barra flutuante

let selBar;
let selBarActions;
let selBarFormat;
let formatDock;
let formatCloseTimer;
let selectionBarMotion;
let selBarCards = [];
let selBarLayout;
function buildSelBar() {
  selBarActions = h('div', { class: 'sb-actions' });
  selBarFormat = h('div', { class: 'sb-format-frame', inert: true });
  selBar = h('div', { id: 'sel-bar', class: 'hidden', role: 'group', 'aria-label': t('Barra de seleção') },
    selBarActions, h('div', { class: 'sb-format-drawer' }, selBarFormat));
  $('#overlay-root').append(selBar);
  new ResizeObserver(() => requestAnimationFrame(() => placeSelectionBar())).observe(selBarActions);
  selBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  selBar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('button')) e.stopPropagation();
  });
}

export function dockSelectionFormat(card, panel, open) {
  if (!selBar) return;
  if (!open && (formatDock?.panel !== panel || !selBar.classList.contains('format-expanded'))) return;
  clearTimeout(formatCloseTimer);
  if (open) {
    if (formatDock?.panel !== panel) {
      formatDock = { card, panel };
      selBarFormat.replaceChildren(panel);
    }
    if (!selection.has(card.dataset.id)) select([card.dataset.id]);
  } else {
    formatCloseTimer = setTimeout(() => {
      formatDock = null;
      selBarFormat.replaceChildren();
    }, 260);
  }
  selBarFormat.inert = !open;
  const changed = selBar.classList.contains('format-expanded') !== open;
  selBar.classList.toggle('format-expanded', open);
  if (changed) placeSelectionBar(true);
}

function renderSelBar(cards) {
  const canResizeText = cards.length > 0 && cards.every((c) => ['note', 'text', 'frame', 'quote'].includes(c.type));
  const onlyTitles = cards.length > 0 && cards.every((c) => c.type === 'title');
  const canAlign = cards.length > 0 && cards.every(supportsTextAlign);
  const image = cards.length === 1 && isImageCard(cards[0]) ? cards[0] : null;
  const canColorBorder = cards.length > 0 && cards.every(supportsBlockBorder);
  const onlyHex = cards.length > 0 && cards.every((card) => card.type === 'hex-color');

  selBarActions.replaceChildren(...[
    h('div', { class: 'sb-colors' }, COLORS.map((c) => h('button', {
      class: 'sb-dot', dataset: { c }, title: c ? c : t('Sem cor'),
      onClick: () => { for (const k of cards) { if (c) k.props.color = c; else delete k.props.color; } W.commit('cor'); },
    }))),
    cards.length && cards.every((card) => card.type === 'rectangle') ? h('div', { class: 'sb-group' },
      h('select', { class: 'sb-fill', 'data-rectangle-fill': '', 'aria-label': t('Preenchimento do retângulo'),
        onChange: ({ currentTarget }) => {
          const fill = currentTarget.value;
          for (const card of cards) {
            if (fill === 'opaque') delete card.props.fill;
            else card.props.fill = fill;
            delete card.props.transparent;
          }
          W.commit('alterar preenchimento do retângulo');
        },
      }, h('option', { value: '', disabled: true, hidden: true }, t('Preenchimento')),
      Object.entries(RECTANGLE_FILLS).map(([value, label]) => h('option', { value }, t(label))))) : null,
    cards.length && cards.every(isLine) ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', type: 'button', 'data-line-head': '', 'aria-label': t('Ponta de seta'),
        title: t('Ponta de seta'), html: icon('arrow', 17), onClick: () => {
          const head = cards.every(hasLineHead) ? 'none' : 'arrow';
          for (const card of cards) card.props.head = head;
          W.commit('alterar ponta da linha');
        } }),
      h('button', { class: 'sb-btn', type: 'button', 'data-line-route': '', 'aria-label': t('Traçado moldável'),
        title: t('Traçado moldável · Duplo clique para inserir um ponto'), html: icon('line-curve', 17), onClick: () => {
          const curved = !cards.every(isCurved);
          for (const card of cards) {
            if (isCardLocked(card)) continue;
            if (curved) card.props.route = 'curve';
            else delete card.props.route;
          }
          W.commit('alterar traçado da linha');
        } }),
      h('button', { class: 'sb-btn', type: 'button', 'data-line-smooth': '',
        onClick: () => {
          const editable = cards.filter((card) => isCurved(card) && !isCardLocked(card));
          if (!editable.length) return;
          const smooth = !editable.every(isLineSmooth);
          for (const card of editable) {
            if (smooth) delete card.props.smooth;
            else card.props.smooth = 'false';
          }
          W.commit('alterar suavização das curvas');
        } }, t('Suavizar curvas'))) : null,
    onlyTitles ? h('div', { class: 'sb-group' },
      h('select', { class: 'sb-level', title: t('Nível do título'), 'aria-label': t('Nível do título'),
        onChange: ({ currentTarget }) => {
          for (const card of cards) card.props.level = currentTarget.value;
          W.commit('nível do título');
        },
      }, h('option', { value: '', disabled: true, hidden: true }, t('Nível')),
      TITLE_LEVELS.map((level) => h('option', { value: level }, level.toUpperCase())))) : null,
    canResizeText ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', title: t('Texto menor'), onClick: () => resizeText(cards, -1) }, 'A−'),
      h('button', { class: 'sb-btn', title: t('Texto maior'), onClick: () => resizeText(cards, +1) }, 'A+')) : null,
    canAlign ? h('div', { class: 'sb-group', role: 'group', 'aria-label': t('Alinhamento do texto') },
      Object.entries(TEXT_ALIGNMENTS).map(([align, label]) => h('button', {
        class: 'sb-btn', title: t(label), 'aria-label': t(label), dataset: { align }, html: icon(`align-${align}`, 17),
        onClick: () => {
          for (const card of cards) card.props.align = align;
          W.commit('alinhar texto');
        },
      }))) : null,
    cards.length === 1 && cards[0].type === 'board' ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', title: t('Personalizar borda da página'), onClick: () => editFolderBorder(cards[0]) }, t('Borda'))) : null,
    onlyHex ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', type: 'button', title: t('Borda de contraste'), 'data-hex-border': '',
        onClick: () => {
          const show = cards.some((card) => card.props.hexBorder === 'false');
          for (const card of cards) {
            if (show) delete card.props.hexBorder;
            else card.props.hexBorder = 'false';
          }
          W.commit('alternar borda HEX');
        },
      }, t('Borda'))) : null,
    canColorBorder ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', type: 'button', title: t('Personalizar borda'), 'aria-haspopup': 'dialog',
        'data-block-border': '', onClick: (event) => editBlockBorder(cards, event.currentTarget) }, t('Borda'))) : null,
    cards.length === 1 && conversionTypes(cards[0]).length ? h('div', { class: 'sb-group' },
      h('button', { class: 'sb-btn', 'aria-haspopup': 'menu', onClick: (event) => conversionMenu(event.currentTarget, cards[0], true) }, t('Converter'))) : null,
    h('div', { class: 'sb-group' },
      image?.props.src ? h('button', { class: 'sb-btn', title: t('Copiar imagem'), 'aria-label': t('Copiar imagem'),
        html: icon('copy', 17), onClick: () => copyCardImage(image) }) : null,
      image?.props.src ? h('button', { class: 'sb-btn', title: t('Recortar imagem…'), html: icon('crop', 17), onClick: () => cropCardImage(image) }) : null,
      h('button', { class: 'sb-btn', title: t('Trazer para frente'), html: icon('front', 17), onClick: bringToFront }),
      h('button', { class: 'sb-btn', title: t('Duplicar (Ctrl+D)'), html: icon('copy', 17), onClick: duplicateSelection }),
      h('button', { class: 'sb-btn', title: t('Mais ações'), html: icon('more', 17), onClick: (event) => cardActions(event.currentTarget, true) }),
      h('button', { class: 'sb-btn danger', title: t('Apagar (Del)'), html: icon('trash', 17), onClick: deleteSelection })),
  ].filter(Boolean));
}

function updateSelBar() {
  if (!selBar) return;
  const ids = [...selection];
  if (formatDock && (!formatDock.card.isConnected || !selection.has(formatDock.card.dataset.id))) {
    dockSelectionFormat(formatDock.card, formatDock.panel, false);
  }
  if (!ids.length || interacting || !ws.board || ws.objectBusy) { selBar.classList.add('hidden'); return; }
  const cards = ids.map(W.findCard).filter(Boolean);
  const layout = cards.map((card) => [card.type, isCardLocked(card), Boolean(card.props.src)].join('/')).join(',');
  // Keep focused controls in place when an editor commits or the viewport moves.
  if (layout !== selBarLayout || cards.some((card, i) => card !== selBarCards[i])) {
    renderSelBar(cards);
    selBarCards = cards;
    selBarLayout = layout;
  }
  for (const button of selBarActions.querySelectorAll('.sb-dot')) {
    button.classList.toggle('on', cards.every((card) => (card.props.color || '') === button.dataset.c));
  }
  for (const button of selBarActions.querySelectorAll('[data-align]')) {
    button.setAttribute('aria-pressed', String(cards.every((card) => textAlign(card) === button.dataset.align)));
  }
  selBar.querySelector('[data-hex-border]')?.setAttribute('aria-pressed', String(cards.every((card) => card.props.hexBorder !== 'false')));
  const fill = selBar.querySelector('[data-rectangle-fill]');
  if (fill) {
    const mode = rectangleFill(cards[0]);
    const value = cards.every((card) => rectangleFill(card) === mode) ? mode : '';
    if (fill.value !== value) fill.value = value;
  }
  selBar.querySelector('[data-line-head]')?.setAttribute('aria-pressed', String(cards.every(hasLineHead)));
  const route = selBar.querySelector('[data-line-route]');
  if (route) {
    route.disabled = cards.every(isCardLocked);
    route.setAttribute('aria-pressed', String(cards.every(isCurved)));
  }
  const smooth = selBar.querySelector('[data-line-smooth]');
  if (smooth) {
    const curved = cards.filter(isCurved);
    smooth.hidden = !curved.length;
    smooth.disabled = curved.every(isCardLocked);
    smooth.setAttribute('aria-pressed', String(curved.every(isLineSmooth)));
  }
  const level = selBar.querySelector('.sb-level');
  if (level) {
    const first = titleLevel(cards[0]);
    const value = cards.every((card) => titleLevel(card) === first) ? first : '';
    if (level.value !== value) level.value = value;
  }
  selBar.classList.remove('hidden');
  placeSelectionBar();
}

function placeSelectionBar(animate = false) {
  if (!selBar || selBar.classList.contains('hidden')) return;
  const anchors = [...selection].map((id) => nodes.get(id)?.el || els.arrows.querySelector(`[data-arrow="${id}"]`)).filter(Boolean);
  const rects = anchors.map((el) => el.getBoundingClientRect());
  if (!rects.length) { selBar.classList.add('hidden'); return; }
  const left = Math.min(...rects.map((r) => r.left)), right = Math.max(...rects.map((r) => r.right));
  const top = Math.min(...rects.map((r) => r.top)), bottom = Math.max(...rects.map((r) => r.bottom));
  const bw = selBar.offsetWidth;
  const vp = els.viewport.getBoundingClientRect();
  const compactHeight = selBarActions.offsetHeight + 12;
  const above = top - vp.top - 16;
  const below = vp.bottom - bottom - 16;
  const expanded = selBar.classList.contains('format-expanded');
  const preferredRoom = compactHeight + (expanded ? 128 : 0);
  const side = above >= preferredRoom || (below < preferredRoom && above >= below) ? 'above' : 'below';
  const room = Math.max(0, side === 'above' ? above : below);
  const y = side === 'above'
    ? clamp(top - 10, vp.top + compactHeight + 6, vp.bottom - 6)
    : clamp(bottom + 10, vp.top + 6, vp.bottom - compactHeight - 6);
  const x = clamp((left + right) / 2 - bw / 2, vp.left + 6, vp.right - bw - 6);
  const flip = animate && selBar.dataset.side && selBar.dataset.side !== side
    && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const oldTop = flip ? selBar.getBoundingClientRect().top : 0;
  if (flip) selectionBarMotion?.cancel();
  selBar.dataset.side = side;
  selBar.style.setProperty('--format-available', `${Math.max(0, room - compactHeight)}px`);
  selBar.style.left = `${x}px`;
  selBar.style.top = `${y}px`;
  if (flip) {
    const delta = oldTop - selBar.getBoundingClientRect().top;
    selectionBarMotion = selBar.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.21, .75, .3, 1)' });
  }
}

function editObjectColor(cards) {
  const board = ws.board;
  const dialog = modal({ title: t('Cor personalizada') });
  const color = cards[0].props.color || '';
  const preset = COLORS.includes(color) && color
    ? getComputedStyle(document.documentElement).getPropertyValue('--c-' + color).trim() : '';
  const apply = (value) => {
    if (ws.board !== board || ws.objectBusy || cards.some((card) => W.findCard(card.id) !== card)) return;
    for (const card of cards) {
      if (value) card.props.color = value;
      else delete card.props.color;
    }
    W.commit('cor do bloco');
    dialog.close();
  };
  const picker = colorEditor({ label: t('Cor do bloco'),
    value: (color.startsWith('#') ? normalizeHex(color) : '') || preset || '#5b8def', onApply: apply,
  });
  dialog.body.append(picker.el, h('div', { class: 'modal-actions' },
    h('button', { class: 'btn', onClick: () => apply('') }, t('Usar cor padrão')),
    h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar')),
  ));
  picker.focus();
}

function editFolderBorder(card) {
  const dialog = modal({ title: t('Borda da página') });
  dialog.el.setAttribute('aria-label', t('Borda da página'));
  const defaultColor = getComputedStyle(document.documentElement).getPropertyValue('--folder-border').trim();
  let chosenColor = cardBorderColor(card);
  const palette = borderColorOptions();
  const color = colorEditor({ label: t('Cor da borda'), value: chosenColor || defaultColor, ...palette,
    onInput(value) { chosenColor = value; resetColor.disabled = false; },
  });
  const style = h('select', { class: 'field folder-border-style', id: 'folder-border-style' },
    Object.entries(PAGE_BORDER_STYLES).map(([value, label]) => h('option', { value, selected: value === pageBorderStyle(card) }, t(label))));
  const resetColor = h('button', { class: 'btn', onClick: () => {
    chosenColor = '';
    color.reset(defaultColor);
    resetColor.disabled = true;
  } }, t('Usar cor padrão'));
  resetColor.disabled = !chosenColor;
  dialog.body.append(
    h('div', { class: 'folder-border-controls' }, color.el, resetColor),
    h('div', { class: 'row' }, h('label', { for: style.id }, t('Estilo')), style),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar')),
      h('button', { class: 'btn primary', onClick: async ({ currentTarget }) => {
        currentTarget.disabled = true;
        if (chosenColor) card.props.borderColor = chosenColor;
        else delete card.props.borderColor;
        if (style.value !== 'solid') card.props.borderStyle = style.value;
        else delete card.props.borderStyle;
        W.commit('borda da página');
        await W.flush();
        if (ws.saveState === 'error') {
          currentTarget.disabled = false;
          toast(t('Não foi possível salvar a borda da página.'), 'error');
        } else {
          rememberBorderColor(chosenColor, palette.presets.length);
          dialog.close();
        }
      } }, t('Aplicar'))),
  );
  color.focus();
}

function editBlockBorder(cards, anchor) {
  const board = ws.board;
  const colors = cards.map(cardBorderColor);
  const initial = colors.every((color) => color === colors[0]) ? colors[0] : '';
  const dialog = modal({ title: cards.length === 1 ? t('Borda do bloco') : t('Borda dos blocos'), trapFocus: true,
    onClose: () => anchor?.focus({ preventScroll: true }),
  });
  const palette = borderColorOptions();
  const picker = colorEditor({ label: t('Cor da borda'), value: initial || palette.presets[0].value,
    ...palette, onApply: save,
  });
  const remove = h('button', { class: 'btn', type: 'button', disabled: !colors.some(Boolean),
    onClick: () => save('') }, t('Remover borda'));
  dialog.body.append(picker.el, h('div', { class: 'modal-actions' },
    remove, h('button', { class: 'btn', type: 'button', onClick: dialog.close }, t('Cancelar')),
  ));
  picker.focus();
  let saving = false;

  async function save(color) {
    if (saving) return;
    const current = cards.map(({ id }) => W.findCard(id));
    if (board !== ws.board || ws.objectBusy || !current.every(supportsBlockBorder)) { dialog.close(); return; }
    saving = true;
    remove.disabled = true;
    for (const card of current) {
      if (color) card.props.borderColor = color;
      else delete card.props.borderColor;
    }
    W.commit(color ? 'colorir borda' : 'remover cor da borda');
    await W.flush();
    if (ws.saveState === 'error') {
      saving = false;
      remove.disabled = !current.some(cardBorderColor);
      toast(t('Não foi possível salvar a borda.'), 'error');
    } else {
      rememberBorderColor(color, palette.presets.length);
      dialog.close();
    }
  }
}

function resizeText(cards, dir) {
  const sizes = ['s', 'm', 'l', 'xl'];
  for (const c of cards) {
    const i = clamp(sizes.indexOf(c.props.size || (c.type === 'note' ? 's' : 'm')) + dir, 0, 3);
    c.props.size = sizes[i];
    if (c.type !== 'frame' && !isCardLocked(c)) c.h = Math.max(c.h, { s: 48, m: 56, l: 72, xl: 96 }[sizes[i]]);
  }
  W.commit('tamanho do texto');
}

// =============================================================== ferramentas

export function setTool(id) {
  if (!tools.has(id)) id = 'select';
  if (id !== 'arrow') cancelCurveDraft();
  if (id !== 'format-copy' && state.formatSource) clearFormatSource();
  state.tool = id;
  els.viewport.dataset.tool = id;
  if (els.lineGuide) {
    els.lineGuide.hidden = id !== 'arrow' || !LINE_TOOLS[state.lineVariant].curved;
    renderLineControls();
  }
  updateFormatGuide();
  bus.emit('tool:changed', id);
}

function updateFormatGuide() {
  if (!els.formatGuide) return;
  const active = state.tool === 'format-copy';
  const eyedropper = state.formatVariant === 'eyedropper';
  els.viewport.toggleAttribute('data-color-sampling', active && eyedropper && !state.formatSource);
  els.colorSampler?.setActive(active && eyedropper && !state.formatSource);
  els.formatGuide.hidden = !active;
  if (eyedropper) {
    const color = state.formatSource?.color;
    els.formatGuide.replaceChildren(...(color ? [
      h('span', { class: 'canvas-color-swatch', style: { backgroundColor: color } }),
      t('{color} · Clique nos blocos para aplicar a cor.', { color }),
    ] : [t('Passe o cursor sobre uma cor e clique para selecioná-la. Esc encerra.')]));
    return;
  }
  els.formatGuide.textContent = state.formatSource
    ? t('Clique nos blocos para aplicar o modelo. Esc encerra.')
    : t('Clique no bloco que será usado como modelo.');
}

const isFormatSource = (card) => state.formatSource?.board === sceneKey() && state.formatSource.id === card.id;

export function clearFormatSource() {
  if (state.formatSource?.board === sceneKey()) nodes.get(state.formatSource.id)?.el.classList.remove('format-source');
  state.formatSource = null;
  updateFormatGuide();
}

export function setFormatTool(variant) {
  if (!Object.hasOwn(FORMAT_TOOLS, variant)) return;
  if (variant !== state.formatVariant) clearFormatSource();
  state.formatVariant = variant;
  select([]);
  setTool('format-copy');
}

const canCopyBorder = (card) => card.type === 'board' || supportsBlockBorder(card);

export function applySavedPreset(kind, sample, ids) {
  const targets = ids.map(W.findCard).filter(c => c && c.type !== 'arrow');
  if (!targets.length) throw new Error(t('Selecione um bloco no canvas.'));
  if (targets.some(isCardLocked)) throw new Error(t('O bloco está travado.'));
  const size = kind === 'size';
  const changes = targets.map(card => {
    const def = cardTypes.get(card.type) || fallbackDef;
    if (!size) return { card };
    if (def.resizable === false) throw new Error(t('Este bloco não tem tamanho ajustável.'));
    const min = nodes.get(card.id)?.ctrl?.minimumSize?.() || def.minSize;
    return { card, w: clamp(sample.w, min.w, def.maxSize?.w ?? Infinity),
      h: clamp(sample.h, min.h + imageFrameHeader(card), def.maxSize?.h ?? Infinity) };
  });
  for (const { card, w, h } of changes) {
    if (size) {
      Object.assign(card, { w, h });
      if (card.type === 'doc') delete card.props.docSize;
    } else {
      for (const k of styleKeys) {
        if (sample.props[k] != null) card.props[k] = sample.props[k];
        else delete card.props[k];
      }
    }
  }
  W.commit('copiar formato');
  if (size) for (const card of targets) {
    if (!isImageCard(card) && card.type !== 'synced') nodes.get(card.id)?.ctrl?.resized?.(card);
  }
}

function paintCardFormat(card) {
  const source = state.formatSource;
  const mode = state.formatVariant;
  const def = cardTypes.get(card.type) || fallbackDef;
  if (!source) {
    if (mode === 'size' && def.resizable === false) {
      toast(t('Este bloco não tem tamanho ajustável.'));
      return;
    }
    state.formatSource = {
      id: card.id, board: sceneKey(), root: ws.root, size: def.resizable !== false ? { w: card.w, h: card.h } : null,
      color: card.props.color || '',
      border: canCopyBorder(card) ? cardBorderColor(card) : undefined,
    };
    nodes.get(card.id)?.el.classList.add('format-source');
    updateFormatGuide();
    return;
  }
  if (isFormatSource(card)) return;
  if (isCardLocked(card)) { toast(t('O bloco está travado.')); return; }
  let resized = false, recolored = false;
  if (mode !== 'colors' && source.size && def.resizable !== false) {
    const minimum = nodes.get(card.id)?.ctrl?.minimumSize?.() || def.minSize;
    const w = clamp(source.size.w, minimum.w, def.maxSize?.w ?? Infinity);
    const h = clamp(source.size.h, minimum.h + imageFrameHeader(card), def.maxSize?.h ?? Infinity);
    resized = w !== card.w || h !== card.h;
    if (resized) {
      Object.assign(card, { w, h });
      if (card.type === 'doc') delete card.props.docSize;
    }
  }
  if (mode !== 'size') {
    const values = { color: source.color };
    if (source.border !== undefined && canCopyBorder(card)) values.borderColor = source.border;
    for (const [key, value] of Object.entries(values)) {
      if ((card.props[key] || '') === value) continue;
      if (value) card.props[key] = value;
      else delete card.props[key];
      recolored = true;
    }
  }
  if (resized || recolored) {
    W.commit('copiar formato');
    if (resized && !isImageCard(card) && card.type !== 'synced') nodes.get(card.id)?.ctrl?.resized?.(card);
  }
}

function onFormatGesture(event) {
  if (state.tool !== 'format-copy' || event.button !== 0 || spaceDown) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type !== 'click' || event.detail > 1 || ws.objectBusy) return;
  if (state.formatVariant === 'eyedropper' && !state.formatSource) {
    els.colorSampler?.pick();
    return;
  }
  const cardEl = event.target.closest('.card[data-id]');
  const card = cardEl && W.findCard(cardEl.dataset.id);
  if (card) paintCardFormat(card);
}

export function setLineTool(variant) {
  if (!Object.hasOwn(LINE_TOOLS, variant)) return;
  if (variant !== state.lineVariant) cancelCurveDraft();
  state.lineVariant = variant;
  setTool('arrow');
}

export async function createCard(type, rect, init = null) {
  const def = cardTypes.get(type);
  if (!def) throw new Error(`tipo de card desconhecido: ${type}`);
  const board = ws.board;
  const made = init || (await def.create?.({ rect })) || {};
  if (made.cancel || ws.board !== board) return null;
  const size = rect.w == null || rect.h == null ? def.initialSize?.({
    width: els.viewport.clientWidth, height: els.viewport.clientHeight,
  }) || def.size : def.size;
  const card = W.addCard({
    type, x: rect.x, y: rect.y,
    w: rect.w ?? size.w, h: Math.min(rect.h ?? size.h, def.maxSize?.h ?? Infinity),
    props: made.props || {}, body: made.body ?? '',
  });
  W.commit(`criar ${def.label}`);
  renderBoard();
  select([card.id]);
  if (made.edit !== false) setTimeout(() => editCard(card.id), 30);
  return card;
}

function imgSize(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
    im.onerror = () => reject(new Error(t('Não foi possível ler a imagem.')));
    im.src = url;
  });
}

function placeImage(src, name, dimensions, at, center = false, type = 'image') {
  const mat = 2 * (imageInset(type) - imageInset('image'));
  const imageWidth = Math.min(360, dimensions.w);
  const min = cardTypes.get(type).minSize;
  const w = mat ? Math.max(min.w, imageWidth + mat) : imageWidth;
  const hh = Math.max(min.h, Math.round(imageWidth / dimensions.w * dimensions.h) + mat);
  const props = name ? { src, assetName: name } : { src };
  return W.addCard({ type, x: snapV(at.x - (center ? w / 2 : 0)), y: snapV(at.y - (center ? hh / 2 : 0)),
    w, h: hh, props, body: '' });
}

export function addImageFiles(files, at, { center = false, type = 'image' } = {}) {
  return W.trackBoardTask(importImageFiles(files, at, center, type));
}

async function importImageFiles(files, at, center, type) {
  let off = 0;
  let last = null;
  for (const f of files) {
    if (!W.isImageFile(f)) continue;
    try {
      const rel = await W.saveAsset(f);
      const asset = W.isJpegXL(f) ? await W.acquireBannerAsset(rel) : null;
      const url = asset?.url || URL.createObjectURL(f);
      let d;
      try { d = await imgSize(url); }
      catch (error) { if (asset) throw error; d = { w: 288, h: 192 }; }
      finally { if (asset) asset.release(); else URL.revokeObjectURL(url); }
      last = placeImage(rel, f.name, d, { x: at.x + off, y: at.y + off }, center, type);
      off += ws.settings.grid;
    } catch (e) { toast(`Falha ao salvar imagem: ${e}`, 'error'); W.log('error', `imagem: ${e}`); }
  }
  if (last) { W.commit('imagem'); renderBoard(); select([last.id]); }
}

async function insertGalleryImage({ ref, path, name }, at, type) {
  const lease = await W.acquireBannerAsset(ref, path);
  try {
    const dimensions = await imgSize(lease.url);
    const media = await galleryMedia({ ref, path });
    const card = placeImage(media, name, dimensions, at, true, type);
    W.commit('inserir imagem do acervo');
    select([card.id]);
  } finally { lease.release(); }
}

export const imageTool = {
  run: () => openImageTool('image'),
  runFramed: () => openImageTool('image-frame'),
};

async function openImageTool(type) {
  if (!ws.board || ws.objectBusy) return;
  const board = ws.board;
  if (state.tool !== 'select') setTool('select');
  const choice = await openImageGallery({ framed: type === 'image-frame' });
  if (!choice || ws.board !== board) return;
  const at = viewportCenterWorld();
  try {
    if (choice.files) await addImageFiles(choice.files, at, { center: true, type });
    else await W.trackBoardTask(insertGalleryImage(choice.image, at, type));
  } catch (error) {
    toast(t('Não foi possível inserir a imagem: {error}', { error: error.message || error }), 'error');
  }
}

// =============================================================== interações

function startPan(e) {
  const right = e.button === 2;
  const board = ws.board;
  let dragged = !right;
  interacting = true;
  updateSelBar();
  els.viewport.classList.add('panning');
  const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
  let frame = 0;
  let moving = false;
  const paint = () => {
    frame = 0;
    if (!moving) {
      moving = true;
      els.viewport.classList.add('dragging-view');
    }
    applyView();
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!dragged && dx * dx + dy * dy < 16) return;
    dragged = true;
    const x = ox + dx, y = limitUpwardPan(oy + dy);
    if (x === view.x && y === view.y) return;
    view.x = x;
    view.y = y;
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const finish = (ev) => {
    if (ev && ev.type !== 'blur' && ev.pointerId !== e.pointerId) return;
    if (right && ev?.type === 'pointerup') move(ev);
    if (frame) {
      cancelAnimationFrame(frame);
      if (ws.board === board) paint();
    }
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    window.removeEventListener('blur', finish);
    unsubscribe();
    els.viewport.classList.remove('panning', 'dragging-view');
    interacting = false;
    updateSelBar();
    if (right && ev?.type === 'pointerup' && !dragged && els.viewport.contains(ev.target)) showPasteMenu(ev);
  };
  const unsubscribe = bus.on('board:opened', () => finish());
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
}

function showPasteMenu(e) {
  if (!clipboard || ws.objectBusy || state.tool !== 'select') return;
  const at = screenToWorld(e.clientX, e.clientY);
  menu({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }), contains: () => false },
    [{ label: t('Colar aqui'), hint: 'Ctrl+V', run: () => pasteObjects(ws.path, { x: snapV(at.x), y: snapV(at.y) }) }]);
}

function renderSnapGuides(snap, rect) {
  const x = (value) => value * view.zoom + view.x;
  const y = (value) => value * view.zoom + view.y;
  const guides = [];
  if (snap?.x) {
    const { at, target } = snap.x;
    guides.push(svg('line', { x1: x(at), x2: x(at),
      y1: y(Math.min(rect.y, target.y)) - 4, y2: y(Math.max(rect.y + rect.h, target.y + target.h)) + 4 }));
  }
  if (snap?.y) {
    const { at, target } = snap.y;
    guides.push(svg('line', { y1: y(at), y2: y(at),
      x1: x(Math.min(rect.x, target.x)) - 4, x2: x(Math.max(rect.x + rect.w, target.x + target.w)) + 4 }));
  }
  els.snapGuides.replaceChildren(...guides);
}

function startCardDrag(e, el) {
  const compactLink = e.target.closest('.button-mark-link');
  const id = el.dataset.id;
  const individual = e.shiftKey;
  const wasSelected = selection.has(id);
  const hadMulti = selection.size > 1;
  if (!individual && !wasSelected) select([id]);

  const copying = !individual && (e.ctrlKey || e.metaKey);
  const locked = !copying && isCardLocked(W.findCard(id));
  if (!individual && locked) {
    if (hadMulti && wasSelected) select([id]);
    return;
  }
  const sources = individual ? [id] : [...selection].filter((i) => {
    const card = W.findCard(i);
    return card && card.type !== 'arrow' && (copying || !isCardLocked(card));
  });
  if (copying) e.preventDefault();

  const moving = !individual && !copying && ws.settings.snapCards && !e.altKey
    ? attachedCardIds(ws.board.cards, sources) : new Set(sources);
  if (!individual && !copying) {
    for (const i of [...moving]) {
      const f = W.findCard(i);
      if (f?.type !== 'frame') continue;
      for (const o of ws.board.cards) {
        if (o.type !== 'arrow' && o.id !== f.id && !isCardLocked(o) && !moving.has(o.id) && insideFrame(o, f)) moving.add(o.id);
      }
    }
    for (const member of expandGroups(ws.board.cards, moving)) {
      if (!isCardLocked(W.findCard(member))) moving.add(member);
    }
  }
  const board = ws.board;
  const cards = board.cards.filter((c) => moving.has(c.id));
  const targets = individual ? [] : board.cards.filter((c) => c.type !== 'arrow' && c.w > 0 && c.h > 0 && (copying || !moving.has(c.id)));
  const orig = new Map(cards.map((c) => [c.id, { x: c.x, y: c.y }]));
  const primary = orig.get(id);
  const x = Math.min(...cards.map((c) => c.x)), y = Math.min(...cards.map((c) => c.y));
  const width = Math.max(...cards.map((c) => c.x + c.w)) - x;
  const height = Math.max(...cards.map((c) => c.y + c.h)) - y;
  const sx = e.clientX, sy = e.clientY;
  let moved = false;
  let shifts = [];
  let dropX = 0, dropY = 0;
  let dropFolder;
  const previews = [];

  const position = (dx, dy) => {
    for (const c of cards) {
      const o = orig.get(c.id), n = nodes.get(c.id);
      c.x = o.x + dx; c.y = o.y + dy;
      if (n) positionNode(n, c);
    }
    renderArrows();
    renderGroups();
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId || ws.board !== board || locked) return;
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
    if (!moved) {
      moved = true;
      if (individual) select([id], { includeGroup: false });
      if (compactLink) compactLink.dataset.dragged = '';
      interacting = true;
      updateSelBar();
      if (copying) {
        for (const card of cards) {
          const outline = h('div', { class: 'marquee create', 'aria-hidden': 'true' });
          previews.push({ card, outline });
          els.viewport.append(outline);
        }
      }
    }
    const folderUnder = individual || ev.altKey || ws.syncedDraft ? null : document.elementsFromPoint(ev.clientX, ev.clientY)
      .map((element) => element.closest('.card[data-id][data-type="board"]')).find((element) => {
        if (!element || moving.has(element.dataset.id)) return false;
        const card = W.findCard(element.dataset.id);
        if (!card?.props.ref && !card?.props.target) return false;
        const bounds = element.getBoundingClientRect();
        return ev.clientX > bounds.left + 12 && ev.clientX < bounds.right - 12
          && ev.clientY > bounds.top + 12 && ev.clientY < bounds.bottom - 12;
      });
    if (folderUnder !== dropFolder) {
      dropFolder?.classList.remove('drop-folder');
      dropFolder = folderUnder;
      dropFolder?.classList.add('drop-folder');
    }
    const dx = (ev.clientX - sx) / view.zoom, dy = (ev.clientY - sy) / view.zoom;
    const snap = !individual && ws.settings.snapCards && !ev.altKey
      ? findCardSnap({ x: x + dx, y: y + dy, w: width, h: height }, targets, view.zoom) : null;
    const ddx = snap?.x ? dx + snap.x.offset : snapV(primary.x + dx, ev) - primary.x;
    const ddy = snap?.y ? dy + snap.y.offset : snapV(primary.y + dy, ev) - primary.y;
    const rect = { x: x + ddx, y: y + ddy, w: width, h: height };
    const insertion = snap && cards.length === 1 && cards[0].type !== 'frame'
      ? findVerticalInsertion(rect, targets, screenToWorld(ev.clientX, ev.clientY).y, snap.y, view.zoom) : null;
    shifts = [];
    dropX = ddx;
    dropY = ddy;
    if (insertion) {
      const planned = planDropInsertion({ ...rect, y: insertion.y }, targets);
      if (planned && (!copying || !planned.some(({ card }) => moving.has(card.id)))) {
        shifts = planned;
        dropY = insertion.y - y;
        rect.y = insertion.y;
        snap.y = { at: insertion.y, target: insertion.upper };
      }
    }
    if (copying) {
      for (const { card, outline } of previews) {
        Object.assign(outline.style, {
          left: `${view.x + (card.x + dropX) * view.zoom}px`, top: `${view.y + (card.y + dropY) * view.zoom}px`,
          width: `${card.w * view.zoom}px`, height: `${card.h * view.zoom}px`,
        });
      }
    } else {
      position(dropX, dropY);
    }
    renderSnapGuides(dropFolder ? null : snap, rect);
  };
  const finish = (ev) => {
    if (ev?.type !== 'blur' && ev && ev.pointerId !== e.pointerId) return;
    if (ev?.type === 'pointerup' && (moved || individual)) move(ev);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    window.removeEventListener('blur', finish);
    unsubscribe();
    for (const { outline } of previews) outline.remove();
    dropFolder?.classList.remove('drop-folder');
    renderSnapGuides(null);
    interacting = false;
    if (ws.board !== board) return;
    if (ev?.type === 'pointerup') {
      if (moved) {
        if (dropFolder) {
          if (!copying) position(0, 0);
          const path = ws.path;
          const target = W.findCard(dropFolder.dataset.id);
          W.resolveBoardReference(target, path).then(({ path: destination }) => {
            if (W.boardDir(destination) === W.boardDir(path)) throw new Error(t('Este atalho aponta para a página atual.'));
            return O.transferObjects(path, cards.map(({ id }) => id), destination, { copy: copying });
          }).then(() => toast(copying ? t('Copiado para a página.') : t('Movido para a página.'))).catch(showObjectError);
        } else if (copying) {
          duplicateCards(cards, (c) => ({ x: c.x + dropX, y: c.y + dropY }), () => {
            for (const move of shifts) move.card.y = move.y;
          });
        } else {
          for (const move of shifts) move.card.y = move.y;
          W.commit('mover');
        }
      }
      else if (individual && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) {
        if (!selection.has(id)) select([id], { add: true });
        else {
          for (const member of expandGroups(board.cards, [id])) selection.delete(member);
          markSelection();
          bus.emit('selection:changed', selection);
        }
      } else if (!individual && hadMulti && wasSelected) select([id]);
    } else if (moved && !copying) position(0, 0);
    updateSelBar();
  };
  const unsubscribe = bus.on('board:opened', () => finish());
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
}

function startResize(e, el, edge) {
  e.preventDefault();
  const id = el.dataset.id;
  const c = W.findCard(id);
  if (!c || isCardLocked(c)) return;
  if (!selection.has(id)) select([id]);
  const def = cardTypes.get(c.type) || fallbackDef;
  const min = nodes.get(id)?.ctrl?.minimumSize?.() || def.minSize;
  const sx = e.clientX, sy = e.clientY, sw = c.w, sh = c.h, ox = c.x, oy = c.y;
  const horizontal = /[ew]/.test(edge), vertical = /[ns]/.test(edge);
  const west = edge.includes('w'), north = edge.includes('n');
  const ratio = sw / sh;
  const board = ws.board;
  interacting = true;
  updateSelBar();
  const redraw = () => {
    const n = nodes.get(id);
    if (n) {
      syncNode(n, c);
      if (!isImageCard(c) && c.type !== 'synced') n.ctrl?.resized?.(c);
    }
    renderArrows();
    renderGroups();
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId || ws.board !== board) return;
    if (horizontal) {
      const dx = (ev.clientX - sx) / view.zoom * (west ? -1 : 1);
      c.w = Math.max(min.w, snapV(sw + dx, ev));
      if (west) c.x = ox + sw - c.w;
    }
    if (vertical) {
      const dy = (ev.clientY - sy) / view.zoom * (north ? -1 : 1);
      const nh = horizontal && (ev.shiftKey || c.type === 'image' || c.type === 'image-frame') ? Math.round(c.w / ratio) : snapV(sh + dy, ev);
      c.h = clamp(nh, min.h + imageFrameHeader(c), def.maxSize?.h ?? Infinity);
      if (north) c.y = oy + sh - c.h;
    }
    redraw();
  };
  const finish = (ev) => {
    if (ev && ev.type !== 'blur' && ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    window.removeEventListener('blur', finish);
    unsubscribe();
    interacting = false;
    if (ev?.type === 'pointerup' && ws.board === board) {
      if (c.w !== sw || c.h !== sh) {
        if (c.type === 'doc') delete c.props.docSize;
        W.commit('redimensionar');
      }
    } else {
      Object.assign(c, { x: ox, y: oy, w: sw, h: sh });
      if (ws.board === board) redraw();
    }
    updateSelBar();
  };
  const unsubscribe = bus.on('board:opened', () => finish());
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
}

function marqueeEdgeSpeed(pointer, length) {
  const margin = Math.min(48, length / 3);
  if (margin <= 0) return 0;
  const edge = clamp(1 - pointer / margin, 0, 1) - clamp(1 - (length - pointer) / margin, 0, 1);
  return Math.sign(edge) * edge ** 2 * 1.2;
}

function startMarquee(e) {
  const vp = els.viewport;
  const board = ws.board;
  const anchor = screenToWorld(e.clientX, e.clientY);
  const initial = [...selection];
  const base = e.shiftKey ? initial : [];
  let cx = e.clientX, cy = e.clientY;
  let ghost, frame = 0, lastPan = 0, previousIds;

  function paint(bounds) {
    const { left, top, width, height } = bounds;
    const px = clamp(cx - left, 0, width), py = clamp(cy - top, 0, height);
    const ax = clamp(anchor.x * view.zoom + view.x, 0, width);
    const ay = clamp(anchor.y * view.zoom + view.y, 0, height);
    Object.assign(ghost.style, {
      left: `${Math.min(ax, px)}px`, top: `${Math.min(ay, py)}px`,
      width: `${Math.abs(px - ax)}px`, height: `${Math.abs(py - ay)}px`,
    });
    const x = (px - view.x) / view.zoom, y = (py - view.y) / view.zoom;
    const x1 = Math.min(anchor.x, x), x2 = Math.max(anchor.x, x);
    const y1 = Math.min(anchor.y, y), y2 = Math.max(anchor.y, y);
    const ids = board.cards.filter((c) => c.type !== 'arrow'
      && c.x < x2 && c.x + c.w > x1 && c.y < y2 && c.y + c.h > y1).map((c) => c.id);
    if (previousIds?.length === ids.length && ids.every((id, i) => id === previousIds[i])) return;
    previousIds = ids;
    select([...base, ...ids]);
  }

  function queue() {
    if (ghost && !frame) frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = 0;
    const bounds = vp.getBoundingClientRect();
    const dt = lastPan ? Math.min(now - lastPan, 32) : 16;
    const x = view.x + marqueeEdgeSpeed(cx - bounds.left, bounds.width) * dt;
    const y = limitUpwardPan(view.y + marqueeEdgeSpeed(cy - bounds.top, bounds.height) * dt);
    const moved = x !== view.x || y !== view.y;
    vp.classList.toggle('dragging-view', moved);
    if (moved) {
      Object.assign(view, { x, y });
      applyView();
      lastPan = now;
    } else lastPan = 0;
    paint(bounds);
    if (moved) queue();
  }

  function move(ev) {
    if (ev.pointerId !== e.pointerId) return;
    cx = ev.clientX;
    cy = ev.clientY;
    if (!ghost) {
      if (Math.hypot(cx - e.clientX, cy - e.clientY) < 4) return;
      ghost = h('div', { class: 'marquee' });
      vp.append(ghost);
      interacting = true;
      updateSelBar();
    }
    queue();
  }

  function finish(ev) {
    if (ev?.pointerId != null && ev.pointerId !== e.pointerId) return;
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    window.removeEventListener('blur', finish);
    vp.removeEventListener('lostpointercapture', finish);
    for (const off of unsubscribe) off();
    if (vp.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId);
    vp.classList.remove('dragging-view');
    if (ws.board === board) {
      if (ev?.type === 'pointerup' && ghost) {
        cx = ev.clientX;
        cy = ev.clientY;
        paint(vp.getBoundingClientRect());
      } else if (ev?.type === 'pointerup' && !e.shiftKey) select([]);
      else if (ghost && ev?.type !== 'pointerup') select(initial);
    }
    if (ghost) {
      ghost.remove();
      interacting = false;
      updateSelBar();
    }
  }

  const unsubscribe = [bus.on('board:opened', () => finish()), bus.on('tool:changed', () => finish()),
    bus.on('view:changed', queue)];
  vp.setPointerCapture(e.pointerId);
  vp.addEventListener('lostpointercapture', finish);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
}

function startCreate(e, t) {
  const r = els.viewport.getBoundingClientRect();
  const p0 = screenToWorld(e.clientX, e.clientY);
  const sx = e.clientX, sy = e.clientY;
  const allowDrag = t.create?.drag !== false && !t.action;
  let ghost = null, dragged = false;
  const move = (ev) => {
    if (!allowDrag) return;
    if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
    dragged = true;
    if (!ghost) { ghost = h('div', { class: 'marquee create' }); els.viewport.append(ghost); }
    const x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY);
    Object.assign(ghost.style, { left: `${x1 - r.left}px`, top: `${y1 - r.top}px`, width: `${Math.abs(ev.clientX - sx)}px`, height: `${Math.abs(ev.clientY - sy)}px` });
  };
  const up = async (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    ghost?.remove();
    const p1 = screenToWorld(ev.clientX, ev.clientY);
    setTool('select');
    try {
      if (t.action) { await t.action({ x: snapV(p0.x, ev), y: snapV(p0.y, ev) }); return; }
      const def = cardTypes.get(t.create.cardType);
      let rect;
      if (dragged) {
        rect = {
          x: snapV(Math.min(p0.x, p1.x), ev), y: snapV(Math.min(p0.y, p1.y), ev),
          w: Math.max(def.minSize.w, snapV(Math.abs(p1.x - p0.x), ev)), h: Math.max(def.minSize.h, snapV(Math.abs(p1.y - p0.y), ev)),
        };
      } else {
        rect = { x: snapV(p0.x, ev), y: snapV(p0.y, ev) };
        if (!def.initialSize) Object.assign(rect, def.size);
      }
      await createCard(def.type, rect);
    } catch (err) { toast(`Não foi possível criar: ${err.message || err}`, 'error'); W.log('error', `criar card: ${err}`); }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// ---- desenho livre

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let dmax = 0, idx = 0;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i].x - dx * pts[i].y + b.x * a.y - b.y * a.x) / len;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax <= eps) return [a, b];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}

function startDraw(e) {
  const pts = [screenToWorld(e.clientX, e.clientY)];
  const path = svg('path', { class: 'draft ink' });
  els.arrows.append(path);
  const d = () => `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L')}`;
  const move = (ev) => {
    const p = screenToWorld(ev.clientX, ev.clientY), l = pts[pts.length - 1];
    if (Math.hypot(p.x - l.x, p.y - l.y) * view.zoom < 2) return;
    pts.push(p);
    path.setAttribute('d', d());
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    path.remove();
    let line = pts.length < 2 ? [pts[0], { x: pts[0].x + 0.1, y: pts[0].y }] : rdp(pts, 0.8 / view.zoom);
    const pad = 4;
    const x = Math.min(...line.map((p) => p.x)) - pad, y = Math.min(...line.map((p) => p.y)) - pad;
    const w = Math.max(...line.map((p) => p.x)) + pad - x, hh = Math.max(...line.map((p) => p.y)) + pad - y;
    const r1 = (n) => Math.round(n * 10) / 10;
    const card = W.addCard({
      type: 'draw', x: r1(x), y: r1(y), w: r1(w), h: r1(hh), props: { sw: '3' },
      body: line.map((p) => `${r1(p.x - x)},${r1(p.y - y)}`).join(' '),
    });
    W.commit('desenhar');
    renderBoard();
    select([card.id]);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// ---- linhas e setas

let curveDraft;
const linePoint = (event) => {
  const { x, y } = screenToWorld(event.clientX, event.clientY);
  return { x: snapV(x, event), y: snapV(y, event) };
};
const nearPoint = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * view.zoom < 3;

function createLine(points, variant, fromId, toId) {
  const props = { head: variant.head ? 'arrow' : 'none' };
  if (variant.curved) props.route = 'curve';
  const from = W.findCard(fromId), to = W.findCard(toId);
  let card;
  if (variant.context && (!from || !to || from === to)) {
    toast(t('Arraste de um bloco até outro para ligar o contexto.'));
    return;
  }
  if (variant.context) props.context = 'true';
  if (from && to && from !== to) {
    const duplicate = !variant.curved && ws.board.cards.some((a) => a.type === 'arrow' && !isCurved(a)
      && a.props.from === from.id && a.props.to === to.id && hasLineHead(a) === variant.head
      && (a.props.context === 'true') === Boolean(variant.context));
    if (!duplicate) card = W.addCard({ type: 'arrow', x: 0, y: 0, w: 0, h: 0, props: {
      ...props, from: from.id, to: to.id, points: encodeLinePoints(points.slice(1, -1), from.x, from.y),
    } });
  } else {
    const { points: stored, ...bounds } = freeLineGeometry(points);
    card = W.addCard({ type: 'line', ...bounds, props: { ...props, points: stored } });
  }
  setTool('select');
  if (!card) return;
  W.commit('criar linha');
  select([card.id]);
}

function lineGesture(event, onMove, onEnd) {
  const pointer = event.pointerId;
  const move = (ev) => { if (ev.pointerId === pointer) onMove(ev); };
  const up = (ev) => { if (ev.pointerId === pointer) finish(ev); };
  const abort = (ev) => { if (ev.type === 'blur' || ev.pointerId === pointer) finish(); };
  function finish(ev) {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', abort);
    window.removeEventListener('blur', abort);
    pageChanged(); toolChanged();
    onEnd(ev);
  }
  const pageChanged = bus.on('board:opened', () => finish());
  const toolChanged = bus.on('tool:changed', () => finish());
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', abort);
  window.addEventListener('blur', abort);
}

function startStraightLine(event, fromId, variant) {
  const start = linePoint(event);
  const from = W.findCard(fromId);
  const draft = svg('path', { class: variant.context ? 'arrow-draft context-draft' : 'arrow-draft' });
  els.lineDraft.append(draft);
  lineGesture(event, (ev) => {
    const end = linePoint(ev);
    paintLine(draft, [from ? clipToRect(from, end) : start, end], false, variant.head);
  }, (ev) => {
    draft.remove();
    if (!ev) return;
    const end = linePoint(ev);
    if (nearPoint(start, end)) return;
    const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.card[data-id]');
    createLine([start, end], variant, fromId, to?.dataset.id);
  });
}

function paintCurveDraft(updateVertices = true) {
  if (!curveDraft) return;
  const { vertices, path, verticesLayer, hover } = curveDraft;
  const points = vertices.map(({ point }) => point);
  paintLine(path, hover ? [...points, hover] : points, true, false);
  if (updateVertices) verticesLayer.replaceChildren(...points.map(({ x, y }) => svg('circle', { class: 'line-draft-point', cx: x, cy: y, r: 3.5 })));
}

function moveCurveDraft(event) {
  if (!curveDraft || event.buttons) return;
  const draft = curveDraft;
  draft.hover = linePoint(event);
  if (draft.frame) return;
  draft.frame = requestAnimationFrame(() => {
    draft.frame = 0;
    if (draft === curveDraft) paintCurveDraft(false);
  });
}

function cancelCurveDraft() {
  if (!curveDraft) return;
  cancelAnimationFrame(curveDraft.frame);
  curveDraft = null;
  els.lineDraft.replaceChildren();
}

function addCurveVertex(event, cardId) {
  if (!curveDraft) {
    select();
    const path = svg('path', { class: 'arrow-draft' });
    const verticesLayer = svg('g');
    curveDraft = { vertices: [], path, verticesLayer, frame: 0 };
    els.lineDraft.replaceChildren(path, verticesLayer);
  }
  const point = linePoint(event);
  const last = curveDraft.vertices.at(-1);
  if (!last || !nearPoint(last.point, point)) curveDraft.vertices.push({ point, cardId });
  curveDraft.hover = null;
  paintCurveDraft();
}

function finishCurveDraft() {
  const vertices = curveDraft?.vertices;
  if (!vertices || vertices.length < 2) return;
  cancelCurveDraft();
  createLine(vertices.map(({ point }) => point), LINE_TOOLS.curve, vertices[0].cardId, vertices.at(-1).cardId);
}

function renderLineControls() {
  if (!els.lineControls) return;
  const focus = document.activeElement?.dataset.linePoint;
  const focusId = document.activeElement?.dataset.lineId;
  els.lineControls.replaceChildren();
  if (interacting || state.tool !== 'select' || selection.size !== 1) return;
  const card = W.findCard([...selection][0]);
  if (!card || !isLine(card) || isCardLocked(card)) return;
  const points = worldLinePoints(card, W.findCard);
  for (const [index, { x, y }] of points.entries()) {
    const endpoint = index === 0 || index === points.length - 1;
    if ((card.type === 'arrow' && endpoint) || (!endpoint && !isCurved(card))) continue;
    const label = endpoint ? (index === 0 ? t('Início da linha') : t('Fim da linha')) : t('Ponto de curva {index}', { index });
    const handle = svg('circle', { class: 'line-handle', cx: x, cy: y, r: 5.5, tabindex: 0, role: 'button',
      'aria-label': label, 'data-line-id': card.id, 'data-line-point': index, 'data-endpoint': String(endpoint) });
    const hint = svg('title');
    hint.textContent = endpoint
      ? t('Arrastar · {label}', { label })
      : t('{label} · Arrastar ou Delete para remover', { label });
    handle.append(hint);
    els.lineControls.append(handle);
    if (focusId === card.id && focus === String(index)) handle.focus({ preventScroll: true });
  }
}

function saveLineGeometry(card, points, label) {
  if (card.type === 'arrow') {
    const from = W.findCard(card.props.from);
    if (!from) return;
    card.props.points = encodeLinePoints(points.slice(1, -1), from.x, from.y);
  } else {
    const { points: stored, ...bounds } = freeLineGeometry(points);
    Object.assign(card, bounds);
    card.props.points = stored;
  }
  W.commit(label);
}

function insertLinePoint(event, card) {
  if (isCardLocked(card)) return;
  const points = worldLinePoints(card, W.findCard);
  if (points.length < 2) return;
  const visible = isCurved(card) ? points : [points[0], points.at(-1)];
  const point = screenToWorld(event.clientX, event.clientY);
  if (visible.some((other) => nearPoint(other, point))) return;
  visible.splice(isCurved(card) ? insertionIndex(visible, point, isLineSmooth(card)) : 1, 0, point);
  card.props.route = 'curve';
  saveLineGeometry(card, visible, 'adicionar ponto de curva');
}

function removeLinePoint(handle) {
  const card = W.findCard(handle.dataset.lineId);
  if (!card || isCardLocked(card) || handle.dataset.endpoint === 'true') return;
  const points = worldLinePoints(card, W.findCard);
  const index = Number(handle.dataset.linePoint);
  if (index < 1 || index >= points.length - 1) return;
  points.splice(index, 1);
  saveLineGeometry(card, points, 'remover ponto de curva');
}

function startLinePointDrag(event, handle) {
  const card = W.findCard(handle.dataset.lineId);
  if (!card || isCardLocked(card)) return;
  const points = worldLinePoints(card, W.findCard);
  const index = Number(handle.dataset.linePoint);
  const point = points[index];
  if (!point) return;
  const from = W.findCard(card.props.from), to = W.findCard(card.props.to);
  event.preventDefault();
  handle.focus({ preventScroll: true });
  const draft = svg('path', { class: 'arrow-draft' });
  const shape = nodes.get(card.id)?.el || els.arrows.querySelector(`[data-arrow="${CSS.escape(card.id)}"]`);
  let moved = false;
  const move = (ev) => {
    const dx = ev.clientX - event.clientX, dy = ev.clientY - event.clientY;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    if (!moved) {
      moved = interacting = true;
      els.lineDraft.append(draft);
      shape?.classList.add('editing-line');
      updateSelBar();
    }
    const next = { x: snapV(point.x + dx / view.zoom, ev), y: snapV(point.y + dy / view.zoom, ev) };
    points[index] = next;
    handle.setAttribute('cx', next.x);
    handle.setAttribute('cy', next.y);
    const preview = from && to ? attachLineEndpoints(card, from, to, points.slice(1, -1)) : points;
    paintLine(draft, preview, isCurved(card), hasLineHead(card), isLineSmooth(card));
  };
  lineGesture(event, move, (ev) => {
    if (ev) move(ev);
    draft.remove();
    shape?.classList.remove('editing-line');
    if (!moved) return;
    interacting = false;
    if (ev && W.findCard(card.id) === card) saveLineGeometry(card, points, 'mover ponto da linha');
    else { renderLineControls(); updateSelBar(); }
  });
}

// ---- despacho do pointerdown

function onPointerDown(e) {
  stopViewAnimation();
  if (e.button === 2) backgroundRightGesture = false;
  if (ws.objectBusy) return;
  if (e.button === 1 || (e.button === 0 && spaceDown)) { e.preventDefault(); startPan(e); return; }
  if (e.button !== 0 && e.button !== 2) return;
  const handle = e.target.closest('[data-line-point]');
  if (handle) {
    if (e.button === 0) startLinePointDrag(e, handle);
    return;
  }
  const contextTool = e.button === 0 && state.tool === 'arrow' && LINE_TOOLS[state.lineVariant].context;
  if (!contextTool && e.target.closest('textarea, input, select, [contenteditable="true"], [data-no-drag]')) return;
  if (e.target.closest('.marquee')) return;
  if (e.button === 0 && document.activeElement?.matches('#sel-bar select')) document.activeElement.blur();

  const cardEl = e.target.closest('.card[data-id]');
  const arrow = e.target.closest('[data-arrow]');
  if (e.button === 2) {
    if (!cardEl && !arrow) {
      backgroundRightGesture = true;
      e.preventDefault();
      startPan(e);
    }
    return;
  }

  const t = tools.get(state.tool);

  if (t?.mode === 'draw') { e.preventDefault(); startDraw(e); return; }
  if (t?.mode === 'arrow') {
    e.preventDefault();
    const variant = LINE_TOOLS[state.lineVariant];
    const id = cardEl?.dataset.type === 'line' ? undefined : cardEl?.dataset.id;
    if (variant.curved) addCurveVertex(e, id);
    else startStraightLine(e, id, variant);
    return;
  }
  if (t && (t.create || t.action)) { e.preventDefault(); startCreate(e, t); return; }

  const resize = e.target.closest('.resize, .shape-resize');
  if (resize && cardEl) { startResize(e, cardEl, resize.dataset.edge || 'se'); return; }
  if (cardEl) { startCardDrag(e, cardEl); return; }
  if (arrow) { select([arrow.dataset.arrow], { add: e.shiftKey }); return; }
  startMarquee(e);
}

function bannerMenu(card, anchor, event) {
  const visible = bannerIconVisible(card);
  const space = { path: ws.path, title: ws.board.title, icon: ws.icons.at(-1) };
  menu(anchor, [
    { label: t('Alterar emoji ou ícone'), icon: 'image', run: () => editBoardIcon(space, anchor) },
    { label: visible ? t('Ocultar ícone neste banner') : t('Mostrar ícone neste banner'),
      icon: visible ? 'x' : 'check', run() {
        if (W.findCard(card.id) !== card || ws.objectBusy) return;
        if (!visible === ws.settings.showBannerIcon) delete card.props.bannerIcon;
        else card.props.bannerIcon = String(!visible);
        W.commit('visibilidade do ícone do banner');
      } },
    { sep: true },
    { label: t('Trocar imagem do banner'), icon: 'image', async run() {
      try {
        const preview = await chooseBannerImage();
        if (preview) cropCardImage(card, preview);
      } catch (error) { toast(error.message || String(error), 'error'); }
    } },
    { label: t('Recortar banner'), icon: 'crop', disabled: !card.props.src, run: () => cropCardImage(card) },
  ], { point: { x: event.clientX, y: event.clientY }, keyboard: true, className: 'banner-menu' });
}

function onDblClick(e) {
  if (state.tool === 'arrow' && LINE_TOOLS[state.lineVariant].curved) { finishCurveDraft(); return; }
  if (state.tool !== 'select') return;
  if (e.target.closest('[data-line-point]')) return;
  const line = e.target.closest('[data-arrow], .card[data-type="line"][data-id]');
  if (line) {
    const card = W.findCard(line.dataset.arrow || line.dataset.id);
    if (card) insertLinePoint(e, card);
    return;
  }
  const target = e.target.closest('.card[data-id]');
  const card = target && W.findCard(target.dataset.id);
  if (isImageCard(card) && !e.target.closest('.resize, [data-no-drag]')) {
    if (card.type === 'banner' && !ws.syncedDraft) bannerMenu(card, target, e);
    else cropCardImage(card);
    return;
  }
  if (e.target.closest('.card, [data-arrow], textarea, input')) return;
  const p = screenToWorld(e.clientX, e.clientY);
  createCard('note', { x: snapV(p.x, e), y: snapV(p.y, e) }).catch((err) => toast(String(err), 'error'));
}

function onWheel(e) {
  const horizontal = e.shiftKey && !e.ctrlKey && !e.metaKey;
  const local = e.target.closest('[data-db-scroll], [data-table-scroll]');
  if (horizontal && local && local.scrollWidth > local.clientWidth) {
    e.preventDefault();
    const factor = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? local.clientWidth : 1;
    local.scrollLeft += (e.deltaX || e.deltaY) * factor;
    return;
  }
  if (!horizontal && !e.ctrlKey && !e.metaKey && e.target.closest('[data-db-scroll]')) return;
  const table = e.target.closest('[data-table-scroll]');
  if (!horizontal && !e.ctrlKey && !e.metaKey && table && (table.scrollWidth > table.clientWidth || table.scrollHeight > table.clientHeight)) return;
  const body = e.target.closest('.card-body');
  const zoomMode = !horizontal && ((e.ctrlKey || e.metaKey) !== !!ws.settings.scrollZoom);
  if (!horizontal && !zoomMode && !e.ctrlKey && !e.metaKey && body?.querySelector('textarea:focus')
      && body.scrollHeight > body.clientHeight && e.deltaY) return;
  e.preventDefault();
  stopViewAnimation();
  const { x, y, zoom } = view;
  if (horizontal) {
    const factor = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? els.viewport.clientWidth : 1;
    view.x -= (e.deltaX || e.deltaY) * factor;
  } else if (zoomMode) {
    const r = els.viewport.getBoundingClientRect();
    // Keep fractional trackpad motion and cap a Ctrl+wheel event at one reversible step.
    const unit = e.deltaMode === 1 ? 3 : e.deltaMode === 2 ? 1 : 100;
    const factor = e.ctrlKey ? 1.05 ** clamp(-e.deltaY / unit, -1, 1) : Math.exp(-e.deltaY * 0.0016);
    changeZoom(factor, e.clientX - r.left, e.clientY - r.top);
  } else {
    view.x -= e.deltaX;
    view.y = limitUpwardPan(view.y - e.deltaY);
  }
  if (x === view.x && y === view.y && zoom === view.zoom) return;
  if (!wheelFrame) wheelFrame = requestAnimationFrame(() => { wheelFrame = 0; applyView(); });
  if (!wheelIdleTimer) els.viewport.classList.add('wheeling-view');
  clearTimeout(wheelIdleTimer);
  wheelIdleTimer = setTimeout(stopWheelMotion, 140);
}

function stopWheelMotion() {
  clearTimeout(wheelIdleTimer);
  wheelIdleTimer = 0;
  els.viewport.classList.remove('wheeling-view');
}

const typing = (t) => t && (t.closest?.('textarea, input, select, [contenteditable="true"]'));

function onKeyDown(e) {
  const handle = e.target.closest?.('[data-line-point]');
  if (handle && (e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault(); e.stopImmediatePropagation(); removeLinePoint(handle); return;
  }
  if (curveDraft && !typing(e.target) && !e.ctrlKey && !e.altKey && !e.metaKey
      && (e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') && !e.target.closest?.('button')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Enter') finishCurveDraft();
    else {
      curveDraft.vertices.pop();
      if (curveDraft.vertices.length) paintCurveDraft();
      else cancelCurveDraft();
    }
    return;
  }
  if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target) && !spaceDown && $('#app').dataset.view !== 'graph' && !e.target.closest?.('button')) {
    spaceDown = true;
    els.viewport.classList.add('space');
    e.preventDefault();
  }
}
function onKeyUp(e) {
  if (e.code === 'Space') { spaceDown = false; els.viewport.classList.remove('space'); }
}

function onPaste(e) {
  if (e.defaultPrevented || typing(e.target) || !ws.board || ws.objectBusy
      || $('#app').dataset.view === 'graph' || document.querySelector('.modal-back')) return;
  const files = W.clipboardImages(e.clipboardData);
  if (files.length && selection.size === 1 && state.tool === 'select') {
    const selected = [...selection][0];
    if (W.findCard(selected)?.type === 'doc' && nodes.get(selected)?.ctrl?.pasteImages?.(files)) {
      e.preventDefault();
      return;
    }
  }
  const at = viewportCenterWorld();
  at.x = snapV(at.x); at.y = snapV(at.y);
  const text = e.clipboardData?.getData('text/plain')?.trim();
  if (!ws.syncedDraft && text?.startsWith(SYNC_REFERENCE)) {
    e.preventDefault();
    const syncId = text.slice(SYNC_REFERENCE.length);
    if (validSyncId(syncId)) pasteObjects(ws.path, at, { syncId });
    else toast(t('Referência de grupo sincronizado inválida.'), 'error');
    return;
  }
  if (!ws.syncedDraft && clipboard && (text === clipboard.marker || (!text && !files.length)
    || (clipboard.syncId && text?.startsWith('tela:objetos:')))) {
    e.preventDefault();
    pasteObjects(ws.path, at);
    return;
  }
  if (files.length) { e.preventDefault(); addImageFiles(files, at); return; }
  if (!text || text.startsWith('tela:objetos:') || text.startsWith(SYNC_REFERENCE)) return;
  e.preventDefault();
  const color = normalizeHex(text);
  if (color) createCard('hex-color', at, { body: color, edit: false });
  else {
    const url = /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? new URL(text) : null;
    if (url?.hostname && !url.username && !url.password) {
      createCard('bookmark', at, {
        body: url.hostname, props: { url: text, bookmarkPending: '1', previewRevision: uid('pv') }, edit: false,
      });
      void W.flush();
    } else createCard('note', at, { body: text, edit: false });
  }
}

// =============================================================== init

export function initCanvas() {
  els.viewport = $('#viewport');
  new ResizeObserver(([entry]) => {
    viewportWidth = entry.contentRect.width;
    viewportHeight = entry.contentRect.height;
    updateTextVisibility();
  }).observe(els.viewport);
  els.grid = $('#canvas-grid');
  els.world = $('#world');
  els.worldScale = $('#world-scale');
  els.banners = $('#banners-layer');
  els.groups = $('#groups-layer');
  els.cards = $('#cards-layer');
  els.links = $('#links-layer');
  els.arrows = $('#arrows');
  els.lineDraft = $('#line-draft');
  els.lineControls = $('#line-controls');
  els.lineGuide = h('p', { class: 'line-guide', role: 'status', hidden: true },
    t('Clique para marcar cada ponto. Enter ou duplo clique para concluir.'));
  els.formatGuide = h('p', { class: 'line-guide', role: 'status', hidden: true });
  els.viewport.append(els.lineGuide, els.formatGuide);
  if (FORMAT_TOOLS.eyedropper) {
    els.colorSampler = mountCanvasColor(els.viewport, api.sampleCanvasColor, (color) => {
      state.formatSource = { root: ws.root, color };
      updateFormatGuide();
    });
  }
  els.snapGuides = svg('svg', { class: 'snap-guides', 'aria-hidden': 'true' });
  els.viewport.append(els.snapGuides);
  buildSelBar();

  for (const type of ['pointerdown', 'click', 'dblclick']) {
    els.viewport.addEventListener(type, onFormatGesture, { capture: true });
  }
  els.viewport.addEventListener('pointerdown', onPointerDown);
  els.viewport.addEventListener('dblclick', onDblClick);
  els.viewport.addEventListener('wheel', onWheel, { passive: false });
  els.viewport.addEventListener('pointermove', moveCurveDraft);
  els.viewport.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;
    if (backgroundRightGesture && e.button === 2) { e.preventDefault(); return; }
    if (typing(e.target)) return;
    e.preventDefault();
    if (ws.objectBusy || state.tool !== 'select') return;
    const handle = e.target.closest('[data-line-point]');
    if (handle) {
      if (handle.dataset.endpoint === 'false') menu(handle, [{ label: t('Remover ponto'), run: () => removeLinePoint(handle) }]);
      return;
    }
    const card = e.target.closest('.card[data-id], [data-arrow]');
    if (!card) {
      showPasteMenu(e);
      return;
    }
    const control = e.target.closest('button, a, [role="button"], [role="separator"], .scroll-dots');
    if (control && !control.matches('.card-grip-top')
        && ['database', 'database-query', 'doc', 'code', 'table'].includes(card.dataset.type)) return;
    const id = card.dataset.id || card.dataset.arrow;
    if (!selection.has(id)) select([id]);
    cardActions(card);
  });
  els.viewport.addEventListener('dragover', (e) => e.preventDefault());
  els.viewport.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) { const p = screenToWorld(e.clientX, e.clientY); addImageFiles(files, { x: snapV(p.x), y: snapV(p.y) }); }
  });
  window.addEventListener('dragover', (event) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
    event.dataTransfer.dropEffect = 'none';
    event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('paste', onPaste);
  for (const event of ['copy', 'cut']) window.addEventListener(event, (e) => {
    if ($('#app').dataset.view === 'graph' || typing(e.target) || document.querySelector('.modal-back') || window.getSelection()?.toString()) return;
    const card = event === 'copy' && selection.size === 1 ? W.findCard([...selection][0]) : null;
    if (isImageCard(card) && card.props.src && !ws.objectBusy) {
      e.preventDefault();
      copyCardImage(card);
    } else setClipboard(event === 'cut', e);
  });
  window.addEventListener('resize', () => { updateBannerViewport(); updateSelBar(); });
  window.addEventListener('beforeunload', flushView);

  let startup = true;
  bus.on('board:opened', (board) => {
    if (state.formatSource && state.formatSource.root !== ws.root) clearFormatSource();
    cancelCurveDraft();
    stopViewAnimation();
    stopWheelMotion();
    flushView();
    const retained = switchScene(board);
    selection.clear();
    renderBoard();
    restoreView(startup);
    startup = false;
    bus.emit('selection:changed', selection);
    if (retained) {
      const scene = activeScene;
      requestAnimationFrame(() => {
        if (scene !== activeScene) return;
        for (const node of nodes.values()) if (node.def.plugin === 'core') node.ctrl?.resume?.();
      });
    }
  });
  bus.on('synced:editing', () => setTool('select'));
  bus.on('synced:finished', (id) => {
    select([id]);
    nodes.get(id)?.el.querySelector('.synced-edit')?.focus({ preventScroll: true });
  });
  bus.on('tabs:changed', pruneScenes);
  bus.on('board:changed', () => renderBoard());
  bus.on('database:reveal', async ({ path, id }) => {
    try {
      await W.openBoard(path, { existingOnly: true });
      if (!W.findCard(id)) throw new Error(t('A base de origem não está disponível.'));
      select([id]);
      centerOn(id);
    } catch (error) { toast(error.message || String(error), 'error'); }
  });
  bus.on('objects:busy', (busy) => { els.viewport.inert = busy; updateSelBar(); });
  bus.on('board:icon-changed', refreshBannerIcons);
  bus.on('settings:changed', () => { refreshBannerIcons(); applyView(); });
  bus.on('registry:changed', () => { if (ws.board) { /* novos tipos valem na próxima abertura de board */ } });
  setTool('select');
}
