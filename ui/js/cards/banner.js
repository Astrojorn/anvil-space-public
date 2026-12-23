import { t } from '../i18n.js';
import { clamp } from '../core/util.js';
import { cropPixels, readImageCrop } from './image-crop.js';
import { assetPoster } from './asset-poster.js';
import { motionPreview } from './motion-preview.js';

const SAMPLE_WIDTH = 32;
const SAMPLE_HEIGHT = 25;
const STOP_HEIGHT = 5;
const EDGE_WIDTH = 3;
const CENTER = [.5, .5];

function geometryFor(target, { w, h, props }) {
  const area = cropPixels(target, readImageCrop(props.crop) || undefined);
  const scale = Math.max(w / area.w, h / area.h);
  const extra = [Math.max(0, area.w * scale - w), Math.max(0, area.h * scale - h)];
  return { area, w, h, scale, extra };
}

function fit(target, card) {
  const geometry = geometryFor(target, card);
  const { scale } = geometry;
  target.style.width = `${target.naturalWidth * scale}px`;
  target.style.height = `${target.naturalHeight * scale}px`;
  return geometry;
}

// Match precisely the area that cover scaling and manual positioning reveal.
export function visibleBannerCrop(img, card) {
  const { area, scale, extra, w, h } = geometryFor(img, card);
  const [x, y] = positionOf(card);
  const left = area.x + extra[0] * x / scale;
  const top = area.y + extra[1] * y / scale;
  return [left / img.naturalWidth, top / img.naturalHeight,
    (left + w / scale) / img.naturalWidth, (top + h / scale) / img.naturalHeight]
    .map(value => clamp(value, 0, 1));
}

function placeImage(target, { area, scale, extra }, [x, y]) {
  target.style.transform = `translate(${-(area.x * scale + x * extra[0])}px, ${-(area.y * scale + y * extra[1])}px)`;
}

function positionOf(card) {
  const values = String(card.props.bannerPosition || '').split(',').map(Number);
  return values.length === 2 && values.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
    ? values : CENTER;
}

function sampleSource(img) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 384 / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { canvas, x: canvas.width / img.naturalWidth, y: canvas.height / img.naturalHeight };
  } catch { return null; }
}

function sidePalette(pixels, fromRight) {
  const edge = [];
  const accent = [];
  for (let top = 0; top < SAMPLE_HEIGHT; top += STOP_HEIGHT) {
    const nearby = [0, 0, 0];
    const colored = [0, 0, 0];
    let edgeWeight = 0, colorWeight = 0, visibleWeight = 0;
    for (let y = top; y < top + STOP_HEIGHT; y++) {
      for (let offset = 0; offset < SAMPLE_WIDTH / 2; offset++) {
        const x = fromRight ? SAMPLE_WIDTH - 1 - offset : offset;
        const i = (y * SAMPLE_WIDTH + x) * 4;
        const alpha = pixels[i + 3] / 255;
        const chroma = (Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
          - Math.min(pixels[i], pixels[i + 1], pixels[i + 2])) / 255;
        const proximity = alpha / (1 + offset * .16);
        const weight = proximity * chroma ** 2;
        visibleWeight += proximity;
        colorWeight += weight;
        if (offset < EDGE_WIDTH) edgeWeight += alpha;
        for (let channel = 0; channel < 3; channel++) {
          if (offset < EDGE_WIDTH) nearby[channel] += pixels[i + channel] * alpha;
          colored[channel] += pixels[i + channel] * weight;
        }
      }
    }
    const border = nearby.map((channel) => edgeWeight ? channel / edgeWeight : 0);
    const strength = visibleWeight ? Math.min(.72, 3 * colorWeight / visibleWeight) : 0;
    const base = border.map((channel, i) => colorWeight
      ? channel * (1 - strength) + colored[i] * strength / colorWeight : channel);
    const luma = .213 * base[0] + .715 * base[1] + .072 * base[2];
    const vivid = base.map((channel) => clamp((luma + (channel - luma) * 1.38) * (1 + strength * .19), 0, 255));
    const alpha = edgeWeight / (EDGE_WIDTH * STOP_HEIGHT);
    const colorAlpha = Math.max(alpha, strength * visibleWeight / (STOP_HEIGHT * 8));
    const position = (top + STOP_HEIGHT / 2) / SAMPLE_HEIGHT * 100;
    const stop = (color, opacity) => `rgb(${color.map(Math.round).join(' ')} / ${Math.min(1, opacity)}) ${position}%`;
    edge.push(stop(border, alpha));
    accent.push(stop(vivid, colorAlpha));
  }
  return { edge: `linear-gradient(to bottom, ${edge.join(', ')})`, accent: `linear-gradient(to bottom, ${accent.join(', ')})` };
}

function paletteSampler() {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return () => [];

  return (source, left, top, width, height) => {
    try {
      ctx.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      ctx.drawImage(source.canvas, left * source.x, top * source.y, width * source.x, height * source.y,
        0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const pixels = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
      return [sidePalette(pixels, false), sidePalette(pixels, true)];
    } catch { return []; }
  };
}

export const banner = {
  type: 'banner', label: t('Banner'), icon: 'banner', size: { w: 288, h: 192 },
  minSize: { w: 48, h: 48 }, maxSize: { h: 320 },
  mount(el, _, ctx) {
    const { h, icon } = ctx;
    const img = h('img', { class: 'img banner-image', alt: '', draggable: 'false', hidden: true });
    const still = h('img', { class: 'img banner-poster', alt: '', draggable: 'false', hidden: true });
    const poster = assetPoster(still, img, ctx.requestAssetPoster, () => { layout(); status.textContent = ''; });
    const imageWindow = h('div', { class: 'image-window' }, img);
    const motion = motionPreview(img, layout);
    const status = h('div', { class: 'banner-status' });
    const handle = h('button', {
      type: 'button', class: 'banner-reframe', 'data-no-drag': '', 'aria-label': t('Reposicionar imagem do banner'),
      'aria-pressed': 'false', title: t('Reposicionar imagem do banner'), html: icon('reframe', 16), hidden: true,
    });
    el.append(imageWindow, status);
    if (!ctx.bannerReadOnly) el.append(
      h('span', { class: 'banner-edit-hint', 'aria-hidden': 'true' }, t('Duplo clique para editar')), handle);

    let lease, assetPath, geometry, sample, gesture;
    let paintFrame = 0;
    let revision = 0;
    let reframing = false;
    let draggedHandle = false;
    let loadError = false;
    let samplePalette;

    function setReframing(active) {
      reframing = active;
      handle.setAttribute('aria-pressed', String(active));
      el.classList.toggle('banner-reframing', active);
    }

    function layout() {
      if (!img.naturalWidth || !samplePalette) {
        if (!still.hidden && still.naturalWidth) placeImage(still, fit(still, ctx.card), positionOf(ctx.card));
        return;
      }
      geometry = fit(img, ctx.card);
      if (motion.element.parentElement) {
        motion.element.style.width = img.style.width;
        motion.element.style.height = img.style.height;
      }
      handle.disabled = geometry.extra.every((px) => px < .01);
      if (handle.disabled) setReframing(false);
      paint();
    }

    function paint() {
      if (!geometry) return;
      const position = gesture?.position || positionOf(ctx.card);
      placeImage(img, geometry, position);
      if (motion.element.parentElement) placeImage(motion.element, geometry, position);
      if (!sample || paintFrame) return;
      paintFrame = requestAnimationFrame(() => {
        paintFrame = 0;
        if (!geometry || !sample) return;
        const { area, w, h, scale, extra } = geometry;
        const [x, y] = gesture?.position || positionOf(ctx.card);
        ctx.setBannerPalette(samplePalette(sample, area.x + x * extra[0] / scale,
          area.y + y * extra[1] / scale, w / scale, h / scale));
      });
    }

    function shift(position, delta) {
      return position.map((value, i) => geometry.extra[i] < .01
        ? value : clamp(value - delta[i] / geometry.extra[i], 0, 1));
    }

    function save(position) {
      const next = position.map((value) => Number(value.toFixed(6)));
      if (next.every((value, i) => value === positionOf(ctx.card)[i])) { paint(); return; }
      ctx.setProp('bannerPosition', next.every((value) => value === .5) ? '' : next.join(','));
      ctx.commit('reposicionar imagem do banner');
      paint();
    }

    function editingAllowed() {
      return geometry && !handle.disabled && !ctx.workspace.ws.objectBusy
        && el.closest('#viewport')?.dataset.tool === 'select';
    }

    function startDrag(event) {
      const direct = event.currentTarget === handle;
      if (direct) draggedHandle = false;
      if (event.button !== 0 || gesture || (!direct && !reframing) || !editingAllowed()) return;
      event.preventDefault();
      event.stopPropagation();
      handle.focus({ preventScroll: true });
      const bounds = el.getBoundingClientRect();
      const original = positionOf(ctx.card);
      gesture = { id: event.pointerId, target: event.currentTarget, original, position: original,
        x: event.clientX, y: event.clientY, scale: [bounds.width / geometry.w, bounds.height / geometry.h] };
      event.currentTarget.setPointerCapture(event.pointerId);
    }

    function moveDrag(event) {
      if (event.pointerId !== gesture?.id) return;
      const x = event.clientX - gesture.x, y = event.clientY - gesture.y;
      gesture.moved ||= Math.hypot(x, y) >= 3;
      if (!gesture.moved) return;
      el.classList.add('banner-reframe-dragging');
      gesture.position = shift(gesture.original, [x / gesture.scale[0], y / gesture.scale[1]]);
      paint();
    }

    function finishDrag(cancel = false) {
      if (!gesture) return;
      const { id, target, moved, position } = gesture;
      gesture = null;
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
      el.classList.remove('banner-reframe-dragging');
      if (moved && target === handle) draggedHandle = true;
      if (moved && !cancel && editingAllowed()) save(position);
      else paint();
    }

    for (const target of [handle, imageWindow]) {
      target.addEventListener('pointerdown', startDrag);
      target.addEventListener('pointermove', moveDrag);
      target.addEventListener('pointerup', (event) => {
        if (event.pointerId === gesture?.id) { moveDrag(event); finishDrag(); }
      });
      target.addEventListener('lostpointercapture', (event) => {
        if (event.pointerId === gesture?.id) finishDrag(true);
      });
    }
    imageWindow.addEventListener('dblclick', (event) => { if (reframing) event.stopPropagation(); });
    handle.addEventListener('click', (event) => {
      if ((!draggedHandle || event.detail === 0) && editingAllowed()) setReframing(!reframing);
    });
    handle.addEventListener('blur', () => { finishDrag(true); setReframing(false); });
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && (reframing || gesture)) {
        event.stopPropagation();
        finishDrag(true);
        setReframing(false);
        return;
      }
      const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const y = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if ((!x && !y) || !editingAllowed()) return;
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 48 : 16;
      save(shift(positionOf(ctx.card), [x * step, y * step]));
    });

    function clearImage() {
      geometry = sample = samplePalette = null;
      finishDrag(true);
      setReframing(false);
      cancelAnimationFrame(paintFrame);
      paintFrame = 0;
      img.onload = img.onerror = null;
      img.hidden = handle.hidden = true;
      img.removeAttribute('src');
      poster.clear();
      motion.clear();
      lease?.release();
      lease = null;
      ctx.setBannerPalette();
    }

    async function load(src, acquired) {
      const request = ++revision;
      clearImage();
      loadError = false;
      status.textContent = src ? t('Carregando banner…') : t('Imagem indisponível');
      if (!src) return;
      poster.load(src);
      function failed() {
        if (request !== revision) return;
        clearImage();
        loadError = true;
        status.textContent = t('Não foi possível carregar a imagem do banner');
      }
      try {
        const asset = acquired || await ctx.acquireBannerAsset(src);
        if (request !== revision) { asset.release(); return; }
        lease = asset;
        img.onload = () => {
          if (request !== revision) return;
          poster.clear();
          samplePalette = paletteSampler();
          layout();
          img.hidden = handle.hidden = false;
          status.textContent = '';
          // Uma amostra leve serve ao arraste e ao redimensionamento, inclusive em imagens animadas.
          sample = sampleSource(img);
          paint();
          motion.load(asset);
        };
        img.onerror = failed;
        img.src = asset.url;
      } catch { failed(); }
    }

    const ctrl = {
      update() {
        const src = ctx.card.props.src || '';
        if (src === assetPath) layout();
        else { assetPath = src; load(src); }
      },
      resized: layout,
      async resume() {
        if (!lease) { if (loadError) load(assetPath); return; }
        const turn = revision;
        try {
          const asset = await ctx.acquireBannerAsset(assetPath);
          if (turn !== revision || asset.url === lease?.url) asset.release();
          else load(assetPath, asset);
        } catch {
          if (turn !== revision) return;
          clearImage();
          loadError = true;
          status.textContent = t('Não foi possível carregar a imagem do banner');
        }
      },
      destroy() { revision++; clearImage(); },
    };
    ctrl.update();
    return ctrl;
  },
};
