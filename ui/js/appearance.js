import { t } from './i18n.js';
import { downloadFile, h, icon, toast } from './core/util.js';
import { slugify, uid } from './core/format.js';
import { applyStyle, blockColors, customStyles, maxCustomStyles, maxThemeFileBytes, readThemeFile, selectedStyle, styleCatalog, surfaceColors, writeThemeFile } from './core/themes.js';
import { normalizeHex } from './color-picker.js';
import { modal } from './dialogs.js';
import * as W from './core/workspace.js';

function thumbnail(style) {
  const preview = h('span', { class: 'style-preview', 'aria-hidden': 'true' },
    h('span', { class: 'style-preview-bar' }, h('i'), h('i')),
    h('span', { class: 'style-preview-tools' }, h('i'), h('i'), h('i')),
    h('span', { class: 'style-preview-card' }, h('i'), h('i')),
    h('span', { class: 'style-preview-note' }, h('i'), h('i')));
  applyStyle(preview, style);
  if (style.id === 'auto') preview.classList.add('style-preview-auto');
  return preview;
}

export function appearanceStyles() {
  const section = h('div', { class: 'appearance-styles' });
  let busy = false;

  async function save(patch) {
    if (busy) return false;
    busy = true;
    section.inert = true;
    const previous = Object.fromEntries(Object.keys(patch).map((key) => [key, W.ws.settings[key]]));
    try {
      await W.saveSettings(patch);
      return true;
    } catch (error) {
      Object.assign(W.ws.settings, previous);
      toast(t('Não foi possível salvar o estilo.') + ' ' + (error.message || error), 'error');
      return false;
    } finally {
      busy = false;
      section.inert = false;
    }
  }

  async function importTheme(file) {
    if (!file || busy) return;
    const root = W.ws.root;
    let theme;
    try {
      if (file.size > maxThemeFileBytes) throw new Error('Theme file too large');
      theme = readThemeFile(await file.text());
    } catch {
      toast(t('Arquivo de tema JSON inválido.'), 'error');
      return;
    }
    if (root !== W.ws.root || !section.isConnected || busy) return;
    const entries = customStyles(W.ws.settings.customThemes);
    if (entries.length >= maxCustomStyles) {
      toast(t('Exclua um estilo para criar outro'), 'error');
      return;
    }
    const names = new Set(styleCatalog(W.ws.settings).map(({ name }) => name.toLocaleLowerCase()));
    const originalName = theme.name;
    for (let number = 2; names.has(theme.name.toLocaleLowerCase()); number++) {
      const suffix = ' (' + number + ')';
      theme.name = originalName.slice(0, 48 - suffix.length) + suffix;
    }
    const id = uid('style').replace(/^style_/, 'style-');
    entries.push({ id, ...theme });
    if (await save({ theme: id, customThemes: JSON.stringify(entries) })) render(id);
  }

  function render(focusId) {
    const active = selectedStyle(W.ws.settings);
    const custom = customStyles(W.ws.settings.customThemes);
    const entries = styleCatalog(W.ws.settings);
    const tiles = entries.map((style) => h('button', {
      class: 'style-tile', type: 'button', 'data-style-id': style.id, 'aria-pressed': String(active.id === style.id),
      onClick: async () => {
        if (style.id !== active.id && await save({theme: style.id})) render(style.id);
      },
    }, thumbnail(style), h('span', { class: 'style-name' }, style.name)));
    const create = h('button', {
      class: 'btn', type: 'button', disabled: custom.length >= maxCustomStyles,
      title: custom.length >= maxCustomStyles ? t('Exclua um estilo para criar outro') : undefined,
      onClick: () => editStyle(active, false),
    }, h('span', { class: 'style-action-icon', html: icon('plus', 16), 'aria-hidden': 'true' }), t('Novo estilo'));
    const edit = active.id.startsWith('style-')
      ? h('button', { class: 'btn', type: 'button', onClick: () => editStyle(active, true) }, t('Editar estilo')) : null;
    const themeFile = h('input', { type: 'file', accept: '.json,application/json', hidden: true,
      'aria-label': t('Arquivo de tema JSON'), onChange: () => {
        const file = themeFile.files?.[0];
        themeFile.value = '';
        void importTheme(file);
      } });
    const importButton = h('button', { class: 'btn', type: 'button', disabled: custom.length >= maxCustomStyles,
      onClick: () => themeFile.click() }, t('Importar tema'));
    const exportButton = h('button', { class: 'btn', type: 'button', onClick: () => {
      const blob = new Blob([writeThemeFile(active)], { type: 'application/json' });
      downloadFile(slugify(active.name) + '.anvil-theme.json', blob);
    } }, t('Exportar tema'));
    section.replaceChildren(h('div', { class: 'styles-heading' }, h('h4', {}, t('Estilos')),
      h('div', { class: 'styles-actions' }, create, edit, importButton, exportButton, themeFile)),
    h('div', { class: 'styles-grid', role: 'group', 'aria-label': t('Tema') }, tiles));
    tiles.find((button) => button.dataset.styleId === focusId)?.focus({ preventScroll: true });
  }

  function editStyle(source, editing) {
    const name = h('input', { class: 'field', required: true, maxlength: 48, placeholder: t('Nome do estilo'),
      value: editing ? source.name : '', onInput: () => name.setCustomValidity('') });
    const preview = thumbnail({ ...source, id: 'preview' });
    const draft = { id: editing ? source.id : uid('style').replace(/^style_/, 'style-'),
      base: preview.dataset.theme, palette: { ...source.palette } };
    let pending = false;
    const dialog = modal({ title: editing ? t('Editar estilo') : t('Novo estilo'), wide: true,
      className: 'style-editor', trapFocus: true, canClose: () => !pending,
      onClose: () => section.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }),
    });
    const form = h('form', { class: 'style-form' });
    const fields = [];
    const colorFields = (entries) => h('div', { class: 'style-fields' }, entries.map(([key, label]) => {
      const token = (surfaceColors.some(([role]) => role === key) ? '--' : '--c-') + key;
      const value = getComputedStyle(preview).getPropertyValue(token).trim();
      const picker = h('input', { type: 'color', value, 'aria-label': t('Seletor de cor — {label}', { label }) });
      const hex = h('input', { class: 'field', required: true, pattern: '#?(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})',
        maxlength: 7, spellcheck: false, value, 'aria-label': label });
      fields.push([key, value, hex]);
      const update = (value) => {
        if (!value) return;
        draft.palette[key] = value;
        applyStyle(preview, draft);
      };
      picker.addEventListener('input', () => { hex.value = picker.value; update(picker.value); });
      hex.addEventListener('input', () => {
        const value = normalizeHex(hex.value);
        if (value) { picker.value = value; update(value); }
      });
      return h('div', { class: 'style-field' }, h('span', {}, label), h('div', {}, picker, hex));
    }));
    let confirmed = false;
    const remove = editing ? h('button', { class: 'btn style-delete', type: 'button',
      onClick: async () => {
        if (!confirmed) { confirmed = true; remove.textContent = t('Confirmar exclusão'); return; }
        const remaining = customStyles(W.ws.settings.customThemes).filter((style) => style.id !== draft.id);
        pending = true;
        const saved = await save({ theme: 'auto', customThemes: JSON.stringify(remaining) });
        pending = false;
        if (saved) { render(); dialog.close(); }
      },
    }, t('Excluir estilo')) : null;

    dialog.body.append(form);
    form.append(h('div', { class: 'style-editor-head' },
      h('label', {}, h('span', {}, t('Nome')), name), preview));
    form.append(colorFields(surfaceColors),
      h('details', {}, h('summary', {}, t('Cores dos blocos')), colorFields(blockColors)),
      h('div', { class: 'modal-actions style-editor-actions' }, remove,
        h('button', { class: 'btn', type: 'button', onClick: dialog.close }, t('Cancelar')),
        h('button', { class: 'btn primary', type: 'submit' }, t('Salvar e aplicar'))));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (pending) return;
      draft.name = name.value.trim();
      if (!draft.name || styleCatalog(W.ws.settings).some(({ id, name }) =>
        id !== draft.id && name.toLocaleLowerCase() === draft.name.toLocaleLowerCase())) {
        name.setCustomValidity(draft.name ? t('Escolha um nome que ainda não esteja em uso.') : t('Digite um nome.'));
        name.reportValidity();
        return;
      }
      for (const [key, initial, field] of fields) {
        const value = normalizeHex(field.value);
        if (Object.hasOwn(source.palette || {}, key) || value !== initial) draft.palette[key] = value;
        else delete draft.palette[key];
      }
      const entries = customStyles(W.ws.settings.customThemes);
      const index = entries.findIndex(({ id }) => id === draft.id);
      if (index < 0) entries.push(draft);
      else entries[index] = draft;
      pending = true;
      const saved = await save({ theme: draft.id, customThemes: JSON.stringify(entries) });
      pending = false;
      if (saved) { render(); dialog.close(); }
    });
    name.focus();
  }

  render();
  return section;
}

