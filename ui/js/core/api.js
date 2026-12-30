// api.js — ponte com o disco.
//  • No app (Tauri): chama os comandos Rust (tela-core), tudo sandboxed no workspace.
//  • No navegador (dev/testes): usa um "disco virtual" em localStorage, mesma interface.

import { blockSearch } from './block-search.js';
import { mediaPath, mediaReferences } from './media.js';
import { isSyncedPath } from './groups.js';
import { t } from '../i18n.js';
import { fileToBase64 } from './util.js';

const tauriInvoke = window.__TAURI__?.core?.invoke || window.__TAURI__?.invoke || null;
export const isTauri = !!tauriInvoke;

export function searchLocation(path) {
  const parts = path.split('/');
  const name = parts.pop();
  if (parts[0] === 'logs') return { kind: 'log', board: parts, name };
  if (name === 'board.md') return { kind: 'page', board: parts, name };
  if (parts.length === 1 && parts[0] === 'topics' && /^topic_[a-z0-9]{8}\.md$/.test(name)) {
    return { kind: 'document', board: parts, name, topicId: name.slice(0, -3) };
  }
  if (parts.at(-1) === 'docs') return { kind: 'document', board: parts.slice(0, -1), name };
  return { kind: 'other', board: parts, name };
}

// ---------------------------------------------------------------- Tauri

function tauriApi(invoke) {
  return {
    kind: 'tauri',
    defaultWorkspace: () => invoke('default_workspace'),
    appUpdateCheck: () => invoke('app_update_check'),
    appUpdateDownload: (version) => invoke('app_update_download', { version }),
    appUpdateInstall: (version) => invoke('app_update_install', { version }),
    wsOpen: (path) => invoke('ws_open', { path }),
    workspaceStorage: () => invoke('workspace_storage'),
    readText: (path) => invoke('fs_read_text', { path }),
    writeText: (path, content, previous) => invoke('fs_write_text', { path, content, previous }),
    mcpActivity: (previous) => invoke('mcp_activity', { previous }),
    writeTabSession: (content) => invoke('write_tab_session', { content }),
    appendText: (path, content) => invoke('fs_append_text', { path, content }),
    readB64: (path) => invoke('fs_read_b64', { path }),
    async readAudio(reference, type) {
      const bytes = await invoke('read_audio', { reference });
      return new Blob([new Uint8Array(bytes)], { type });
    },
    async readImage(path, type) {
      const bytes = await invoke('fs_read_image', { path });
      return new Blob([Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes], {
        type: type === 'image/jxl' ? 'image/png' : type,
      });
    },
    writeB64: (path, data) => invoke('fs_write_b64', { path, data }),
    copyFile: (from, to) => invoke('fs_copy_file', { from, to }),
    removeFile: (path) => invoke('fs_remove_file', { path }),
    async putMedia(blob, extension, expected) {
      const headers = { 'x-tela-extension': extension };
      if (expected) headers['x-tela-media-ref'] = expected;
      return invoke('put_media', blob instanceof Uint8Array ? blob : new Uint8Array(await blob.arrayBuffer()), { headers });
    },
    async readPoster(path) {
      const bytes = await invoke('media_poster', { path });
      const data = Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes;
      return data.byteLength ? new Blob([data], { type: 'image/png' }) : null;
    },
    collectMedia: (candidates, retained) => invoke('collect_media', { candidates, retained }),
    listMedia: () => invoke('list_media'),
    savePageZip: (name, entries) => invoke('save_page_zip', { name, entries }),
    copyImage: navigator.userAgent.includes('Windows') ? async (blob) =>
      invoke('copy_image_to_clipboard', new Uint8Array(await blob.arrayBuffer())) : null,
    async savePageImage(name, blob, { graph = false } = {}) {
      const headers = { 'x-tela-filename': name };
      if (graph) headers['x-tela-image-kind'] = 'graph';
      return invoke('save_page_image', new Uint8Array(await blob.arrayBuffer()), { headers });
    },
    list: (path) => invoke('fs_list', { path }),
    stat: (path) => invoke('fs_stat', { path }),
    mkdir: (path) => invoke('fs_mkdir', { path }),
    trash: (path) => invoke('fs_trash', { path }),
    purgeTrash: (path) => invoke('fs_purge_trash', { path }),
    rename: (from, to) => invoke('fs_rename', { from, to }),
    search: (query, limit = 100, options) => invoke('fs_search', { query, limit, options }),
    linkSources: () => invoke('fs_link_sources'),
    graph: (current, options) => invoke('workspace_graph', { current, options }),
    fetchBookmark: (url, { iconOnly = false } = {}) => invoke('bookmark_fetch', { url, iconOnly }),
    waitActivity: (delay) => invoke('wait_activity', { delay }),
    signalActivity: (audible, mcp = false) => invoke('signal_activity', { audible, mcp }),
    sampleCanvasColor: () => invoke('sample_canvas_color'),
    spellStatus: () => invoke('spell_status'),
    spellCatalog: () => invoke('spell_catalog'),
    spellInstalled: () => invoke('spell_installed'),
    spellInstall: (id) => invoke('spell_install', { id }),
    spellRemove: (id) => invoke('spell_remove', { id }),
    spellSetActive: (ids) => invoke('spell_set_active', { ids }),
    spellCheckWords: (words) => invoke('spell_check_words', { words }),
    spellSuggest: (word, limit = 5) => invoke('spell_suggest', { word, limit }),
    spellAddPersonal: (word) => invoke('spell_add_personal', { word }),
    configRead: () => invoke('config_read'),
    rememberWorkspace: (path) => invoke('remember_workspace', { path }),
    pickFolder: (name = null) => invoke('choose_workspace', { name }),
    mcpConfiguration: () => invoke('mcp_configuration'),
    mcpWorkspaceAccessMode: () => invoke('mcp_workspace_access_mode'),
    setMcpWorkspaceAccessMode: (mode) => invoke('set_mcp_workspace_access_mode', { mode }),
    backupSettings: () => invoke('backup_settings'),
    backupAddDestination: () => invoke('backup_add_destination'),
    backupRemoveDestination: (path) => invoke('backup_remove_destination', { path }),
    backupRun: (local, cloud) => invoke('backup_run', { local, cloud }),
    backupRestore: (cloud) => invoke('backup_restore', { cloud }),
    async openUrl(url) {
      try { await invoke('plugin:opener|open_url', { url }); } catch { window.open(url, '_blank', 'noopener'); }
    },
    async reveal(path) {
      try { await invoke('plugin:opener|reveal_item_in_dir', { paths: [path] }); } catch { /* ignora */ }
    },
  };
}

// ---------------------------------------------------------------- navegador (disco virtual)

const VKEY = 'tela:vfs:v1';

function browserApi() {
  /** @type {Record<string,{t:'file'|'dir',c?:string,b?:boolean,m:number}>} */
  let fsMap = {};
  try { fsMap = JSON.parse(localStorage.getItem(VKEY) || '{}'); } catch { fsMap = {}; }
  let persistTimer;
  const persist = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      try { localStorage.setItem(VKEY, JSON.stringify(fsMap)); } catch (e) { console.warn('[tela] localStorage cheio', e); }
    }, 60);
  };
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(VKEY, JSON.stringify(fsMap)); } catch { /* ignora */ } });

  const norm = (p) => {
    const parts = String(p).replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
    if (String(p).startsWith('/') || parts.includes('..') || parts.some((s) => s.includes(':'))) throw new Error(t('caminho inválido: {path}', { path: p }));
    return parts.join('/');
  };
  const parentOf = (p) => p.split('/').slice(0, -1).join('/');
  const ensureDirs = (p) => {
    let cur = '';
    for (const part of p.split('/').filter(Boolean)) {
      cur = cur ? `${cur}/${part}` : part;
      if (!fsMap[cur]) fsMap[cur] = { t: 'dir', m: Date.now() };
    }
  };
  const notFound = (p) => new Error(t('não encontrado: {path}', { path: p }));
  const storedSize = ({ c = '', b }) => b
    ? Math.floor(c.length * 3 / 4) - (c.endsWith('==') ? 2 : Number(c.endsWith('=')))
    : c.length;

  const api = {
    kind: 'browser',
    async graph() { return null; },
    async fetchBookmark() { throw new Error(t('Use o app desktop do Anvil Space para carregar a prévia.')); },
    async defaultWorkspace() { return 'Tela (navegador)'; },
    async wsOpen() { return { root: 'Tela (navegador)', name: 'Anvil Space' }; },
    async readText(path) {
      const p = norm(path), f = fsMap[p];
      if (f?.t !== 'file') throw notFound(path);
      return f.b ? new TextDecoder().decode(Uint8Array.from(atob(f.c), (c) => c.charCodeAt(0))) : f.c || '';
    },
    async writeText(path, content) { const p = norm(path); if (!p) throw new Error(t('caminho inválido')); ensureDirs(parentOf(p)); fsMap[p] = { t: 'file', c: content, m: Date.now() }; persist(); },
    writeTabSession: (content) => api.writeText('.tela-session.json', content),
    async appendText(path, content) { const p = norm(path); ensureDirs(parentOf(p)); const f = fsMap[p]; fsMap[p] = { t: 'file', c: (f?.c || '') + content, m: Date.now() }; persist(); },
    async readB64(path) { const p = norm(path); const f = fsMap[p]; if (!f) throw notFound(path); return f.c || ''; },
    readAudio: (reference, type) => api.readImage(mediaPath(reference), type),
    async readImage(path, type) {
      const base64 = await api.readB64(path);
      return new Blob([Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0))], { type });
    },
    async writeB64(path, data) { const p = norm(path); ensureDirs(parentOf(p)); fsMap[p] = { t: 'file', b: true, c: data, m: Date.now() }; persist(); },
    async copyFile(from, to) {
      const source = fsMap[norm(from)];
      if (source?.t !== 'file') throw notFound(from);
      const path = norm(to);
      ensureDirs(parentOf(path));
      fsMap[path] = { ...source, m: Date.now() };
      persist();
    },
    async removeFile(path) {
      const key = norm(path);
      if (fsMap[key]?.t === 'dir') throw new Error(t('O caminho é um diretório.'));
      delete fsMap[key];
      persist();
    },
    async putMedia(blob, extension, expected) {
      if (blob instanceof Uint8Array) blob = new Blob([blob]);
      if (!/^[a-z0-9]{1,8}$/.test(extension)) throw new Error(t('Extensão inválida.'));
      const binary = await fileToBase64(blob);
      let digest;
      if (crypto.subtle) digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
      else {
        const existing = Object.keys(fsMap).find((name) => name.startsWith('.tela/media/')
          && name.endsWith(`.${extension}`) && fsMap[name].c === binary);
        if (existing) return `media:${existing.split('/').at(-1)}`;
        digest = crypto.getRandomValues(new Uint8Array(32));
      }
      const reference = `media:${[...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')}.${extension}`;
      if (expected && expected !== reference) throw new Error(t('Uma mídia do código chegou corrompida.'));
      const path = mediaPath(reference);
      if (!fsMap[path]) await api.writeB64(path, binary);
      return reference;
    },
    async readPoster() { return null; },
    async listMedia() {
      return Object.entries(fsMap).filter(([path, entry]) => entry.t === 'file' && path.startsWith('.tela/media/'))
        .map(([path]) => `media:${path.split('/').at(-1)}`).filter(mediaPath);
    },
    async collectMedia(candidates, retained) {
      const expanded = new Set(candidates);
      for (const ref of expanded) {
        const path = ref.endsWith('.json') && mediaPath(ref);
        if (path && fsMap[path]) for (const child of mediaReferences(await api.readText(path))) expanded.add(child);
      }
      const pending = [...retained];
      for (const [name, file] of Object.entries(fsMap)) {
        if (file.t === 'file' && name.endsWith('.md')) pending.push(...mediaReferences(file.c));
      }
      const live = new Set();
      while (pending.length) {
        const ref = pending.pop();
        if (live.has(ref)) continue;
        live.add(ref);
        const path = ref.endsWith('.json') && mediaPath(ref);
        if (path && fsMap[path]) pending.push(...mediaReferences(await api.readText(path)));
      }
      let removed = 0;
      for (const ref of expanded) {
        const path = mediaPath(ref);
        if (path && fsMap[path] && !live.has(ref)) { await api.removeFile(path); removed++; }
      }
      return removed;
    },
    async list(path) {
      const p = norm(path);
      if (p && fsMap[p]?.t !== 'dir') throw notFound(path);
      const out = new Map();
      const prefix = p ? `${p}/` : '';
      for (const [k, v] of Object.entries(fsMap)) {
        if (!k.startsWith(prefix) || k === p) continue;
        const rest = k.slice(prefix.length);
        const name = rest.split('/')[0];
        if (!name || name.startsWith('.')) continue;
        const isDir = rest.includes('/') || v.t === 'dir';
        if (!out.has(name)) out.set(name, { name, is_dir: isDir, size: isDir ? 0 : storedSize(v), mtime: v.m });
      }
      return [...out.values()].sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name));
    },
    async stat(path) {
      const p = norm(path);
      if (!p) return { is_dir: true, size: 0, mtime: 0 };
      const f = fsMap[p];
      if (f) return { is_dir: f.t === 'dir', size: storedSize(f), mtime: f.m };
      const prefix = `${p}/`;
      return Object.keys(fsMap).some((k) => k.startsWith(prefix)) ? { is_dir: true, size: 0, mtime: 0 } : null;
    },
    async mkdir(path) { ensureDirs(norm(path)); persist(); },
    async trash(path) {
      const p = norm(path);
      if (!p) throw new Error(t('caminho inválido'));
      let dest = `.trash/${Date.now()}-${p.split('/').pop()}`;
      while (await api.stat(dest)) dest += '-2';
      await api.rename(p, dest);
      return dest;
    },
    async purgeTrash(path) {
      if (!/^\.trash\/(?!\.{1,2}$)[^/\\:\0]+$/.test(path)) throw new Error(t('caminho inválido'));
      for (const key of Object.keys(fsMap)) {
        if (key === path || key.startsWith(`${path}/`)) delete fsMap[key];
      }
      persist();
    },
    async rename(from, to) {
      const a = norm(from), b = norm(to);
      if (!a || !b || b.startsWith(`${a}/`)) throw new Error(t('caminho inválido'));
      if (!await api.stat(a)) throw notFound(from);
      if (await api.stat(b)) throw new Error(t('já existe: {path}', { path: to }));
      ensureDirs(parentOf(b));
      for (const k of Object.keys(fsMap)) {
        if (k === a || k.startsWith(`${a}/`)) { fsMap[b + k.slice(a.length)] = fsMap[k]; delete fsMap[k]; }
      }
      persist();
    },
    async search(query, limit = 100, { kind, page, descendants, block, contextual, suggestions } = {}) {
      const q = String(query).trim().toLowerCase();
      const hits = [];
      if ((!q && !block) || limit <= 0) return hits;
      const seen = new Set();
      for (const [k, v] of Object.entries(fsMap).sort(([a], [b]) => a.localeCompare(b))) {
        if (v.t !== 'file' || v.b || !k.toLowerCase().endsWith('.md')) continue;
        if (k.split('/').some((s, i) => s.startsWith('.') && !(i === 0 && (s === page || contextual || block) && isSyncedPath([s])))) continue;
        const location = searchLocation(k);
        const owner = location.board.join('/');
        if ((block && location.kind !== 'page') || (kind && location.kind !== kind)) continue;
        if (page !== undefined && owner !== page && !(descendants && (!page || owner.startsWith(`${page}/`)))) continue;
        if (location.kind === 'page') {
          const results = blockSearch(k, v.c || '', q, { block, contextual, suggestions }, limit - hits.length);
          if (results) {
            for (const hit of results) {
              const label = hit.text.toLowerCase();
              if (suggestions && seen.has(label)) continue;
              seen.add(label);
              hits.push(hit);
              if (hits.length >= limit) return hits;
            }
            continue;
          }
        }
        const lines = (v.c || '').split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(q)) {
            hits.push({ path: k, line: i + 1, text: lines[i].trim().slice(0, 200) || '…' });
            if (hits.length >= limit) return hits;
          }
        }
      }
      return hits;
    },
    async linkSources() {
      return Object.entries(fsMap).filter(([path, entry]) => {
        if (entry.t !== 'file' || entry.b || !path.toLowerCase().endsWith('.md') || !entry.c?.includes('[[')) return false;
        if (path.split('/').some((part, i) => part.startsWith('.') && !(i === 0 && isSyncedPath([part])))) return false;
        return ['page', 'document'].includes(searchLocation(path).kind);
      }).map(([path]) => path);
    },
    async configRead() { return localStorage.getItem('tela:config') || ''; },
    async rememberWorkspace() {},
    async pickFolder() { return null; },
    async openUrl(url) { window.open(url, '_blank', 'noopener'); },
    async reveal() { /* indisponível no navegador */ },
  };
  return api;
}

export const api = isTauri ? tauriApi(tauriInvoke) : browserApi();
