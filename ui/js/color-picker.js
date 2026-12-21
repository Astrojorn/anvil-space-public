import { t } from './i18n.js';
import { clamp, h } from './core/util.js';

const modes = {
  HEX: [['HEX']],
  RGB: [['R', 255], ['G', 255], ['B', 255]],
  HSL: [['H', 360], ['S', 100], ['L', 100]],
};

export function applyObjectColor(element, value = '') {
  const custom = typeof value === 'string' && value.startsWith('#') ? normalizeHex(value) : '';
  element.setAttribute('data-color', custom || (/^[a-z]+$/.test(value) ? value : ''));
  if (custom) element.style.setProperty('--c', custom);
  else element.style.removeProperty('--c');
}

export function normalizeHex(value) {
  const digits = value.trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(digits)) return '#' + digits.toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(digits)) return '#' + [...digits.toLowerCase()].map((ch) => ch.repeat(2)).join('');
  return '';
}

const hexFromRgb = (rgb) => '#' + rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
const BORDER_HISTORY_KEY = 'tela:border-colors:v1';

export function borderColorHistory(limit) {
  try {
    const values = JSON.parse(localStorage.getItem(BORDER_HISTORY_KEY) || '[]');
    return Array.isArray(values) ? [...new Set(values.filter((value) => typeof value === 'string')
      .map(normalizeHex).filter(Boolean))].slice(0, limit) : [];
  } catch { return []; }
}

export function rememberBorderColor(value, limit) {
  const color = normalizeHex(value);
  if (!color) return;
  const recent = [color, ...borderColorHistory(limit).filter((item) => item !== color)];
  try { localStorage.setItem(BORDER_HISTORY_KEY, JSON.stringify(recent.slice(0, limit))); }
  catch { /* o seletor continua disponível sem armazenamento local */ }
}

const rgbFromHex = (value) => value.slice(1).match(/../g).map((part) => parseInt(part, 16));

export function contrastingTextColor(hex) {
  const values = rgbFromHex(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}

function rgbDetails(rgb) {
  const [r, g, b] = rgb.map((value) => value / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const light = (max + min) / 2;
  let hue = 0;
  if (delta) {
    hue = max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
    hue = (hue * 60 + 360) % 360;
  }
  return { hue, sat: max ? delta / max : 0, value: max, light, hslSat: delta ? delta / (1 - Math.abs(2 * light - 1)) : 0 };
}

function rgbFromHsl(hue, sat, light) {
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const second = chroma * (1 - Math.abs(hue / 60 % 2 - 1));
  const offset = light - chroma / 2;
  const channels = [[chroma, second, 0], [second, chroma, 0], [0, chroma, second],
    [0, second, chroma], [second, 0, chroma], [chroma, 0, second]];
  return channels[Math.floor((hue % 360) / 60)].map((value) => (value + offset) * 255);
}

export function colorEditor({ label, value, presets = [], recent, onInput, onApply } = {}) {
  let hex = normalizeHex(value || '') || '#000000';
  let mode = 'HEX', hue = rgbDetails(rgbFromHex(hex)).hue;
  let fields = [];
  const preview = h('span', { class: 'color-preview', 'aria-hidden': 'true' });
  const inputs = h('div', { class: 'color-fields' });
  const hueSlider = h('input', { type: 'range', class: 'color-hue', min: 0, max: 359, step: 1, 'aria-label': t('Matiz'),
    onInput: () => {
      const { sat, value } = rgbDetails(rgbFromHex(hex));
      hue = Number(hueSlider.value);
      pick(sat, value);
    },
  });
  const indicator = h('span', { class: 'color-point' });
  const plane = h('div', { class: 'color-plane', 'aria-hidden': 'true' }, indicator);
  const buttons = Object.keys(modes).map((item) => h('button', {
    class: 'sb-btn', type: 'button', onClick(event) {
      event.currentTarget.focus({ preventScroll: true });
      changeMode(item, true);
    },
  }, item));
  const swatch = ({ label, value }) => h('button', {
    class: 'text-format-swatch', type: 'button', title: label, 'aria-label': label,
    style: { backgroundColor: value }, 'data-color-value': value,
    onClick() {
      setColor(value);
      onInput?.(hex);
    },
  });
  const presetsSwatches = presets.map(swatch);
  const recentSwatches = recent && Array.from({ length: presets.length }, (_, index) => recent[index]
    ? swatch({ label: recent[index].toUpperCase(), value: recent[index] })
    : h('span', { class: 'color-recent-empty', 'aria-hidden': 'true' }));
  const swatches = [...presetsSwatches, ...(recentSwatches || []).filter((item) => item.dataset.colorValue)];
  const applyButton = onApply && h('button', { type: 'submit', class: 'btn primary' }, t('Aplicar cor'));
  const el = h(onApply ? 'form' : 'div', { class: recent ? 'color-editor border-color-swatches' : 'color-editor', role: 'group', 'aria-label': label,
    onSubmit(event) {
      event.preventDefault();
      if (applyButton && !applyButton.disabled) onApply(hex);
    },
  }, h('div', { class: 'color-mode', role: 'group', 'aria-label': t('Formato da cor') }, buttons),
  presetsSwatches.length ? h('div', { class: 'color-presets', role: 'group', 'aria-label': t('Cores predefinidas') }, presetsSwatches) : null,
  recent && h('p', { class: 'muted small color-recent-label' }, t('Cores recentes')),
  recent && h('div', { class: 'color-presets', role: 'group', 'aria-label': t('Cores recentes') }, recentSwatches),
  h('div', { class: 'color-spectrum' }, plane, hueSlider),
  h('div', { class: 'color-value-row' }, preview, inputs, applyButton));

  function paint() {
    const { sat, value } = rgbDetails(rgbFromHex(hex));
    plane.style.setProperty('--picker-hue', `hsl(${hue} 100% 50%)`);
    indicator.style.left = `${sat * 100}%`;
    indicator.style.top = `${(1 - value) * 100}%`;
    hueSlider.value = String(Math.round(hue) % 360);
    preview.style.backgroundColor = hex;
    for (const button of swatches) button.setAttribute('aria-pressed', String(button.dataset.colorValue === hex));
  }

  function syncFields() {
    const rgb = rgbFromHex(hex);
    const current = rgbDetails(rgb);
    const values = mode === 'HEX' ? [hex] : mode === 'RGB' ? rgb
      : [hue, current.hslSat * 100, current.light * 100].map(Math.round);
    fields.forEach((field, i) => { field.value = String(values[i]); });
    if (applyButton) applyButton.disabled = false;
  }

  function readFields() {
    const values = fields.map((field) => field.value.trim());
    const numbers = values.map(Number);
    const valid = values.every((value, i) => value && Number.isFinite(numbers[i])
      && numbers[i] >= 0 && numbers[i] <= modes[mode][i][1]);
    const next = mode === 'HEX' ? normalizeHex(values[0]) : valid
      ? hexFromRgb(mode === 'RGB' ? numbers : rgbFromHsl(numbers[0], numbers[1] / 100, numbers[2] / 100)) : '';
    if (applyButton) applyButton.disabled = !next;
    if (!next) return;
    hex = next;
    const details = rgbDetails(rgbFromHex(hex));
    if (mode === 'HSL' || details.sat) hue = mode === 'HSL' ? numbers[0] : details.hue;
    paint();
    onInput?.(hex);
  }

  function changeMode(next, focus = false) {
    mode = next;
    buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.textContent === mode)));
    fields = modes[mode].map(([name, max]) => h('input', {
      class: 'field', type: max ? 'number' : 'text', 'aria-label': name,
      min: max ? 0 : undefined, max, step: max ? 'any' : undefined,
      maxlength: max ? undefined : 7, spellcheck: 'false', onInput: readFields,
    }));
    inputs.replaceChildren(...fields.map((field, i) => h('label', {}, modes[mode][i][0], field)));
    syncFields();
    if (focus) fields[0].focus();
  }

  function setColor(value) {
    hex = normalizeHex(value || '') || '#000000';
    hue = rgbDetails(rgbFromHex(hex)).hue;
    syncFields();
    paint();
  }

  function pick(sat, val) {
    const light = val * (1 - sat / 2);
    const hslSat = light && light < 1 ? (val - light) / Math.min(light, 1 - light) : 0;
    hex = hexFromRgb(rgbFromHsl(hue, hslSat, light));
    paint();
    syncFields();
    onInput?.(hex);
  }

  function point(event) {
    const rect = plane.getBoundingClientRect();
    pick(clamp((event.clientX - rect.left) / rect.width, 0, 1), 1 - clamp((event.clientY - rect.top) / rect.height, 0, 1));
  }
  plane.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    plane.setPointerCapture(event.pointerId);
    point(event);
  });
  plane.addEventListener('pointermove', (event) => { if (plane.hasPointerCapture(event.pointerId)) point(event); });
  if (recent) el.style.setProperty('--swatch-count', presets.length);
  changeMode('HEX');
  paint();
  return {
    el,
    focus: () => fields[0].focus({ preventScroll: true }),
    reset(value, focus = false) {
      setColor(value);
      changeMode('HEX', focus);
    },
  };
}
