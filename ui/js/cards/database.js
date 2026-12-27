import { t } from '../i18n.js';
import { bus } from '../core/bus.js';
import { api } from '../core/api.js';
import { responsiveCardSize } from '../core/card-sizes.js';
import { createScrollDots } from '../core/scroll-dots.js';
import { isCardLocked, uid } from '../core/format.js';
import { h, icon, writeClipboardText } from '../core/util.js';
import { menu } from '../dialogs.js';
import { changeChoiceField, databaseCatalog, editDatabase, editQuery, editRecord, saveRecordChoice } from '../core/databases.js';
import {
  NAME, VIEW_LAYOUTS, newView, selectDatabaseView, availableProperties, byName, databaseBody, fieldById, isChoiceField, isGroupedField, newDatabase, newQuery, newRecord,
  propertyText, queryRecords, rawValue, readDatabase, readQuery,
} from '../core/database-model.js';
import { isSyncedPath } from '../core/groups.js';
import * as W from '../core/workspace.js';
const { ws } = W;
import {
  addProperty, configureProperty, configureQuery, configureView, databaseError, databaseLabel, fieldLabel, openRecord, propertyTypeMarks,
} from './database-dialogs.js';
import { choiceTag, closeDatabasePicker, databasePicker } from './database-options.js';

const PAGE_SIZE = 40;
const minimum = { w: 264, h: 172 };
const sizes = [
  { label: t('Pequeno'), w: 480, h: 300 },
  { label: t('Médio'), w: 720, h: 440 },
  { label: t('Grande'), w: 1040, h: 640 },
];
const checkedKey = String(true);
const run = (task) => (...args) => Promise.resolve().then(() => task(...args)).catch(databaseError);
const editCheckbox = (row, field, checked) => editRecord(row.database.id, row.record.id, { values: { [field]: checked } });
const cellKey = (row, field) => `${row.database.id}/${row.record.id}/${field}`;
const safeUrl = (value) => /^https?:\/\/\S+$/i.test(value || '');

function button(label, run, { glyph, primary, compact, ...rest } = {}) {
  return h('button', {
    class: `db-button${primary ? ' db-primary' : ''}`, type: 'button', title: label, 'aria-label': label,
    'data-no-drag': '', onClick: run, ...rest,
  }, glyph && h('span', { class: 'db-icon', 'aria-hidden': 'true', html: icon(glyph, 15) }), !compact && h('span', { class: 'db-button-label' }, label));
}

function cell(row, property, actions) {
  const focusKey = { 'data-db-focus': cellKey(row, property.id) };
  const recordName = row.record.name || t('Sem nome');
  const context = { onContextMenu: (event) => actions.cellMenu(event, row, property) };
  if (property.id === NAME.id) {
    return h('th', { scope: 'row', ...context }, h('div', { class: 'db-cell-actions' },
      h('button', { class: 'db-cell db-record-link spell-value', type: 'button', ...focusKey, title: recordName,
        onClick: (event) => actions.edit(event.currentTarget, row, NAME) }, recordName),
      button(t('Abrir registro {name}', { name: recordName }), () => actions.open(row), { glyph: 'external', compact: true, class: 'db-mini db-open-record' })));
  }
  const field = fieldById(row.database.data, property.id);
  if (!field) return h('td', context, h('span', { class: 'db-cell db-muted' }, '—'));
  const value = row.value(field.id);
  if (field.type === 'checkbox') {
    return h('td', { class: 'db-boolean', ...context }, h('input', { type: 'checkbox', checked: value === true, ...focusKey,
      'aria-label': t('{field} · {record}', { field: field.name, record: recordName }),
      onChange: (event) => {
        const control = event.target;
        const current = control.checked;
        control.disabled = true;
        editCheckbox(row, field.id, current).catch((error) => { control.checked = !current; databaseError(error); })
          .finally(() => { control.disabled = false; });
      } }));
  }
  let display = propertyText(value) || '—';
  if (field.type === 'relation' && !propertyText(value) && rawValue(row.record, field).length) display = t('Registro indisponível');
  const style = field.type === 'number' || typeof value === 'number' ? ' db-numeric' : '';
  const tags = [value].flat().filter((item) => typeof item === 'string' && item);
  const isPicker = isChoiceField(field) || field.type === 'relation';
  const content = isPicker && tags.length
    ? h('span', { class: 'db-tags' }, tags.map((item) => choiceTag(field, item))) : display;
  const editor = h('button', { class: `db-cell${field.type === 'text' ? ' spell-value' : ''}${isPicker && tags.length ? ' db-cell-tags' : ''}`, type: 'button', title: display, ...focusKey,
    'aria-expanded': isPicker ? 'false' : undefined,
    'aria-label': t('{field} · {record}: {value}', { field: field.name, record: recordName, value: display }),
    onClick: (event) => actions.edit(event.currentTarget, row, field),
  }, content);
  return h('td', { class: style.trim(), ...context },
    field.type === 'rollup' ? h('span', { class: 'db-cell', title: display }, display)
      : field.type === 'url' && safeUrl(value) ? h('div', { class: 'db-cell-actions' }, editor,
        button(t('Abrir endereço de {name}', { name: recordName }), () => api.openUrl(value).catch(databaseError),
          { glyph: 'external', compact: true, class: 'db-mini db-open-record' })) : editor);
}

const sourceField = { id: '$source', name: t('Base de dados'), type: 'text' };
const minColumn = (field) => field.id === NAME.id ? 104 : 76;
const maxColumn = 720;

function columnGrip(field, getWidth, apply, actions) {
  const setWidth = (value) => {
    const width = Math.min(maxColumn, Math.max(minColumn(field), Math.round(value)));
    apply(width);
    grip.setAttribute('aria-valuenow', width);
    return width;
  };
  let drag;
  const finish = (commit) => {
    if (!drag) return;
    const { width } = drag;
    drag = null;
    delete grip.dataset.resizing;
    if (!commit) setWidth(width);
    if (commit && getWidth() !== width) actions.saveWidth(field.id, getWidth());
    actions.finishResize();
  };
  const grip = h('span', { class: 'db-column-grip', role: 'separator', 'aria-orientation': 'vertical',
    tabindex: '0', 'data-no-drag': '', 'data-db-focus': `width/${field.id}`,
    'aria-label': t('Redimensionar coluna {field}', { field: field.name }), 'aria-valuemin': minColumn(field),
    'aria-valuemax': maxColumn, 'aria-valuenow': getWidth(),
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      actions.startResize(() => finish(false));
      const head = grip.parentElement;
      drag = { id: event.pointerId, x: event.clientX, width: getWidth(), scale: head.getBoundingClientRect().width / head.offsetWidth || 1 };
      grip.dataset.resizing = '';
      grip.setPointerCapture(event.pointerId);
      grip.focus({ preventScroll: true });
    },
    onPointerMove: (event) => {
      if (drag?.id === event.pointerId) setWidth(drag.width + (event.clientX - drag.x) / drag.scale);
    },
    onPointerUp: (event) => { if (drag?.id === event.pointerId) finish(true); },
    onLostPointerCapture: () => finish(false),
    onKeyDown: (event) => {
      if (event.key === 'Escape' && drag) {
        event.stopPropagation();
        finish(false);
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      const before = getWidth();
      const width = setWidth(before + direction * (event.shiftKey ? 32 : 12));
      if (width !== before) actions.saveWidth(field.id, width);
    },
  });
  return grip;
}

function table(rows, fields, { sourceColumn, editable, name, widths, actions }) {
  const columns = [...fields];
  if (sourceColumn) columns.splice(1, 0, sourceField);
  let intrinsicWidth = editable ? 37 : 0;
  const sizes = columns.map((field) => {
    const stored = widths[field.id];
    const fallback = field.id === NAME.id ? 168 : field === sourceField ? 144 : 122;
    const width = Number.isFinite(stored) ? Math.min(maxColumn, Math.max(minColumn(field), stored)) : fallback;
    intrinsicWidth += width;
    return { width, col: h('col', { style: { width: `${width}px` } }) };
  });
  const grid = h('table', { class: 'db-table', 'aria-label': name });
  const setMinimum = () => {
    grid.dataset.fitWidth = String(intrinsicWidth);
    grid.style.minWidth = `${intrinsicWidth}px`;
  };
  setMinimum();
  const headers = columns.map((field, index) => {
    const name = field.id === NAME.id ? t(NAME.name) : field.name;
    const title = field.id === NAME.id ? name : fieldLabel(field);
    const mark = propertyTypeMarks[field.type];
    const label = h('span', { class: 'db-column-label' },
      h('span', { class: 'db-column-mark', 'aria-hidden': 'true', html: mark.icon ? icon(mark.icon, 13) : undefined },
        mark.glyph), h('span', {}, name));
    const size = sizes[index];
    const grip = columnGrip(field, () => size.width, (width) => {
      intrinsicWidth += width - size.width;
      size.width = width;
      size.col.style.width = `${width}px`;
      setMinimum();
    }, actions);
    return h('th', { scope: 'col',
      onContextMenu: (event) => actions.columnMenu(event, editable, field),
    }, editable && field.id !== NAME.id && field !== sourceField
      ? h('button', { type: 'button', class: 'db-cell', title, 'aria-label': t('Editar propriedade {field}', { field: field.name }),
        'data-db-focus': `column/${field.id}`, onClick: actions.property(editable, field) }, label)
      : h('span', { class: 'db-cell', title }, label), grip);
  });
  headers.push(h('td', { class: 'db-filler', 'aria-hidden': 'true' }));
  if (editable) headers.push(h('th', { scope: 'col', class: 'db-add-column' },
    button(t('Adicionar propriedade'), actions.addProperty(editable),
      { glyph: 'plus', compact: true, 'data-db-focus': 'add-column', 'aria-haspopup': 'menu' })));
  grid.append(
    h('colgroup', {}, sizes.map(({ col }) => col), h('col'), editable && h('col', { style: { width: '37px' } })),
    h('thead', {}, h('tr', {}, headers)),
    h('tbody', {}, rows.map((row) => {
      const cells = fields.map((field) => cell(row, field, actions));
      if (sourceColumn) cells.splice(1, 0, h('td', { onContextMenu: (event) => actions.cellMenu(event, row, NAME) }, h('span', { class: 'db-cell db-muted', title: row.database.data.name }, row.database.data.name)));
      cells.push(h('td', { class: 'db-filler', 'aria-hidden': 'true' }));
      if (editable) cells.push(h('td', { class: 'db-add-column', 'aria-hidden': 'true' }));
      return h('tr', {}, cells);
    })));
  return grid;
}

function kanban(rows, group, sourceColumn, move, actions) {
  const keys = group?.type === 'checkbox' ? ['false', checkedKey] : ['', ...(group?.options || [])];
  const groups = new Map(keys.map((key) => [key, []]));
  for (const row of rows) {
    const key = group ? String(group.type === 'checkbox' ? row.value(group.id) === true : row.value(group.id) ?? '') : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  let dragging;
  const name = (key) => group?.type === 'checkbox' ? (key === checkedKey ? t('Marcada') : t('Desmarcada')) : key || (group ? t('Sem opção') : t('Registros'));
  return h('div', { class: 'db-board' }, [...groups].map(([key, cards]) => {
    const column = h('section', { class: 'db-lane', 'aria-label': name(key), onDragOver: (event) => {
      if (!dragging) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      column.classList.add('db-drop');
    }, onDragLeave: (event) => {
      if (!column.contains(event.relatedTarget)) column.classList.remove('db-drop');
    }, onDrop: (event) => {
      if (!dragging) return;
      event.preventDefault();
      column.classList.remove('db-drop');
      const row = dragging;
      dragging = null;
      move(row, key);
    } },
    h('header', { class: 'db-lane-heading' }, h('h3', {}, isChoiceField(group) && key ? choiceTag(group, name(key)) : name(key)),
      h('span', { class: 'db-muted' }, cards.length)),
    cards.map((row) => h('button', { class: 'db-lane-record', type: 'button', 'data-db-focus': cellKey(row, NAME.id), draggable: String(Boolean(group)), onClick: () => actions.open(row),
      onContextMenu: (event) => actions.cellMenu(event, row, NAME),
      onDragStart: (event) => {
        if (!group || !fieldById(row.database.data, group.id)) { event.preventDefault(); return; }
        dragging = row;
        event.dataTransfer.setData('text/plain', row.record.name);
        event.dataTransfer.effectAllowed = 'move';
      },
      onDragEnd: (event) => {
        dragging = null;
        for (const lane of event.target.closest('.db-board')?.querySelectorAll('.db-drop') || []) lane.classList.remove('db-drop');
      },
    }, h('strong', {}, row.record.name || t('Sem nome')), sourceColumn && h('span', { class: 'db-muted' }, row.database.data.name))));
    return column;
  }));
}

function gallery(rows, actions, covers) {
  return h('div', { class: 'db-gallery' }, rows.map((row) => {
    const img = h('img', { class: 'db-gallery-cover', alt: '', decoding: 'async', hidden: true });
    const cover = row.record.cover;
    if (typeof cover === 'string' && cover.startsWith('media:')) W.acquireBannerAsset(cover, row.database.path).then((asset) => {
      if (!covers.active) { asset.release(); return; }
      covers.release.push(asset.release);
      img.src = asset.url;
      img.hidden = false;
    }).catch(() => {});
    return h('button', { type: 'button', class: 'db-gallery-record', 'data-db-focus': cellKey(row, NAME.id),
      onClick: () => actions.open(row), onContextMenu: (event) => actions.cellMenu(event, row, NAME) },
    img, h('strong', {}, row.record.name || t('Sem nome')), h('span', { class: 'db-muted' }, row.database.data.name));
  }));
}

function inlineInput(anchor, { type = 'text', value = '', label, save, done, focusBack = anchor, required = false }) {
  const editor = h('input', { class: 'db-inline-input', 'aria-label': label, value, type, required,
    'data-db-focus': anchor.dataset.dbFocus, 'data-no-drag': '', autocomplete: 'off' });
  if (type === 'number') editor.step = 'any';
  let closed = false;
  function finish(commit, restore = false) {
    if (closed) return;
    if (commit && !editor.checkValidity()) {
      if (restore) { editor.reportValidity(); return; }
      commit = false;
    }
    closed = true;
    const next = type === 'number' && editor.value !== '' ? editor.valueAsNumber : editor.value;
    editor.replaceWith(anchor);
    if (restore) focusBack?.focus({ preventScroll: true });
    done();
    if (commit && String(value ?? '') !== String(next)) Promise.resolve(save(next)).catch(databaseError);
  }
  editor.addEventListener('blur', () => finish(true));
  editor.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === 'Enter', true);
  });
  anchor.replaceWith(editor);
  editor.focus({ preventScroll: true });
  if (type !== 'date') editor.select();
  return () => finish(false);
}

function mountDatabase(host, initial, ctx) {
  const linked = initial.type === 'database-query';
  let card = initial;
  let data;
  let catalog;
  let sources = [];
  let fields = [NAME];
  let titleText = '';
  let page = 0;
  let request = 0;
  let scheduled = 0;
  let fitting = 0;
  let savingWidths = 0;
  let destroyed = false;
  let stopCell;
  let draft;
  let pendingFocus;
  const panels = [];
  const root = h('section', { class: 'db-card' });
  const title = h('h2', { class: 'db-card-title' });
  const kind = h('span', { class: 'db-icon db-kind', 'aria-hidden': 'true', html: icon(linked ? 'link' : 'table', 19) });
  const toolbar = h('div', { class: 'db-toolbar', 'data-no-drag': '' });
  const controls = h('div', { class: 'db-controls' });
  const views = h('div', { class: 'db-views', 'data-no-drag': '', role: 'group', 'aria-label': t('Visualizações') });
  const search = h('input', { class: 'db-search', type: 'search', placeholder: t('Buscar registros…'), 'aria-label': t('Buscar registros') });
  const count = h('span', { class: 'db-count' });
  const scroll = h('div', { class: 'db-scroll', 'data-no-drag': '', tabindex: '0',
    role: 'region', 'aria-label': t('Registros') });
  const scrollArea = h('div', { class: 'db-scroll-area' }, scroll);
  const dots = createScrollDots(scrollArea, [scroll], {
    label: t('dos registros'), railClass: 'db-scroll-rail', dotClass: 'db-scroll-dot',
  });
  const resize = new ResizeObserver(dots.refresh);
  resize.observe(scroll);
  const message = h('div', { class: 'db-empty', hidden: true });
  const pagination = h('div', { class: 'db-pagination' });
  const footer = h('footer', { class: 'db-footer', 'data-no-drag': '' }, count, pagination);
  const header = h('header', { class: 'db-header' }, kind, title);
  const blockName = linked ? t('consulta de dados') : t('base de dados');
  const grip = h('button', { class: 'card-grip-top', type: 'button',
    title: t('Selecionar ou mover o bloco'), 'aria-label': t('Selecionar bloco de {type}', { type: blockName }),
    onKeyDown(event) {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    },
    onClick(event) { if (!event.detail) ctx.selectCard(); },
  });
  const leftEdge = h('div', { class: 'card-grip-left', 'aria-hidden': 'true', title: t('Selecionar ou mover o bloco') });
  const size = button(t('Tamanho do bloco'), chooseSize, { glyph: 'size', compact: true, 'aria-haspopup': 'menu' });
  const autoExpand = button(t('Expansão automática'), () => {
    ctx.setProp('databaseAutoExpand', ctx.card?.props.databaseAutoExpand === 'false' ? undefined : 'false');
    ctx.commit('alternar expansão automática');
    syncExpansion();
    queueFit();
  }, { glyph: 'grow', compact: true, class: 'db-button db-auto-expand', 'aria-pressed': 'true' });
  header.append(h('div', { class: 'db-header-actions db-context-action' }, size, autoExpand));
  const warning = h('div', { class: 'db-expansion-warning', role: 'status', hidden: true },
    t('Erro: expansão automática em conflito com objetos.'));
  const cardElement = host.closest('.card');
  cardElement?.append(warning);
  const dock = h('div', { class: 'db-dock', 'data-no-drag': '', hidden: true });
  toolbar.append(search, controls);
  root.append(header, views, toolbar, dock, scrollArea, message, footer);
  host.append(grip, leftEdge, root);
  root.addEventListener('keydown', (event) => {
    if (event.target === root || event.ctrlKey || event.metaKey || event.key === 'Escape') return;
    event.stopPropagation();
  });
  // O duplo clique no cabeçalho edita o nome; as células têm seus próprios controles.
  root.addEventListener('dblclick', (event) => {
    if (event.target.closest('[data-no-drag]') && host.closest('#viewport')?.dataset.tool === 'select') event.stopPropagation();
  });
  header.addEventListener('dblclick', (event) => {
    if (event.target.closest('button, input') || host.closest('#viewport')?.dataset.tool !== 'select') return;
    event.stopPropagation();
    editTitle();
  });

  const selectedSource = () => sources.length === 1 && !data?.property ? sources[0] : null;
  const save = (edit, label) => linked
    ? editQuery(ctx.boardPath, card.id, edit, label)
    : editDatabase(card.id, edit, label);
  const enabled = () => ctx.card?.props.databaseAutoExpand !== 'false';
  function showConflict(conflict) {
    warning.hidden = !conflict;
    cardElement?.classList.toggle('db-expansion-conflict', conflict);
  }
  function syncExpansion() {
    const locked = isCardLocked(ctx.card);
    autoExpand.setAttribute('aria-pressed', String(enabled()));
    size.disabled = locked;
    if (!enabled() || locked) showConflict(false);
  }
  function chooseSize() {
    const current = ctx.card;
    if (!current || !ctx.isActive() || isCardLocked(current)) return;
    const viewport = host.closest('#viewport');
    const bounds = { width: viewport?.clientWidth || innerWidth, height: viewport?.clientHeight || innerHeight };
    menu(size, sizes.map((preset) => {
      const next = responsiveCardSize(preset, bounds, minimum);
      return { label: preset.label, hint: next.w + ' × ' + next.h,
        active: !enabled() && current.w === next.w && current.h === next.h,
        run() {
          if (ctx.resizeToFit(next)) {
            ctx.setProp('databaseAutoExpand', 'false');
            ctx.commit('tamanho do bloco de dados');
            syncExpansion();
          } else ctx.toast(t('Mova o bloco de dados para abrir espaço para esse tamanho.'));
          size.focus({ preventScroll: true });
        },
      };
    }), { align: 'right', keyboard: true });
  }
  function queueFit() {
    if (destroyed || fitting) return;
    fitting = requestAnimationFrame(() => {
      fitting = 0;
      const current = ctx.card;
      if (!host.isConnected || !current || !enabled() || isCardLocked(current)) return;
      if (!data || panels.length || draft || stopCell || savingWidths || scrollArea.hidden) return;
      const body = scroll.firstElementChild;
      if (!body) return;
      const width = Number(body.dataset.fitWidth || body.scrollWidth);
      const w = width + (host.clientWidth - scroll.clientWidth) + 2;
      const h = header.offsetHeight + toolbar.offsetHeight + footer.offsetHeight + body.offsetHeight
        + (host.clientHeight - root.offsetHeight) + (message.hidden ? 0 : message.offsetHeight) + 2;
      if (w <= current.w && h <= current.h) { showConflict(false); return; }
      const fit = ctx.growToContent({ w, h });
      if (fit) showConflict(fit.blocked);
    });
  }

  function surface(label, mode) {
    closeDatabasePicker();
    stopCell?.();
    draft?.close(false);
    const previousFocus = document.activeElement;
    const old = panels.at(-1);
    if (old) old.el.hidden = true;
    const body = h('div', { class: 'db-pane-body', 'data-db-scroll': '' });
    const close = () => {
      if (panels.at(-1)?.el !== el) return;
      closeDatabasePicker();
      panels.pop();
      el.remove();
      const open = panels.at(-1);
      if (open) open.el.hidden = false;
      dock.hidden = !open;
      root.dataset.panel = open?.mode || '';
      scrollArea.inert = toolbar.inert = views.inert = !!open;
      previousFocus?.focus({ preventScroll: true });
      queueFit();
    };
    const el = h('section', { class: 'db-pane', 'aria-label': label, onKeyDown: (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    } }, h('header', { class: 'db-pane-head' }, h('h3', {}, label),
      button(old ? t('Voltar ao registro') : t('Fechar painel'), close, { glyph: old ? 'left' : 'x', compact: true })), body);
    panels.push({ mode, el });
    root.dataset.panel = mode;
    scrollArea.inert = toolbar.inert = views.inert = true;
    dock.hidden = false;
    dock.append(el);
    return { el, body, close };
  }

  const ended = () => { stopCell = null; refresh(); queueFit(); };
  const setQuery = () => configureQuery(surface, data, (source) => save((next) => Object.assign(next, source), 'configurar consulta'));
  const editTitle = (event) => {
    if (!data) return;
    if (linked) { setQuery().catch(databaseError); return; }
    if (!title.isConnected || panels.length) return;
    stopCell?.();
    stopCell = inlineInput(title, {
      value: data.name, label: t('Nome da base de dados'), focusBack: event?.currentTarget,
      done: ended, required: true, save: (name) => {
        if (name.trim()) return save((next) => { next.name = name.trim(); }, 'renomear base de dados');
      },
    });
  };
  const settings = run(() => configureView(surface, data.view, fields,
    (view) => save((next) => { next.view = view; }, 'configurar visualização')));
  const showRecord = (row) => openRecord(row.database.id, row.record.id).catch(databaseError);
  function columnMenu(event, source, field) {
    const anchor = event.currentTarget;
    ctx.itemContext(event, (point) => {
      if (field.id === sourceField.id) {
        menu(anchor, [{ label: t('Configurar origem'), icon: 'link', run: run(setQuery) }], { keyboard: true, point });
        return;
      }
      const sort = (direction) => run(() => save((next) => {
        next.view.sort = next.view.sort.filter(({ field: id }) => id !== field.id);
        if (direction) next.view.sort.unshift({ field: field.id, direction });
      }, 'ordenar registros'));
      menu(anchor, [
        { header: field.name },
        ...(source && field.id !== NAME.id ? [
          { label: t('Editar propriedade'), icon: 'gear', run: () => {
            anchor.querySelector('button')?.focus({ preventScroll: true });
            return gridActions.property(source, field)();
          } },
        ] : []),
        { label: t('Ordenar crescente'), glyph: '↑', run: sort('asc') },
        { label: t('Ordenar decrescente'), glyph: '↓', run: sort('desc') },
        ...(data.view.sort.some((order) => order.field === field.id)
          ? [{ label: t('Remover ordenação'), icon: 'x', run: sort() }] : []),
        ...(field.id !== NAME.id ? [
          { label: t('Ocultar propriedade'), icon: 'x', run: run(() => save((next) => {
            if (!next.view.hidden.includes(field.id)) next.view.hidden.push(field.id);
          }, 'ocultar propriedade')) },
        ] : []),
      ], { keyboard: true, point });
    });
  }

  function cellMenu(event, row, property) {
    const anchor = event.currentTarget;
    const isName = property.id === NAME.id;
    ctx.itemContext(event, (point) => {
      const record = row.record;
      const field = isName ? NAME : fieldById(row.database.data, property.id);
      const value = propertyText(row.value(property.id));
      const control = anchor.querySelector('[data-db-focus]');
      const editValue = () => gridActions.edit(control, row, field);
      menu(anchor, isName ? [
        { header: record.name || t('Sem nome') },
        { label: t('Abrir registro'), icon: 'external', run: () => showRecord(row) },
        ...(control ? [{ label: t('Renomear registro'), icon: 'text', run: editValue }] : []),
        { label: t('Duplicar registro'), icon: 'copy', run: run(async () => {
          const text = record.topicId ? (await W.readTopic(record.topicId)).text : record.content || '';
          const topicId = await W.createTopic(record.name, text);
          await editDatabase(row.database.id, (next) => {
            const original = next.records.find(({ id }) => id === record.id);
            if (!original) throw new Error(t('Este registro foi removido.'));
            const copy = { ...structuredClone(original), id: newRecord().id, topicId };
            delete copy.content;
            next.records.push(copy);
          }, 'duplicar registro');
        }) },
        { label: t('Excluir registro'), icon: 'trash', run: run(() => {
          if (confirm(t('Excluir “{name}” desta base?', { name: record.name || t('Sem nome') }))) {
            return editDatabase(row.database.id, (next) => {
              next.records = next.records.filter(({ id }) => id !== record.id);
            }, 'excluir registro');
          }
        }) },
      ] : [
        { header: property.name },
        { label: field?.type === 'checkbox' ? t('Alternar caixa de seleção') : t('Editar valor'), icon: 'text',
          disabled: !control || !field || field.type === 'rollup',
          run: () => field.type === 'checkbox' ? control.click() : editValue() },
        { label: t('Copiar valor'), icon: 'copy', disabled: !value, run: run(() => writeClipboardText(value)) },
        { label: t('Limpar valor'), icon: 'x',
          disabled: !field || field.type === 'rollup' || !Object.hasOwn(record.values, property.id),
          run: run(() => editRecord(row.database.id, record.id, { values: { [property.id]: undefined } })) },
      ], { keyboard: true, point });
    });
  }

  const gridActions = {
    open: showRecord, columnMenu, cellMenu,
    property: (source, field) => run(() => configureProperty(source, field)),
    addProperty: (source) => (event) => addProperty(event.currentTarget, source, catalog),
    startResize(cancel) { stopCell?.(); stopCell = cancel; },
    finishResize: ended,
    saveWidth(field, width) {
      savingWidths++;
      save((next) => { next.view.columnWidths = { ...next.view.columnWidths, [field]: width }; }, 'redimensionar coluna')
        .catch(databaseError).finally(() => { savingWidths--; refresh(); queueFit(); });
    },
    edit: (anchor, row, field) => {
      const expanded = anchor.getAttribute('aria-expanded') === 'true';
      stopCell?.();
      if (expanded) return;
      const before = rawValue(row.record, field);
      if (isChoiceField(field) || field.type === 'relation') {
        const tags = isChoiceField(field);
        const target = tags ? null : catalog.get(field.target);
        const names = new Map((target?.data.records || []).map(({ id, name }) => [id, name || t('Sem nome')]));
        stopCell = databasePicker(anchor, {
          field, selected: field.type === 'select' ? before ? [before] : [] : before, target, onClose: ended,
          save: (operation) => saveRecordChoice(row.database.id, row.record.id, field.id, operation),
          recolor: tags ? (label, tone) => changeChoiceField(row.database.id, field.id, (current) => {
            current.optionColors = { ...current.optionColors, [label]: tone };
          }, 'mudar cor da opção') : null,
          editProperty: tags ? () => configureProperty(row.database, field) : null,
          open: target ? (id) => openRecord(target.id, id).catch(databaseError) : null,
          onChange: (selected, local) => {
            const labels = tags ? selected : selected.map((id) => names.get(id) || t('Registro indisponível'));
            const display = labels.join(', ') || '—';
            anchor.replaceChildren(labels.length
              ? h('span', { class: 'db-tags' }, labels.map((name) => choiceTag(local, name))) : display);
            anchor.title = display;
            anchor.setAttribute('aria-label', t('{field} · {record}: {value}', { field: field.name, record: row.record.name || t('Sem nome'), value: display }));
            anchor.classList.toggle('db-cell-tags', !!labels.length);
          },
        });
      } else {
        const title = field.id === NAME.id;
        stopCell = inlineInput(anchor, {
          type: ['date', 'number', 'url'].includes(field.type) ? field.type : 'text', value: before,
          label: title ? t('Nome do registro') : field.name, required: title, done: ended,
          save: (next) => {
            const change = title ? { name: next.trim() } : { values: { [field.id]: next } };
            if (!title || change.name) return editRecord(row.database.id, row.record.id, change);
          },
        });
      }
    },
  };
  const openSource = () => {
    const source = selectedSource();
    if (source) bus.emit('database:reveal', { path: source.path, id: source.id });
  };
  const addRecord = (event) => {
    const trigger = event.currentTarget;
    if (sources.length === 1) { compose(sources[0], trigger); return; }
    menu(trigger, [
      { header: t('Adicionar registro em') },
      ...[...sources].sort((a, b) => byName(a.data, b.data)).map((source) => ({
        label: databaseLabel(source), icon: 'table', run: () => compose(source, trigger),
      })),
    ], { align: 'right', keyboard: true });
  };
  function compose(source, trigger) {
    if (draft) { draft.input.focus({ preventScroll: true }); return; }
    const grid = scroll.firstElementChild;
    if (!grid) return;
    stopCell?.();
    const input = h('input', { class: 'field', placeholder: t('Nome do novo registro'), 'aria-label': t('Nome do novo registro'), required: true });
    const record = newRecord();
    const close = (restoreFocus = true) => {
      if (draft?.input !== input) return;
      draft = null;
      root.removeAttribute('data-drafting');
      entry.remove();
      if (restoreFocus) trigger.focus({ preventScroll: true });
      dots.refresh();
      queueFit();
      refresh();
    };
    const submit = h('button', { class: 'db-button db-primary', type: 'submit', title: t('Adicionar registro'),
      'aria-label': t('Adicionar registro'), html: icon('check', 15) });
    const form = h('form', { class: 'db-compose-form', onSubmit: async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name || submit.disabled) return;
      submit.disabled = true;
      try {
        const topicId = record.topicId ||= await W.createTopic(name);
        await editDatabase(source.id, (next) => {
          if (!next.records.some(({ id }) => id === record.id)) next.records.push({ id: record.id, name, topicId, values: {} });
        }, 'adicionar registro');
        if (draft?.input !== input) return;
        pendingFocus = { databaseId: source.id, recordId: record.id };
        close();
      } catch (error) { databaseError(error); }
      finally { submit.disabled = false; }
    }, onKeyDown: (event) => {
      if (event.key === 'Escape' && !event.isComposing && !submit.disabled) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    } }, input, submit, button(t('Cancelar novo registro'), () => { if (!submit.disabled) close(); }, { glyph: 'x', compact: true }));
    const isTable = grid.tagName === 'TABLE';
    const entry = isTable ? h('tr', { class: 'db-draft-row' },
      h('td', { colspan: grid.tHead.rows[0].cells.length }, form)) : h('div', { class: 'db-draft-lane' }, form);
    draft = { input, close };
    root.setAttribute('data-drafting', '');
    (isTable ? grid.tBodies[0] : grid).append(entry);
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    dots.refresh();
  }
  const showMessage = (text) => {
    message.hidden = !text;
    message.replaceChildren(...(text ? [h('p', {}, text)] : []));
  };
  let covers;
  function clearCovers() {
    if (!covers) return;
    covers.active = false;
    for (const release of covers.release) release();
  }

  function renderRows() {
    if (!data) return;
    clearCovers();
    covers = { active: true, release: [] };
    const { view } = data;
    const rows = queryRecords(sources, fields, view, catalog, search.value);
    const last = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
    const newIndex = pendingFocus ? rows.findIndex(({ database, record }) =>
      database.id === pendingFocus.databaseId && record.id === pendingFocus.recordId) : -1;
    page = newIndex >= 0 ? Math.floor(newIndex / PAGE_SIZE) : Math.min(page, last);
    const first = page * PAGE_SIZE;
    const visible = rows.slice(first, first + PAGE_SIZE);
    const scrollTop = scroll.scrollTop;
    const scrollLeft = scroll.scrollLeft;
    const group = fields.find(({ id }) => id === view.group);
    const columns = fields.filter(({ id }) => id === NAME.id || !view.hidden.includes(id));
    const sourceColumn = linked && !!data.property;
    const groupRows = view.layout === 'board';
    const source = selectedSource();
    const focusKey = newIndex >= 0 ? cellKey(rows[newIndex], NAME.id)
      : scroll.contains(document.activeElement) && document.activeElement.dataset.dbFocus;
    pendingFocus = null;
    scrollArea.hidden = !sources.length;
    scroll.replaceChildren(!sources.length ? ''
      : view.layout === 'gallery' ? gallery(visible, gridActions, covers)
      : groupRows ? kanban(visible, isGroupedField(group) ? group : null, sourceColumn, run((row, key) => {
        if (!group) return;
        const value = group.type === 'checkbox' ? key === checkedKey : key;
        return editRecord(row.database.id, row.record.id, { values: { [group.id]: value } });
      }), gridActions) : table(visible, columns, {
        sourceColumn, editable: source, name: titleText, widths: view.columnWidths, actions: gridActions,
      }));
    scroll.scrollTop = scrollTop;
    scroll.scrollLeft = scrollLeft;
    if (focusKey) {
      const focused = scroll.querySelector(`[data-db-focus="${CSS.escape(focusKey)}"]`);
      focused?.focus({ preventScroll: true });
      if (focused) focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const hasCriteria = search.value.trim() || view.filters.some((filter) => fields.some(({ id }) => filter.field === id));
    if (!sources.length) {
      showMessage(data.source ? t('A base de origem está indisponível.') : data.property
        ? t('Nenhuma base usa a propriedade selecionada.') : t('Escolha a origem para mostrar registros.'));
    } else if (!rows.length) {
      showMessage(hasCriteria ? t('Nenhum registro corresponde à consulta.') : t('Nenhum registro ainda.'));
    } else showMessage('');
    count.textContent = last ? t('{start}–{end} de {total} registros', { start: first + 1, end: first + visible.length, total: rows.length })
      : rows.length === 1 ? t('{count} registro', { count: rows.length }) : t('{count} registros', { count: rows.length });
    const step = (direction) => () => {
      draft?.close(false);
      page += direction;
      scroll.scrollTop = 0;
      renderRows();
      pagination.querySelector('button:not(:disabled)')?.focus();
    };
    pagination.replaceChildren(...(last ? [
      button(t('Página anterior'), step(-1), { glyph: 'left', compact: true, disabled: !page }),
      button(t('Próxima página'), step(1), { glyph: 'right', compact: true, disabled: page >= last }),
    ] : []));
    dots.refresh();
    queueFit();
  }
  search.addEventListener('input', () => {
    stopCell?.();
    draft?.close(false);
    page = 0;
    scroll.scrollTop = 0;
    renderRows();
  });

  function paintViews() {
    const selected = document.activeElement?.dataset.dbView;
    const previous = views.querySelector('[aria-pressed="true"]')?.dataset.dbView;
    const add = button(t('Adicionar visualização'), (event) => menu(event.currentTarget, Object.entries(VIEW_LAYOUTS).map(([layout, name]) => ({
      label: name, icon: layout === 'gallery' ? 'image' : layout === 'board' ? 'board' : 'table',
      run: run(() => save((next) => {
        const names = new Set(next.views.map((view) => view.name));
        let label = name;
        for (let i = 2; names.has(label); i++) label = name + ' ' + i;
        const group = layout === 'board' ? fields.find(isGroupedField)?.id || '' : '';
        const view = { ...newView(), layout, group, id: uid('v'), name: label };
        next.views.push(view);
        selectDatabaseView(next, view.id);
      }, 'adicionar visualização')),
    }))), { glyph: 'plus', compact: true, 'aria-haspopup': 'menu' });
    const tabs = data.views.map((view) => button(view.name, run(() => {
      page = 0;
      return save((next) => selectDatabaseView(next, view.id), 'trocar visualização');
    }), {
      'aria-pressed': String(data.view.id === view.id), 'data-db-view': view.id,
      onContextMenu(event) {
        if (!ctx.isActive()) return;
        event.preventDefault();
        event.stopPropagation();
        menu({ x: event.clientX, y: event.clientY }, [
          { label: t('Editar visualização'), icon: 'gear', run: run(() => configureView(surface, view, fields,
            (updated) => save((next) => {
              next.views = next.views.map((item) => item.id === updated.id ? updated : item);
              if (next.view.id === updated.id) next.view = updated;
            }, 'configurar visualização'))) },
          { label: t('Excluir visualização'), icon: 'trash', disabled: data.views.length < 2,
            run: run(() => save((next) => {
              if (next.views.length < 2) return;
              if (next.view.id === view.id) selectDatabaseView(next, next.views.find((item) => item.id !== view.id).id);
              next.views = next.views.filter((item) => item.id !== view.id);
            }, 'excluir visualização')) },
        ]);
      },
    }));
    views.replaceChildren(...tabs, add);
    tabs.find((tab) => tab.dataset.dbView === selected)?.focus({ preventScroll: true });
    if (previous && previous !== data.view.id) views.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function paint() {
    syncExpansion();
    data = linked ? readQuery(card) : catalog.get(card.id)?.data;
    if (!data) {
      showConflict(false);
      title.textContent = linked ? t('Consulta de dados') : t('Base de dados');
      scrollArea.hidden = toolbar.hidden = views.hidden = footer.hidden = true;
      showMessage(t('Este bloco contém dados inválidos. Confira o arquivo Markdown da página.'));
      return;
    }
    if (linked && data.property) {
      sources = [...catalog.values()].filter((db) => db.data.properties.some((item) => item.id === data.property));
      // Colunas de propriedade em comum têm a mesma identidade em todas as bases.
      const all = availableProperties(sources).filter(({ id }) => sources.every(({ data }) => fieldById(data, id)));
      fields = [NAME, ...all.map((field) => isChoiceField(field) ? {
        ...field, options: [...new Set(sources.flatMap(({ data }) => fieldById(data, field.id).options || []))],
      } : field)];
      const sharedField = fields.find(({ id }) => id === data.property);
      titleText = data.name || sharedField?.name || t('Consulta de dados');
    } else {
      const source = catalog.get(linked ? data.source : card.id);
      sources = source ? [source] : [];
      fields = [NAME, ...(source?.data.properties || [])];
      titleText = linked ? data.name || source?.data.name || t('Consulta de dados') : data.name;
    }
    title.textContent = titleText;
    title.title = titleText;
    toolbar.hidden = views.hidden = false;
    paintViews();
    footer.hidden = !sources.length;
    search.hidden = !sources.length;
    const source = selectedSource();
    if (!sources.length) showConflict(false);
    const currentFocus = controls.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '';
    const buttons = [
      linked ? button(t('Configurar origem'), run(setQuery), { glyph: 'link', compact: !!sources.length }) : null,
      linked && source ? button(t('Ir para a base de origem'), openSource,
        { glyph: 'external', compact: true, class: 'db-button db-context-action' }) : null,
      linked ? null : button(t('Renomear base de dados'), editTitle,
        { glyph: 'text', compact: true, class: 'db-button db-context-action' }),
      sources.length ? button(t('Configurar visualização'), settings, { glyph: 'gear', compact: true }) : null,
      source && data.view.layout !== 'table'
        ? button(t('Adicionar propriedade'), gridActions.addProperty(source),
          { glyph: 'plus', compact: true, 'data-db-focus': 'add-column', 'aria-haspopup': 'menu' }) : null,
      sources.length ? button(t('Novo registro'), addRecord, { glyph: 'plus', primary: true }) : null,
    ].filter(Boolean);
    controls.replaceChildren(...buttons);
    buttons.find((item) => currentFocus && item.getAttribute('aria-label') === currentFocus)?.focus({ preventScroll: true });
    renderRows();
  }

  function refresh() {
    if (destroyed || scheduled) return;
    scheduled = requestAnimationFrame(async () => {
      scheduled = 0;
      if (!host.isConnected) return;
      const token = ++request;
      try {
        const result = await databaseCatalog();
        if (token !== request || destroyed || !host.isConnected || stopCell || draft || savingWidths) return;
        catalog = result;
        paint();
      } catch (error) {
        if (token !== request || destroyed || !host.isConnected) return;
        title.textContent = t('Base de dados');
        showMessage(error.message || String(error));
      }
    });
  }
  title.textContent = linked ? t('Consulta de dados') : (readDatabase(card)?.name || t('Base de dados'));
  const off = bus.on('databases:changed', refresh);
  const offLayout = bus.on('board:changed', queueFit);
  refresh();
  return {
    edit: editTitle, update(next) { card = next; syncExpansion(); refresh(); }, resume: refresh,
    destroy() {
      clearCovers();
      destroyed = true;
      showConflict(false);
      warning.remove();
      resize.disconnect();
      dots.destroy();
      stopCell?.();
      off();
      offLayout();
      cancelAnimationFrame(scheduled);
      cancelAnimationFrame(fitting);
    },
  };
}

function createDataBlock(data, label) {
  return () => {
    // Grupos sincronizados são armazenados fora da árvore de páginas do workspace.
    if (isSyncedPath(ws.path)) throw new Error(t('Crie {item} numa página do workspace.', { item: label }));
    return { body: databaseBody(data()), edit: false };
  };
}

const definition = {
  icon: 'table', size: { w: 624, h: 336 }, minSize: minimum, mount: mountDatabase,
};
export const database = { ...definition, type: 'database', label: t('Base de dados'), create: createDataBlock(newDatabase, t('a base de dados')) };
export const databaseQuery = { ...definition, type: 'database-query', label: t('Consulta de dados'), icon: 'link', create: createDataBlock(newQuery, t('a consulta')) };
