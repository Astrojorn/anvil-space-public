import { applyObjectColor } from '../color-picker.js';
import { h } from '../core/util.js';
import { t } from '../i18n.js';

export const RECTANGLE_FILLS = { opaque: t('Opaco'), translucent: t('Semitransparente'), transparent: t('Transparente') };
export function rectangleFill(card) {
  const { fill, transparent } = card.props;
  if (Object.hasOwn(RECTANGLE_FILLS, fill)) return fill;
  return transparent === 'true' ? 'transparent' : 'opaque';
}

export const rectangle = {
  type: 'rectangle', label: t('Retângulo'), icon: 'rectangle',
  size: { w: 240, h: 144 }, minSize: { w: 16, h: 16 },
  create: () => ({ edit: false }),
  mount(el, _card, ctx) {
    const update = () => { el.dataset.fill = rectangleFill(ctx.card); };
    update();
    return { update };
  },
};

export const divider = {
  type: 'divider', label: t('Divisor'), icon: 'divider',
  size: { w: 336, h: 24 }, minSize: { w: 56, h: 24 }, maxSize: { h: 24 },
  create: () => ({ edit: false }),
  mount(el, _card, ctx) {
    const track = ctx.h('div', { class: 'divider-track', 'aria-hidden': 'true' });
    const button = ctx.h('button', {
      class: 'divider-toggle', type: 'button', 'data-no-drag': '',
      'aria-label': t('Largura infinita'), html: ctx.icon('infinity', 16),
      onClick: () => {
        ctx.setProp('infinite', dividerIsInfinite(ctx.card) ? 'false' : 'true');
        ctx.commit('ajustar largura do divisor');
        update();
      },
    });
    function update() {
      const infinite = dividerIsInfinite(ctx.card);
      button.setAttribute('aria-pressed', String(infinite));
      button.title = infinite ? 'Limitar largura do divisor' : 'Estender divisor na tela';
      track.hidden = infinite;
    }
    el.append(track, button);
    update();
    return { update };
  },
};

export const dividerIsInfinite = (card) => card.props.infinite !== 'false';

export function createDividerBand() {
  return h('div', { class: 'divider-extension', 'aria-hidden': 'true' });
}

export function placeDividerBand(band, card, y = card.y) {
  band.style.top = `${y + card.h / 2}px`;
  applyObjectColor(band, card.props.color);
  band.hidden = !dividerIsInfinite(card);
}
