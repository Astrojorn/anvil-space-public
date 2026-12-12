import { t } from './i18n.js';
import { api, isTauri } from './core/api.js';
import { flushActivity } from './core/activity.js';
import { h, toast } from './core/util.js';
import { flushBeforeAppUpdate } from './core/workspace.js';

const supported = isTauri && navigator.userAgent.includes('Windows');
let latest;
let checking;
let installing = false;

export const isInstallingUpdate = () => installing;

function check() {
  checking ??= api.appUpdateCheck().then((result) => {
    latest = result;
    return result;
  }).finally(() => { checking = null; });
  return checking;
}

export function scheduleAppUpdateCheck() {
  if (!supported) return;
  window.setTimeout(() => {
    check().then((result) => {
      if (result.state === 'available') {
        toast(t('Anvil Space {version} disponível em Configurações → Sobre.', { version: result.version }));
      }
    }).catch(() => {}); // Offline apps keep working and manual checks report failures.
  }, 2200);
}

export function appUpdateSettings() {
  if (!supported) return null;
  const status = h('p', { class: 'muted', role: 'status' });
  const notes = h('p', { class: 'app-update-notes', hidden: true });
  const lookup = h('button', { class: 'btn', type: 'button' }, t('Verificar atualizações'));
  const install = h('button', { class: 'btn primary', type: 'button', hidden: true }, t('Baixar e reiniciar'));

  const render = () => {
    const available = latest?.state === 'available';
    lookup.disabled = installing || !!checking || latest?.state === 'disabled';
    install.disabled = installing || !!checking;
    install.hidden = !available;
    notes.hidden = !available || !latest.notes;
    notes.textContent = available ? latest.notes : '';
    if (installing) return;
    status.textContent = checking ? t('Verificando atualizações…')
      : available ? t('Versão {value}', { value: latest.version })
      : latest?.state === 'current' ? t('O Anvil Space está atualizado.')
      : latest?.state === 'disabled' ? t('Atualizações indisponíveis nesta edição.') : '';
  };
  lookup.addEventListener('click', async () => {
    const request = check();
    render();
    let error;
    try { await request; } catch (cause) { error = cause; }
    render();
    if (error) status.textContent = t('Falha ao verificar atualizações.') + ' ' + (error.message || error);
  });
  install.addEventListener('click', async () => {
    if (installing || latest?.state !== 'available') return;
    const { version } = latest;
    installing = true;
    render();
    status.textContent = t('Baixando atualização…');
    try {
      await api.appUpdateDownload(version);
      status.textContent = t('Salvando antes de reiniciar…');
      await flushBeforeAppUpdate();
      await flushActivity();
      await api.appUpdateInstall(version);
    } catch (error) {
      installing = false;
      render();
      status.textContent = t('A atualização foi interrompida.') + ' ' + (error.message || String(error));
    }
  });
  render();
  if (checking) checking.then(render, render);
  return h('div', { class: 'app-update-settings' },
    h('div', { class: 'modal-actions left' }, lookup, install), status, notes);
}
