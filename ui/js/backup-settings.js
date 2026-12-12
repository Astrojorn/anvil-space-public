import { bus } from './core/bus.js';
import { api, isTauri } from './core/api.js';
import { flushActivity } from './core/activity.js';
import * as W from './core/workspace.js';
import { h } from './core/util.js';

export function backupSettings(openWorkspace) {
  const panel = h('section', {}, h('h3', {}, 'Backup e restauração'));
  if (!isTauri) {
    panel.append(h('p', { class: 'muted' }, 'Disponível no Anvil Space desktop.'));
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
      h('li', {}, h('code', {}, path), button('Remover destino', async () => {
        render(await api.backupRemoveDestination(path));
        message('Destino removido da lista.');
      }))) : [h('li', { class: 'muted' }, 'Nenhum destino configurado.')]));
    const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    history.replaceChildren(...(next.history.length ? next.history.map(({ time, results }) => h('li', {},
      h('time', {}, date.format(new Date(time * 1000))), h('ul', {}, results.map(({ destination, path, error }) =>
        h('li', {}, destination + ' — ' + (error || path))))))
      : [h('li', { class: 'muted' }, 'Nenhuma execução registrada.')]));
  }
  async function prepare() {
    await W.flushNavigation();
    await W.flushBoardTasks();
    await W.flush();
    await Promise.all([W.flushTabSession(), W.flushLogs(), flushActivity()]);
    if (W.ws.saveState === 'error' || W.ws.dirty) throw new Error('Salve o workspace antes do backup.');
  }
  async function backup(local, cloud) {
    message('Preparando backup do workspace…');
    await prepare();
    transferDot.hidden = false;
    message(cloud ? 'Enviando backup para a nuvem…' : 'Gravando as cópias do backup…');
    bus.emit('backup:transfer', true);
    let results;
    try { results = await api.backupRun(local, cloud); }
    finally { transferDot.hidden = true; bus.emit('backup:transfer', false); }
    const ok = results.filter(({ error }) => !error).length;
    const failures = results.filter(({ error }) => error).map(({ destination, error }) => destination + ' — ' + error);
    message(ok + ' de ' + results.length + ' destinos concluídos.' + (failures.length ? ' ' + failures.join(' · ') : ''));
    render(await api.backupSettings());
  }
  async function restore(cloud) {
    message('Restaurando em um novo workspace…');
    if (cloud) { transferDot.hidden = false; bus.emit('backup:transfer', true); }
    let path;
    try { path = await api.backupRestore(cloud); }
    finally { if (cloud) { transferDot.hidden = true; bus.emit('backup:transfer', false); } }
    if (!path) { message('Restauração cancelada.'); return; }
    message('Workspace restaurado.');
    restored.replaceChildren(h('p', {}, path), button('Abrir workspace restaurado', () => openWorkspace(path)));
  }
  const add = button('Adicionar pasta', async () => { render(await api.backupAddDestination()); message('Destinos atualizados.'); });
  const runLocal = button('Fazer backup agora', () => backup(true, null), true);
  buttons.append(add, runLocal, button('Restaurar backup ZIP', () => restore(null)));
  const url = h('input', { type: 'password', class: 'field', autocomplete: 'off', spellcheck: 'false', placeholder: 'URL assinada HTTPS' });
  const password = h('input', { type: 'password', class: 'field', autocomplete: 'new-password', placeholder: 'Pelo menos 12 caracteres' });
  const both = h('input', { type: 'checkbox' });
  function cloudRequest() {
    const request = { url: url.value.trim(), password: password.value };
    if (!request.url || [...request.password].length < 12) throw new Error('Informe a URL assinada e uma senha com pelo menos 12 caracteres.');
    url.value = password.value = '';
    return request;
  }
  panel.append(
    h('p', { class: 'muted' }, 'Adicione discos, pendrives ou pastas sincronizadas pelo Google Drive, OneDrive, Dropbox e outros serviços.'),
    folders, buttons,
    h('details', { class: 'backup-r2' }, h('summary', {}, 'Cloudflare R2 criptografado'),
      h('p', { class: 'muted' }, 'Use uma URL PUT para enviar ou uma URL GET para restaurar. Guarde a senha de cada backup fora do app.'),
      h('label', {}, 'URL assinada do objeto', url),
      h('label', {}, 'Senha do backup', password),
      h('label', { class: 'backup-check' }, both, 'Criar as cópias locais também'),
      h('div', { class: 'backup-controls' }, button('Enviar para R2', () => backup(both.checked, cloudRequest()), true),
        button('Restaurar do R2', () => restore(cloudRequest())))),
    h('p', { class: 'backup-message' }, transferDot, status), restored, h('details', { class: 'backup-r2' }, h('summary', {}, 'Histórico de backups'), history));
  updateBusy();
  return {
    panel, open() {
      if (loaded || busy) return;
      run(async () => { render(await api.backupSettings()); loaded = true; });
    },
  };
}
