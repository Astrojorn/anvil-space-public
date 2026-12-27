import { highlightSupported } from './highlight.js';
import { api, isTauri } from '../core/api.js';
import { h } from '../core/util.js';
import * as W from '../core/workspace.js';
import { flushActivity } from '../core/activity.js';
import { interfaceLanguage, languages, saveInterfaceLanguage, t } from '../i18n.js';
import { saveSpellingPreference, spellingPreference } from './checker.js';

export function spellingSettings() {
  const panel = h('section');
  const locale = h('select', { class: 'field sm', 'aria-label': t('Idioma da interface') },
    languages.map(([id, name]) => h('option', { value: id, lang: id, selected: id === interfaceLanguage() }, name)));
  const notice = h('p', { role: 'status', class: 'spell-settings-status muted' });
  locale.addEventListener('change', async () => {
    locale.disabled = true;
    try {
      await W.flushNavigation();
      await W.flushBoardTasks();
      await W.flush();
      await W.flushTabSession();
      await flushActivity();
      await W.flushLogs();
      if (W.ws.saveState === 'error') throw Error('Salve a página antes de trocar o idioma.');
      saveInterfaceLanguage(locale.value);
      location.reload();
    } catch (error) {
      notice.textContent = String(error);
      locale.value = interfaceLanguage();
      locale.disabled = false;
    }
  });
  panel.append(h('h3', {}, t('Idiomas e ortografia')),
    h('div', { class: 'row' }, h('div', { class: 'row-l' },
      h('div', { class: 'row-t' }, t('Idioma da interface')),
      h('div', { class: 'row-d' }, t('Muda o idioma dos menus e das configurações.'))),
    h('div', { class: 'row-c' }, locale)));
  if (!isTauri) {
    panel.append(h('p', { class: 'muted' }, t('A correção ortográfica está disponível no aplicativo desktop.')), notice);
    return { panel, open() {} };
  }

  const label = t('Correção ortográfica');
  const toggle = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-label': label });
  const syncToggle = () => {
    const enabled = spellingPreference();
    toggle.classList.toggle('on', enabled);
    toggle.setAttribute('aria-checked', String(enabled));
  };
  syncToggle();
  toggle.addEventListener('click', () => {
    try {
      saveSpellingPreference(!spellingPreference());
      syncToggle();
      render();
    } catch {
      notice.textContent = t('Não foi possível salvar a preferência.');
    }
  });
  panel.append(h('div', { class: 'row' },
    h('div', { class: 'row-l' }, h('div', { class: 'row-t' }, label),
      h('div', { class: 'row-d' }, t('Verifica a ortografia durante a escrita usando os dicionários ativos.'))),
    h('div', { class: 'row-c' }, toggle)));

  const list = h('div', { class: 'spell-pack-list' });
  const refresh = h('button', { class: 'btn', type: 'button', onClick: () => perform(async () => {
    catalog = (await api.spellCatalog()).pacotes;
  }) }, t('Atualizar catálogo'));
  panel.append(h('div', { class: 'spell-settings-head' }, h('h4', {}, t('Pacotes de ortografia')), refresh),
    h('p', { class: 'muted' }, t('As palavras são verificadas no dispositivo. Você pode ativar vários dicionários.')),
    notice, list);
  const notices = h('pre', { class: 'muted small', style: {
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '16rem', overflow: 'auto',
  } });
  panel.append(h('details', { onToggle: async (event) => {
    if (!event.target.open || notices.textContent) return;
    try {
      const response = await fetch(new URL('../../dictionary-notices.txt', import.meta.url));
      if (!response.ok) throw new Error(String(response.status));
      notices.textContent = await response.text();
    } catch (error) { notice.textContent = String(error); }
  } }, h('summary', {}, t('Licenças dos dicionários')), notices));
  const statusLine = h('p', { role: 'status', class: 'muted small' });
  notice.before(statusLine);
  let status = {};

  let catalog = [], installed = [], desired = [], busy = false, opened = false;
  const size = (bytes) => bytes > 0 ? new Intl.NumberFormat(interfaceLanguage(), {
    style: 'unit', unit: 'megabyte', maximumFractionDigits: 1,
  }).format(bytes / 1_000_000) : '';
  function packageRows() {
    const remote = new Map(catalog.map((item) => [item.id, item]));
    const local = new Map(installed.map((item) => [item.id, item.pacote]));
    return [...new Set([...local.keys(), ...remote.keys()])].map((id) => {
      const pkg = remote.get(id), own = local.get(id);
      const isInstalled = local.has(id);
      const builtin = installed.some((item) => item.id === id && item.bundled);
      const active = desired.includes(id);
      const update = isInstalled && pkg && (!own || own.versao !== pkg.versao || own.sha256 !== pkg.sha256);
      const language = languages.find(([key]) => key === id)
        || languages.find(([key]) => key === id.split('-')[0]);
      const name = pkg?.nome || own?.nome || language?.[1] || id;
      const meta = [
        update ? t('Atualização disponível') : builtin ? t('Incluído no app') : isInstalled ? t('Instalado') : t('Disponível'),
        own?.versao || pkg?.versao, size(pkg?.tamanho || own?.tamanho || 0), pkg?.licenca || own?.licenca,
        active && desired[0] === id ? t('Principal') : '',
        spellingPreference() && status.active?.includes(id) ? t('Ativo') : '',
      ].filter(Boolean).join(' · ');
      const button = (label, invoke) => h('button', { type: 'button', class: 'btn', disabled: busy, onClick: invoke }, t(label));
      const changeActive = (ids) => perform(() => api.spellSetActive(ids));
      return h('div', { class: 'spell-pack' },
        h('div', {}, h('strong', {}, name), h('div', { class: 'muted small' }, meta)),
        h('div', { class: 'spell-pack-actions' },
          pkg && (!isInstalled || update || status.warnings?.some((msg) => msg.includes(id))) && button(update ? 'Atualizar' : 'Baixar', () => download(pkg)),
          isInstalled && button(active ? 'Desativar' : 'Ativar', () => changeActive(
            active ? desired.filter((key) => key !== id)
              : [...desired.filter((key) => local.has(key)), id])),
          isInstalled && active && desired[0] !== id && button('Tornar principal', () => changeActive([id, ...desired.filter((key) => key !== id && local.has(key))])),
          isInstalled && !builtin && button('Remover', () => perform(() => api.spellRemove(id), { log: 'remoção ' + id }))));
    });
  }
  function render() {
    if (!panel.isConnected) return;
    statusLine.textContent = !highlightSupported() || typeof Intl.Segmenter !== 'function'
      ? t('Destaque ortográfico indisponível neste sistema.')
      : [status.loading ? t('Carregando…') : '', status.error, ...(status.warnings || [])].filter(Boolean).join(' · ');
    refresh.disabled = busy;
    const rows = packageRows();
    list.replaceChildren(...(rows.length ? rows : [h('p', { class: 'muted' }, t('Nenhum dicionário instalado.'))]));
  }
  async function refreshInstalled() {
    const result = await api.spellInstalled();
    status = await api.spellStatus();
    refresh.hidden = !result.online;
    installed = result.packages;
    desired = result.active;
  }
  async function perform(callback, { log = 'catálogo' } = {}) {
    if (busy) return;
    busy = true;
    notice.textContent = t('Carregando…');
    render();
    try {
      await callback();
      await refreshInstalled();
      notice.textContent = t('Operação concluída.');
      W.log('info', 'ortografia: ' + log);
    } catch (error) {
      notice.textContent = String(error);
      W.log('warn', 'ortografia: ' + log + ' — ' + String(error));
    } finally {
      busy = false;
      render();
    }
  }
  function download(pkg) {
    perform(async () => {
      const dispose = await window.__TAURI__.event.listen('spell-progress', ({ payload }) => {
        if (payload.id !== pkg.id) return;
        const downloaded = size(payload.downloaded);
        notice.textContent = pkg.tamanho && payload.downloaded >= pkg.tamanho
          ? t('Verificando pacote…') : [t('Baixar'), downloaded, size(pkg.tamanho)].filter(Boolean).join(' · ');
      });
      try { await api.spellInstall(pkg.id); } finally { dispose(); }
    }, { log: 'instalação ' + pkg.id });
  }
  return {
    panel,
    open() {
      if (opened) return;
      opened = true;
      const onStatus = ({ detail }) => {
        if (!panel.isConnected) return document.removeEventListener('spell-status', onStatus);
        status = detail;
        render();
      };
      document.addEventListener('spell-status', onStatus);
      refreshInstalled().then(render).catch((error) => { notice.textContent = String(error); });
    },
  };
}
