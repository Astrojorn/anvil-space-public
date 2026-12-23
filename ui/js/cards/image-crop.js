import { t } from '../i18n.js';
import { clamp, h } from '../core/util.js';
import { modal } from '../dialogs.js';

export async function clipboardImagePng(blob, crop) {
  const edges = readImageCrop(crop);
  if (blob.type === 'image/png' && !edges && blob.size >= 24) {
    const header = new DataView(await blob.slice(16, 24).arrayBuffer());
    const width = header.getUint32(0), height = header.getUint32(4);
    if (width <= 8192 && height <= 8192 && width * height <= 24_000_000) return blob;
  }
  const image = await createImageBitmap(blob);
  try {
    const [left, top, right, bottom] = edges || FULL_IMAGE;
    const width = (right - left) * image.width, height = (bottom - top) * image.height;
    const scale = Math.min(1, 8192 / width, 8192 / height, Math.sqrt(24_000_000 / (width * height)));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    canvas.getContext('2d').drawImage(image, left * image.width, top * image.height, width, height, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: 'image/png' });
  } finally {
    image.close();
  }
}

export const IMAGE_FRAME_MAT = 8;
export const imageInset = (type) => type === 'image-frame' ? 2 + IMAGE_FRAME_MAT : 1;
export const imageFrameHeader = ({ type, props }) => type === 'image-frame' && props.imageTitle?.trim() ? 34 : 0;

const FULL_IMAGE = [0, 0, 1, 1];
const CORNERS = [t('superior esquerdo'), t('superior direito'), t('inferior esquerdo'), t('inferior direito')];

export function readImageCrop(value) {
  const edges = String(value || '').split(',').map(Number);
  if (edges.length !== 4 || edges.some((edge) => !Number.isFinite(edge) || edge < 0 || edge > 1)) return null;
  const [left, top, right, bottom] = edges;
  if (right <= left || bottom <= top || edges.every((edge, i) => edge === FULL_IMAGE[i])) return null;
  return edges;
}

export function cropPixels(img, edges = FULL_IMAGE) {
  const [left, top, right, bottom] = edges;
  return {
    x: left * img.naturalWidth,
    y: top * img.naturalHeight,
    w: (right - left) * img.naturalWidth,
    h: (bottom - top) * img.naturalHeight,
  };
}

export function layoutImageClip(clip, img, crop, boxRatio) {
  const edges = readImageCrop(crop);
  clip.classList.toggle('is-cropped', Boolean(edges));
  if (!edges) return;
  const [left, top, right, bottom] = edges;
  const w = right - left, h = bottom - top;
  const relativeRatio = w * img.naturalWidth / (h * img.naturalHeight * boxRatio);
  clip.style.setProperty('--crop-width', `${Math.min(100, relativeRatio * 100)}%`);
  clip.style.setProperty('--crop-height', `${Math.min(100, 100 / relativeRatio)}%`);
  clip.style.setProperty('--image-width', `${100 / w}%`);
  clip.style.setProperty('--image-height', `${100 / h}%`);
  clip.style.setProperty('--image-left', `${-left / w * 100}%`);
  clip.style.setProperty('--image-top', `${-top / h * 100}%`);
}

export function resizeForImageCrop(card, value, img, minSize) {
  const padding = 2 * imageInset(card.type);
  const header = imageFrameHeader(card);
  const available = [Math.max(1, card.w - padding), Math.max(1, card.h - padding - header)];
  const saved = String(card.props.cropBaseSize || '').split(',').map(Number);
  const hasBase = saved.length === 2 && saved.every((side) => Number.isFinite(side) && side > 0);
  let [w, h] = available;
  if (value) {
    const previous = cropPixels(img, (hasBase && readImageCrop(card.props.crop)) || FULL_IMAGE);
    const next = cropPixels(img, readImageCrop(value));
    const scale = Math.min(w / previous.w, h / previous.h);
    w = next.w * scale;
    h = next.h * scale;
    if (!hasBase) card.props.cropBaseSize = available.join(',');
  } else {
    if (hasBase) [w, h] = saved;
    delete card.props.cropBaseSize;
  }
  card.w = Math.max(minSize.w, Math.round(w) + padding);
  card.h = Math.max(minSize.h, Math.round(h) + padding) + header;
}

export async function editImageCrop(asset, savedCrop, apply, bannerCrop = null, replace = null) {
  let lease, saving = false;
  const dialog = modal({ title: bannerCrop ? t('Recortar banner') : t('Recortar imagem'), wide: true,
    className: bannerCrop ? 'crop-dialog banner-crop' : 'crop-dialog', canClose: () => !saving,
    onClose() { lease?.release(); } });
  const status = h('p', { class: 'crop-status', role: 'status' }, t('Carregando imagem…'));
  const cancel = h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar'));
  const change = replace && h('button', { class: 'btn crop-change', disabled: true, onClick: () => load(replace()) },
    t('Trocar imagem do banner'));
  dialog.body.append(status, h('div', { class: 'modal-actions' }, ...(change ? [change] : []), cancel));
  cancel.focus();

  async function load(source) {
    if (change) change.disabled = true;
    let next;
    try {
      next = await source;
      if (!next) return;
      const img = h('img', { alt: t('Imagem original'), draggable: 'false', src: next.url });
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw new Error();
      if (!dialog.el.isConnected) return;
      lease?.release();
      lease = next;
      next = null;
      status.textContent = '';
      mountCrop(dialog, img, cancel, change, status, lease.store ? '' : savedCrop, bannerCrop, !!lease.store,
        async value => {
          if (saving) return;
          saving = true;
          dialog.body.inert = true;
          try {
            await apply(value, img, lease.store);
            saving = false;
            dialog.close();
          } catch (error) {
            status.textContent = error.message || String(error);
          } finally {
            saving = false;
            dialog.body.inert = false;
          }
        });
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      next?.release();
      if (change) change.disabled = false;
    }
  }
  await load(asset);
}

function mountCrop(dialog, img, cancel, change, status, savedCrop, bannerCrop, replacing, apply) {
  const initial = bannerCrop ? bannerCrop(img, replacing) : readImageCrop(savedCrop) || [...FULL_IMAGE];
  const original = bannerCrop ? bannerCrop(img, true) : FULL_IMAGE;
  const ratio = (original[2] - original[0]) / (original[3] - original[1]);
  let edges = [...initial];
  let restored = false;
  let gesture;
  const minX = Math.max(1 / img.naturalWidth, .0001), minY = Math.max(1 / img.naturalHeight, .0001);
  const instructions = h('p', { id: 'crop-instructions', class: 'crop-status' },
    bannerCrop ? t('Arraste o recorte para mover. Use os cantos para ajustar o tamanho.') :
    t('Arraste para selecionar a área que quer manter. Ajuste pelos cantos ou use as setas com um canto em foco.'));
  const shade = h('div', { class: 'crop-shade', 'aria-hidden': 'true' });
  const handles = CORNERS.map((corner, index) => h('button', {
    type: 'button', class: 'crop-handle', dataset: { corner: index }, 'aria-label': t('Ajustar canto {corner}', { corner }),
    onKeydown(event) {
      const step = event.shiftKey ? .05 : .01;
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if (!dx && !dy) return;
      event.preventDefault();
      adjustCorner(index, edges[index % 2 ? 2 : 0] + dx * step, edges[index >= 2 ? 3 : 1] + dy * step);
    },
  }));
  const stage = h('div', { class: 'crop-stage' }, img, h('div', { class: 'crop-mask' }, shade), ...handles);
  stage.style.setProperty('--crop-aspect', img.naturalWidth / img.naturalHeight);
  const rulerX = h('div', { class: 'crop-ruler horizontal', 'aria-hidden': 'true' }, h('span'));
  const rulerY = h('div', { class: 'crop-ruler vertical', 'aria-hidden': 'true' }, h('span'));
  const size = h('strong', { class: 'crop-dimensions', role: 'status' });
  if (bannerCrop) stage.append(rulerX, rulerY);
  const reset = h('button', { class: 'btn crop-reset', onClick: () => {
    edges = [...original];
    restored = true;
    render();
  } }, t('Restaurar original'));
  const save = h('button', { class: 'btn primary', onClick: () => {
    if (bannerCrop && !replacing && !restored && edges.every((edge, i) => edge === initial[i])) {
      dialog.close();
      return;
    }
    const value = readImageCrop(edges.join(',')) && !restored ? edges.map(edge => Number(edge.toFixed(8))).join(',') : '';
    const defaultFrame = replacing && edges.every((edge, i) => edge === original[i]);
    apply(!defaultFrame && readImageCrop(value) ? value : '');
  } }, replacing ? t('Aplicar banner') : t('Aplicar recorte'));

  function render() {
    const [left, top, right, bottom] = edges;
    Object.assign(shade.style, {
      left: `${left * 100}%`, top: `${top * 100}%`,
      width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
    });
    for (const [i, handle] of handles.entries()) {
      handle.style.left = `${(i % 2 ? right : left) * 100}%`;
      handle.style.top = `${(i >= 2 ? bottom : top) * 100}%`;
    }
    reset.disabled = edges.every((edge, i) => edge === original[i]) && !(bannerCrop && savedCrop && !restored);
    if (bannerCrop) {
      const pixels = cropPixels(img, edges);
      const width = Math.max(1, Math.round(pixels.w)), height = Math.max(1, Math.round(pixels.h));
      size.textContent = width + ' × ' + height + ' px';
      rulerX.style.left = shade.style.left;
      rulerX.style.width = shade.style.width;
      rulerY.style.top = shade.style.top;
      rulerY.style.height = shade.style.height;
      rulerX.firstChild.textContent = width + ' px';
      rulerY.firstChild.textContent = height + ' px';
    }
  }

  function adjustCorner(index, x, y) {
    const right = index % 2 === 1, bottom = index >= 2;
    restored = false;
    if (bannerCrop) {
      const ox = edges[right ? 0 : 2], oy = edges[bottom ? 1 : 3];
      const dx = (x - ox) * (right ? 1 : -1), dy = (y - oy) * (bottom ? 1 : -1);
      const previous = edges[3] - edges[1];
      const desired = Math.abs(dx / ratio - previous) > Math.abs(dy - previous) ? dx / ratio : dy;
      const limit = Math.min((right ? 1 - ox : ox) / ratio, bottom ? 1 - oy : oy);
      const height = clamp(desired, Math.min(limit, Math.max(minX / ratio, minY)), limit);
      edges[right ? 2 : 0] = ox + (right ? 1 : -1) * height * ratio;
      edges[bottom ? 3 : 1] = oy + (bottom ? 1 : -1) * height;
      edges = edges.map(edge => clamp(edge, 0, 1));
      render();
      return;
    }
    edges[right ? 2 : 0] = right ? clamp(x, edges[0] + minX, 1) : clamp(x, 0, edges[2] - minX);
    edges[bottom ? 3 : 1] = bottom ? clamp(y, edges[1] + minY, 1) : clamp(y, 0, edges[3] - minY);
    render();
  }

  function point(event) {
    const bounds = stage.getBoundingClientRect();
    return { x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1) };
  }

  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || gesture) return;
    const handle = event.target.closest('.crop-handle');
    handle?.focus();
    event.preventDefault();
    gesture = { pointer: event.pointerId, corner: handle ? Number(handle.dataset.corner) : null,
      start: point(event), original: [...edges], restored };
    if (bannerCrop && !handle) {
      const { x, y } = gesture.start;
      gesture.pan = x >= edges[0] && x <= edges[2] && y >= edges[1] && y <= edges[3];
      stage.classList.toggle('moving', gesture.pan);
    }
    stage.setPointerCapture(event.pointerId);
  });
  function move(event) {
    if (gesture?.pointer !== event.pointerId) return;
    const { x, y } = point(event);
    if (gesture.corner !== null) {
      adjustCorner(gesture.corner, x, y);
      return;
    }
    const { x: fromX, y: fromY } = gesture.start;
    if (bannerCrop) {
      const [left, top, right, bottom] = gesture.original;
      if (gesture.pan) {
        const dx = clamp(x - fromX, -left, 1 - right), dy = clamp(y - fromY, -top, 1 - bottom);
        edges = [left + dx, top + dy, right + dx, bottom + dy];
        if (dx || dy) restored = false;
        render();
      } else if (Math.abs(x - fromX) >= minX && Math.abs(y - fromY) >= minY) {
        edges = [fromX, fromY, fromX, fromY];
        adjustCorner(Number(x > fromX) + 2 * Number(y > fromY), x, y);
      }
      return;
    }
    if (Math.abs(x - fromX) < minX || Math.abs(y - fromY) < minY) return;
    restored = false;
    edges = [Math.min(x, fromX), Math.min(y, fromY), Math.max(x, fromX), Math.max(y, fromY)];
    render();
  }
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    move(event);
    stage.classList.remove('moving');
    gesture = null;
  });
  stage.addEventListener('lostpointercapture', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    stage.classList.remove('moving');
    restored = gesture.restored;
    edges = gesture.original;
    gesture = null;
    render();
  });

  dialog.el.setAttribute('aria-describedby', instructions.id);
  const header = bannerCrop ? h('div', { class: 'crop-measures' },
    h('span', {}, t('Imagem original'), ' · ', img.naturalWidth + ' × ' + img.naturalHeight + ' px'),
    size) : instructions;
  dialog.body.replaceChildren(header, h('div', { class: 'crop-preview' }, stage),
    status, h('div', { class: 'modal-actions crop-actions' }, change, reset, cancel, save));
  if (bannerCrop) header.after(instructions);
  render();
  handles[0].focus({ preventScroll: true });
}
