import { t } from './i18n.js';
import { api } from './core/api.js';
import { isImageType, mediaPath } from './core/media.js';
import { normalizePageName } from './core/page-references.js';
import { h, icon } from './core/util.js';
import * as W from './core/workspace.js';
import { navigateResults, modal } from './dialogs.js';
import { createEmojiPicker } from './emoji-picker.js';

const PAGE_SIZE = 20;
const legacyAsset = /^assets\/[^/\\:\0]+$/;

async function workspaceImages() {
  const [boards, media] = await Promise.all([W.listBoards({ includeCards: true }), api.listMedia()]);
  const page = { ...W.ws.board, path: W.ws.path };
  const images = new Map();
  const icons = new Set();
  for (const { path, title, meta, cards } of [page, ...boards.filter((board) => board.id !== page.id)]) {
    const current = path === page.path;
    if (meta?.iconImage) icons.add(meta.iconImage);
    for (const card of cards) {
      if (card.props.siteIcon) icons.add(card.props.siteIcon);
      if (!isImageType(card.type)) continue;
      const ref = card.props.src || '';
      if (!W.isImageAsset(ref) || !(mediaPath(ref) || legacyAsset.test(ref))) continue;
      const key = mediaPath(ref) || W.join(path, ref);
      const name = card.props.assetName || (legacyAsset.test(ref) ? ref.slice('assets/'.length) : '');
      if (!images.has(key) || (!images.get(key).name && name)) images.set(key, { ref, path, name, title, current });
    }
  }
  for (const ref of media) {
    const key = mediaPath(ref);
    if (key && W.isImageAsset(ref) && !icons.has(ref) && !images.has(key)) {
      images.set(key, { ref, path: [], name: '', title: '', current: false });
    }
  }
  const format = (ref) => ref.split('.').at(-1).toUpperCase();
  return [...images.values()].map((image) => ({ ...image, label: image.name || t('Imagem {format}', { format: format(image.ref) }) }))
    .sort((a, b) => Number(b.current) - Number(a.current) || a.label.localeCompare(b.label, 'pt-BR'));
}

export async function galleryMedia({ ref, path }) {
  if (mediaPath(ref)) return ref;
  const binary = await api.readB64(W.join(path, ref));
  const bytes = Uint8Array.from(atob(binary), (byte) => byte.charCodeAt(0));
  return api.putMedia(new Blob([bytes]), ref.split('.').at(-1).toLowerCase());
}

export function openImageGallery({ quoteIcon, framed, banner } = {}) {
  return new Promise((resolve) => {
    const anchor = document.activeElement;
    const previews = new Set();
    let entries = [];
    let page = 0;
    let revision = 0;
    let closed = false;
    let selection = null;
    let libraryRequested = false;
    const dialog = modal({ title: banner ? t('Trocar imagem do banner') : quoteIcon ? t('Ícone do Quote Block') : framed ? t('Adicionar imagem com moldura') : t('Adicionar imagem'),
      wide: !quoteIcon, trapFocus: true, className: quoteIcon ? 'image-gallery quote-icon-gallery' : 'image-gallery', onClose() {
      closed = true;
      clearPreviews();
      anchor?.focus({ preventScroll: true });
      resolve(selection);
    } });
    const finish = (value) => { selection = value; dialog.close(); };
    const search = h('input', { type: 'search', class: 'field', placeholder: t('Buscar no acervo…'), 'aria-label': t('Buscar imagens') });
    const file = h('input', { type: 'file', accept: 'image/*,.jxl', multiple: !quoteIcon && !banner, hidden: true, onChange: () => {
      if (file.files.length) acceptFiles([...file.files]);
      file.value = '';
    } });
    const list = h('div', { class: 'image-gallery-grid', role: 'group', 'aria-label': t('Imagens do workspace') });
    const message = h('p', { class: 'image-gallery-message', role: 'status' }, t('Carregando imagens…'));
    const controls = h('div', { class: 'image-gallery-pagination' });
    const content = h('div', { class: 'image-gallery-content' }, list, message);
    const thumbnailJobs = new WeakMap();
    const observer = new IntersectionObserver((items) => {
      for (const { target, isIntersecting } of items) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        thumbnailJobs.get(target)?.();
      }
    }, { root: content, rootMargin: '80px' });
    const uploadStatus = h('p', { class: 'small err image-upload-status', role: 'status' });
    function acceptFiles(incoming, error = t('Escolha um arquivo de imagem válido.')) {
      const files = incoming.filter(W.isImageFile);
      if (files.length) finish({ files: quoteIcon || banner ? files.slice(0, 1) : files });
      else uploadStatus.textContent = error;
    }
    const dropZone = h('button', {
      type: 'button', class: quoteIcon ? 'quote-upload-zone' : 'image-drop-zone',
      'aria-label': t('Escolher imagem'), 'aria-describedby': 'image-drop-help',
      onClick: () => file.click(),
      onDragover(event) {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        dropZone.classList.add('drag-over');
      },
      onDragleave: () => dropZone.classList.remove('drag-over'),
      onDrop(event) {
        event.preventDefault();
        event.stopPropagation();
        dropZone.classList.remove('drag-over');
        acceptFiles([...(event.dataTransfer?.files || [])], t('Arraste um arquivo de imagem.'));
      },
    }, h('span', { class: 'image-drop-icon', 'aria-hidden': 'true', html: icon('share', 22) }),
    h('strong', {}, quoteIcon ? t('Escolher imagem') : t('Cole ou arraste uma imagem para cá')),
    h('span', { id: 'image-drop-help', class: 'image-drop-help' },
      h('kbd', {}, 'Ctrl+V'), quoteIcon ? t(' para colar uma imagem') : t(' para colar · ou escolha no acervo abaixo')));
    dialog.el.addEventListener('paste', (event) => {
      const files = W.clipboardImages(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      acceptFiles(files);
    });
    if (quoteIcon) {
      const picker = createEmojiPicker((emoji) => finish({ emoji }), quoteIcon.emoji);
      const sources = [
        { id: 'emojis', label: t('Emojis'), content: [picker.view] },
        { id: 'library', label: t('Biblioteca'), content: [search, content, controls] },
        { id: 'upload', label: t('Upload'), content: [dropZone, file, uploadStatus] },
      ];
      const panels = sources.map(({ id, content }) => h('div', {
        id: `quote-panel-${id}`, class: 'image-gallery-panel', role: 'tabpanel', 'aria-labelledby': `quote-tab-${id}`,
      }, content));
      const tabs = sources.map(({ id, label }, i) => h('button', {
        id: `quote-tab-${id}`, type: 'button', role: 'tab',
        'aria-controls': panels[i].id, onClick: () => showPanel(i),
      }, label));
      function showPanel(index) {
        tabs.forEach((tab, i) => {
          tab.tabIndex = i === index ? 0 : -1;
          tab.setAttribute('aria-selected', String(i === index));
          panels[i].hidden = i !== index;
        });
        if (sources[index].id === 'library') loadLibrary();
      }
      const modes = h('div', { class: 'board-icon-modes', role: 'tablist', 'aria-label': t('Tipo de ícone'),
        onKeydown: (event) => {
          const current = tabs.indexOf(event.target);
          if (current < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const offset = event.key === 'ArrowLeft' ? -1 : 1;
          const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
            : (current + offset + tabs.length) % tabs.length;
          showPanel(index);
          tabs[index].focus();
        },
      }, tabs);
      const clear = quoteIcon.hasIcon && h('button', { type: 'button', class: 'board-icon-remove',
        onClick: () => finish({ clear: true }) }, t('Remover ícone'));
      dialog.body.append(h('div', { class: 'quote-icon-modes' }, modes, clear), ...panels);
      showPanel(0);
      picker.focus();

    } else {
      const upload = h('button', { type: 'button', class: 'btn primary', onClick: () => file.click() }, t('Enviar imagem'));
      dialog.body.append(dropZone, uploadStatus, h('div', { class: 'image-gallery-toolbar' }, search, upload, file), content, controls);
      search.focus({ preventScroll: true });
      loadLibrary();
    }

    function clearPreviews() {
      revision++;
      observer.disconnect();
      for (const release of previews) release();
      previews.clear();
    }
    async function preview(image, target, version) {
      const poster = await W.requestAssetPoster(image.ref, image.path);
      if (closed || version !== revision) return;
      if (poster) {
        const url = URL.createObjectURL(poster);
        previews.add(() => URL.revokeObjectURL(url));
        target.src = url;
      } else {
        const asset = await W.acquireBannerAsset(image.ref, image.path);
        if (closed || version !== revision) { asset.release(); return; }
        previews.add(asset.release);
        target.src = asset.url;
      }
    }
    function render() {
      clearPreviews();
      const version = revision;
      const term = normalizePageName(search.value);
      const filtered = entries.filter(({ label, title }) => normalizePageName(`${label} ${title}`).includes(term));
      const total = Math.ceil(filtered.length / PAGE_SIZE);
      message.hidden = !!filtered.length;
      message.textContent = entries.length ? t('Nenhuma imagem corresponde à busca.') : t('Ainda não há imagens no workspace.');
      list.replaceChildren(...filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((image) => {
        const thumbnail = h('img', { alt: '', loading: 'lazy', draggable: 'false',
          onLoad: () => { thumbnail.dataset.ready = ''; }, onError: () => { delete thumbnail.dataset.ready; } });
        thumbnailJobs.set(thumbnail, () => preview(image, thumbnail, version).catch(() => {}));
        observer.observe(thumbnail);
        return h('button', { type: 'button', class: 'image-gallery-item', onClick: () => finish({ image }) },
          h('span', { class: 'image-gallery-preview' }, h('span', { 'aria-hidden': 'true', html: icon('image', 25) }), thumbnail),
          h('strong', { title: image.label }, image.label), image.title && h('span', { class: 'image-gallery-origin', title: image.title }, image.title));
      }));
      controls.hidden = total <= 1;
      const step = (delta, label, disabled) => h('button', { type: 'button', class: 'btn', disabled, onClick: () => {
        page += delta;
        render();
        controls.querySelector('button:not(:disabled)')?.focus();
      } }, label);
      controls.replaceChildren(step(-1, t('Anterior'), !page), h('span', {}, t('{page} de {total}', { page: page + 1, total })), step(1, t('Próxima'), page + 1 >= total));
    }
    navigateResults(search, list, { grid: true });
    search.addEventListener('input', () => { page = 0; render(); });
    function loadLibrary() {
      if (libraryRequested) return;
      libraryRequested = true;
      workspaceImages().then((images) => {
        if (closed) return;
        entries = images;
        render();
      }).catch(() => {
        if (!closed) message.textContent = t('Não foi possível abrir a biblioteca. Você pode enviar uma imagem.');
      });
    }
  });
}
