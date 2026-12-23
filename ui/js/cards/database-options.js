import { t } from '../i18n.js';
import { bus } from '../core/bus.js';
import { h, icon, toast } from '../core/util.js';
import { normalizePageName as normalize } from '../core/page-references.js';
import { addChoice, CHOICE_COLORS, choiceColor, isChoiceField, sameChoice } from '../core/database-model.js';

const glyph = (name) => h('span', { 'aria-hidden': 'true', html: icon(name, 14) });
const iconButton = (label, name, run) => h('button', {
  class: 'db-mini', type: 'button', 'aria-label': label, title: label, onClick: run,
}, glyph(name));

export function choiceTag(field, label) {
  const tone = isChoiceField(field) ? choiceColor(field, label) : 'neutral';
  return h('span', { class: `db-tag${field.type === 'relation' ? ' db-tag-relation' : ''}`, dataset: { tone }, title: label }, label);
}

function palette(field, label, pick) {
  const current = choiceColor(field, label);
  return h('div', { class: 'db-color-palette', role: 'group', 'aria-label': t('Cor de {name}', { name: label }) },
    Object.entries(CHOICE_COLORS).map(([tone, name]) => h('button', {
      class: 'db-swatch', type: 'button', dataset: { tone }, 'aria-label': name, title: name,
      'aria-pressed': String(current === tone), onClick: () => pick(tone),
    })));
}

export function optionSettings(draft) {
  const list = h('div', { class: 'db-option-list' });
  const colors = h('div', { class: 'db-option-colors' });
  const input = h('input', { class: 'field', 'aria-label': t('Nova opção'), placeholder: t('Digite uma opção e pressione Enter') });
  let colorFor = '';
  const remove = (label) => {
    // Materializa as cores herdadas antes de mudar a ordem das opções antigas.
    draft.optionColors = Object.fromEntries(draft.options.map((value) => [value, choiceColor(draft, value)]));
    draft.options = draft.options.filter((value) => value !== label);
    if (colorFor === label) colorFor = '';
    paint();
    input.focus();
    input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  function paint() {
    list.replaceChildren(...draft.options.map((label) => {
      const changeColor = iconButton(t('Mudar cor de {name}', { name: label }), 'down', () => {
        colorFor = colorFor === label ? '' : label;
        paint();
        (colors.querySelector('[aria-pressed="true"]') || list.querySelectorAll('.db-mini')[draft.options.indexOf(label) * 2])?.focus();
      });
      changeColor.setAttribute('aria-expanded', String(colorFor === label));
      return h('span', { class: 'db-option-token', dataset: { tone: choiceColor(draft, label) } }, choiceTag(draft, label), changeColor,
        iconButton(t('Retirar opção {name}', { name: label }), 'x', () => remove(label)));
    }));
    colors.replaceChildren(colorFor && palette(draft, colorFor, (tone) => {
      draft.optionColors = { ...draft.optionColors, [colorFor]: tone };
      paint();
      colors.querySelector('[aria-pressed="true"]')?.focus();
    }));
  }
  const add = () => {
    if (!addChoice(draft, input.value)) return;
    input.value = '';
    paint();
    input.focus();
    input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    add();
  });
  paint();
  return h('div', { class: 'db-option-settings' }, list, colors,
    h('div', { class: 'db-option-entry' }, input, iconButton(t('Adicionar opção'), 'plus', add)));
}

let currentPicker;

export function closeDatabasePicker() { currentPicker?.(false); }

export function databasePicker(anchor, { field, selected, target, save, recolor, editProperty, open, onChange, onClose }) {
  closeDatabasePicker();
  const tags = isChoiceField(field);
  const multiple = field.type !== 'select';
  const local = { ...field };
  let values = [...selected];
  let colorFor = '';
  let active = -1;
  let busy = false;
  let closed = false;
  let entries = [];
  let candidate = '';
  const search = h('input', { type: 'text', class: 'db-picker-search', 'aria-label': tags ? t('Buscar ou criar opção') : t('Buscar registros relacionados'),
    placeholder: tags ? t('Buscar ou criar opção…') : t('Buscar registro…'), autocomplete: 'off' });
  const summary = h('div', { class: 'db-picker-selected' });
  const list = h('div', { class: 'db-picker-results', 'aria-label': tags ? t('Opções') : t('Registros') });
  const root = h('div', { class: 'db-picker', role: 'group', 'aria-label': field.name }, summary, search, list);
  const rootOverlay = document.getElementById('overlay-root');
  rootOverlay.append(root);
  anchor.setAttribute('aria-expanded', 'true');

  function position() {
    if (!anchor.isConnected || !anchor.getClientRects().length) { close(false); return; }
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(Math.max(rect.left, margin), innerWidth - root.offsetWidth - margin);
    const below = innerHeight - rect.bottom - margin;
    const top = below >= root.offsetHeight + 4 || below >= rect.top
      ? rect.bottom + 4 : rect.top - root.offsetHeight - 4;
    root.style.left = `${Math.max(margin, left)}px`;
    root.style.top = `${Math.max(margin, Math.min(top, innerHeight - root.offsetHeight - margin))}px`;
  }
  const outside = (event) => {
    if (!root.contains(event.target) && !anchor.contains(event.target)) close(false);
  };
  const followFocus = (event) => {
    if (event.relatedTarget && !root.contains(event.relatedTarget) && event.relatedTarget !== anchor) close(false);
  };
  const reposition = (event) => { if (!root.contains(event.target)) position(); };
  const offView = bus.on('view:changed', position);
  const offBoard = bus.on('board:opened', () => close(false));
  function close(restore = true) {
    if (closed) return;
    closed = true;
    currentPicker = null;
    offView();
    offBoard();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', position);
    anchor.setAttribute('aria-expanded', 'false');
    root.remove();
    if (restore) anchor.focus({ preventScroll: true });
    onClose?.();
  }
  currentPicker = close;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', position);
  root.addEventListener('focusout', followFocus);

  const items = () => tags
    ? [...new Set([...(local.options || []), ...values])].map((name) => ({ id: name, name }))
    : (target?.data.records || []).map((item) => ({ id: item.id, name: item.name || t('Sem nome') }));
  const markActive = () => {
    for (const [index, element] of [...list.querySelectorAll('[data-db-choice]')].entries()) {
      if (index === active) {
        element.dataset.active = '';
        element.scrollIntoView({ block: 'nearest' });
      } else delete element.dataset.active;
    }
  };
  async function choose(id, { create = false, remove = false } = {}) {
    if (busy) return;
    busy = true;
    const next = remove || (multiple && values.includes(id))
      ? values.filter((value) => value !== id) : multiple ? [...values, id] : [id];
    try {
      const persisted = await save({ next, id, create, remove: !next.includes(id) });
      if (create) addChoice(local, persisted?.at(-1) || id);
      values = persisted || next;
      if (closed) return;
      onChange?.(values, local);
      if (!multiple) { close(); return; }
      search.value = '';
      active = -1;
      paint();
      search.focus({ preventScroll: true });
    } catch (error) { toast(error.message || String(error), 'error'); }
    finally { busy = false; }
  };

  function paint() {
    const term = search.value.trim();
    const all = items();
    entries = all.filter(({ name }) => normalize(name).includes(normalize(term))).slice(0, 80);
    candidate = tags && term && !all.some(({ name }) => sameChoice(name, term)) ? term : '';
    const names = new Map(all.map(({ id, name }) => [id, name]));
    summary.hidden = !values.length;
    summary.replaceChildren(...values.map((id) => {
      const name = names.get(id) || t('Registro indisponível');
      return h('span', { class: 'db-selected-tag' }, choiceTag(local, name),
        iconButton(t('Limpar {name}', { name }), 'x', () => choose(id, { remove: true })));
    }));
    list.replaceChildren(...entries.map(({ id, name }) => {
      const option = h('button', { type: 'button', class: 'db-picker-option', 'data-db-choice': '',
        'aria-pressed': String(values.includes(id)), onClick: () => choose(id) }, tags ? choiceTag(local, name) : name);
      const color = recolor && iconButton(t('Mudar cor de {name}', { name }), 'down', () => {
        colorFor = colorFor === id ? '' : id;
        paint();
        (list.querySelector('.db-color-palette [aria-pressed="true"]') || search).focus({ preventScroll: true });
      });
      if (color) color.setAttribute('aria-expanded', String(colorFor === id));
      const go = open && iconButton(t('Abrir registro {name}', { name }), 'external', () => { close(false); open(id); });
      const colors = recolor && colorFor === id && palette(local, name, async (tone) => {
        if (busy) return;
        busy = true;
        try {
          await recolor(id, tone);
          local.optionColors = { ...local.optionColors, [id]: tone };
          if (!closed) {
            onChange?.(values, local);
            paint();
            list.querySelector('.db-color-palette [aria-pressed="true"]')?.focus();
          }
        } catch (error) { toast(error.message || String(error), 'error'); }
        finally { busy = false; }
      });
      return h('div', { class: 'db-picker-item' }, h('div', { class: 'db-picker-row' }, option, color, go), colors,
        colors && editProperty && h('button', { type: 'button', class: 'db-picker-option db-picker-edit-property', onClick: () => {
          close();
          Promise.resolve(editProperty()).catch((error) => toast(error.message || String(error), 'error'));
        } }, glyph('gear'), t('Editar propriedade')));
    }));
    if (candidate) list.append(h('button', { class: 'db-picker-option db-picker-create', type: 'button', 'data-db-choice': '',
      onClick: () => choose(candidate, { create: true }) }, glyph('plus'), t('Criar “{name}”', { name: candidate })));
    if (!entries.length && !candidate) list.append(h('p', { class: 'db-muted' }, tags ? t('Digite para criar uma opção.') : t('Nenhum registro encontrado.')));
    markActive();
    position();
  }
  search.addEventListener('input', () => { active = -1; colorFor = ''; paint(); });
  root.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.target !== search) return;
    const size = entries.length + Number(Boolean(candidate));
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && size) {
      event.preventDefault();
      active = active < 0 ? (event.key === 'ArrowDown' ? 0 : size - 1)
        : (active + (event.key === 'ArrowDown' ? 1 : -1) + size) % size;
      markActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = active < 0 ? entries.find(({ name }) => sameChoice(name, search.value.trim())) : entries[active];
      if (selected) choose(selected.id);
      else if (candidate) choose(candidate, { create: true });
      else if (entries[0]) choose(entries[0].id);
    }
  });
  paint();
  search.focus({ preventScroll: true });
  return close;
}
