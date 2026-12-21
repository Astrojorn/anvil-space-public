// Extensões do workspace são dados. O app fornece todos os comportamentos.
import { api } from './api.js';
import { bus } from './bus.js';
import { t } from '../i18n.js';
import { h } from './util.js';
import * as reg from './registry.js';
import { ws } from './workspace.js';

export const pluginState = { list: [] };
const MAX_MANIFEST = 8 * 1024;
const validId = /^[a-z0-9][a-z0-9-]{0,47}$/;
const manifestKeys = new Set(['schema', 'name', 'version', 'description', 'enabled', 'template', 'text']);

function clockMount(el, _, { h }) {
  const time = h('b', { class: 'extension-clock-time' });
  const date = h('small', { class: 'muted' });
  el.append(h('div', { class: 'extension-widget clock' }, time, date));
  const tick = () => {
    const now = new Date();
    time.textContent = now.toLocaleTimeString();
    date.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick();
  const timer = setInterval(tick, 1000);
  return { destroy: () => clearInterval(timer) };
}

function clockDefinition(id, name) {
  return { type: id, label: name, icon: 'clock', size: { w: 240, h: 96 },
    minSize: { w: 144, h: 72 }, mount: clockMount };
}

export function registerLegacyPluginCards() {
  reg.registerCardType({ ...clockDefinition('clock', t('Relógio')), plugin: 'core' });
}

function readManifest(source) {
  if (new TextEncoder().encode(source).length > MAX_MANIFEST) throw new Error(t('O manifesto excede 8 KiB.'));
  const data = JSON.parse(source);
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.keys(data).some((key) => !manifestKeys.has(key))
    || data.schema !== 1
    || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 80
    || (data.version !== undefined && (typeof data.version !== 'string' || data.version.length > 32))
    || (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 300))
    || (data.enabled !== undefined && typeof data.enabled !== 'boolean')
    || !['clock', 'label'].includes(data.template)
    || (data.template === 'clock' ? data.text !== undefined
      : typeof data.text !== 'string' || !data.text.trim() || data.text.length > 500)) {
    throw new Error(t('Manifesto de extensão inválido.'));
  }
  return data;
}

function registerExtension(id, manifest) {
  const type = 'extension-' + id;
  const { name, template, text } = manifest;
  const def = template === 'clock' ? clockDefinition(type, name) : {
    type, label: name, icon: 'text', size: { w: 240, h: 96 },
    mount(el) { el.append(h('div', { class: 'extension-widget extension-label' }, text)); },
  };
  reg.registerCardType({ ...def, plugin: type });
  reg.registerTool({ id: type, label: name, icon: def.icon, menu: true, order: 200,
    create: { cardType: type, drag: false }, plugin: type });
}

export async function loadPlugins() {
  const root = ws.root;
  const out = [];
  let dirs = [];
  try { dirs = (await api.list('plugins')).filter((entry) => entry.is_dir && validId.test(entry.name)); }
  catch { /* workspace sem pasta de extensões */ }
  for (const { name: id } of dirs.slice(0, 128)) {
    const dir = 'plugins/' + id;
    const info = { id, name: id, status: 'error' };
    try {
      const file = dir + '/plugin.json';
      const stat = await api.stat(file);
      if (!stat) {
        if (await api.stat(dir + '/plugin.js')) out.push({ ...info, status: 'legacy' });
        continue;
      }
      if (stat.is_dir || stat.size > MAX_MANIFEST) throw new Error(t('O manifesto deve ser um arquivo de até 8 KiB.'));
      const manifest = readManifest(await api.readText(file));
      if (root !== ws.root) return;
      Object.assign(info, { name: manifest.name, version: manifest.version, description: manifest.description });
      info.status = manifest.enabled === false ? 'disabled' : 'ok';
      if (info.status === 'ok') registerExtension(id, manifest);
    } catch (error) {
      info.error = error instanceof SyntaxError ? t('JSON inválido.') : String(error.message || error);
    }
    out.push(info);
  }
  if (root !== ws.root) return;
  pluginState.list = out;
  bus.emit('plugins:loaded', out);
  return out;
}
