import { t } from '../i18n.js';
import * as W from '../core/workspace.js';
import { rememberEmoji } from '../emoji-picker.js';
import { galleryMedia, openImageGallery } from '../image-gallery.js';

export function mountQuoteIcon(ctx) {
  let choosing = false;
  let shown;
  let revision = 0;
  let releaseImage;
  const button = ctx.h('button', { type: 'button', class: 'quote-icon', 'data-no-drag': '',
    'aria-haspopup': 'dialog', onClick: choose, onKeydown(event) {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  } });

  function destroy() {
    revision++;
    releaseImage?.();
    releaseImage = undefined;
  }

  async function loadImage(ref, turn) {
    const poster = await ctx.requestAssetPoster(ref);
    if (turn !== revision) return;
    const asset = poster ? null : await ctx.acquireBannerAsset(ref);
    if (turn !== revision) { asset?.release(); return; }
    const src = asset?.url || URL.createObjectURL(poster);
    releaseImage = asset ? asset.release : () => URL.revokeObjectURL(src);
    const image = ctx.h('img', { alt: '', draggable: 'false', src, onLoad() {
      if (turn === revision) button.replaceChildren(image);
    } });
  }

  function update() {
    const { quoteEmoji: emoji, quoteImage: ref } = ctx.card.props;
    const label = ref || emoji ? t('Alterar imagem ou emoji') : t('Adicionar imagem');
    button.title = label;
    button.setAttribute('aria-label', label);
    const next = ref || emoji || '';
    if (shown === next) return;
    shown = next;
    destroy();
    button.replaceChildren(ctx.h('span', { class: 'quote-icon-symbol', 'aria-hidden': 'true',
      html: emoji && !ref ? undefined : ctx.icon('quote', 17) }, emoji && !ref ? emoji : null));
    if (ref) loadImage(ref, revision).catch(() => {});
  }

  async function choose() {
    if (choosing || W.ws.objectBusy) return;
    choosing = true;
    const card = ctx.card;
    const board = W.ws.board;
    const root = W.ws.root;
    const active = () => W.ws.root === root && W.ws.board === board && ctx.card === card && button.isConnected;
    try {
      const emoji = card.props.quoteEmoji;
      const choice = await openImageGallery({ quoteIcon: { emoji, hasIcon: !!(emoji || card.props.quoteImage) } });
      if (!choice || !active() || W.ws.objectBusy) return;
      await W.trackBoardTask(save(choice, active));
    } catch (error) {
      ctx.toast(t('Não foi possível salvar o ícone: {error}', { error: error.message || error }), 'error');
    } finally { choosing = false; }
  }

  async function save(choice, active) {
    const file = choice.files?.[0];
    if (file && !W.isImageFile(file)) throw new Error(t('Escolha um arquivo de imagem.'));
    const src = file ? await W.saveAsset(file) : choice.image ? await galleryMedia(choice.image) : undefined;
    if (!active()) return;
    ctx.setProp('quoteImage', src);
    ctx.setProp('quoteEmoji', choice.emoji);
    if (choice.emoji) rememberEmoji(choice.emoji);
    ctx.commit('alterar ícone do Quote Block');
    update();
  }

  update();
  return { button, update, destroy };
}
