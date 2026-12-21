import { t } from '../i18n.js';
import { menu, modal } from '../dialogs.js';
import { uid } from '../core/format.js';
import { h, icon, toast } from '../core/util.js';
import { api } from '../core/api.js';
import { renderMarkdown } from '../core/markdown.js';
import * as W from '../core/workspace.js';
import { doc as outline } from './outliner.js';
import { changeChoiceField, databaseCatalog, editDatabase, editRecord } from '../core/databases.js';
import {
  NAME, VIEW_LAYOUTS, FILTERS, PROPERTY_TYPES, ROLLUPS, addChoice, availableProperties, byName, fieldValue,
  incomingRelations, isChoiceField, isGroupedField, propertyText, rawValue, setRecordValue,
} from '../core/database-model.js';
import { choiceTag, databasePicker, optionSettings } from './database-options.js';

export const databaseLabel = ({ data, page }) => `${data.name} · ${page}`;
export const fieldLabel = (field) => `${field.name} · ${PROPERTY_TYPES[field.type]}`;
const option = (value, label, selected) => h('option', { value, selected: value === selected }, label);
const choices = (entries, value, label, placeholder) => h('select', { class: 'field', 'aria-label': label },
  placeholder && option('', placeholder, value), entries.map(([id, name]) => option(id, name, value)));
const field = (label, control) => h(control.matches('input, textarea, select') ? 'label' : 'div',
  { class: 'db-form-field' }, h('span', {}, label), control);
const input = (label, value = '', type = 'text') => h('input', { class: 'field', 'aria-label': label, type, value });
const action = (label, run, props = {}) => h('button', { class: 'btn', type: 'button', onClick: run, ...props }, label);
const apply = (control, fn) => control.addEventListener('change', () => fn(control.value));
const fieldOptions = (fields) => fields.map((item) => [item.id, item.name]);
const databaseOptions = (catalog) => [...catalog.values()].sort((a, b) => byName(a.data, b.data)).map((db) => [db.id, databaseLabel(db)]);

export const databaseError = (error) => toast(error.message || String(error), 'error');

function formPanel(surface, title, save, { extra = null, mode = 'settings' } = {}) {
  const dialog = surface(title, mode);
  const content = h('div', { class: 'db-form-content' });
  const status = h('p', { class: 'db-form-error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, t('Salvar'));
  const form = h('form', { class: 'db-form', onSubmit: async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    status.hidden = true;
    try {
      await save();
      dialog.close();
    } catch (error) {
      status.textContent = error.message || String(error);
      status.hidden = false;
    } finally { submit.disabled = false; }
  } }, h('div', { class: 'db-form-scroll' }, content, status), h('div', { class: 'db-form-actions' }, extra,
    action(t('Cancelar'), dialog.close), submit));
  dialog.body.append(form);
  return { ...dialog, content, focus: (node) => node?.focus({ preventScroll: true }) };
}

export async function configureQuery(surface, query, save) {
  const catalog = await databaseCatalog();
  const useProperty = query.property !== '';
  const basis = choices([['database', t('Uma base de dados')], ['property', t('Bases com uma propriedade')]], useProperty ? 'property' : 'database', t('Origem da consulta'));
  const source = choices(databaseOptions(catalog), query.source, t('Base de dados de origem'), t('Escolher base'));
  const property = choices(availableProperties(catalog.values()).map((item) => [item.id, fieldLabel(item)]),
    query.property, t('Propriedade em comum'), t('Escolher propriedade'));
  const name = input(t('Nome da consulta'), query.name);
  name.placeholder = t('Usar nome da origem');
  const dialog = formPanel(surface, t('Configurar consulta'), () => {
    const useProperty = basis.value === 'property';
    if (!(useProperty ? property.value : source.value)) throw new Error(t('Escolha a origem da consulta.'));
    return save({ name: name.value.trim(), source: useProperty ? '' : source.value, property: useProperty ? property.value : '' });
  });
  const sourceField = field(t('Base de dados'), source);
  const propertyField = field(t('Propriedade em comum'), property);
  const showSource = () => {
    sourceField.hidden = basis.value !== 'database';
    propertyField.hidden = !sourceField.hidden;
  };
  apply(basis, showSource);
  showSource();
  dialog.content.append(field(t('Nome da consulta'), name), field(t('Mostrar registros de'), basis), sourceField, propertyField);
  if (!catalog.size) dialog.content.append(h('p', { class: 'db-muted' }, t('Crie uma base de dados pelo menu Mais do canvas para usá-la como origem.')));
  dialog.focus(basis);
}

export const propertyTypeMarks = {
  text: { icon: 'text' }, number: { glyph: '#' }, date: { icon: 'clock' },
  checkbox: { icon: 'todo' }, select: { icon: 'down' }, multi: { icon: 'outline' },
  url: { icon: 'external' }, relation: { icon: 'link' }, rollup: { glyph: 'Σ' },
};

function reusableProperties(database, catalog) {
  const here = new Set(database.data.properties.map(({ id }) => id));
  return availableProperties(catalog.values()).filter((item) => !here.has(item.id));
}

export function addProperty(anchor, database, catalog) {
  const items = Object.entries(PROPERTY_TYPES).map(([kind, label]) => ({
    label, ...propertyTypeMarks[kind],
    run: () => configureProperty(database, null, { anchor, kind }).catch(databaseError),
  }));
  if (reusableProperties(database, catalog).length) items.push({ sep: true }, {
    label: t('Reutilizar propriedade…'), icon: 'copy',
    run: () => configureProperty(database, null, { anchor, reuseExisting: true }).catch(databaseError),
  });
  menu(anchor, items, { align: 'right', keyboard: true, className: 'db-property-types' });
}

export async function configureProperty(database, existing = null, { anchor, kind = existing?.type, reuseExisting = false } = {}) {
  const catalog = await databaseCatalog();
  const current = catalog.get(database.id);
  if (anchor && !anchor.isConnected) return;
  if (!current) throw new Error(t('Esta base de dados está indisponível.'));
  const { data } = current;
  const reusable = reuseExisting ? reusableProperties(current, catalog) : [];
  const reuse = choices(reusable.map((item) => [item.id, fieldLabel(item)]), '', t('Propriedade existente'), t('Escolher propriedade'));
  reuse.required = reuseExisting;
  const name = input(t('Nome da propriedade'), existing?.name);
  name.required = !reuseExisting;
  const draftOptions = { type: 'select', options: [...(existing?.options || [])], optionColors: { ...existing?.optionColors } };
  const target = choices(databaseOptions(catalog), existing?.target, t('Base relacionada'), t('Escolher base'));
  // A base de destino das relações permanece estável para os registros já vinculados.
  target.disabled = existing?.type === 'relation';
  const relations = data.properties.filter((item) => item.type === 'relation');
  const relation = choices(fieldOptions(relations), existing?.relation, t('Propriedade de relação'), t('Escolher relação'));
  const aggregate = choices(Object.entries(ROLLUPS), existing?.aggregate || 'values', t('Cálculo do resumo'));
  const targetField = choices([], '', t('Propriedade a resumir'));
  const optionsField = field(t('Opções'), optionSettings(draftOptions));
  const targetBox = field(t('Base relacionada'), target);
  const rollupBox = h('div', { class: 'db-form-content' }, field(t('Relação'), relation), field(t('Cálculo'), aggregate),
    field(t('Propriedade na base relacionada'), targetField));
  function refreshRollup(fieldId) {
    const sourceRelation = relations.find((item) => item.id === relation.value);
    const linked = catalog.get(sourceRelation?.target);
    const numeric = ['sum', 'average'].includes(aggregate.value);
    const fields = linked ? [NAME, ...linked.data.properties].filter((item) =>
      numeric ? item.type === 'number' : !['relation', 'rollup'].includes(item.type)) : [];
    targetField.replaceChildren(option('', t('Escolher propriedade'), fieldId),
      ...fields.map((item) => option(item.id, item.name, fieldId)));
    targetField.parentElement.hidden = aggregate.value === 'count';
  }
  apply(relation, () => refreshRollup(targetField.value));
  apply(aggregate, () => refreshRollup(targetField.value));
  const remove = existing && action(t('Remover propriedade'), async () => {
    if (!confirm(t('Remover “{name}” e seus valores desta base?', { name: existing.name }))) return;
    try {
      await editDatabase(database.id, (next) => {
        next.properties = next.properties.filter((item) => item.id !== existing.id);
        for (const row of next.records) delete row.values[existing.id];
      }, 'remover propriedade');
      dialog.close();
    } catch (error) { databaseError(error); }
  }, { class: 'btn db-danger' });
  const id = existing?.id || uid('p');
  const floating = (title) => {
    const trigger = anchor || document.activeElement;
    const card = trigger?.closest('.card');
    const focus = trigger?.dataset.dbFocus;
    return modal({ title, anchor, className: 'db-property-modal', trapFocus: true, onClose() {
      const target = trigger?.isConnected ? trigger : focus && card?.querySelector(`[data-db-focus="${CSS.escape(focus)}"]`);
      target?.focus({ preventScroll: true });
    } });
  };
  const dialog = formPanel(floating, existing ? t('Editar propriedade') : t('Adicionar propriedade'), () => {
    const shared = reusable.find((item) => item.id === reuse.value);
    if (reuseExisting && !shared) throw new Error(t('Escolha uma propriedade para reutilizar.'));
    const value = shared ? structuredClone(shared) : { ...existing, id, name: name.value.trim(), type: kind };
    if (!value.name) throw new Error(t('Digite o nome da propriedade.'));
    if (!shared && isChoiceField(value)) {
      value.options = draftOptions.options;
      value.optionColors = draftOptions.optionColors;
    }
    if (!shared && kind === 'relation') {
      value.target = existing?.target || target.value;
      if (!value.target) throw new Error(t('Escolha a base que receberá a relação.'));
    }
    if (!shared && kind === 'rollup') {
      Object.assign(value, { relation: relation.value, aggregate: aggregate.value, field: targetField.value });
      if (!value.relation || (value.aggregate !== 'count' && !value.field)) {
        throw new Error(t('Escolha a relação e a propriedade usada no resumo.'));
      }
    }
    return editDatabase(database.id, (next) => {
      const index = next.properties.findIndex((item) => item.id === value.id);
      if (existing && index === -1) throw new Error(t('Esta propriedade foi removida.'));
      if (index === -1) next.properties.push(value);
      else next.properties[index] = value;
    }, existing ? 'editar propriedade' : 'adicionar propriedade');
  }, { extra: remove });
  if (reuseExisting) {
    dialog.content.append(field(t('Reutilizar propriedade'), reuse));
    dialog.focus(reuse);
    return;
  }
  const mark = propertyTypeMarks[kind];
  dialog.content.append(h('p', { class: 'db-property-type' },
    h('span', { class: 'mi', html: mark.icon ? icon(mark.icon, 16) : undefined, 'aria-hidden': 'true' }, mark.glyph),
    PROPERTY_TYPES[kind]), field(t('Nome da propriedade'), name));
  if (isChoiceField({ type: kind })) dialog.content.append(optionsField);
  if (kind === 'relation') dialog.content.append(targetBox);
  if (kind === 'rollup') {
    dialog.content.append(rollupBox);
    refreshRollup(existing?.field);
  }
  dialog.focus(name);
}

function recordChoice(surface, database, fieldDef, value, catalog, change) {
  const tags = isChoiceField(fieldDef);
  const multiple = fieldDef.type !== 'select';
  const local = { ...fieldDef };
  const target = tags ? null : catalog.get(local.target);
  let selected = multiple ? [...value] : value ? [value] : [];
  const labels = new Map((target?.data.records || []).map((record) => [record.id, record.name || t('Sem nome')]));
  const button = action('', () => databasePicker(button, { field: local, selected, target,
    save: async ({ next, id, create }) => {
      if (create) {
        let name;
        await changeChoiceField(database.id, local.id, (field) => { name = addChoice(field, id); }, 'criar opção');
        addChoice(local, name);
        next = [...new Set(next.map((label) => label === id ? name : label))];
      }
      selected = next;
      change(multiple ? selected : selected[0]);
      paint();
      return selected;
    },
    recolor: tags ? async (name, tone) => {
      await changeChoiceField(database.id, local.id, (field) => {
        field.optionColors = { ...field.optionColors, [name]: tone };
      }, 'mudar cor da opção');
      local.optionColors = { ...local.optionColors, [name]: tone };
      paint();
    } : null,
    editProperty: tags ? async () => {
      const current = (await databaseCatalog()).get(database.id);
      const property = current?.data.properties.find(({ id }) => id === local.id);
      if (property) await configureProperty(current, property);
    } : null,
    open: target ? (id) => openRecord(surface, target.id, id).catch(databaseError) : null,
  }), { class: 'db-field-choice', 'aria-label': tags ? local.name : t('Vincular registros'), 'aria-expanded': 'false', disabled: !tags && !target });
  function paint() {
    const names = tags ? selected : selected.map((id) => labels.get(id) || t('Registro indisponível'));
    button.replaceChildren(...names.map((name) => choiceTag(local, name)));
    if (!names.length) button.append(h('span', { class: 'db-muted' }, tags ? t('Escolher opção') : t('Vincular registros')));
    button.append(h('span', { class: 'db-icon', 'aria-hidden': 'true', html: icon('down', 14) }));
  }
  paint();
  return button;
}

const openingRecords = new Set();
export async function openRecord(databaseId, recordId) {
  const key = databaseId + '/' + recordId;
  if (openingRecords.has(key)) return;
  openingRecords.add(key);
  try { await renderRecord(databaseId, recordId); }
  finally { openingRecords.delete(key); }
}

async function renderRecord(databaseId, recordId) {
  const catalog = await databaseCatalog();
  const database = catalog.get(databaseId);
  const original = database?.data.records.find(({ id }) => id === recordId);
  if (!original) throw new Error(t('Este registro não está mais disponível.'));
  const row = structuredClone(original);
  if (!row.topicId) {
    row.topicId = await W.createTopic(row.name, row.content || '');
    await editRecord(databaseId, recordId, { topicId: row.topicId });
  }
  const surface = (label) => modal({ title: label, wide: true, trapFocus: true, className: 'db-record-modal', canClose: () => { controller?.finishEditing(); return true; }, onClose });
  const changed = Object.create(null);
  const title = input(t('Nome do registro'), row.name);
  title.required = true;
  const content = h('div', { class: 'db-record-outline' });
  const image = h('img', { alt: '', class: 'db-record-cover', hidden: true });
  const fileInput = h('input', { type: 'file', accept: 'image/*,.jxl', hidden: true, 'aria-label': t('Imagem do registro') });
  let file, preview, release, controller;
  let cover = row.cover || '';
  let closed = false, coverChanged = false;
  const previousFocus = document.activeElement;
  function onClose() {
    controller?.destroy();
    closed = true;
    release?.();
    if (preview) URL.revokeObjectURL(preview);
    previousFocus?.focus({ preventScroll: true });
  }
  const removeCover = action(t('Remover imagem'), () => {
    cover = '';
    coverChanged = true;
    file = null;
    fileInput.value = '';
    image.hidden = removeCover.hidden = true;
    image.removeAttribute('src');
    if (preview) URL.revokeObjectURL(preview);
    preview = null;
  }, { hidden: !cover });
  if (cover) W.acquireBannerAsset(cover, database.path).then((asset) => {
    if (closed || coverChanged) { asset.release(); return; }
    release = asset.release;
    image.src = asset.url;
    image.hidden = false;
  }).catch(() => {});
  fileInput.onchange = () => {
    const next = fileInput.files[0];
    if (!next || !W.isImageFile(next)) return;
    if (preview) URL.revokeObjectURL(preview);
    file = next;
    preview = URL.createObjectURL(file);
    coverChanged = true;
    image.src = preview;
    image.hidden = removeCover.hidden = false;
  };
  const properties = h('div', { class: 'db-record-fields' });
  const summaries = [];
  const remove = action(t('Excluir registro'), async () => {
    if (!confirm(t('Excluir “{name}” desta base?', { name: original.name || t('Sem nome') }))) return;
    try {
      await editDatabase(databaseId, (data) => { data.records = data.records.filter(({ id }) => id !== recordId); }, 'excluir registro');
      dialog.close();
    } catch (error) { databaseError(error); }
  }, { class: 'btn db-danger' });
  const dialog = formPanel(surface, t('Registro'), async () => {
    const name = title.value.trim();
    if (!name) throw new Error(t('Digite o nome do registro.'));
    controller?.finishEditing();
    await W.flushBoardTasks();
    const updatedCover = file ? await W.saveAsset(file) : cover;
    await editRecord(databaseId, recordId, {
      name: name === original.name ? undefined : name,
      cover: coverChanged ? updatedCover : undefined,
      values: changed,
    });
  }, { mode: 'record', extra: remove });
  for (const item of database.data.properties) {
    const update = (value) => {
      changed[item.id] = value;
      setRecordValue(row, item, value);
      for (const draw of summaries) draw();
    };
    const value = rawValue(row, item);
    let control;
    if (item.type === 'rollup') {
      control = h('output', { class: 'db-computed' });
      const draw = () => { control.textContent = propertyText(fieldValue(database, row, item, catalog)) || '—'; };
      summaries.push(draw);
      draw();
    } else if (isChoiceField(item) || item.type === 'relation') {
      control = recordChoice(surface, database, item, value, catalog, update);
    } else if (item.type === 'checkbox') {
      control = h('input', { type: 'checkbox', 'aria-label': item.name, checked: value === true,
        onChange: (event) => update(event.target.checked) });
    } else {
      const type = ['number', 'date', 'url'].includes(item.type) ? item.type : 'text';
      control = input(item.name, value ?? '', type);
      if (type === 'number') control.step = 'any';
      control.addEventListener('input', () => update(type === 'number' && control.value ? control.valueAsNumber : control.value));
    }
    properties.append(field(item.name, control));
  }
  title.classList.add('db-record-title');
  dialog.content.append(h('p', { class: 'db-muted' }, databaseLabel(database)), field(t('Nome'), title), image,
    h('div', { class: 'db-record-cover-actions' }, action(cover ? t('Trocar imagem') : t('Adicionar imagem'), () => fileInput.click()), removeCover, fileInput),
    properties.childElementCount && h('section', { class: 'db-form-section' }, h('h3', {}, t('Propriedades')), properties),
    h('section', { class: 'db-record-topics db-form-section' }, h('h3', {}, t('Tópicos')), content));
  const topicCard = { body: row.name, props: { topicId: row.topicId } };
  controller = outline.mount(content, topicCard, {
    embedded: true, h, icon, workspace: W, toast,
    card: topicCard, boardPath: database.path, isActive: () => !closed && content.isConnected,
    itemContext(event, open) {
      if (event.defaultPrevented || event.target.closest('textarea, input')) return;
      event.preventDefault();
      event.stopPropagation();
      open({ x: event.clientX, y: event.clientY });
    },
    openUrl: (url) => api.openUrl(url), md: renderMarkdown,
    setProp() {}, setBody() {}, commit() {},
  });
  const linked = incomingRelations(catalog, databaseId, recordId);
  if (linked.length) dialog.content.append(h('section', { class: 'db-related' }, h('h3', {}, t('Registros que apontam para este')),
    linked.map(({ database: source, record, field: property }) => action(`${source.data.name} · ${record.name} · ${property.name}`,
      () => openRecord(source.id, record.id).catch(databaseError)))));
  dialog.focus(title);
}

const noValue = new Set(['empty', 'filled']);

function filterOperators(property) {
  if (property.type === 'checkbox') return ['equals', 'notEquals'];
  if (['number', 'date', 'rollup'].includes(property.type)) return ['equals', 'notEquals', 'greater', 'less', 'empty', 'filled'];
  if (['select', 'multi'].includes(property.type)) return ['equals', 'notEquals', 'empty', 'filled'];
  return ['contains', 'equals', 'notEquals', 'empty', 'filled'];
}

function filterValue(property, value) {
  if (property.type === 'checkbox') return choices([['true', t('Marcada')], ['false', t('Desmarcada')]], value, t('Valor do filtro'));
  if (['select', 'multi'].includes(property.type) && property.options?.length) {
    return choices([...new Set([...property.options, ...(value ? [value] : [])])].map((item) => [item, item]), value, t('Valor do filtro'), t('Escolher opção'));
  }
  const type = ['number', 'date'].includes(property.type) ? property.type : 'text';
  const control = input(t('Valor do filtro'), value, type);
  control.required = true;
  control.placeholder = t('Valor');
  if (type === 'number') control.step = 'any';
  return control;
}

export function configureView(surface, view, fields, save) {
  const byId = new Map(fields.map((item) => [item.id, item]));
  const selectable = fieldOptions(fields);
  const groups = fieldOptions(fields.filter(isGroupedField));
  const draft = structuredClone(view);
  draft.filters = draft.filters.filter((item) => byId.has(item.field));
  draft.sort = draft.sort.filter((item) => byId.has(item.field));
  const layout = choices(Object.entries(VIEW_LAYOUTS), draft.layout, t('Visualização'));
  const name = input(t('Nome da visualização'), draft.name);
  const group = choices(groups, draft.group, t('Agrupar quadro por'), t('Escolher propriedade'));
  const groupBox = field(t('Agrupar por'), group);
  function syncLayout() {
    groupBox.hidden = layout.value !== 'board';
    group.required = false;
  }
  apply(layout, syncLayout);
  syncLayout();
  const match = choices([['all', t('Todos os critérios')], ['any', t('Qualquer critério')]], draft.match, t('Combinar filtros'));
  const filters = h('div', { class: 'db-rules' });
  const sorts = h('div', { class: 'db-rules' });
  const hide = new Set(draft.hidden);
  const checkboxes = h('div', { class: 'db-column-list' }, fields.filter(({ id }) => id !== NAME.id).map((item) =>
    h('label', {}, h('input', { type: 'checkbox', checked: !hide.has(item.id), onChange: (event) => {
      if (event.target.checked) hide.delete(item.id);
      else hide.add(item.id);
    } }), item.name)));
  const writeFilter = (item) => {
    const picker = choices(selectable, item.field, t('Propriedade do filtro'));
    const ops = filterOperators(byId.get(item.field));
    if (!ops.includes(item.operator)) item.operator = ops[0];
    const operator = choices(ops.map((key) => [key, FILTERS[key]]), item.operator, t('Condição do filtro'));
    const value = !noValue.has(item.operator) && filterValue(byId.get(item.field), item.value);
    if (value) {
      item.value = value.value;
      value.addEventListener('input', () => { item.value = value.value; });
    }
    apply(picker, (fieldId) => { item.field = fieldId; item.value = ''; paintFilters(); });
    apply(operator, (op) => { item.operator = op; paintFilters(); });
    return h('div', { class: 'db-rule' }, picker, operator, value || h('span', {}), removeRule(() => {
      draft.filters.splice(draft.filters.indexOf(item), 1);
      paintFilters();
    }));
  };
  const removeRule = (remove) => h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('Remover regra'), html: icon('x', 16), onClick: remove });
  function paintFilters() { filters.replaceChildren(...draft.filters.map(writeFilter)); }
  function paintSorts() {
    sorts.replaceChildren(...draft.sort.map((item) => {
      const picker = choices(selectable, item.field, t('Propriedade da ordenação'));
      const direction = choices([['asc', t('Crescente')], ['desc', t('Decrescente')]], item.direction, t('Ordem'));
      apply(picker, (value) => { item.field = value; });
      apply(direction, (value) => { item.direction = value; });
      return h('div', { class: 'db-rule db-sort-rule' }, picker, direction, removeRule(() => {
        draft.sort.splice(draft.sort.indexOf(item), 1);
        paintSorts();
      }));
    }));
  }
  const dialog = formPanel(surface, t('Configurar visualização'), () => {
    return save({ ...draft, name: name.value.trim() || VIEW_LAYOUTS[layout.value], layout: layout.value,
      group: group.value, match: match.value, hidden: [...hide] });
  });
  const addFilter = action(t('Adicionar filtro'), () => {
    draft.filters.push({ field: NAME.id, operator: 'contains', value: '' });
    paintFilters();
    filters.lastElementChild?.querySelector('select')?.focus();
  });
  const addSort = action(t('Adicionar ordenação'), () => {
    draft.sort.push({ field: NAME.id, direction: 'asc' });
    paintSorts();
    sorts.lastElementChild?.querySelector('select')?.focus();
  });
  paintFilters();
  paintSorts();
  dialog.content.append(
    field(t('Nome da visualização'), name),
    h('div', { class: 'db-view-layout' }, field(t('Visualização'), layout), groupBox),
    h('section', { class: 'db-form-section' }, h('h3', {}, t('Filtros')), match, filters, addFilter),
    h('section', { class: 'db-form-section' }, h('h3', {}, t('Ordenação')), sorts, addSort),
    checkboxes.childElementCount && h('section', { class: 'db-form-section' }, h('h3', {}, t('Colunas visíveis')), checkboxes),
  );
  dialog.focus(layout);
}
