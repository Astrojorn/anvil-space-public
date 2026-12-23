import { bus } from './core/bus.js';
import { api, isTauri } from './core/api.js';
import { flushActivity } from './core/activity.js';
import * as W from './core/workspace.js';
import { h } from './core/util.js';
import { interfaceLanguage, t } from './i18n.js';

export function backupSettings(openWorkspace) {
  const panel = h('section', {}, h('h3', {}, t('Backup e restauração')));
  if (!isTauri) {
    panel.append(h('p', { class: 'muted' }, t('Disponível no Anvil Space desktop.')));
    return { panel, open() {} };
  }
  const transferDot = h('span', { class: 'dot', 'data-state': 'syncing', 'aria-hidden': 'true', hidden: true });
  const status = h('span', { role: 'status', class: 'muted' });
  const folders = h('ul', { class: 'backup-folders' });
  const history = h('ol', { class: 'backup-history' });
  const restored = h('div', {});
  let loaded = false, busy = false, profile;
  const message = (value) => { status.textContent = value; };
  const buttons = h('div', { class: 'backup-controls' });
  const updateBusy = () => {
    panel.setAttribute('aria-busy', String(busy));
    for (const control of panel.querySelectorAll('button')) control.disabled = busy;
    if (!busy) runLocal.disabled = !profile?.destinations.length;
  };
  async function run(task) {
    if (busy) return;
    busy = true;
    updateBusy();
    try { await task(); }
    catch (error) { message(error.message || String(error)); }
    finally { busy = false; updateBusy(); }
  }
  const button = (text, action, primary = false) => h('button', { type: 'button',
    class: primary ? 'btn primary' : 'btn', onClick: () => run(action) }, text);
  function render(next) {
    profile = next;
    folders.replaceChildren(...(next.destinations.length ? next.destinations.map((path) =>
      h('li', {}, h('code', {}, path), button(t('Remover destino'), async () => {
        render(await api.backupRemoveDestination(path));
        message(t('Destino removido da lista.'));
      }))) : [h('li', { class: 'muted' }, t('Nenhum destino configurado.'))]));
    const date = new Intl.DateTimeFormat(interfaceLanguage(), { dateStyle: 'short', timeStyle: 'short' });
    history.replaceChildren(...(next.history.length ? next.history.map(({ time, results }) => h('li', {},
      h('time', {}, date.format(new Date(time * 1000))), h('ul', {}, results.map(({ destination, path, error }) =>
        h('li', {}, destination + ' — ' + (error || path))))))
      : [h('li', { class: 'muted' }, t('Nenhuma execução registrada.'))]));
  }
  async function prepare() {
    await W.flushNavigation();
    await W.flushBoardTasks();
    await W.flush();
    await Promise.all([W.flushTabSession(), W.flushLogs(), flushActivity()]);
    if (W.ws.saveState === 'error' || W.ws.dirty) throw new Error(t('Salve o workspace antes do backup.'));
  }
  async function backup(local, cloud) {
    message(t('Preparando backup do workspace…'));
    await prepare();
    transferDot.hidden = false;
    message(cloud ? t('Enviando backup para a nuvem…') : t('Gravando as cópias do backup…'));
    bus.emit('backup:transfer', true);
    let results;
    try { results = await api.backupRun(local, cloud); }
    finally { transferDot.hidden = true; bus.emit('backup:transfer', false); }
    const ok = results.filter(({ error }) => !error).length;
    const failures = results.filter(({ error }) => error).map(({ destination, error }) => destination + ' — ' + error);
    message(t('{ok} de {total} destinos concluídos.', { ok, total: results.length }) + (failures.length ? ' ' + failures.join(' · ') : ''));
    render(await api.backupSettings());
  }
  async function restore(cloud) {
    message(t('Restaurando em um novo workspace…'));
    if (cloud) { transferDot.hidden = false; bus.emit('backup:transfer', true); }
    let path;
    try { path = await api.backupRestore(cloud); }
    finally { if (cloud) { transferDot.hidden = true; bus.emit('backup:transfer', false); } }
    if (!path) { message(t('Restauração cancelada.')); return; }
    message(t('Workspace restaurado.'));
    restored.replaceChildren(h('p', {}, path), button(t('Abrir workspace restaurado'), () => openWorkspace(path)));
  }
  const add = button(t('Adicionar pasta'), async () => { render(await api.backupAddDestination()); message(t('Destinos atualizados.')); });
  const runLocal = button(t('Fazer backup agora'), () => backup(true, null), true);
  buttons.append(add, runLocal, button(t('Restaurar backup ZIP'), () => restore(null)));
  const url = h('input', { type: 'password', class: 'field', autocomplete: 'off', spellcheck: 'false', placeholder: t('URL assinada HTTPS') });
  const password = h('input', { type: 'password', class: 'field', autocomplete: 'new-password', placeholder: t('Pelo menos 12 caracteres') });
  const both = h('input', { type: 'checkbox' });
  function cloudRequest() {
    const request = { url: url.value.trim(), password: password.value };
    if (!request.url || [...request.password].length < 12) throw new Error(t('Informe a URL assinada e uma senha com pelo menos 12 caracteres.'));
    url.value = password.value = '';
    return request;
  }
  panel.append(
    h('p', { class: 'muted' }, t('Adicione discos, pendrives ou pastas sincronizadas pelo Google Drive, OneDrive, Dropbox e outros serviços.')),
    folders, buttons,
    h('details', { class: 'backup-r2' }, h('summary', {}, t('Cloudflare R2 criptografado')),
      h('p', { class: 'muted' }, t('Use uma URL PUT para enviar ou uma URL GET para restaurar. Guarde a senha de cada backup fora do app.')),
      h('label', {}, t('URL assinada do objeto'), url),
      h('label', {}, t('Senha do backup'), password),
      h('label', { class: 'backup-check' }, both, t('Criar as cópias locais também')),
      h('div', { class: 'backup-controls' }, button(t('Enviar para R2'), () => backup(both.checked, cloudRequest()), true),
        button(t('Restaurar do R2'), () => restore(cloudRequest())))),
    h('p', { class: 'backup-message' }, transferDot, status), restored, h('details', { class: 'backup-r2' }, h('summary', {}, t('Histórico de backups')), history));
  updateBusy();
  return {
    panel, open() {
      if (loaded || busy) return;
      run(async () => { render(await api.backupSettings()); loaded = true; });
    },
  };
}
