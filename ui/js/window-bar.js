import { h, toast } from './core/util.js';
import { bus } from './core/bus.js';
import * as W from './core/workspace.js';
import { t } from './i18n.js';

function action(label, path, run) {
  return h('button', {
    type: 'button', class: 'icon-btn', title: label, 'aria-label': label,
    html: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`,
    onKeydown: e => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); },
    onClick: () => run().catch(error => toast(error.message || String(error))),
  });
}

export function historyControls() {
  const back = action(t('Voltar'), 'M20 12H4m7-7-7 7 7 7', () => W.navigateVisit(-1));
  const forward = action(t('Avançar'), 'M4 12h16m-7-7 7 7-7 7', () => W.navigateVisit(1));
  function sync() {
    back.disabled = !W.canNavigate(-1);
    forward.disabled = !W.canNavigate(1);
  }
  bus.on('board:opened', sync);
  bus.on('visits:changed', sync);
  sync();
  return h('div', { class: 'visit-nav' }, back, forward);
}

const key = 'anvil.integratedTitlebar';
const win = window.__TAURI__?.window?.getCurrentWindow();
const hideKey = 'anvil.hideWindowControls';
let pending = Promise.resolve();
let refreshControls;

function syncControls() {
  const hidden = localStorage.getItem(hideKey) !== '0';
  document.documentElement.classList.toggle('hide-window-controls', hidden);
  if (!hidden) refreshControls?.();
}

function setIntegrated(active) {
  pending = pending.then(async () => {
    await win.setDecorations(!active);
    syncControls();
    document.documentElement.classList.toggle('integrated-bar', active);
    localStorage.setItem(key, active ? '1' : '0');
  }).catch(error => toast(error.message || String(error)));
  return pending;
}

export function windowBarSettings(row) {
  const makeSwitch = () => h('button', { type: 'button', class: 'switch', role: 'switch', disabled: true });
  const title = makeSwitch();
  const controls = makeSwitch();
  const child = row(t('Ocultar botões de minimizar, maximizar e fechar'), null, controls);
  child.classList.add('window-buttons-option');
  function sync() {
    const active = document.documentElement.classList.contains('integrated-bar');
    for (const [button, checked] of [[title, active], [controls, localStorage.getItem(hideKey) !== '0']]) {
      button.classList.toggle('on', checked);
      button.setAttribute('aria-checked', String(checked));
      button.disabled = !win;
    }
    child.hidden = !active;
  }
  pending.then(sync);
  title.addEventListener('click', async () => {
    title.disabled = controls.disabled = true;
    await setIntegrated(!title.classList.contains('on'));
    sync();
  });
  controls.addEventListener('click', () => {
    localStorage.setItem(hideKey, controls.classList.contains('on') ? '0' : '1');
    syncControls();
    sync();
  });
  return h('div', { class: 'window-options' },
    row(t('Ocultar barra de título do sistema'), t('Arraste a área livre da barra superior para mover a janela.'), title), child);
}

export function setupWindowBar(top) {
  if (!win) return;
  const minimize = action(t('Minimizar'), 'M5 12h14', () => win.minimize());
  const square = 'M5 5h14v14H5z';
  const maximize = action(t('Maximizar'), square, () => win.toggleMaximize());
  const close = action(t('Fechar'), 'M5 5l14 14M19 5 5 19', async () => {
    await W.flushBeforeExit();
    await win.close();
  });
  const controls = h('div', { class: 'window-controls' }, minimize, maximize, close);
  top.append(controls);
  const drag = h('div', { class: 'window-grip', 'aria-hidden': 'true' });
  top.querySelector('.top-left').append(drag);
  top.addEventListener('mousedown', e => {
    if (!document.documentElement.classList.contains('integrated-bar') || e.button !== 0 ||
        !e.target.matches('#topbar, .top-left, .top-right, .window-grip, .top-sep')) return;
    e.preventDefault();
    (e.detail === 2 ? win.toggleMaximize() : win.startDragging()).catch(error => toast(error.message));
  });
  refreshControls = async () => {
    const full = await win.isMaximized();
    maximize.title = full ? t('Restaurar') : t('Maximizar');
    maximize.setAttribute('aria-label', maximize.title);
    maximize.querySelector('path').setAttribute('d', full ? 'M4 8h12v12H4zM8 8V4h12v12h-4' : square);
  };
  window.addEventListener('resize', () => {
    if (controls.offsetWidth) refreshControls();
  });
  if (localStorage.getItem(key) === '1') setIntegrated(true);
  syncControls();
}