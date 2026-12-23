import { t } from '../i18n.js';
import { h, icon } from '../core/util.js';
import { askText, modal } from '../dialogs.js';
import * as W from '../core/workspace.js';
import { assetPoster } from './asset-poster.js';
import { motionPreview } from './motion-preview.js';
import { cropPixels, imageFrameHeader, imageInset, IMAGE_FRAME_MAT, layoutImageClip, readImageCrop } from './image-crop.js';

export function setImageFrameTitle(card, title) {
  if (W.ws.objectBusy || W.findCard(card.id) !== card || card.type !== 'image-frame') return;
  if (title === (card.props.imageTitle || '')) return;
  const previousHeader = imageFrameHeader(card);
  if (title) card.props.imageTitle = title;
  else delete card.props.imageTitle;
  card.h += imageFrameHeader(card) - previousHeader;
  W.commit(title ? 'editar título da moldura' : 'remover título da moldura');
}

export async function editImageFrameTitle(card, opener) {
  const title = await askText(t('Título da moldura'), {
    initial: card.props.imageTitle || '', placeholder: t('Digite um título'), okLabel: t('Salvar'),
  });
  if (title !== null) setImageFrameTitle(card, title);
  opener?.focus({ preventScroll: true });
}

function keepButtonActivation(event) {
  if (event.key === 'Enter') event.stopPropagation();
}

async function openImageViewer(ctx, opener) {
  const { src, crop, assetName } = ctx.card.props;
  let lease;
  const dialog = modal({ title: t('Visualizar imagem'), wide: true, className: 'image-lightbox', trapFocus: true,
    onClose() {
      lease?.release();
      opener.focus({ preventScroll: true });
    } });
  const status = h('p', { class: 'muted', role: 'status' }, t('Carregando imagem…'));
  dialog.body.append(status);
  dialog.el.querySelector('.modal-head button').focus();

  const img = h('img', { class: 'img', alt: assetName || t('Imagem ampliada'), draggable: 'false' });
  try {
    lease = await ctx.acquireBannerAsset(src);
    if (!dialog.el.isConnected) { lease.release(); return; }
    img.src = lease.url;
    await img.decode();
    if (!dialog.el.isConnected) return;
    const edges = readImageCrop(crop);
    const { w, h: height } = edges ? cropPixels(img, edges) : cropPixels(img);
    const ratio = w / height;
    const clip = h('div', { class: 'image-clip' }, img);
    layoutImageClip(clip, img, crop, ratio);
    const stage = h('div', { class: 'image-lightbox-stage' }, clip);
    stage.style.setProperty('--image-ratio', ratio);
    dialog.body.replaceChildren(stage);
  } catch {
    status.textContent = t('Não foi possível abrir a imagem.');
  }
}

export const image = {
  type: 'image', label: t('Imagem'), icon: 'image', size: { w: 288, h: 192 }, minSize: { w: 48, h: 48 },
  mount(el, _, ctx) {
    const img = ctx.h('img', { class: 'img', draggable: 'false', alt: '' });
    const still = ctx.h('img', { class: 'img image-poster', hidden: true, draggable: 'false', alt: '' });
    const clip = ctx.h('div', { class: 'image-clip' }, img);
    const poster = assetPoster(still, clip, ctx.requestAssetPoster);
    const motion = motionPreview(img);
    const imageWindow = ctx.h('div', { class: 'image-window' }, clip);
    const err = ctx.h('div', { class: 'img-err' }, t('Imagem indisponível'));
    err.hidden = true;
    const framed = ctx.card.type === 'image-frame';
    const expand = framed ? h('button', { class: 'image-expand', type: 'button', title: t('Ampliar imagem'),
      'aria-label': t('Ampliar imagem'), 'aria-haspopup': 'dialog', 'data-no-drag': '', disabled: true,
      html: icon('fit', 16), onKeydown: keepButtonActivation, onClick: () => openImageViewer(ctx, expand) }) : null;
    const title = framed ? h('button', { class: 'image-frame-title', type: 'button', 'data-no-drag': '',
      title: t('Editar título da moldura'), onKeydown: keepButtonActivation,
      onClick: ({ currentTarget }) => editImageFrameTitle(ctx.card, currentTarget) }) : null;
    const header = title ? h('header', { class: 'image-frame-head', hidden: true }, title) : null;
    if (expand) {
      el.style.setProperty('--image-mat', `${IMAGE_FRAME_MAT}px`);
      el.append(header, expand);
    }
    el.prepend(imageWindow, err);
    let source = null;
    let request = 0;
    let loaded = false;
    let lease;
    function layout() {
      const card = ctx.card;
      const headerHeight = imageFrameHeader(card);
      if (header) {
        header.hidden = !headerHeight;
        const text = card.props.imageTitle || '';
        if (title.textContent !== text) title.textContent = text;
        el.style.setProperty('--image-head', `${headerHeight}px`);
      }
      if (!loaded) return;
      const inset = 2 * imageInset(card.type);
      const boxRatio = Math.max(1, card.w - inset) / Math.max(1, card.h - inset - headerHeight);
      layoutImageClip(clip, img, card.props.crop, boxRatio);
    }
    const ctrl = {
      update() { this.paint(); },
      resized: layout,
      destroy() { request++; poster.clear(); motion.clear(); lease?.release(); },
      async paint() {
        const src = ctx.card.props.src || '';
        layout();
        if (src === source) return;
        source = src;
        const current = ++request;
        loaded = false;
        if (expand) expand.disabled = true;
        img.hidden = true;
        poster.clear();
        motion.clear();
        lease?.release();
        lease = null;
        img.removeAttribute('src');
        err.hidden = Boolean(src);
        err.textContent = src ? t('Imagem não encontrada: {src}', { src }) : t('Imagem indisponível');
        if (!src) return;
        if (!readImageCrop(ctx.card.props.crop)) poster.load(src);
        try {
          const asset = await ctx.acquireBannerAsset(src);
          if (current !== request) { asset.release(); return; }
          lease = asset;
          img.src = asset.url;
          await img.decode();
          if (current !== request) return;
          poster.clear();
          img.hidden = false;
          loaded = true;
          if (expand) expand.disabled = false;
          layout();
          motion.load(asset);
        } catch {
          if (current === request) { poster.clear(); lease?.release(); lease = null; err.hidden = false; }
        }
      },
    };
    ctrl.paint();
    return ctrl;
  },
};

export const framedImage = {
  ...image,
  type: 'image-frame',
  label: t('Imagem com moldura'),
  size: { w: 304, h: 208 },
  minSize: { w: 64, h: 64 },
};
