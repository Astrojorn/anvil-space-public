import { t } from '../i18n.js';
import { api } from '../core/api.js';
import { inlineUrl } from '../core/inline-format.js';
import { mediaPath } from '../core/media.js';
import { clamp, h, icon } from '../core/util.js';
import { askText } from '../dialogs.js';
import { galleryMedia, openImageGallery } from '../image-gallery.js';

const label = (value) => String(value || '').replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&').trim();
const imageLine = (alt, ref) => '![' + label(alt) + '](' + ref + ')';
const linkLine = (text, url) => '[' + label(text) + '](' + url + ')';

export const outlineCommands = [
  { id: 'link', label: t('Link'), icon: 'link' },
  { id: 'bookmark', label: t('Bookmark'), icon: 'bookmark', alias: 'favorito prévia preview' },
  { id: 'image', label: t('Imagem'), icon: 'image', alias: 'foto galeria upload' },
  { id: 'code', label: t('Bloco de código'), icon: 'code', alias: 'code codeblock codigo' },
];

export async function outlineImageFiles(files, workspace) {
  const lines = [];
  for (const file of files) lines.push(imageLine(file.name || t('Imagem'), await workspace.saveAsset(file)));
  return lines;
}

export async function createOutlineContent(command, workspace) {
  if (command === 'code') return ['~~~\n\n~~~'];
  if (command === 'image') {
    const choice = await openImageGallery();
    if (choice?.image) return [imageLine(choice.image.name || t('Imagem'), await galleryMedia(choice.image))];
    if (!choice?.files) return [];
    const images = choice.files.filter(workspace.isImageFile);
    if (!images.length) throw new Error(t('Escolha um arquivo de imagem válido.'));
    return outlineImageFiles(images, workspace);
  }
  const bookmark = command === 'bookmark';
  const value = await askText(bookmark ? t('Adicionar bookmark') : t('Adicionar link'), { placeholder: 'https://…', okLabel: t('Inserir') });
  if (!value) return [];
  const url = inlineUrl(value, true);
  if (!url || (bookmark && !/^https?:/.test(url))) throw new Error(bookmark ? t('Insira um endereço HTTP ou HTTPS.') : t('Insira um endereço válido.'));
  const domain = new URL(url).hostname || url;
  if (!bookmark) return [linkLine(value === url ? domain : value, url)];

  const preview = await api.fetchBookmark(url).catch(() => null);
  const lines = ['> ' + linkLine(preview?.title || domain, url)];
  if (preview?.description) lines.push('> ' + preview.description.replace(/\s+/g, ' ').trim());
  const image = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(preview?.image || '');
  if (image) {
    const bytes = Uint8Array.from(atob(image[1]), (byte) => byte.charCodeAt(0));
    const ref = await api.putMedia(new Blob([bytes], { type: 'image/jpeg' }), 'jpg').catch(() => null);
    if (ref) lines.push('> ' + imageLine('', ref));
  }
  return [lines.join('\n')];
}

const imagePattern = /^!\[((?:\\.|[^\\\]])*)\]\((media:[a-f0-9]{64}\.[a-z0-9]{1,8})\)$/;
const parseImage = (line) => {
  const match = imagePattern.exec(line);
  return match && mediaPath(match[2]) ? { alt: match[1].replace(/\\([\\[\]])/g, '$1'), ref: match[2] } : null;
};

function parseBookmark(text) {
  const [first, ...more] = text.split('\n');
  if (!/^> \[(?:\\.|[^\]\\])+\]\(https?:\/\/\S+\)$/.test(first) || !more.every((line) => line.startsWith('> '))) return null;
  const details = more.map((line) => line.slice(2));
  const image = parseImage(details.at(-1) || '');
  if (image) details.pop();
  return { title: first.slice(2), details, image };
}

export const isOutlineMedia = (text) => Boolean(parseImage(text) || parseBookmark(text));

export function renderOutlineMedia(text, ctx, leaseFor, onReady) {
  const own = parseImage(text);
  const showImage = (image, decorative = false) => {
    const el = h('img', { class: 'outline-embed-image', alt: decorative ? '' : image.alt || t('Imagem'), loading: 'lazy',
      draggable: 'false', onLoad: onReady, onError: () => { el.replaceWith(h('span', { class: 'muted' }, image.alt || t('Imagem indisponível'))); } });
    leaseFor(image.ref).then((asset) => { if (asset) el.src = asset.url; }).catch(() => {
      el.replaceWith(h('span', { class: 'muted' }, image.alt || t('Imagem indisponível')));
    });
    return el;
  };
  if (own) return showImage(own);
  const bookmark = parseBookmark(text);
  if (!bookmark) return null;
  const { title, details, image } = bookmark;
  return h('div', { class: 'outline-bookmark' },
    image ? showImage(image, true) : h('span', { class: 'outline-bookmark-icon', html: icon('bookmark', 17), 'aria-hidden': 'true' }),
    h('div', { class: 'outline-bookmark-text' },
      h('strong', { html: ctx.md(title) }),
      details.length ? h('div', { class: 'outline-bookmark-description' }, details.join(' ')) : null));
}

const normalized = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
let nextMenuId = 0;

export function mountOutlineCommands(input, scroll, select) {
  const list = h('div', { id: 'outline-command-' + ++nextMenuId, class: 'menu outline-command-menu',
    role: 'listbox', 'aria-label': t('Inserir no documento') });
  let choices = [], index = 0, dismissed;
  const events = new AbortController();
  const { signal } = events;
  const query = () => input.selectionStart === input.selectionEnd && input.selectionEnd === input.value.length
    && /^\/([\p{L}\p{M}\s-]*)$/u.exec(input.value);
  function close() {
    list.remove();
    input.removeAttribute('aria-controls');
    input.removeAttribute('aria-activedescendant');
  }
  function place() {
    if (!list.isConnected) return;
    const target = input.getBoundingClientRect();
    const box = scroll.getBoundingClientRect();
    if (target.bottom < box.top || target.top > box.bottom) { close(); return; }
    const y = target.bottom + 4;
    list.style.top = Math.max(8, Math.min(innerHeight - list.offsetHeight - 8,
      y + list.offsetHeight <= innerHeight - 8 ? y : target.top - list.offsetHeight - 4)) + 'px';
    list.style.left = clamp(target.left, 8, Math.max(8, innerWidth - list.offsetWidth - 8)) + 'px';
  }
  function choose(choice) {
    close();
    select(choice.id);
  }
  function mark() {
    [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === index)));
    input.setAttribute('aria-activedescendant', list.children[index].id);
  }
  function update() {
    const match = query();
    if (!match) dismissed = undefined;
    if (!match || dismissed === input.value || document.activeElement !== input) { close(); return; }
    const filter = normalized(match[1].trim());
    choices = outlineCommands.filter((item) => normalized([item.label, item.id, item.alias || ''].join(' ')).includes(filter));
    if (!choices.length) { close(); return; }
    index = 0;
    list.replaceChildren(...choices.map((item, i) => h('button', {
      type: 'button', role: 'option', tabindex: -1, id: list.id + '-' + i, class: 'menu-item',
      onPointerdown: (event) => event.preventDefault(), onClick: () => choose(item),
    }, h('span', { class: 'mi', html: icon(item.icon, 17), 'aria-hidden': 'true' }), item.label)));
    if (!list.isConnected) (input.closest('[aria-modal=true]') || document.body).append(list);
    input.setAttribute('aria-controls', list.id);
    mark();
    place();
  }
  input.addEventListener('input', update, { signal });
  input.addEventListener('blur', close, { signal });
  input.addEventListener('keydown', (event) => {
    if (!list.isConnected || event.isComposing || !['ArrowUp', 'ArrowDown', 'Escape', 'Enter'].includes(event.key)
        || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { dismissed = input.value; close(); }
    else if (event.key === 'Enter') choose(choices[index]);
    else {
      index = (index + choices.length + (event.key === 'ArrowDown' ? 1 : -1)) % choices.length;
      mark();
    }
  }, { signal, capture: true });
  scroll.addEventListener('scroll', place, { signal, passive: true });
  window.addEventListener('resize', place, { signal });
  return () => { events.abort(); close(); };
}
