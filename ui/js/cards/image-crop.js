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

export async function editImageCrop(asset, savedCrop, apply) {
  let lease;
  const dialog = modal({ title: t('Recortar imagem'), wide: true, className: 'crop-dialog',
    onClose() { lease?.release(); } });
  const status = h('p', { class: 'crop-status', role: 'status' }, t('Carregando imagem…'));
  const cancel = h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar'));
  dialog.body.append(status, h('div', { class: 'modal-actions' }, cancel));
  cancel.focus();

  const img = h('img', { alt: t('Imagem original'), draggable: 'false' });
  try {
    lease = await asset;
    if (!dialog.el.isConnected) { lease.release(); return; }
    img.src = lease.url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error();
  } catch {
    status.textContent = t('Não foi possível abrir a imagem.');
    return;
  }
  if (!dialog.el.isConnected) return;

  let edges = readImageCrop(savedCrop) || [...FULL_IMAGE];
  let gesture;
  const minX = Math.max(1 / img.naturalWidth, .0001), minY = Math.max(1 / img.naturalHeight, .0001);
  const instructions = h('p', { id: 'crop-instructions', class: 'crop-status' },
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
  const reset = h('button', { class: 'btn crop-reset', onClick: () => { edges = [...FULL_IMAGE]; render(); } }, t('Restaurar original'));
  const save = h('button', { class: 'btn primary', onClick: () => {
    const value = readImageCrop(edges.join(',')) ? edges.map((edge) => Number(edge.toFixed(6))).join(',') : '';
    apply(readImageCrop(value) ? value : '', img);
    dialog.close();
  } }, t('Aplicar recorte'));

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
    reset.disabled = edges.every((edge, i) => edge === FULL_IMAGE[i]);
  }

  function adjustCorner(index, x, y) {
    const right = index % 2 === 1, bottom = index >= 2;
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
      start: point(event), original: [...edges] };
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
    if (Math.abs(x - fromX) < minX || Math.abs(y - fromY) < minY) return;
    edges = [Math.min(x, fromX), Math.min(y, fromY), Math.max(x, fromX), Math.max(y, fromY)];
    render();
  }
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    move(event);
    gesture = null;
  });
  stage.addEventListener('lostpointercapture', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    edges = gesture.original;
    gesture = null;
    render();
  });

  dialog.el.setAttribute('aria-describedby', instructions.id);
  dialog.body.replaceChildren(instructions, h('div', { class: 'crop-preview' }, stage),
    h('div', { class: 'modal-actions crop-actions' }, reset, cancel, save));
  render();
  handles[0].focus({ preventScroll: true });
}
