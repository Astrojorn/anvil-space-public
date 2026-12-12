import { api } from './core/api.js';
import { h } from './core/util.js';
import { ws } from './core/workspace.js';
import { interfaceLanguage, t } from './i18n.js';

const metrics = [
  ['bytes', 'Tamanho da pasta', true],
  ['files', 'Arquivos'],
  ['folders', 'Pastas'],
  ['spaces', 'Spaces'],
  ['media_bytes', 'Mídias', true],
  ['trash_bytes', 'Lixeira', true],
];

export function workspaceStorageSettings() {
  if (!api.workspaceStorage) return { panel: null, open() {} };
  const values = new Map();
  const rows = metrics.map(([key, label]) => {
    const value = h('dd', {}, '—');
    values.set(key, value);
    return h('div', {}, h('dt', {}, t(label)), value);
  });
  const status = h('p', { class: 'muted small', role: 'status', hidden: true });
  const refresh = h('button', { type: 'button', class: 'btn', onClick: load }, t('Atualizar'));
  const panel = h('div', { class: 'workspace-storage' },
    h('div', { class: 'workspace-storage-head' }, h('h4', {}, t('Armazenamento do workspace')), refresh),
    h('dl', { class: 'workspace-storage-grid' }, rows), status);
  const numbers = new Intl.NumberFormat(interfaceLanguage());
  const sizes = new Intl.NumberFormat(interfaceLanguage(), { maximumFractionDigits: 1 });
  let opened = false;

  function size(bytes) {
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    const index = bytes >= 1 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
    return `${sizes.format(bytes / 1024 ** index)} ${units[index]}`;
  }

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  async function load() {
    if (refresh.disabled) return;
    const root = ws.root;
    refresh.disabled = true;
    message(t('Calculando o tamanho da pasta…'));
    try {
      const stats = await api.workspaceStorage();
      if (!panel.isConnected || root !== ws.root) return;
      for (const [key, , inBytes] of metrics) {
        values.get(key).textContent = inBytes ? size(stats[key]) : numbers.format(stats[key]);
      }
      message(stats.skipped ? t('Totais parciais. Há links ou itens inacessíveis.') : '');
    } catch {
      if (panel.isConnected && root === ws.root) message(t('Não foi possível medir o workspace.'));
    } finally {
      refresh.disabled = false;
    }
  }

  return { panel, open() {
    if (opened) return;
    opened = true;
    load();
  } };
}
