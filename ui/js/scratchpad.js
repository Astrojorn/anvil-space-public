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

const MIME = 'application/x-anvil-scratchpad';
const PAGE_SIZE = 18;
let openPanel;
let dragged;

const modelPath = (name) => W.splitPath(W.join(scratchpadDir, name));
const readModel = async (name) => parseBoard(await api.readText(W.boardFile(modelPath(name))));
const report = (error) => toast(error.message || String(error), 'error');

async function insert(name, at, model) {
  if (!modelFolder(name) || W.ws.syncedDraft || W.ws.objectBusy) return;
  const root = W.ws.root, path = W.ws.path;
  if (!at) {
    const center = C.viewportCenterWorld();
    const size = blockBounds(model.cards.filter(({ type }) => type !== 'arrow'));
    at = { x: center.x - size.w / 2, y: center.y - size.h / 2 };
  }
  const ids = await transferObjects(modelPath(name), model.cards.map(({ id }) => id), path, { copy: true, at });
  if (W.ws.root === root && W.ws.path === path) C.select(ids);
}

export function initScratchpadDrop(viewport) {
  viewport.addEventListener('dragover', (event) => {
    if (!dragged || dragged.root !== W.ws.root || !event.dataTransfer.types.includes(MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  viewport.addEventListener('drop', (event) => {
    if (!dragged || dragged.root !== W.ws.root || event.dataTransfer.getData(MIME) !== dragged.name) return;
    event.preventDefault();
    const { name, model } = dragged;
    dragged = null;
    insert(name, C.screenToWorld(event.clientX, event.clientY), model).catch(report);
  });
}

function miniature(cards) {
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
    applyObjectColor(tile, card.props.color);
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

export function toggleScratchpad(anchor) {
  if (openPanel?.matches(':popover-open')) {
    openPanel.hidePopover();
    return;
  }
  openPanel?.remove();
  const root = W.ws.root;
  let page = 0, revision = 0, pending = false;
  const panel = h('section', { class: 'scratchpad', popover: 'manual', role: 'dialog', 'aria-label': t('Modelos salvos') });
  openPanel = panel;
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
      if (alive()) syncSave();
    }
  }
  function previewRow(name, model) {
    const count = model.cards.filter(({ type }) => type !== 'arrow').length;
    const load = h('button', { class: 'scratchpad-model', type: 'button', draggable: 'true',
      'aria-label': t('Inserir {name}', { name: model.title }),
      onClick() { insert(name, undefined, model).catch(report); },
      onDragstart(event) {
        dragged = { name, root, model };
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData(MIME, name);
      },
      onDragend() { dragged = null; },
    }, miniature(model.cards), h('span', { class: 'scratchpad-model-text' },
      h('strong', { title: model.title }, model.title),
      h('span', { class: 'muted small' }, t(count === 1 ? '1 bloco' : '{count} blocos', { count }))));
    const row = h('div', { class: 'scratchpad-row' }, load);
    const action = (label, graphic, run) => h('button', { class: 'icon-btn', type: 'button',
      title: label, 'aria-label': label, html: icon(graphic, 16), onClick: run });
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
          }
        });
        field.focus();
        field.select();
      }),
      action(t('Mover modelo para a lixeira'), 'trash', () => mutate(() => W.runObjectOperation(async () => {
        if (alive()) await api.trash(W.join(scratchpadDir, name));
        return {};
      }))),
    );
    return row;
  }
  async function render() {
    const turn = ++revision;
    status.textContent = t('Carregando…');
    const dirs = await api.stat(scratchpadDir) ? await api.list(scratchpadDir) : [];
    const entries = dirs.filter(({ name, is_dir }) => is_dir && modelFolder(name))
      .sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
    const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    const models = await Promise.allSettled(entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
      .map(async ({ name }) => ({ name, model: await readModel(name) })));
    if (!alive() || turn !== revision) return;
    const rows = models.flatMap((item) => item.status === 'fulfilled' ? [previewRow(item.value.name, item.value.model)] : []);
    list.replaceChildren(...rows);
    status.textContent = rows.length ? '' : t('Selecione blocos no canvas e salve um modelo.');
    pager.replaceChildren(...(pages === 1 ? [] : [
      h('button', { type: 'button', class: 'btn', disabled: !page, onClick: () => { page--; loadPage(); } }, t('Anterior')),
      h('span', { class: 'muted small' }, `${page + 1} / ${pages}`),
      h('button', { type: 'button', class: 'btn', disabled: page + 1 === pages, onClick: () => { page++; loadPage(); } }, t('Próxima')),
    ]));
    placePanel();
  }
  const loadPage = () => render().catch((error) => { if (alive()) status.textContent = error.message || String(error); });
  panel.append(h('header', { class: 'scratchpad-head' }, h('strong', {}, t('Modelos salvos')), save),
    list, status, pager);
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
