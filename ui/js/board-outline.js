import { t } from './i18n.js';
import { bus } from './core/bus.js';
import { inlinePlainText } from './core/markdown.js';
import { $, h, icon } from './core/util.js';
import { ws } from './core/workspace.js';
import { titleLevel } from './cards/typography.js';
import { outlineLandmarks, revealPageEnd } from './canvas.js';

export function initBoardOutline() {
  const root = $('#board-outline');
  const list = h('ol', { class: 'outline-list', 'aria-label': t('Títulos do board') });
  const home = h('button', { class: 'outline-jump', type: 'button', onClick: () => jump(targets.get(firstId)?.reveal) },
    h('span', { html: icon('back-to-top', 16) }), t('Ir ao início'));
  const end = h('button', { class: 'outline-jump', type: 'button', onClick: () => jump(revealPageEnd) },
    h('span', { html: icon('go-to-bottom', 16) }), t('Ir ao fim'));
  const flyout = h('div', { class: 'outline-flyout', id: 'board-outline-panel', hidden: true },
    h('div', { class: 'outline-panel' }, list, h('div', { class: 'outline-actions' }, home, end)));
  const trigger = h('button', {
    class: 'outline-toggle', type: 'button', 'aria-label': t('Sumário'),
    'aria-controls': flyout.id, 'aria-expanded': 'false', html: icon('outline', 20),
    onClick: () => { pinned = !pinned; setOpen(pinned); },
  });
  root.append(trigger, flyout);
  let pinned = false;
  let closeTimer;
  let firstId;
  let targets = new Map();
  let listSignature;

  function setOpen(open) {
    clearTimeout(closeTimer);
    flyout.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) pinned = false;
  }

  function jump(reveal) {
    if (ws.objectBusy) return;
    setOpen(false);
    trigger.focus({ preventScroll: true });
    reveal?.();
  }

  function render() {
    const landmarks = outlineLandmarks();
    landmarks.sort((a, b) => a.y - b.y || a.x - b.x);
    targets = new Map(landmarks.map((card) => [card.id, card]));
    const titles = landmarks.filter(({ type }) => type === 'title').map((card) => ({
      id: card.id,
      level: titleLevel(card),
      label: inlinePlainText(card.body || '').trim().replace(/\s+/g, ' ') || t('Título sem texto'),
    }));
    firstId = (landmarks.find(({ type }) => type === 'banner') || titles[0])?.id;
    root.classList.toggle('hidden', !firstId);
    if (!firstId) setOpen(false);
    const signature = JSON.stringify(titles);
    if (signature === listSignature) return;
    listSignature = signature;
    list.hidden = !titles.length;
    list.replaceChildren(...titles.map(({ id, label, level }) =>
      h('li', {}, h('button', {
        class: 'outline-title', type: 'button', dataset: { level }, title: label,
        onClick: () => jump(targets.get(id)?.reveal),
      }, label))));
  }

  root.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') setOpen(true);
  });
  root.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse' && !pinned && !flyout.contains(document.activeElement)) {
      closeTimer = setTimeout(() => setOpen(false), 140);
    }
  });
  root.addEventListener('focusout', (event) => {
    if (!root.contains(event.relatedTarget) && !root.matches(':hover')) setOpen(false);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.stopPropagation();
    if (event.key !== 'Escape' || flyout.hidden) return;
    event.stopPropagation();
    setOpen(false);
    trigger.focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', (event) => {
    if (!flyout.hidden && !root.contains(event.target)) setOpen(false);
  });
  bus.on('board:opened', () => { setOpen(false); render(); });
  bus.on('board:changed', render);
  bus.on('synced:rendered', render);
}
