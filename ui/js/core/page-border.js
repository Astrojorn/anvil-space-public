import { borderColorHistory, normalizeHex } from '../color-picker.js';

export const PAGE_BORDER_STYLES = {
  solid: 'Contínua',
  double: 'Dupla',
  dashed: 'Tracejada',
  dotted: 'Pontilhada',
};

export const PAGE_BORDER_COLORS = [
  { label: 'Vermelho', value: '#e5645f' },
  { label: 'Laranja', value: '#e8923f' },
  { label: 'Amarelo', value: '#d9bd3c' },
  { label: 'Verde', value: '#4db36b' },
  { label: 'Turquesa', value: '#3fb5aa' },
  { label: 'Azul', value: '#5b8def' },
  { label: 'Roxo', value: '#9a7be8' },
  { label: 'Rosa', value: '#e56fb0' },
];

const borderTokens = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'amber', 'mint', 'indigo', 'slate'];
const extraColors = [
  { label: 'Âmbar', value: '#b98046' }, { label: 'Menta', value: '#82cfaa' },
  { label: 'Índigo', value: '#777be0' }, { label: 'Ardósia', value: '#8793a7' },
];

export function borderPalette() {
  const theme = getComputedStyle(document.documentElement);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  return [...PAGE_BORDER_COLORS, ...extraColors].map(({ label, value }, index) => {
    if (!context) return { label, value };
    context.fillStyle = value;
    context.fillStyle = theme.getPropertyValue(`--c-${borderTokens[index]}`).trim() || value;
    const hex = normalizeHex(context.fillStyle);
    if (hex) return { label, value: hex };
    context.clearRect(0, 0, 1, 1);
    context.fillRect(0, 0, 1, 1);
    const channels = context.getImageData(0, 0, 1, 1).data;
    return { label, value: '#' + [...channels.slice(0, 3)].map((channel) => channel.toString(16).padStart(2, '0')).join('') };
  });
}

export const borderColorOptions = () => {
  const presets = borderPalette();
  return { presets, recent: borderColorHistory(presets.length) };
};

export const pageBorderStyle = (card) => Object.hasOwn(PAGE_BORDER_STYLES, card.props.borderStyle) ? card.props.borderStyle : 'solid';
export const cardBorderColor = (card) => /^#[0-9a-f]{6}$/i.test(card.props.borderColor) ? card.props.borderColor : '';

const borderedBlocks = new Set(['title', 'text', 'note', 'bookmark', 'button-mark', 'image-frame', 'quote', 'rectangle', 'todo', 'alarm', 'frame']);
export const supportsBlockBorder = (card) => borderedBlocks.has(card?.type);

export function randomPageBorderColor() {
  return PAGE_BORDER_COLORS[Math.floor(Math.random() * PAGE_BORDER_COLORS.length)].value;
}

export function applyCardBorder(el, card) {
  if (card.type === 'board') {
    el.style.setProperty('--space-border-color', cardBorderColor(card));
    el.style.borderStyle = pageBorderStyle(card);
  } else if (card.type === 'hex-color') {
    el.style.borderColor = card.props.hexBorder === 'false' ? 'transparent' : '';
  } else if (supportsBlockBorder(card)) {
    const color = cardBorderColor(card);
    el.style.borderColor = color;
    el.style.borderWidth = color ? 'var(--custom-border-width, 2px)' : '';
  }
}
