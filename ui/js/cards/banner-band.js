import { h } from '../core/util.js';

export function createBannerBand() {
  return h('div', { class: 'banner-band' },
    h('div', { class: 'banner-wings' },
      h('span', { class: 'banner-wing banner-wing-left' }),
      h('span', { class: 'banner-wing banner-wing-right' })));
}

export function placeBannerBand(band, x, y, w, height) {
  band.style.top = `${y}px`;
  band.style.height = `${height}px`;
  band.style.setProperty('--banner-x', `${x}px`);
  band.style.setProperty('--banner-width', `${w}px`);
  band.style.setProperty('--banner-height', `${height}px`);
}

export function applyBannerPalette(band, [left, right] = []) {
  band.classList.toggle('banner-colored', Boolean(left && right));
  band.style.setProperty('--banner-left', left?.accent || '');
  band.style.setProperty('--banner-left-edge', left?.edge || '');
  band.style.setProperty('--banner-right', right?.accent || '');
  band.style.setProperty('--banner-right-edge', right?.edge || '');
}
