import { t } from './i18n.js';
import { h, icon, toast } from './core/util.js';
import { api } from './core/api.js';
import { parseBoard, serializeBoard, uid } from './core/format.js';
import { blockBounds } from './core/groups.js';
import { cardTypes } from './core/registry.js';
import { applyObjectColor } from './color-picker.js';
import * as W from './core/workspace.js';
import * as C from './canvas.js';
import { modelFolder, scratchpadDir, transferObjects } from './core/objects.js';
import { bus } from './core/bus.js';

import { modal } from './dialogs.js';
import { modelPath, catalog, categories, recordUse, updateCatalog, savePreset } from './core/models.js';

const MIME = 'application/x-anvil-scratchpad';
const PAGE_SIZE = 18;
let openPanel;
let dragged;
const ghost = h('div', { class: 'model-size-ghost', 'aria-hidden': 'true' });

const readModel = async (name) => parseBoard(await api.readText(W.boardFile(modelPath(name))));
const report = (error) => toast(error.message || String(error), 'error');

async function insert(name, at, model) {
  if (!modelFolder(name) || W.ws.syncedDraft || W.ws.objectBusy) return;
  const root = W.ws.root, path = W.ws.path;
  if (['size', 'style'].includes(model.meta.modelKind)) {
    C.applySavedPreset(model.meta.modelKind, model.cards[0], at?.target ? [at.target] : [...C.selection]);
    await recordUse(root, name);
    return;
  }
  if (!at) {
    const center = C.viewportCenterWorld();
    const size = blockBounds(model.cards.filter(({ type }) => type !== 'arrow'));
    at = { x: center.x - size.w / 2, y: center.y - size.h / 2 };
  }
  const ids = await transferObjects(modelPath(name), model.cards.map(({ id }) => id), path, { copy: true, at });
  if (W.ws.root === root && W.ws.path === path) C.select(ids);
  await recordUse(root, name);
}

export function initScratchpadDrop(viewport) {
  viewport.addEventListener('dragover', (event) => {
    if (!dragged || dragged.root !== W.ws.root || !event.dataTransfer.types.includes(MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (dragged.model.meta.modelKind === 'size') {
      const sample = dragged.model.cards[0];
      const target = event.target.closest('.card[data-id]')?.getBoundingClientRect();
      Object.assign(ghost.style, {
        left: (target?.left ?? event.clientX) + 'px', top: (target?.top ?? event.clientY) + 'px',
        width: sample.w * C.view.zoom + 'px', height: sample.h * C.view.zoom + 'px',
      });
      if (!ghost.isConnected) document.body.append(ghost);
    }
  });
  viewport.addEventListener('dragleave', e => { if (!viewport.contains(e.relatedTarget)) ghost.remove(); });
  viewport.addEventListener('drop', (event) => {
    ghost.remove();
    if (!dragged || dragged.root !== W.ws.root || event.dataTransfer.getData(MIME) !== dragged.name) return;
    event.preventDefault();
    const { name, model, refresh } = dragged;
    dragged = null;
    const at = C.screenToWorld(event.clientX, event.clientY);
    at.target = event.target.closest('.card[data-id]')?.dataset.id;
    insert(name, at, model).then(refresh).catch(report);
  });
}

function miniature(cards, kind) {
  const display = cards.filter(({ type }) => type !== 'arrow');
  const bounds = blockBounds(display);
  const scale = Math.min(45 / Math.max(bounds.w, 1), 32 / Math.max(bounds.h, 1));
  const preview = h('span', { class: 'scratchpad-preview', 'aria-hidden': 'true' });
  for (const card of display.slice(0, 32)) {
    const tile = h('i', { class: 'card scratchpad-sample', style: {
      left: `${(52 - bounds.w * scale) / 2 + (card.x - bounds.x) * scale}px`,
      top: `${(38 - bounds.h * scale) / 2 + (card.y - bounds.y) * scale}px`,
      width: `${Math.max(card.w * scale, 2)}px`, height: `${Math.max(card.h * scale, 2)}px`,
    } });
    if (kind === 'size') tile.classList.add('model-size');
    else {
      applyObjectColor(tile, card.props.color);
      if (card.props.borderColor) tile.style.border = '2px solid ' + card.props.borderColor;
    }
    preview.append(tile);
  }
  return preview;
}

function defaultTitle() {
  const cards = [...C.selection].map(W.findCard).filter((card) => card && card.type !== 'arrow');
  if (!cards.length) return '';
  if (cards.length > 1) return t('{count} blocos', { count: cards.length });
  const card = cards[0];
  return (card.props.assetName || card.body).trim().split('\n')[0].slice(0, 60)
    || cardTypes.get(card.type)?.label || t('Modelo do canvas');
}

export function toggleScratchpad(anchor, manage = false) {
  if (openPanel?.matches(':popover-open')) {
    openPanel.hidePopover();
    return;
  }
  if (!manage) openPanel?.remove();
  const root = W.ws.root;
  let page = 0, revision = 0, pending = false;
  let names, pins, usage;
  const collapsed = new Set();
  let needsRefresh = false;
  const selected = () => [...C.selection].map(W.findCard).filter(card => card && card.type !== "arrow");
  let panel = h('section', { class: 'scratchpad', popover: 'manual', role: 'dialog', 'aria-label': t('Modelos salvos') });
  if (!manage) openPanel = panel;
  const list = h('div', { class: 'scratchpad-list' });
  const status = h('p', { class: 'muted small scratchpad-status', role: 'status' });
  const pager = h('div', { class: 'scratchpad-pager' });
  const save = h('button', { class: 'btn primary', type: 'button', onClick: () => mutate(async () => {
    const ids = [...C.selection], title = defaultTitle();
    if (!title) return;
    await transferObjects(W.ws.path, ids, modelPath(uid('modelo')), { copy: true, at: { x: 0, y: 0 }, modelTitle: title });
    page = 0;
  }) }, t('Salvar seleção'));

  const alive = () => panel.isConnected && root === W.ws.root;
  function syncSave() {
    const cards = selected();
    style.disabled = pending || cards.length !== 1;
    size.disabled = style.disabled || cardTypes.get(cards[0]?.type)?.resizable === false;
    save.disabled = pending || ![...C.selection].some((id) => {
      const card = W.findCard(id);
      return card && card.type !== 'arrow';
    });
  }
  async function mutate(action) {
    if (pending || !alive()) return;
    pending = true;
    list.inert = true;
    syncSave();
    try { await action(); await render(); }
    catch (error) { if (alive()) status.textContent = error.message || String(error); }
    finally {
      pending = false;
      list.inert = false;
      if (alive()) { syncSave(); refreshExternal(); }
    }
  }
  function previewRow(name, model) {
    const count = model.cards.filter(({ type }) => type !== 'arrow').length;
    const kind = model.meta.modelKind;
    const uses = usage[name]?.count || 0;
    const info = kind === 'size' ? t('Tamanho') + (model.title.includes(' × ') ? '' : ' · ' + model.cards[0].w + ' × ' + model.cards[0].h) :
      kind === 'style' ? t('Estilo') : t(count === 1 ? '1 bloco' : '{count} blocos', { count });
    const load = h('button', { class: 'scratchpad-model', type: 'button', draggable: 'true',
      'aria-label': t('Inserir {name}', { name: model.title }),
      onClick() { mutate(async () => { await insert(name, undefined, model); }); },
      onDragstart(event) {
        dragged = { name, root, model, refresh: () => { if (alive()) loadPage(); } };
        event.dataTransfer.effectAllowed = manage ? 'move' : 'copy';
        event.dataTransfer.setData(MIME, name);
      },
      onDragend() { ghost.remove(); dragged = null; refreshExternal(); },
    }, miniature(model.cards, kind), h('span', { class: 'scratchpad-model-text' },
      h('strong', { title: model.title }, model.title),
      h('span', { class: 'muted small' }, info + (uses ? ' · ' + uses + '×' : ''))));
    const row = h('div', { class: 'scratchpad-row' }, load);
    if (kind === 'size' || kind === 'style') {
      load.setAttribute('aria-label', t('Aplicar {name}', { name: model.title }));
      load.title = t('Aplique à seleção ou arraste sobre um bloco.');
    }
    const action = (label, graphic, run) => h('button', { class: 'icon-btn', type: 'button',
      title: label, 'aria-label': label, html: icon(graphic, 16), onClick: run });
    row.dataset.model = name;
    if (manage) {
      const pinned = pins.has(name);
      const button = action(t(pinned ? 'Desafixar modelo' : 'Fixar modelo'), 'pin', () => pin(name));
      button.setAttribute('aria-pressed', String(pinned));
      row.append(button);
    }
    row.append(
      action(t('Renomear modelo'), 'edit', () => {
        const field = h('input', { class: 'field', value: model.title, maxlength: 80, 'aria-label': t('Nome do modelo') });
        const apply = (event) => {
          event.preventDefault();
          const title = field.value.trim();
          if (!title) { field.focus(); return; }
          mutate(() => W.runObjectOperation(async () => {
            if (!alive()) return {};
            const path = W.boardFile(modelPath(name));
            const previous = await api.readText(path);
            const current = parseBoard(previous);
            if (current.title !== model.title) throw new Error(t('O nome do modelo foi alterado. Abra a lista novamente.'));
            current.title = title;
            await api.writeText(path, serializeBoard(current), previous);
            return {};
          }));
        };
        row.replaceChildren(h('form', { class: 'scratchpad-rename', onSubmit: apply }, field,
          h('button', { type: 'submit', class: 'btn' }, t('Salvar'))));
        field.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') {
            event.preventDefault(); event.stopPropagation();
            const restored = previewRow(name, model);
            row.replaceWith(restored);
            restored.querySelector('.scratchpad-model')?.focus();
            refreshExternal();
          }
        });
        field.focus();
        field.select();
      }),
      action(t('Mover modelo para a lixeira'), 'trash', () => mutate(() => W.runObjectOperation(async () => {
        if (alive()) {
          await api.trash(W.join(scratchpadDir, name));
          const { raw, pinned, usage } = await catalog();
          delete usage[name];
          if (raw) await api.writeText(scratchpadDir + '/catalog.json', JSON.stringify({ pinned: pinned.filter(id => id !== name), usage }), raw);
        }
        return {};
      }))),
    );
    return row;
  }
  function pin(name, before) {
    return mutate(() => updateCatalog(root, state => {
      state.pinned = state.pinned.filter(id => names.has(id));
      const was = state.pinned.includes(name);
      state.pinned = state.pinned.filter(id => id !== name);
      if (was && before === undefined) return;
      if (state.pinned.length >= 6) throw new Error(t('Desafixe um modelo para fixar outro.'));
      const index = state.pinned.indexOf(before);
      state.pinned.splice(index < 0 ? state.pinned.length : index, 0, name);
    }));
  }
  function section(label, entries, models, pins = false) {
    const body = h('div', { class: 'model-grid' });
    for (const { name } of entries) {
      const model = models.get(name);
      if (model) body.append(previewRow(name, model));
    }
    const box = h('section', { class: 'model-section' + (pins ? ' model-pins' : ''), 'aria-label': t(label) },
      h('h3', {}, t(label), pins ? ' · ' + entries.length + '/6' : ''), body);
    if (!manage) {
      const heading = box.firstElementChild;
      const toggle = h('button', { class: 'model-toggle', type: 'button' }, heading.textContent);
      function expand(open) {
        body.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (open) collapsed.delete(label);
        else collapsed.add(label);
      }
      toggle.addEventListener('click', () => { expand(body.hidden); placePanel(); });
      expand(!collapsed.has(label));
      heading.replaceChildren(toggle);
    }
    if (!body.children.length) body.append(h('span', { class: 'muted small' },
      t(pins ? 'Fixe até seis modelos.' : 'Nenhum uso ainda.')));
    if (manage && pins) {
      box.addEventListener('dragover', e => {
        if (!dragged || dragged.root !== root) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        box.classList.add('is-over');
      });
      box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) box.classList.remove('is-over'); });
      box.addEventListener('drop', e => {
        box.classList.remove('is-over');
        if (!dragged || dragged.root !== root) return;
        e.preventDefault();
        const before = e.target.closest('.scratchpad-row')?.dataset.model || null;
        if (before !== dragged.name) pin(dragged.name, before);
        dragged = null;
      });
    }
    return box;
  }
  async function render() {
    const turn = ++revision;
    status.textContent = t('Carregando…');
    const dirs = await api.stat(scratchpadDir) ? await api.list(scratchpadDir) : [];
    const state = await catalog();
    if (!alive() || turn !== revision) return;
    const { all, pinned, frequent, recent, fresh } = categories(dirs, state);
    names = new Set(all.map(e => e.name));
    pins = new Set(pinned.map(e => e.name));
    usage = state.usage;
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    const visible = all.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const sections = manage ? [['Fixados', pinned, true], ['Todos os modelos', visible]] :
      [['Fixados', pinned, true], ['Mais usados', frequent], ['Usados por último', recent]];
    // Keep unused templates accessible without assigning fictitious uses.
    if (!manage && fresh.length) sections.push(['Salvos recentemente', fresh]);
    const ids = [...new Set(sections.flatMap(([, items]) => items.map(e => e.name)))];
    const models = new Map();
    for (let start = 0; start < ids.length; start += 4) {
      await Promise.allSettled(ids.slice(start, start + 4).map(async id => models.set(id, await readModel(id))));
      if (!alive() || turn !== revision) return;
    }
    list.replaceChildren(...sections.map(([label, entries, pin]) => section(label, entries, models, pin)));
    if (!manage && fresh.length && !pinned.length) list.prepend(list.lastElementChild);
    status.textContent = ids.length !== models.size ? t('Alguns modelos não puderam ser lidos.') :
      !all.length ? t('Selecione blocos no canvas e salve um modelo.') : '';
    pager.replaceChildren(...(!manage || pages === 1 ? [] : [
      h('button', { type: 'button', class: 'btn', disabled: !page, onClick: () => { page--; loadPage(); } }, t('Anterior')),
      h('span', { class: 'muted small' }, `${page + 1} / ${pages}`),
      h('button', { type: 'button', class: 'btn', disabled: page + 1 === pages, onClick: () => { page++; loadPage(); } }, t('Próxima')),
    ]));
    if (!manage) placePanel();
  }
  const loadPage = () => render().catch((error) => { if (alive()) status.textContent = error.message || String(error); });
  function refreshExternal() {
    if (!needsRefresh || !alive() || pending || dragged || list.querySelector('.scratchpad-rename')) return;
    needsRefresh = false;
    loadPage();
  }
  const stopModels = bus.on('models:changed', changedRoot => {
    if (changedRoot === root) {
      needsRefresh = true;
      refreshExternal();
    }
  });
  const preset = (kind, label) => h('button', { class: 'btn', type: 'button',
    title: t('Selecione um bloco no canvas.'), onClick: () => mutate(async () => {
      const card = selected()[0];
      if (!card) return;
      await savePreset(kind, card, kind === 'size' ? `${card.w} × ${card.h} px` : t('Estilo') + ' · ' + defaultTitle());
    }) }, t(label));
  const size = preset('size', 'Salvar tamanho'), style = preset('style', 'Salvar estilo');
  if (manage) {
    const dialog = modal({ title: t('Gerenciar modelos'), wide: true, trapFocus: true, className: 'model-manager',
      onClose: () => { dragged = null; stopModels(); unsubscribe(); anchor.focus(); } });
    const unsubscribe = bus.on('board:opened', () => { if (root !== W.ws.root) dialog.close(); });
    dialog.body.append(h('p', { class: 'muted small' }, t('Arraste para Fixados ou use o alfinete.')), list, status, pager);
    panel = dialog.el;
    loadPage();
    return;
  }
  panel.append(h('header', { class: 'scratchpad-head' }, h('strong', {}, t('Modelos salvos')), save),
    h('div', { class: 'model-actions' }, size, style), list, status,
    h('button', { type: 'button', class: 'btn', onClick: () => {
      panel.hidePopover();
      toggleScratchpad(anchor, true);
    } }, t('Ver todos e gerenciar')));
  document.body.append(panel);
  function placePanel() {
    const rect = anchor.getBoundingClientRect();
    panel.style.left = `${Math.min(rect.right + 10, Math.max(8, innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(rect.top, innerHeight - panel.offsetHeight - 8))}px`;
  }
  panel.showPopover();
  placePanel();
  anchor.setAttribute('aria-expanded', 'true');
  const events = new AbortController();
  window.addEventListener('resize', placePanel, { signal: events.signal });
  document.addEventListener('pointerdown', (event) => {
    if (!panel.contains(event.target) && !anchor.contains(event.target)) panel.hidePopover();
  }, { capture: true, signal: events.signal });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.target.closest?.('.scratchpad-rename')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    panel.hidePopover();
    anchor.focus({ preventScroll: true });
  }, { capture: true, signal: events.signal });
  const stopSelection = bus.on('selection:changed', syncSave);
  const stopBoard = bus.on('board:opened', () => { if (root !== W.ws.root && panel.matches(':popover-open')) panel.hidePopover(); });
  panel.addEventListener('toggle', (event) => {
    if (event.newState !== 'closed') return;
    events.abort();
    stopModels();
    stopSelection();
    stopBoard();
    anchor.setAttribute('aria-expanded', 'false');
    panel.remove();
    if (openPanel === panel) openPanel = null;
  });
  syncSave();
  if (!save.disabled) save.focus({ preventScroll: true });
  loadPage();
}
