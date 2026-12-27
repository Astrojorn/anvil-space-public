import { t, interfaceLanguage } from './i18n.js';
import { h, icon, toast } from './core/util.js';
import { audioMime, isImageType, mediaPath, mediaReferences, mediaSize } from './core/media.js';
import { audioPlayer } from './cards/audio.js';
import { cardTypes } from './core/registry.js';
import { inlinePlainText } from './core/markdown.js';
import { createPageResolver, normalizePageName as normalized } from './core/page-references.js';
import { bus } from './core/bus.js';
import * as W from './core/workspace.js';
import * as O from './core/objects.js';
import { navigateResults, modal } from './dialogs.js';

const pathLabel = (path) => path.length ? `/${W.boardDir(path)}` : t('Raiz do workspace');
const cardLabel = (card) => (card.type === 'audio' && card.props.audioTitle)
  || ((card.type === 'audio' || isImageType(card.type)) && card.props.assetName) || inlinePlainText((card.body || card.props.url || '').trim().split('\n')[0]).slice(0, 140)
  || cardTypes.get(card.type)?.label || (card.type === 'arrow' ? t('Seta') : card.type);
const errorToast = (error) => toast(error.message || String(error), 'error');

function resultButton(title, detail, graphic, onClick) {
  return h('button', { class: 'object-result', type: 'button', onClick },
    h('span', { class: 'object-type-icon', html: icon(graphic, 18), 'aria-hidden': 'true' }),
    h('span', { class: 'object-label' }, h('strong', {}, title), h('span', {}, detail)));
}

export function chooseFolder({ title, boards, onChoose, anchor }) {
  const dialog = modal({ title, className: 'object-panel', onClose: () => anchor?.focus() });
  const search = h('input', { class: 'field', type: 'search', placeholder: t('Buscar página…'), 'aria-label': t('Buscar página') });
  const list = h('div', { class: 'object-list' });
  let choices = [];
  const render = () => {
    const term = normalized(search.value.trim());
    const filtered = choices.filter(({ title, path }) => normalized(`${title} ${pathLabel(path)}`).includes(term));
    list.replaceChildren(...filtered.map((board) => resultButton(board.title, pathLabel(board.path), 'folder', () => {
      dialog.close();
      Promise.resolve(onChoose(board)).catch(errorToast);
    })));
    if (!filtered.length) list.append(h('p', { class: 'object-empty muted' }, t('Nenhuma página encontrada.')));
  };
  search.addEventListener('input', render);
  navigateResults(search, list);
  dialog.body.append(search, list);
  search.focus();
  list.append(h('p', { class: 'object-empty muted', role: 'status' }, t('Carregando páginas…')));
  Promise.resolve(boards).then((items) => { choices = items; render(); }, (error) => {
    list.replaceChildren(h('p', { class: 'object-empty', role: 'alert' }, error.message || String(error)));
  });
  return dialog;
}

export function openMoveDialog(source, cards, anchor) {
  const folders = cards.filter((card) => card.type === 'board' && card.props.ref && !card.props.target)
    .map((card) => [...source, card.props.ref]);
  const boards = W.listBoards().then((items) => items.filter(({ path }) =>
    W.boardDir(path) !== W.boardDir(source) && !folders.some((folder) => W.within(path, folder))));
  return chooseFolder({ title: t('Mover para página'), boards, anchor, onChoose: async ({ path }) => {
    await O.transferObjects(source, cards.map(({ id }) => id), path);
    toast(t('Movido para {path}.', { path: pathLabel(path) }));
  } });
}

export async function followFolderLink(target, source, { beforeOpen, anchor, sourceId } = {}) {
  const resolve = createPageResolver(await W.listBoards());
  const matches = resolve(target, source, sourceId);
  const open = async ({ path }) => {
    await beforeOpen?.();
    await W.openBoard(path, { existingOnly: true });
  };
  if (matches.length === 1) await open(matches[0]);
  else if (matches.length) chooseFolder({ title: t('Abrir página'), boards: matches, onChoose: open, anchor });
  else toast(t('Página “{target}” não encontrada.', { target }), 'info');
}

function confirmPurge(message, action, anchor) {
  const dialog = modal({ title: t('Excluir definitivamente'), onClose: () => anchor?.focus() });
  const cancel = h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar'));
  dialog.body.append(h('p', {}, message),
    h('div', { class: 'modal-actions' }, cancel, h('button', { class: 'btn danger', onClick: () => {
      dialog.close();
      action();
    } }, t('Excluir definitivamente'))));
  cancel.focus();
}

const dateFormat = new Intl.DateTimeFormat(interfaceLanguage(), { dateStyle: 'short', timeStyle: 'short' });

const objectSections = [
  ['space', 'Spaces'],
  ['block', 'Blocos do Anvil Space'],
  ['image', 'Imagens'],
  ['audio', 'Áudios'],
];
const objectKind = (card) => card.type === 'board' ? 'space'
  : isImageType(card.type) ? 'image' : card.type === 'audio' ? 'audio' : 'block';

function openObjectMedia({ ref, path, label, kind }, anchor) {
  let lease, player;
  const dialog = modal({ title: label, wide: kind === 'image', trapFocus: true,
    className: 'workspace-media-full', onClose() {
      lease?.release();
      player?.destroy();
      anchor?.focus({ preventScroll: true });
    } });
  dialog.el.querySelector('.modal-head button').focus({ preventScroll: true });
  if (kind === 'audio') {
    player = audioPlayer(ref);
    dialog.body.append(player.element);
    return;
  }
  const status = h('p', { class: 'muted', role: 'status' }, t('Carregando imagem…'));
  dialog.body.append(status);
  W.acquireBannerAsset(ref, path).then(async (image) => {
    if (!dialog.el.isConnected) { image.release(); return; }
    lease = image;
    const preview = h('img', { src: lease.url, alt: label });
    await preview.decode();
    if (!dialog.el.isConnected) return;
    const ext = ref.split('.').at(-1).toUpperCase();
    const attributes = [
      ['Dimensões', `${preview.naturalWidth} × ${preview.naturalHeight} px`],
      ['Tamanho do arquivo', mediaSize(lease.bytes)],
      ['Formato', ext === 'JPG' ? 'JPEG' : ext === 'JXL' ? 'JPEG XL' : ext],
    ];
    const metadata = h('dl', { class: 'workspace-media-info' },
      attributes.map(([key, value]) => h('div', {}, h('dt', {}, t(key)), h('dd', {}, value))));
    dialog.body.replaceChildren(preview, metadata);
  }).catch(() => { status.textContent = t('Não foi possível abrir a imagem.'); });
}

export function openObjects({ anchor, onLocate, mode = 'active' }) {
  const dialog = modal({ title: t('Objetos do workspace'), full: true, className: 'object-panel object-manager', onClose: () => {
    unsubscribe();
    clearPreviews();
    anchor?.focus();
  } });
  const search = h('input', { class: 'field', type: 'search', placeholder: t('Buscar objetos…'), 'aria-label': t('Buscar objetos') });
  const list = h('div', { class: 'object-list', role: 'tabpanel', id: 'workspace-object-list' });
  const status = h('p', { class: 'muted small object-status', role: 'status' });
  let current = mode;
  let snapshot;
  let loading = false, category = '', page = 0;
  const selectedTrash = new Set();
  let filteredTrash = new Map();
  const pageSize = 60;
  const filter = h('div', { class: 'object-categories', role: 'group', 'aria-label': t('Tipo de objeto') });
  const filters = [['', 'Todos'], ...objectSections].map(([key, label]) => h('button', {
    class: 'btn', type: 'button', onClick: () => { if (category !== key) selectedTrash.clear(); category = key; page = 0; render(); },
  }, t(label)));
  filter.append(...filters);
  const pager = h('div', { class: 'object-pager' });
  const selectAll = h('input', { type: 'checkbox', onChange: () => {
    selectedTrash.clear();
    if (selectAll.checked) for (const path of filteredTrash.keys()) selectedTrash.add(path);
    renderTrashSelection();
  } });
  const selectionCount = h('span', { class: 'muted small', role: 'status' });
  const purgeSelection = h('button', { type: 'button', class: 'btn danger', onClick: () => {
    const entries = [...selectedTrash].map((path) => filteredTrash.get(path)).filter(Boolean);
    if (!entries.length) return;
    const message = t('Excluir definitivamente {count} entradas da lixeira? Esta ação é irreversível.')
      .replace('{count}', String(entries.length));
    confirmPurge(message, () => run(() => O.purgeSelectedTrash(entries)), purgeSelection);
  } }, t('Excluir selecionados'));
  const retention = h('select', { class: 'field', 'aria-describedby': 'trash-retention-help',
    onChange: () => {
      const days = Number(retention.value);
      const previous = O.trashRetentionDays();
      run(async () => {
        try { await W.saveSettings({ trashRetentionDays: days }); }
        catch (error) {
          W.ws.settings.trashRetentionDays = previous;
          throw error;
        }
        await O.purgeExpiredTrash();
      });
    },
  }, O.trashRetentionOptions.map((days) => h('option', { value: days },
    days ? t('{count} dias').replace('{count}', String(days)) : t('Desligada'))));
  const trashTools = h('div', { class: 'trash-tools', hidden: true, 'aria-busy': 'false' },
    h('div', { class: 'trash-selection' },
      h('label', { class: 'trash-check-all', title: t('Seleciona todos os resultados, incluindo outras páginas.') },
        selectAll, t('Selecionar todos')),
      selectionCount, purgeSelection),
    h('div', { class: 'trash-retention' },
      h('label', {}, t('Exclusão automática'), retention),
      h('small', { class: 'muted', id: 'trash-retention-help' }, t('O prazo conta desde a ida para a lixeira.')),
    ),
  );

  function renderTrashSelection() {
    const checked = selectedTrash.size;
    selectAll.checked = filteredTrash.size > 0 && checked === filteredTrash.size;
    selectAll.indeterminate = checked > 0 && !selectAll.checked;
    selectAll.disabled = loading || !filteredTrash.size;
    purgeSelection.disabled = loading || !checked;
    retention.disabled = loading || !snapshot;
    selectionCount.textContent = checked ? t('{count} selecionados').replace('{count}', String(checked)) : '';
    trashTools.setAttribute('aria-busy', String(loading));
    for (const checkbox of list.querySelectorAll('[data-trash-path]')) {
      checkbox.checked = selectedTrash.has(checkbox.dataset.trashPath);
    }
  }
  let previews;
  function clearPreviews() {
    if (!previews) return;
    previews.observer.disconnect();
    for (const release of previews.releases) release();
    previews = null;
  }
  function change(next) { if (current !== next) selectedTrash.clear(); current = next; page = 0; render(); }
  const toggles = ['active', 'trash'].map((key, i) => h('button', {
    class: 'object-view-tab', type: 'button', role: 'tab', id: `objects-tab-${key}`, 'aria-controls': list.id, onClick: () => change(key),
    onKeydown: (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = 1 - i;
      change(next ? 'trash' : 'active');
      toggles[next].focus();
    },
  }, i ? t('Lixeira') : t('Ativos')));

  async function refresh() {
    try { snapshot = await O.listObjects(); render(); }
    catch (error) { status.textContent = error.message || String(error); }
  }

  async function run(action) {
    if (loading) return;
    loading = true;
    list.inert = true;
    status.textContent = t('Atualizando…');
    renderTrashSelection();
    let failure;
    try { await action(); }
    catch (error) { failure = error; }
    finally {
      await refresh();
      loading = false;
      list.inert = false;
      renderTrashSelection();
      if (failure) status.textContent = failure.message || String(failure);
      search.focus();
    }
  }

  function thumbnail({ ref, path, label, kind }) {
    const button = h('button', { class: 'object-media-thumb', type: 'button',
      'aria-label': kind === 'image' ? `${t('Visualizar imagem')} · ${label}` : `${t('Reproduzir')} · ${label}`,
      'aria-haspopup': 'dialog', onClick: () => openObjectMedia({ ref, path, label, kind }, button),
      html: icon(kind === 'image' ? 'image' : 'audio', 18),
    });
    if (kind === 'image') {
      previews.jobs.set(button, async () => {
        const batch = previews;
        const image = await W.requestAssetPoster(ref, path).catch(() => null);
        if (!button.isConnected || batch !== previews) return;
        let url;
        if (image) {
          url = URL.createObjectURL(image);
          batch.releases.add(() => URL.revokeObjectURL(url));
        } else {
          const lease = await W.acquireBannerAsset(ref, path);
          if (!button.isConnected || batch !== previews) { lease.release(); return; }
          url = lease.url;
          batch.releases.add(() => lease.release());
        }
        const img = h('img', { src: url, alt: '', decoding: 'async' });
        img.addEventListener('load', () => { if (button.isConnected) button.replaceChildren(img); }, { once: true });
      });
      previews.observer.observe(button);
    }
    return button;
  }

  function activeRow(item) {
    const { card, boardTitle, path, kind } = item;
    if (!card) {
      if (item.ref) return h('div', { class: 'object-row' }, thumbnail(item),
        resultButton(item.label, t('Acervo do workspace'), kind === 'image' ? 'image' : 'audio',
          (event) => openObjectMedia(item, event.currentTarget)));
      return h('div', { class: 'object-row' }, resultButton(item.label, pathLabel(path), 'folder', () => {
        dialog.close();
        W.openBoard(path, { existingOnly: true }).catch(errorToast);
      }));
    }
    const label = item.label;
    const type = cardTypes.get(card.type);
    const detail = `${type?.label || (card.type === 'arrow' ? t('Seta') : card.type)} · ${boardTitle} · ${pathLabel(path)}`;
    const ref = card.props.src;
    const preview = ref && ['image', 'audio'].includes(kind) ? thumbnail({ ref, path, label, kind }) : null;
    return h('div', { class: 'object-row' }, preview, resultButton(label, detail, type?.icon || 'note', () => {
      dialog.close();
      Promise.resolve(onLocate(item)).catch(errorToast);
    }), card.type === 'arrow' ? null : h('button', { class: 'object-action', type: 'button', onClick: (event) => {
      openMoveDialog(path, [card], event.currentTarget);
    } }, t('Mover…')));
  }

  function trashItems(entry) {
    const archivedPath = W.splitPath(entry.path);
    const contained = entry.contents.map(({ card, path }) => ({
      card, path, ref: card.props.src, kind: objectKind(card), label: cardLabel(card),
    }));
    let roots;
    if (entry.legacy) {
      const kind = entry.is_dir ? 'space' : W.isImageAsset(entry.name) ? 'image' : 'block';
      roots = [{ kind, label: entry.name, path: archivedPath.slice(0, -1), ref: kind === 'image' ? entry.name : null }];
    } else {
      roots = O.trashEntryCards(entry.cards).map((card) => {
        const src = card.props.src;
        const archived = src && entry.files[src];
        return { card, kind: objectKind(card), label: cardLabel(card),
          path: archived ? archivedPath : entry.source, ref: archived || src };
      });
    }
    const items = [...roots, ...contained];
    const names = items.map(({ label }) => label);
    return items.map((item, i) => ({ ...item, entry, names, primary: i === 0, grouped: names.length > 1 }));
  }

  function trashRow(item) {
    const { entry, card, label, kind, names, primary, grouped, ref } = item;
    const entryLabel = grouped ? t('{name} e mais {count}', { name: names[0], count: names.length - 1 }) : label;
    const type = card && cardTypes.get(card.type);
    const detail = [type?.label, entry.legacy ? t('Lixeira') : pathLabel(entry.source),
      dateFormat.format(new Date(entry.date))].filter(Boolean).join(' · ');
    const preview = ref && (kind === 'image' || (kind === 'audio' && mediaPath(ref))) ? thumbnail(item) : null;
    const more = primary && grouped ? h('details', { class: 'object-trash-detail' }, h('summary', {}, t('Ver itens')),
      h('ul', {}, names.map((text) => h('li', {}, text)))) : null;
    const remove = h('button', { class: 'object-action danger', type: 'button', 'aria-label': t('Excluir definitivamente {label}', { label }),
      onClick: () => confirmPurge(t('Excluir definitivamente “{label}”? Esta ação é irreversível.', { label: entryLabel }),
        () => run(() => O.purgeObjects(entry)), remove) }, t(grouped ? 'Excluir conjunto' : 'Excluir'));
    const select = h('input', { type: 'checkbox', 'aria-label': `${t('Selecionar')} · ${entryLabel}`,
      dataset: { trashPath: entry.path }, onChange: () => {
        if (select.checked) selectedTrash.add(entry.path);
        else selectedTrash.delete(entry.path);
        renderTrashSelection();
      },
    });
    return h('div', { class: 'object-row' }, h('label', { class: 'trash-row-check' }, select), preview,
      h('div', { class: 'object-result' }, h('span', { class: 'object-type-icon',
        html: icon(type?.icon || (kind === 'space' ? 'folder' : kind === 'image' ? 'image' : 'trash'), 18), 'aria-hidden': 'true' }),
      h('div', { class: 'object-label' }, h('strong', {}, label), h('span', {}, detail), more)),
      h('div', { class: 'object-row-actions' }, h('button', {
        class: 'object-action', type: 'button', 'aria-label': t('Restaurar {label}', { label }), onClick: () => run(() => O.restoreObjects(entry)),
      }, t(grouped ? 'Restaurar conjunto' : 'Restaurar')), remove));
  }

  function render() {
    list.setAttribute('aria-labelledby', `objects-tab-${current}`);
    toggles.forEach((button, i) => {
      const selected = (i === 1) === (current === 'trash');
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    const active = current === 'active';
    trashTools.hidden = active;
    retention.value = String(O.trashRetentionDays());
    renderTrashSelection();
    filters.forEach((button, index) => button.setAttribute('aria-pressed', String(category === (index ? objectSections[index - 1][0] : ''))));
    if (!snapshot) return;
    clearPreviews();
    const term = normalized(search.value.trim());
    let entries;
    if (active) {
      const items = snapshot.objects.map((item) => ({ ...item, label: cardLabel(item.card), kind: objectKind(item.card) }));
      const represented = new Set(items.filter(({ card }) => card.type === 'board' && card.props.ref && !card.props.target)
        .map(({ card, path }) => W.boardDir([...path, card.props.ref])));
      for (const { path, title } of snapshot.boards) {
        if (!represented.has(W.boardDir(path))) items.push({ label: title, path, kind: 'space' });
      }
      const refs = new Set(items.map(({ card }) => card?.props.src).filter(Boolean));
      for (const entry of snapshot.trash) {
        for (const card of [...entry.cards || [], ...entry.contents.map(({ card }) => card)]) {
          for (const ref of mediaReferences(JSON.stringify(card.props))) refs.add(ref);
        }
      }
      for (const ref of snapshot.media) {
        if (refs.has(ref)) continue;
        const kind = W.isImageAsset(ref) ? 'image' : audioMime(ref) ? 'audio' : null;
        if (kind) items.push({ label: (kind === 'image' ? t('Imagem') : t('Áudio')) + ' ' + ref.split('.').at(-1).toUpperCase()
          + ' · ' + ref.slice(6, 14), kind, ref, path: [] });
      }
      entries = objectSections.flatMap(([kind]) => items.filter((item) => item.kind === kind
        && (!category || kind === category)
        && normalized(`${item.label} ${item.card?.type || ''} ${item.card?.body || ''} ${item.boardTitle || ''} ${pathLabel(item.path)}`).includes(term)));
    } else {
      const items = snapshot.trash.flatMap(trashItems);
      entries = objectSections.flatMap(([kind]) => items.filter((item) => item.kind === kind
        && (!category || kind === category)
        && normalized([item.label, item.card?.type, item.card?.body, pathLabel(item.entry.source || []),
          ...(item.primary ? item.names : [])].filter(Boolean).join(' ')).includes(term)));
    }
    filteredTrash = new Map(active ? [] : entries.map(({ entry }) => [entry.path, entry]));
    for (const path of selectedTrash) if (!filteredTrash.has(path)) selectedTrash.delete(path);
    const pages = Math.max(1, Math.ceil(entries.length / pageSize));
    page = Math.min(page, pages - 1);
    const visible = entries.slice(page * pageSize, (page + 1) * pageSize);
    previews = { jobs: new WeakMap(), releases: new Set(), observer: new IntersectionObserver((items, observer) => {
      for (const { target, isIntersecting } of items) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        previews?.jobs.get(target)?.().catch(() => {});
      }
    }, { root: list, rootMargin: '60px' }) };
    list.replaceChildren(...objectSections.flatMap(([kind, title]) => {
      const rows = visible.filter((item) => item.kind === kind);
      return rows.length ? [h('h4', { class: 'object-section-label' }, t(title)), ...rows.map(active ? activeRow : trashRow)] : [];
    }));
    pager.hidden = pages < 2;
    pager.replaceChildren(...(pages < 2 ? [] : [
      h('button', { type: 'button', class: 'btn', disabled: page === 0, onClick: () => { page--; list.scrollTop = 0; render(); } }, t('Anterior')),
      h('span', { class: 'muted small' }, `${page + 1} / ${pages}`),
      h('button', { type: 'button', class: 'btn', disabled: page >= pages - 1, onClick: () => { page++; list.scrollTop = 0; render(); } }, t('Próxima')),
    ]));
    if (!entries.length) list.append(h('p', { class: 'object-empty muted' }, term || category ? t('Nenhum objeto encontrado.')
      : active ? t('Este workspace ainda não tem objetos.') : t('A lixeira está vazia.')));
    status.textContent = entries.length === 1 ? t('{count} resultado', { count: entries.length }) : t('{count} resultados', { count: entries.length });
    renderTrashSelection();
  }

  navigateResults(search, list, { selector: 'button.object-result, .trash-row-check input' });
  search.addEventListener('input', () => { selectedTrash.clear(); page = 0; render(); });
  dialog.body.append(h('div', { class: 'object-manager-tools' },
    h('div', { class: 'object-view-tabs', role: 'tablist', 'aria-label': t('Estado dos objetos') }, toggles), search), filter, trashTools, list, pager, status);
  render();
  search.focus();
  status.textContent = t('Carregando…');
  const unsubscribe = bus.on('objects:changed', () => { if (!loading) refresh(); });
  refresh();
  return { dialog, refresh };
}
