import { bus } from '../core/bus.js';
import { t } from '../i18n.js';
import { blockBounds } from '../core/groups.js';
import { hasLineHead, isCurved, isLineSmooth, worldLinePoints } from '../core/lines.js';
import { isCardLocked } from '../core/format.js';
import { applyObjectColor } from '../color-picker.js';
import { applyCardBorder } from '../core/page-border.js';
import { cardTypes } from '../core/registry.js';
import { readSyncedBoard, syncedInsets, syncedMinimum, syncedPath } from '../core/synced-blocks.js';
import * as W from '../core/workspace.js';
import { followFolderLink } from '../object-dialogs.js';
import { supportsTextAlign, textAlign, titleLevel } from './typography.js';
import { applyBannerPalette, createBannerBand, placeBannerBand } from './banner-band.js';
import { createDividerBand, placeDividerBand } from './shapes.js';
import { paintLine } from './line.js';

const SVG = 'http://www.w3.org/2000/svg';

export const syncedGroup = {
  type: 'synced', label: t('Grupo sincronizado'), icon: 'sync',
  size: { w: 336, h: 216 }, minSize: { w: 212, h: 110 },
  mount(host, _, ctx) {
    const { h, icon } = ctx;
    const label = h('span', { class: 'synced-label' }, t('Grupo sincronizado'));
    const edit = h('button', {
      type: 'button', class: 'synced-edit', 'data-no-drag': '', disabled: true,
      onClick: () => openEditor(), onKeydown(event) { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); },
    }, t('Editar blocos'));
    const status = h('p', { class: 'synced-status', role: 'status' }, t('Carregando blocos…'));
    const lines = document.createElementNS(SVG, 'svg');
    lines.classList.add('synced-lines');
    const bands = h('div', { class: 'synced-bands', 'aria-hidden': 'true' });
    const content = h('div', { class: 'synced-content' }, bands, lines);
    const preview = h('div', { class: 'synced-preview' }, status, content);
    host.append(h('div', { class: 'synced-header' }, h('span', { html: icon('sync', 16) }), label, edit), preview);
    const nodes = new Map();
    let cards = new Map();
    let bounds = blockBounds([]);
    let revision = 0;
    let activeId = null;
    let sourceId;
    let signature;

    function openEditor() {
      if (!activeId || edit.disabled || W.ws.objectBusy) return;
      W.beginSyncedDraft(activeId, ctx.card.id).catch(error);
    }

    function error(reason) {
      ctx.toast(reason.message || String(reason), 'error');
    }

    function memberContext(id, band) {
      const syncId = activeId;
      return {
        ...ctx,
        readOnly: true,
        get card() { return cards.get(id); },
        setBody() {},
        setProp() {},
        commit() {},
        refresh() { nodes.get(id)?.ctrl?.update?.(); },
        assetURL: (src) => W.assetURL(src, syncedPath(syncId)),
        boardPath: syncedPath(syncId),
        acquireBannerAsset: (src) => W.acquireBannerAsset(src, syncedPath(syncId)),
        requestAssetPoster: (src) => W.requestAssetPoster(src, syncedPath(syncId)),
        bannerReadOnly: true,
        bookmarkPath: syncedPath(syncId),
        setBannerPalette: (palette) => applyBannerPalette(band, palette),
      };
    }

    function stopMemberAction(event) {
      if (event.target.closest('a')) return;
      event.stopImmediatePropagation();
      event.preventDefault();
    }

    function mountMember(card) {
      const def = cardTypes.get(card.type);
      const body = h('div', { class: 'card-body' });
      const el = h('div', { class: 'card synced-member', dataset: { type: card.type } }, body);
      const band = card.type === 'divider' ? createDividerBand() : card.type === 'banner' ? createBannerBand() : null;
      const member = memberContext(card.id, band);
      if (card.type !== 'board' && card.type !== 'doc') {
        // Preserve pointer selection of the outer card and links, while disabling member editors.
        body.addEventListener('click', stopMemberAction, true);
        body.addEventListener('dblclick', stopMemberAction, true);
      }
      const node = { el, band, ctrl: {}, signature: null };
      if (card.type === 'board' || card.type === 'doc') {
        const text = h('div', { class: 'ref-title' });
        body.append(h('div', { class: 'ref' }, h('span', { class: 'ref-ico', html: icon(def.icon, 20) }), text));
        body.addEventListener('dblclick', (event) => {
          event.stopPropagation();
          const current = member.card;
          if (current.type === 'doc' && (current.props.ref || W.validTopicId(current.props.topicId))) {
            const path = current.props.topicId ? W.topicFile(current.props.topicId) : W.join(syncedPath(activeId), current.props.ref);
            bus.emit('doc:open', { path, sourceId });
          } else if (current.type === 'board') {
            W.resolveBoardReference(current, syncedPath(activeId))
              .then(({ path }) => W.openBoard(path, { existingOnly: true })).catch(error);
          }
        });
        node.ctrl.update = () => { text.textContent = member.card.body || def.label; };
      } else if (def && card.type !== 'synced' && (!def.plugin || def.plugin === 'core')) {
        node.ctrl = def.mount(body, card, member) || {};
      } else body.textContent = card.body || card.type;
      return node;
    }

    function sizePreview() {
      const card = ctx.card;
      if (!card) return;
      const { side, top } = syncedInsets;
      Object.assign(content.style, {
        width: `${bounds.w}px`, height: `${bounds.h}px`,
        left: `${Math.max(0, (card.w - 2 * side - 2 - bounds.w) / 2)}px`,
        top: `${Math.max(0, (card.h - top - side - 2 - bounds.h) / 2)}px`,
      });
    }

    function renderArrows() {
      lines.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${Math.max(1, bounds.w)} ${Math.max(1, bounds.h)}`);
      lines.replaceChildren();
      for (const card of cards.values()) {
        if (card.type !== 'arrow') continue;
        const points = worldLinePoints(card, (id) => cards.get(id));
        if (points.length < 2) continue;
        const line = document.createElementNS(SVG, 'path');
        line.setAttribute('class', 'line');
        paintLine(line, points, isCurved(card), hasLineHead(card), isLineSmooth(card));
        const arrow = document.createElementNS(SVG, 'g');
        arrow.setAttribute('class', 'arrow');
        applyObjectColor(arrow, card.props.color);
        arrow.append(line);
        lines.append(arrow);
      }
    }

    function render(board) {
      const next = JSON.stringify(board);
      if (next === signature && !content.hidden) return;
      signature = next;
      sourceId = board.meta.syncSourceId;
      cards = new Map(board.cards.map((card) => [card.id, { ...card, props: { ...card.props } }]));
      const members = [...cards.values()].filter(({ type }) => type !== 'arrow');
      bounds = blockBounds(members);
      for (const [id, node] of nodes) {
        if (cards.get(id)?.type === node.el.dataset.type) continue;
        node.ctrl.destroy?.();
        node.el.remove();
        node.band?.remove();
        nodes.delete(id);
      }
      for (const [index, card] of members.entries()) {
        let node = nodes.get(card.id);
        if (!node) {
          node = mountMember(card);
          nodes.set(card.id, node);
          content.append(node.el);
          if (node.band) bands.append(node.band);
        }
        Object.assign(node.el.style, {
          left: `${card.x - bounds.x}px`, top: `${card.y - bounds.y}px`,
          width: `${card.w}px`, height: `${card.h}px`, zIndex: card.type === 'frame' ? 0 : index + 1,
        });
        if (node.band) {
          if (card.type === 'divider') placeDividerBand(node.band, card, card.y - bounds.y);
          else placeBannerBand(node.band, card.x - bounds.x, card.y - bounds.y, card.w, card.h);
          node.band.style.zIndex = index + 1;
        }
        applyObjectColor(node.el, card.props.color);
        applyCardBorder(node.el, card);
        if (supportsTextAlign(card)) node.el.dataset.align = textAlign(card);
        if (card.type === 'title') node.el.dataset.level = titleLevel(card);
        node.el.classList.toggle('card-locked', isCardLocked(card));
        const signature = JSON.stringify(card);
        if (signature !== node.signature && !node.ctrl.editing) {
          node.signature = signature;
          node.ctrl.update?.();
          node.ctrl.resized?.(card);
        }
      }
      label.textContent = board.title || t('Grupo sincronizado');
      edit.disabled = false;
      status.textContent = t('Grupo vazio');
      status.hidden = members.length > 0;
      content.hidden = false;
      const minimum = syncedMinimum(bounds);
      ctx.ensureMinimumSize?.(minimum);
      sizePreview();
      renderArrows();
      bus.emit('synced:rendered');
    }

    async function load() {
      const turn = ++revision;
      try {
        const board = await readSyncedBoard(activeId);
        if (turn === revision) render(board);
      } catch {
        if (turn !== revision) return;
        content.hidden = true;
        status.hidden = false;
        status.textContent = t('Grupo sincronizado indisponível');
        edit.disabled = true;
        bus.emit('synced:rendered');
      }
    }

    preview.addEventListener('click', (event) => {
      const link = event.target.closest('a[data-wiki]');
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      followFolderLink(link.dataset.wiki, syncedPath(activeId), { anchor: link, sourceId }).catch(error);
    });
    const unsubscribe = bus.on('synced:changed', ({ syncId, board }) => {
      if (syncId !== activeId) return;
      revision++;
      render(board);
    });
    function clearMembers() {
      for (const node of nodes.values()) {
        node.ctrl.destroy?.();
        node.el.remove();
        node.band?.remove();
      }
      nodes.clear();
      cards.clear();
      lines.replaceChildren();
    }
    const ctrl = {
      edit: openEditor,
      resized: sizePreview,
      minimumSize: () => syncedMinimum(bounds),
      async resume() {
        await load();
        for (const node of nodes.values()) node.ctrl.resume?.();
      },
      previewBlocks() {
        if (content.hidden) return [];
        return [...nodes].map(([id, { el }]) => ({ member: cards.get(id), element: el }));
      },
      update() {
        if (ctx.card.props.syncId === activeId) return;
        clearMembers();
        content.hidden = true;
        status.hidden = false;
        status.textContent = t('Carregando blocos…');
        edit.disabled = true;
        activeId = ctx.card.props.syncId;
        load();
      },
      destroy() {
        revision++;
        activeId = null;
        unsubscribe();
        clearMembers();
      },
    };
    ctrl.update();
    return ctrl;
  },
};
