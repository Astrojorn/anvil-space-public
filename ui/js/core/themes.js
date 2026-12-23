const styles = [
  { id: 'auto', name: t('Automático') },
  { id: 'dark', name: t('Escuro'), base: 'dark' },
  { id: 'light', name: t('Claro'), base: 'light' },
  { id: 'anvil-forge', name: 'Forja Anvil', base: 'dark', palette: {
    bg: '#171614', panel: '#101e38', card: '#2b2624', text: '#f6eee4', muted: '#b9aea1', accent: '#ffa383',
    red: '#f2766b', orange: '#ff5a24', yellow: '#e8b363', green: '#86bf96',
    teal: '#68c2c0', blue: '#8eafff', purple: '#b9a1e9', pink: '#ec9bb2',
    topbar: '#01143e', 'sel-bg': '#ff5a24', 'sel-fg': '#1e120c',
  } },
  { id: 'gruvbox-dark', name: 'Gruvbox Dark', base: 'dark', palette: {
    bg: '#1d2021', panel: '#292725', card: '#332f2d', text: '#dfcea7', muted: '#ac9d83', accent: '#dfaa3c',
    red: '#e45d4b', orange: '#e7752a', yellow: '#dfaa3c', green: '#68ad7b',
    teal: '#7fa96e', blue: '#78978d', purple: '#a28ac9', pink: '#d18c98',
  } },
  { id: 'field-forge', name: 'Forja de Campo', base: 'dark', palette: {
    bg: '#171916', panel: '#20231e', card: '#2c2e2a', text: '#f3f4eb', muted: '#c0c5b9', accent: '#bbd2a7',
    red: '#df8277', orange: '#df9c6d', yellow: '#dabb78', green: '#9bb984',
    teal: '#83b9a4', blue: '#92acc8', purple: '#c6acd9', pink: '#d29ba9',
    topbar: '#20221e', 'sel-bg': '#d3bde1', 'sel-fg': '#201626',
  } },
  { id: 'field-forge-aurora', name: 'Forja de Campo · Aurora', base: 'dark', palette: {
    bg: '#131d19', panel: '#1e2c26', card: '#293630', text: '#eeeadd', muted: '#b6bfb1', accent: '#b2c98b',
    red: '#e38b85', orange: '#e5a16f', yellow: '#dfc078', green: '#99c185',
    teal: '#7fc4b1', blue: '#8db6d9', purple: '#b8a1da', pink: '#d995b5',
    topbar: '#101814', 'sel-bg': '#cbb6e1', 'sel-fg': '#261e30',
  } },
];

export const surfaceColors = [
  ['bg', t('Canvas')], ['panel', t('Painéis')], ['card', t('Cards')],
  ['text', t('Texto')], ['muted', t('Texto secundário')], ['accent', t('Destaque')],
];
export const blockColors = [
  ['red', t('Vermelho')], ['orange', t('Laranja')], ['yellow', t('Amarelo')], ['green', t('Verde')],
  ['teal', t('Turquesa')], ['blue', t('Azul')], ['purple', t('Roxo')], ['pink', t('Rosa')],
];

const colorKeys = [...surfaceColors, ...blockColors].map(([key]) => key).concat('topbar', 'sel-bg', 'sel-fg');
const hexColor = /^#[0-9a-f]{6}$/i;
const themeFormat = 'anvil-space-theme';
export const maxThemeFileBytes = 4096;
export const maxCustomStyles = 24;

export function customStyles(raw) {
  if (typeof raw !== 'string' || raw.length > 24000) return [];
  try {
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    const ids = new Set();
    return entries.slice(0, maxCustomStyles).flatMap((entry) => {
      if (!/^style-[a-z0-9_]{1,32}$/.test(entry?.id || '') || ids.has(entry.id)
          || typeof entry.name !== 'string' || !entry.name.trim() || !['dark', 'light'].includes(entry.base)) return [];
      const palette = Object.fromEntries(colorKeys.flatMap((key) => {
        const value = entry.palette?.[key];
        return typeof value === 'string' && hexColor.test(value) ? [[key, value.toLowerCase()]] : [];
      }));
      ids.add(entry.id);
      return [{ id: entry.id, name: entry.name.trim().slice(0, 48), base: entry.base, palette }];
    });
  } catch {
    return [];
  }
}

export function readThemeFile(source) {
  const data = JSON.parse(source);
  if (data?.format !== themeFormat || data.version !== 1
      || typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 48
      || !['dark', 'light'].includes(data.base)
      || !data.palette || typeof data.palette !== 'object' || Array.isArray(data.palette)
      || Object.keys(data).some((key) => !['format', 'version', 'name', 'base', 'palette'].includes(key))
      || Object.entries(data.palette).some(([key, color]) =>
        !colorKeys.includes(key) || typeof color !== 'string' || !hexColor.test(color))) {
    throw new Error('Invalid theme file');
  }
  return { name: data.name.trim(), base: data.base, palette: Object.fromEntries(
    Object.entries(data.palette).map(([key, color]) => [key, color.toLowerCase()])) };
}

export function writeThemeFile(style) {
  return JSON.stringify({ format: themeFormat, version: 1, name: style.name,
    base: style.base || (systemPrefersLight() ? 'light' : 'dark'), palette: style.palette || {} }, null, 2) + '\n';
}

export const styleCatalog = (settings) => [...styles, ...customStyles(settings.customThemes)];
export const selectedStyle = (settings) => styleCatalog(settings).find(({ id }) => id === settings.theme) || styles[0];
export const systemPrefersLight = () => window.matchMedia('(prefers-color-scheme: light)').matches;

const derived = {
  bg: { topbar: 'color-mix(in srgb, var(--bg) 78%, black)', 'panel-edge': 'color-mix(in srgb, var(--panel) 88%, var(--text))' },
  panel: { 'tab-active': 'color-mix(in srgb, var(--panel) 90%, var(--text))', 'zoom-bg': 'var(--panel)' },
  card: { 'card-border': 'color-mix(in srgb, var(--card) 84%, var(--text))', 'zoom-border': 'var(--card-border)' },
  text: { 'text-strong': 'var(--text)', 'sel-bg': 'var(--text)', 'sel-fg': 'var(--bg)',
    hover: 'color-mix(in srgb, var(--text) 9%, transparent)' },
  muted: { arrow: 'var(--muted)', dot: 'color-mix(in srgb, var(--muted) 48%, transparent)', 'folder-border': 'var(--muted)' },
  red: { danger: 'color-mix(in srgb, var(--c-red) 74%, var(--text))' },
  yellow: { warn: 'var(--c-yellow)', 'c-amber': 'color-mix(in srgb, var(--c-yellow), var(--c-orange))' },
  green: { ok: 'var(--c-green)', 'checked-text': 'color-mix(in srgb, var(--c-green) 62%, var(--text))' },
  teal: { 'c-mint': 'color-mix(in srgb, var(--c-teal) 62%, var(--text))' },
  purple: { 'c-indigo': 'color-mix(in srgb, var(--c-purple), var(--c-blue))' },
  blue: { 'c-slate': 'color-mix(in srgb, var(--c-blue), var(--muted))' },
};
const blocks = new Set(blockColors.map(([key]) => key));
const applied = new WeakMap();

export function applyStyle(target, style, preferLight = systemPrefersLight()) {
  target.dataset.theme = style.base || (preferLight ? 'light' : 'dark');
  const themed = style.palette && Object.keys(style.palette).length;
  if (themed) target.dataset.style = style.id;
  else delete target.dataset.style;

  for (const key of applied.get(target) || []) target.style.removeProperty(key);
  const vars = new Map();
  for (const key of Object.keys(style.palette || {})) {
    for (const [token, color] of Object.entries(derived[key] || {})) vars.set('--' + token, color);
  }
  if (Object.hasOwn(style.palette || {}, 'bg') && target.dataset.theme === 'light') {
    vars.set('--topbar', 'color-mix(in srgb, var(--bg) 88%, var(--text))');
  }
  for (const [key, value] of Object.entries(style.palette || {})) {
    vars.set('--' + (blocks.has(key) ? 'c-' : '') + key, value);
  }
  for (const [key, value] of vars) target.style.setProperty(key, value);
  applied.set(target, [...vars.keys()]);
}

import { t } from '../i18n.js';

