// util.js — helpers de DOM, ícones, toasts e datas.
import { t } from '../i18n.js';

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const pad2 = (n) => String(n).padStart(2, '0');

/** Hyperscript mínimo: h('div', {class:'x', onClick}, filhos...) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function downloadFile(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function writeClipboardText(text) {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch { /* usa o evento de cópia nas WebViews sem a API assíncrona */ }
  const focused = document.activeElement;
  const field = h('textarea', { readonly: true, tabindex: -1, style: { position: 'fixed', opacity: '0' } }, text);
  document.body.append(field);
  field.select();
  try { if (!document.execCommand('copy')) throw new Error(t('Área de transferência indisponível.')); }
  finally { field.remove(); focused?.focus?.({ preventScroll: true }); }
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function nowParts(d = new Date()) {
  return {
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`,
  };
}

// ---------- ícones (traço 1.6, 24x24, currentColor) ----------

const P = {
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-14-4 16"/>',
  select: '<path d="M5.5 3.5l13 6.6-5.6 1.9-1.9 5.6z"/>',
  note: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  outline: '<path d="M4 5h16M8 10h12M8 14h9M4 19h16"/>',
  'back-to-top': '<path d="M5 5h14M12 20V9m-4 4 4-4 4 4"/>',
  'go-to-bottom': '<path d="M5 19h14M12 4v11m-4-4 4 4 4-4"/>',
  pin: '<path d="M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v6"/>',
  group: '<path d="M8 3.5H3.5V8M16 3.5h4.5V8M20.5 16v4.5H16M3.5 16v4.5H8"/><rect x="7.5" y="7.5" width="9" height="9" rx="2"/>',
  sync: '<path d="M5 9a7 7 0 0 1 11.5-2.5L20 10m0-5v5h-5M19 15a7 7 0 0 1-11.5 2.5L4 14m0 5v-5h5"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  title: '<path d="M5 5v14M19 5v14M5 12h14"/>',
  'align-left': '<path d="M4 5h16M4 10h10M4 14h16M4 19h10"/>',
  'align-center': '<path d="M4 5h16M7 10h10M4 14h16M7 19h10"/>',
  'align-right': '<path d="M4 5h16m-10 5h10M4 14h16m-10 5h10"/>',
  board: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17.5l4.7-4.7 3.8 3.8 2.7-2.7 4.3 4.3"/>',
  banner: '<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M8 7v10M16 7v10"/>',
  crop: '<path d="M7 3v14h14M3 7h14v14"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 10v2"/>',
  doc: '<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  frame: '<rect x="3.5" y="3.5" width="7.5" height="10.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="6" rx="2"/><rect x="13" y="11.5" width="7.5" height="9" rx="2"/><rect x="3.5" y="16" width="7.5" height="4.5" rx="2"/>',
  rectangle: '<rect x="3" y="5" width="18" height="14" rx="1"/>',
  divider: '<path d="M3 12h18"/>',
  infinity: '<path d="M12 12c2.3-2.7 3.5-4 5.4-4a4 4 0 0 1 0 8c-1.9 0-3.1-1.3-5.4-4s-3.5-4-5.4-4a4 4 0 0 0 0 8c1.9 0 3.1-1.3 5.4-4z"/>',
  todo: '<rect x="3.5" y="4" width="5.5" height="5.5" rx="1.4"/><rect x="3.5" y="14.5" width="5.5" height="5.5" rx="1.4"/><path d="M12.5 6.8h8M12.5 17.2h8"/>',
  draw: '<path d="M4 20l1-4.2L16.3 4.5a2.1 2.1 0 0 1 3 3L8 18.8z"/><path d="M14.5 6.3l3.2 3.2"/>',
  arrow: '<circle cx="5.5" cy="18.5" r="1.7"/><circle cx="18.5" cy="5.5" r="1.7"/><path d="M6.8 17.2L17.2 6.8"/>',
  shortcut: '<path d="M5 19v-3a7 7 0 0 1 7-7h7m-4-4 4 4-4 4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  hash: '<path d="M9 4 6 20M17 4l-3 16M4 9h16M3 15h16"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  quote: '<path d="M10 7H4v6h6v-2c0 4-2 6-5 6m15-10h-6v6h6v-2c0 4-2 6-5 6"/>',
  external: '<path d="M13 4h7v7m0-7-9 9m8 0v6H5V5h6"/>',
  reframe: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M3.5 15h17M10 4.5v15"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  line: '<path d="M4 19 20 5"/>',
  'line-curve': '<path d="M4 17c4 0 4-10 8-10s4 7 8 7"/><circle cx="4" cy="17" r="1.3"/><circle cx="12" cy="7" r="1.3"/><circle cx="20" cy="14" r="1.3"/>',
  download: '<path d="M12 3.5v11m-4-4 4 4 4-4m-11 5v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/>',
  share: '<path d="M12 15V3.5M8 7.5l4-4 4 4"/><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12"/>',
  gear: '<path d="M10 2.8h4l.5 2.6 1.6.9 2.5-.9 2 3.5-2 1.7v2.8l2 1.7-2 3.5-2.5-.9-1.6.9-.5 2.6h-4l-.5-2.6-1.6-.9-2.5.9-2-3.5 2-1.7v-2.8l-2-1.7 2-3.5 2.5.9 1.6-.9z"/><circle cx="12" cy="12" r="3.1"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  minus: '<path d="M5.5 12h13"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  grow: '<path d="M20 9V4H4v16h5m3-8 8 8m0-5v5h-5"/>',
  fit: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2A1.8 1.8 0 0 0 9.1 21h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7"/>',
  size: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  eyedropper: '<path d="m14 6 4 4m-6-2 4 4M6 19l-2 1 1-4 8-8 3 3-8 8H6Zm7-11 4-4a2 2 0 0 1 3 3l-4 4"/>',
  play: '<path d="m9 5 11 7-11 7z"/>',
  audio: '<path d="M9 18V5l11-2v13M9 18a3 2 0 1 1-6 0 3 2 0 1 1 6 0Zm11-2a3 2 0 1 1-6 0 3 2 0 1 1 6 0Z"/>',
  floppy: '<path d="M4 3h13l3 3v14H4zM8 3v6h8V3M8 20v-7h8v7"/><path d="M13 4v3"/>',
  'format-copy': '<rect x="4" y="4" width="13" height="6" rx="1.5"/><path d="M17 7h3v5l-8 3v2m0 0v4m0-4h2v4h-4v-4z"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M15.5 8.5V6.2a1.7 1.7 0 0 0-1.7-1.7H6.2a1.7 1.7 0 0 0-1.7 1.7v7.6a1.7 1.7 0 0 0 1.7 1.7h2.3"/>',
  front: '<rect x="3.5" y="3.5" width="11" height="11" rx="2"/><path d="M9.5 20.5h8a3 3 0 0 0 3-3v-8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5"/><path d="M19.5 4.5v4h-4"/>',
  plugin: '<path d="M9 3.5v3M15 3.5v3M7 6.5h10v4.5a5 5 0 0 1-10 0z"/><path d="M12 16v4.5"/>',
  graph: '<g transform="translate(2 2) scale(1.25)"><circle cx="3" cy="11" r="2"/><circle cx="13" cy="3" r="2"/><circle cx="8" cy="8" r="2"/><path d="M4.3 9.8l2.4-.6M9.3 7.3l2.4-3.1"/></g>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0v5c0 2-2 3-2 4h16c0-1-2-2-2-4zM10 21h4"/>',
  star: '<path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-3-5.6 3 1-6.2-4.5-4.4 6.3-.9z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
};

export function icon(name, size = 20) {
  const p = P[name] || P.note;
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}
export const hasIcon = (n) => n in P;

// ---------- toast ----------

let toastHost;
export function toast(msg, kind = 'info', ms = 3200) {
  if (!toastHost) toastHost = h('div', { id: 'toasts' });
  if (!toastHost.isConnected) document.body.append(toastHost);
  const t = h('div', { class: `toast ${kind}` }, msg);
  toastHost.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, ms);
}

export function fileToBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

export function matchKeys(e, spec) {
  // spec: "Ctrl+Shift+Z", "Delete", "+" etc.
  const parts = spec.split('+').map((s) => s.trim());
  let key = parts.pop();
  if (key === '' ) key = '+';
  const want = { ctrl: false, shift: false, alt: false };
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'ctrl' || l === 'cmd' || l === 'mod') want.ctrl = true;
    else if (l === 'shift') want.shift = true;
    else if (l === 'alt') want.alt = true;
  }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl !== want.ctrl || e.shiftKey !== want.shift || e.altKey !== want.alt) return false;
  return e.key.toLowerCase() === key.toLowerCase();
}
