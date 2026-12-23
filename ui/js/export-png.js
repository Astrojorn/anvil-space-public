import { t } from './i18n.js';
import { fileToBase64 } from './core/util.js';
import { applyStyle, selectedStyle } from './core/themes.js';
import { worldLinePoints } from './core/lines.js';

const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';
const excluded = [
  '#line-editor', '.resize', '.shape-resize', '.banner-reframe', '.image-expand', '.divider-toggle',
  '.synced-edit', '.card-grip-top', '.card-grip-left', '.outline-doc-tail', '.scroll-dots',
  '.card-lock', '.doc-actions', '.code-card-actions', '.bookmark-actions', '.db-control', '.db-context-action', '.table-control', 'script', 'iframe', 'object', 'embed', 'video',
].join(',');
let styles;

function exportBounds(cards) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  function add(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  for (const card of cards) {
    if (card.type === 'arrow') {
      for (const point of worldLinePoints(card, (id) => byId.get(id))) add(point.x, point.y);
    } else {
      add(card.x, card.y);
      add(card.x + card.w, card.y + card.h);
    }
  }
  if (!Number.isFinite(minX)) return { left: 0, top: 0, width: 800, height: 460 };
  const pad = 36;
  const left = Math.floor(minX - pad), top = Math.floor(minY - pad);
  return { left, top, width: Math.max(96, Math.ceil(maxX - left + pad)), height: Math.max(96, Math.ceil(maxY - top + pad)) };
}

function exportStyles() {
  return styles ||= Promise.all(['app.css', 'database.css', 'activity.css'].map(async (name) => {
    const response = await fetch(new URL('../css/' + name, import.meta.url));
    if (!response.ok) throw new Error(t('Não foi possível preparar o visual da página.'));
    return response.text();
  })).then((sources) => sources.join('\n')).catch((error) => { styles = null; throw error; });
}

async function freezeImage(original, clone) {
  clone.removeAttribute('loading');
  clone.removeAttribute('srcset');
  const src = original.currentSrc || original.getAttribute('src') || '';
  if (!src || original.hidden) { clone.removeAttribute('src'); return; }
  // A data URL can be serialized directly. Local Blob URLs must be converted
  // because the SVG image renderer cannot fetch subresources.
  if (/^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml)[;,]/i.test(src)) {
    clone.setAttribute('src', src);
    return;
  }
  try {
    if (!original.complete || !original.naturalWidth) throw new Error(t('Imagem indisponível.'));
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2400 / Math.max(original.naturalWidth, original.naturalHeight));
    canvas.width = Math.max(1, Math.round(original.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(original.naturalHeight * scale));
    canvas.getContext('2d').drawImage(original, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error(t('Imagem indisponível.'));
    clone.setAttribute('src', 'data:image/png;base64,' + await fileToBase64(blob));
  } catch { clone.removeAttribute('src'); }
}

async function cloneScene(world) {
  const copy = world.cloneNode(true);
  const originals = world.querySelectorAll('img, input, textarea, select');
  const controls = copy.querySelectorAll('img, input, textarea, select');
  for (const [i, source] of originals.entries()) {
    const node = controls[i];
    if (source instanceof HTMLImageElement) await freezeImage(source, node);
    else if (source instanceof HTMLInputElement) {
      node.setAttribute('value', source.value);
      node.toggleAttribute('checked', source.checked);
    } else if (source instanceof HTMLTextAreaElement) {
      node.textContent = source.value;
    } else {
      Array.from(node.options).forEach((option) => option.toggleAttribute('selected', option.value === source.value));
    }
  }
  copy.querySelectorAll('.table-shell').forEach((table) => table.classList.add('table-export'));
  copy.querySelectorAll(excluded).forEach((element) => element.remove());
  copy.querySelectorAll('.table-cell-editor').forEach((editor) => {
    const view = editor.previousElementSibling;
    view.hidden = false;
    view.textContent = editor.textContent;
    editor.remove();
  });
  copy.querySelectorAll('.selected, .flash, .card-cut, .drop-folder').forEach((element) => {
    element.classList.remove('selected', 'flash', 'card-cut', 'drop-folder');
  });
  return copy;
}

export async function pageImage(board, world, settings, { background = 'grid', mime = 'image/png' } = {}) {
  if (!board || !world) throw new Error(t('Abra uma página para exportar.'));
  // The bounds come from card geometry. A banner or an infinite divider can
  // fill those bounds, but the decorative band never participates in measuring.
  const { left, top, width, height } = exportBounds(board.cards);
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(top) || Math.max(width, height) > 16_000_000) {
    throw new Error(t('Os objetos estão distantes demais para compor uma única imagem.'));
  }
  const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(24_000_000 / (width * height)));
  const scene = await cloneScene(world);
  const transparent = background === 'transparent';
  const svg = document.createElementNS(SVG, 'svg');
  const pixels = { w: Math.max(1, Math.floor(width * scale)), h: Math.max(1, Math.floor(height * scale)) };
  svg.setAttribute('width', pixels.w);
  svg.setAttribute('height', pixels.h);
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  const foreign = document.createElementNS(SVG, 'foreignObject');
  foreign.setAttribute('width', width);
  foreign.setAttribute('height', height);
  const sheet = document.createElementNS(HTML, 'div');
  sheet.id = 'viewport';
  applyStyle(sheet, selectedStyle(settings), document.documentElement.dataset.theme === 'light');
  sheet.dataset.tool = 'select';
  Object.assign(sheet.style, {
    position: 'relative', inset: 'auto', width: width + 'px', height: height + 'px',
    overflow: 'hidden', color: 'var(--text)', background: transparent ? 'transparent' : 'var(--bg)',
    font: getComputedStyle(document.body).font,
  });
  const style = document.createElementNS(HTML, 'style');
  style.textContent = await exportStyles();
  sheet.append(style);
  if (!transparent) {
    const grid = document.createElementNS(HTML, 'div');
    grid.id = 'canvas-grid';
    const step = Number(settings.grid) || 24;
    grid.style.setProperty('--gs', step + 'px');
    grid.style.backgroundPosition = ((-left - step / 2) % step) + 'px ' + ((-top - step / 2) % step) + 'px';
    sheet.append(grid);
  }
  scene.style.zoom = '1';
  scene.style.left = -left + 'px';
  scene.style.top = -top + 'px';
  scene.style.setProperty('--canvas-zoom', '1');
  const bands = scene.querySelector('#banners-layer');
  bands?.style.setProperty('--banner-view-left', left + 'px');
  bands?.style.setProperty('--banner-view-width', width + 'px');
  sheet.append(scene);
  foreign.append(sheet);
  svg.append(foreign);

  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = pixels.w; canvas.height = pixels.h;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, mime === 'image/webp' ? 0.94 : undefined));
  if (blob?.type !== mime) throw new Error(t('Não foi possível gerar a imagem no formato escolhido.'));
  return blob;
}
