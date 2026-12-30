import { t } from '../i18n.js';
import { api } from '../core/api.js';
import { readBookmarkPreview, saveBookmarkPreview } from '../core/objects.js';
import { mediaPath } from '../core/media.js';
import { uid } from '../core/format.js';

const previewRequests = new Map();
const previewQueue = [];
let fetching = 0;

function drainPreviewQueue() {
  while (fetching < 3 && previewQueue.length) {
    const { root, workspace, url, resolve, reject, key } = previewQueue.shift();
    fetching++;
    Promise.resolve().then(() => {
      if (workspace.ws.root !== root) throw new Error(t('O workspace mudou.'));
      return api.fetchBookmark(url);
    }).then(resolve, reject).finally(() => {
      fetching--;
      previewRequests.delete(key);
      drainPreviewQueue();
    });
  }
}

function fetchPreview(workspace, url) {
  const root = workspace.ws.root;
  const key = JSON.stringify([root, url]);
  if (!previewRequests.has(key)) {
    const request = new Promise((resolve, reject) => previewQueue.push({ root, workspace, url, resolve, reject, key }));
    previewRequests.set(key, request);
    drainPreviewQueue();
  }
  return previewRequests.get(key);
}

// A falha fica em memória até reconectar, reabrir o app ou tentar manualmente.
const failedPreviews = new Map();
const previewJobs = new Map();
window.addEventListener('online', () => failedPreviews.clear());

function addressForFetch(value) {
  const url = webAddress(value);
  url.hash = '';
  return url.href;
}

function webAddress(value) {
  if (typeof value !== 'string') return null;
  const address = value.trim();
  if (!address) return null;
  try {
    const url = new URL(address.includes('://') ? address : `https://${address}`);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export const bookmark = {
  type: 'bookmark', label: t('Bookmark'), icon: 'bookmark',
  size: { w: 432, h: 168 }, minSize: { w: 252, h: 144 },
  mount(el, _, ctx) {
    const { h, icon } = ctx;
    const { ws } = ctx.workspace;
    const editable = !ctx.bookmarkPath;
    const path = ctx.bookmarkPath || ctx.boardPath || ws.path;
    const input = h('input', {
      type: 'text', class: 'field bookmark-input', inputmode: 'url', placeholder: 'https://site.com',
      'aria-label': t('Endereço do bookmark'), autocomplete: 'off', spellcheck: 'false',
    });
    const titleInput = h('input', {
      type: 'text', class: 'field bookmark-input', placeholder: t('Título automático'),
      'aria-label': t('Título do bookmark'), maxlength: '240',
    });
    const load = h('button', { type: 'submit', class: 'bookmark-button bookmark-load' }, t('Salvar'));
    const cancel = h('button', { type: 'button', class: 'bookmark-button', onClick: closeEditor }, t('Cancelar'));
    const form = h('form', { class: 'bookmark-form', 'data-no-drag': '', onSubmit: submit }, input, titleInput,
      h('div', { class: 'bookmark-form-actions' }, load, cancel));
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && address) { event.stopPropagation(); closeEditor(); }
    });
    const title = h('strong', { class: 'bookmark-title' });
    const description = h('span', { class: 'bookmark-description' });
    const domain = h('span', { class: 'bookmark-domain' });
    const identity = h('span', { class: 'bookmark-identity' }, t('Bookmark'));
    const limited = h('span', { class: 'bookmark-limited', title: t('O site não disponibilizou os metadados da página.'), hidden: true },
      t('Prévia limitada'));
    const link = h('a', {
      class: 'bookmark-link', 'data-no-drag': '', onClick(event) {
        event.preventDefault();
        if (address) ctx.openUrl(originalUrl);
      },
    }, title, description, h('span', { class: 'bookmark-site' }, domain, limited,
      h('span', { html: icon('external', 12), 'aria-hidden': 'true' })));
    const thumbnail = h('img', { class: 'bookmark-thumbnail', alt: '', draggable: 'false', hidden: true });
    thumbnail.addEventListener('error', () => { thumbnail.hidden = true; });
    const preview = h('div', { class: 'bookmark-preview', hidden: true }, link, thumbnail);
    const update = h('button', {
      type: 'button', class: 'bookmark-button', title: t('Atualizar'), 'aria-label': t('Atualizar'),
      html: icon('sync', 15), 'data-no-drag': '', onClick: () => requestPreview(true),
    });
    const edit = h('button', {
      type: 'button', class: 'bookmark-button', title: t('Editar link e título'), 'aria-label': t('Editar link e título'),
      html: icon('link', 15), 'data-no-drag': '', onClick: openEditor,
    });
    const copy = h('button', {
      type: 'button', class: 'bookmark-button', title: t('Copiar link'), 'aria-label': t('Copiar link'),
      html: icon('copy', 15), 'data-no-drag': '', onClick: () => ctx.copyLink(originalUrl),
    });
    for (const button of [edit, update, copy]) button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    const toolbar = h('div', { class: 'bookmark-toolbar' },
      h('span', { class: 'bookmark-label' }, h('span', { html: icon('bookmark', 15), 'aria-hidden': 'true' }), identity),
      h('div', { class: 'bookmark-actions' }, update, edit, copy));
    const status = h('p', { class: 'bookmark-status', role: 'status' });
    el.append(toolbar, preview, form, status);

    let address = null;
    let originalUrl;
    let draftOpen = false;
    let saving = false;
    let currentJob;
    let domJob;
    let revision = 0;
    let imageLease;
    let imageReference;

    function paintControls() {
      const editing = editable && (!address || draftOpen);
      form.hidden = !editing;
      preview.hidden = !address || editing;
      cancel.hidden = !address;
      copy.hidden = update.hidden = edit.hidden = !editable || !address || editing;
      edit.disabled = load.disabled = input.disabled = titleInput.disabled = cancel.disabled = saving;
      update.disabled = saving || !!currentJob;
      load.textContent = saving ? t('Salvando…') : t('Salvar');
      update.setAttribute('aria-busy', String(!!currentJob));
    }

    function openEditor() {
      if (!editable || saving) return;
      draftOpen = true;
      input.value = originalUrl || input.value;
      titleInput.value = ctx.card.props.bookmarkTitle || '';
      status.textContent = '';
      paintControls();
      input.focus({ preventScroll: true });
      input.select();
    }

    function closeEditor() {
      draftOpen = false;
      status.textContent = '';
      paintControls();
      (edit.closest('.card')?.matches(':hover, .selected') ? edit : link).focus({ preventScroll: true });
    }

    async function submit(event) {
      event.preventDefault();
      const value = input.value.trim();
      const url = webAddress(value);
      if (!url || value.length > 2048 || /[\s\x00-\x1f\x7f]/.test(value)) {
        status.textContent = t('Informe um endereço HTTP ou HTTPS válido.');
        return;
      }
      if (saving || ws.objectBusy || !ctx.isActive()) return;
      const card = ctx.card;
      const nextUrl = value === originalUrl || /^https?:\/\//i.test(value) ? value : url.href;
      const manualTitle = titleInput.value.trim();
      if (nextUrl !== originalUrl) {
        delete card.props.preview;
        delete card.props.siteIcon;
        card.props.previewRevision = uid('pv');
        card.props.bookmarkPending = '1';
      }
      card.props.url = nextUrl;
      if (manualTitle) card.props.bookmarkTitle = manualTitle;
      else delete card.props.bookmarkTitle;
      card.body = manualTitle || (nextUrl === originalUrl ? autoTitle : '') || url.hostname;
      saving = true;
      draftOpen = false;
      status.textContent = '';
      ctx.workspace.commit('salvar bookmark');
      await ctrl.update();
      await ctx.workspace.flush();
      saving = false;
      if (ctx.isActive() && ws.saveState === 'error') {
        status.textContent = ws.saveError || t('Não foi possível salvar o bookmark.');
      } else requestPreview();
      paintControls();
    }

    function requestPreview(force = false) {
      const card = ctx.card;
      if (!editable || !card || !address || !ctx.isActive() || saving || draftOpen
          || (!force && card.props.bookmarkPending !== '1')) return;
      const url = originalUrl;
      const source = {
        path, id: card.id, root: ws.root, boardId: ws.board.id, revision: card.props.previewRevision,
        draft: ws.syncedDraft,
      };
      const key = JSON.stringify([source.root, path, source.boardId, source.id, source.revision, url]);
      if (currentJob === key) return;
      if (navigator.onLine === false) {
        status.textContent = t('Offline. O link continua disponível.');
        return;
      }
      if (!force && failedPreviews.has(key)) {
        status.textContent = failedPreviews.get(key);
        return;
      }
      if (!previewJobs.has(key)) {
        const job = (async () => {
          await ctx.workspace.flush();
          if (ws.root !== source.root || ws.saveState === 'error') throw new Error(t('A prévia aguarda o salvamento do link.'));
          const result = await fetchPreview(ctx.workspace, addressForFetch(url));
          const automaticTitle = String(result.title || '').trim();
          const hostname = webAddress(url).hostname;
          const hasTitle = automaticTitle && automaticTitle !== hostname && automaticTitle !== hostname.replace(/^www\./, '');
          if (result.limited && !hasTitle && !result.description && !result.image && !result.icon && !card.props.preview) {
            throw new Error(t('O site não disponibilizou uma prévia.'));
          }
          await saveBookmarkPreview(source, url, result);
          failedPreviews.delete(key);
        })().catch((error) => {
          if (failedPreviews.size >= 256) failedPreviews.delete(failedPreviews.keys().next().value);
          failedPreviews.set(key, error.message || String(error));
        }).finally(() => previewJobs.delete(key));
        previewJobs.set(key, job);
      }
      currentJob = key;
      const token = domJob = {};
      status.textContent = t('Buscando a prévia do site…');
      paintControls();
      void previewJobs.get(key).then(() => {
        if (domJob !== token || !el.isConnected) return;
        currentJob = null;
        if (originalUrl === url) status.textContent = failedPreviews.get(key) || '';
        paintControls();
      });
    }

    let autoTitle;
    const refreshOnReconnect = () => requestPreview();
    if (editable) window.addEventListener('online', refreshOnReconnect);
    function showAddress(card, url, data) {
      if (url !== originalUrl) {
        currentJob = null;
        domJob = null;
        status.textContent = '';
      }
      originalUrl = url;
      address = webAddress(url);
      autoTitle = data?.title;
      title.textContent = address ? card.props.bookmarkTitle || autoTitle || card.body || address.hostname : '';
      if (address) {
        link.href = url;
        link.title = t('Abrir no navegador · {url}', { url });
      } else link.removeAttribute('href');
      description.textContent = address ? data?.description || '' : '';
      description.title = description.textContent;
      domain.textContent = address ? (data && !data.limited ? address.hostname : url) : '';
      identity.textContent = address && data?.site ? data.site : t('Bookmark');
      identity.title = identity.textContent;
      limited.hidden = !address || !data?.limited;
      paintControls();
    }

    const ctrl = {
      get bookmarkUrl() { return address ? originalUrl : null; },
      edit: openEditor,
      resume() { return ctrl.update(); },
      destroy() {
        revision++;
        window.removeEventListener('online', refreshOnReconnect);
        imageLease?.release();
      },
      async update() {
        const card = ctx.card;
        const current = ++revision;
        if (card.props.url && card.props.url !== originalUrl) showAddress(card, card.props.url, null);
        let data;
        try { data = await readBookmarkPreview(card, path); }
        catch { data = null; }
        if (revision !== current) return;
        if (card.props.url && data?.url !== card.props.url) data = null;
        showAddress(card, card.props.url || data?.url, data);
        const cover = address ? data?.image : null;
        const siteIcon = address && mediaPath(card.props.siteIcon)?.endsWith('.png') ? card.props.siteIcon : null;
        const image = cover || siteIcon;
        thumbnail.classList.toggle('bookmark-icon-preview', !cover && !!siteIcon);
        if (image !== imageReference) {
          let nextLease;
          let source;
          if (mediaPath(image) && (image.endsWith('.jpg') || image === siteIcon)) {
            try { nextLease = await ctx.workspace.acquireBannerAsset(image, path); }
            catch { /* o texto da prévia continua disponível */ }
            source = nextLease?.url;
          } else if (/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image || '')) source = image;
          if (revision !== current) { nextLease?.release(); return; }
          imageLease?.release();
          imageLease = nextLease;
          imageReference = source ? image : null;
          if (source) thumbnail.src = source;
          else thumbnail.removeAttribute('src');
          thumbnail.hidden = !source;
        }
        if (!editable && !address) status.textContent = t('Abra os blocos do grupo para carregar o bookmark.');
        requestPreview();
        paintControls();
      },
    };
    ctrl.update();
    return ctrl;
  },
};

export const buttonMark = {
  type: 'button-mark', label: t('Button-mark'), icon: 'bookmark',
  size: { w: 248, h: 44 }, minSize: { w: 104, h: 42 }, maxSize: { h: 44 },
  mount(el, _, ctx) {
    const { h, icon } = ctx;
    const image = h('img', { class: 'button-mark-icon', alt: '', draggable: 'false', hidden: true });
    const fallback = h('span', { class: 'button-mark-fallback', html: icon('link', 16), 'aria-hidden': 'true' });
    const title = h('span', { class: 'button-mark-title' });
    let address;
    let lease;
    let version = 0;
    let iconRef;
    const link = h('a', { class: 'button-mark-link', draggable: 'false', onPointerDown() {
      delete link.dataset.dragged;
    }, onKeyDown(event) {
      if (event.key === 'Enter') event.stopPropagation();
    }, onClick(event) {
      event.preventDefault();
      if (event.detail && (link.hasAttribute('data-dragged') || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
      if (address) ctx.openUrl(address.href);
    } }, image, fallback, title);
    el.append(link);
    image.addEventListener('error', () => { image.hidden = true; fallback.hidden = false; });
    async function update() {
      const card = ctx.card;
      address = webAddress(card.props.url);
      title.textContent = card.body || address?.hostname || t('Button-mark');
      link.title = title.textContent;
      if (address) link.href = address.href;
      else link.removeAttribute('href');
      const ref = card.props.siteIcon;
      if (iconRef === ref) return;
      iconRef = ref;
      const revision = ++version;
      let next;
      if (mediaPath(ref) && ref.endsWith('.png')) {
        try { next = await ctx.workspace.acquireBannerAsset(ref, ctx.bookmarkPath || ctx.boardPath); }
        catch { /* o link continua disponível com o ícone padrão */ }
      }
      if (revision !== version) { next?.release(); return; }
      lease?.release();
      lease = next;
      if (next?.url) image.src = next.url;
      else image.removeAttribute('src');
      image.hidden = !next?.url;
      fallback.hidden = !image.hidden;
    }
    update();
    return { update, resume: update, destroy() { version++; lease?.release(); } };
  },
};
