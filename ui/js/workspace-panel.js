import { t, interfaceLanguage } from './i18n.js';
import { h, $, icon, nowParts, toast } from './core/util.js';
import { bus } from './core/bus.js';
import { checkExternalChange, readRecents, workspaceLabel, ws } from './core/workspace.js';
import { signalMcp, activityState, activityPage, activityAlarms, alarmSource, toggleFavorite, moveFavorite, readNotifications, dateLabel } from './core/activity.js';
import { modal } from './dialogs.js';
import { api } from './core/api.js';

const recentDayCount = 21;
const daysOfWeek = [t('Seg'), t('Ter'), t('Qua'), t('Qui'), t('Sex'), t('Sáb'), t('Dom')];
const locale = interfaceLanguage();
const monthLabel = new Intl.DateTimeFormat(locale, { month: 'short' });
const longDay = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });
const shortDay = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' });
const formatCount = new Intl.NumberFormat(locale);
const glyph = (name, size = 16) => h('span', { class: 'activity-icon', html: icon(name, size), 'aria-hidden': 'true' });
const blank = (text) => h('p', { class: 'activity-empty' }, text);

function calendarDate(date, offset) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
}

function heatLevel(count) {
  if (!count) return 0;
  if (count < 3) return 1;
  if (count < 7) return 2;
  return count < 15 ? 3 : 4;
}

function activityDay(date, counts) {
  const key = nowParts(date).date;
  const count = counts[key] || 0;
  const description = longDay.format(date) + ' · ' + t(count === 1 ? '{count} ação' : '{count} ações', { count: formatCount.format(count) });
  return { date, key, count, description };
}

function heatCell({ key, count, description }, today, styles = {}) {
  return h('span', { class: 'activity-heat-cell', style: styles, dataset: { level: heatLevel(count), date: key },
    role: 'img', 'aria-label': description, 'aria-current': key === today ? 'date' : null, title: description });
}

function recentDays(end, counts) {
  return Array.from({ length: recentDayCount }, (_, i) =>
    activityDay(calendarDate(end, i + 1 - recentDayCount), counts));
}

function activityTrend(periods, today, { title = t('Ações por dia'), dateFormat = shortDay } = {}) {
  const peak = Math.max(...periods.map(({ count }) => count));
  const startLabel = dateFormat.format(periods[0].date), endLabel = dateFormat.format(periods.at(-1).date);
  const range = startLabel === endLabel ? startLabel : t('{start} a {end}', { start: startLabel, end: endLabel });
  const scaleLabel = peak
    ? t('Pico de {count} {unit}', { count: formatCount.format(peak), unit: peak === 1 ? t('ação') : t('ações') })
    : t('Nenhuma ação');
  const points = periods.map(({ count }, i) => [
    (i + .5) * 100 / periods.length, 92 - 84 * count / Math.max(1, peak),
  ]);
  const coords = points.map((point) => point.join(',')).join(' ');
  const chart = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chart.setAttribute('viewBox', '0 0 100 100');
  chart.setAttribute('preserveAspectRatio', 'none');
  const area = document.createElementNS(chart.namespaceURI, 'polygon');
  const line = document.createElementNS(chart.namespaceURI, 'polyline');
  area.setAttribute('class', 'activity-trend-fill');
  area.setAttribute('points', '0,100 ' + coords + ' 100,100');
  line.setAttribute('class', 'activity-trend-line');
  line.setAttribute('points', coords);
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  if (peak) chart.append(area, line);
  const slots = periods.map(({ key, count, description }, i) => {
    const current = key === today;
    return h('span', { class: 'activity-trend-slot', title: description, dataset: { date: key, count },
      'aria-current': current ? 'date' : null },
      peak > 0 && (current || periods.length === 1)
        && h('span', { class: 'activity-trend-point', style: { top: points[i][1] + '%' } }));
  });
  return h('figure', { class: 'activity-trend', role: 'img',
    'aria-label': title + ', ' + range + '. ' + scaleLabel + '.' },
    h('figcaption', { 'aria-hidden': 'true' }, title, h('span', {}, scaleLabel)),
    h('div', { class: 'activity-trend-plot', 'aria-hidden': 'true' }, chart, slots),
    h('div', { class: 'activity-trend-dates', 'aria-hidden': 'true' }, h('span', {}, startLabel),
      startLabel !== endLabel && h('span', {}, endLabel)));
}

function recentHeat(counts) {
  const now = new Date(), today = nowParts(now).date;
  const days = recentDays(now, counts);
  const labels = days.slice(0, 7).map(({ date }) =>
    h('span', { class: 'activity-week-label', 'aria-hidden': 'true' }, daysOfWeek[(date.getDay() + 6) % 7]));
  return h('div', {},
    h('div', { class: 'activity-week', role: 'group', 'aria-label': t('Atividade nos últimos 21 dias') },
      labels, days.map((day) => heatCell(day, today))),
    activityTrend(days, today));
}

function heatDialog(onClose) {
  const dialog = modal({ title: t('Histórico de atividade'), wide: true, trapFocus: true, onClose });
  const now = new Date(), today = nowParts(now).date;
  const counts = activityState().days;
  const years = [...new Set([now.getFullYear(), ...Object.keys(counts).map((date) => Number(date.slice(0, 4)))])].sort((a, b) => b - a);
  const select = h('select', { class: 'field activity-year', 'aria-label': t('Ano') },
    years.map((year) => h('option', { value: year }, year)));
  const grid = h('div', { class: 'activity-calendar', role: 'group' });
  const totals = h('span', { class: 'muted', role: 'status' });
  const trend = h('div');
  function render() {
    const year = Number(select.value);
    const start = new Date(year, 0, 1, 12);
    const end = new Date(year + 1, 0, 1, 12);
    const lastDay = year === now.getFullYear() ? calendarDate(now, 0) : calendarDate(end, -1);
    const origin = (start.getDay() + 6) % 7;
    const children = daysOfWeek.map((label, i) =>
      h('span', { class: 'activity-day-label', style: { gridRow: i + 2, gridColumn: 1 } }, label));
    const byMonth = Array(lastDay.getMonth() + 1).fill(0);
    let total = 0, activeDays = 0;
    for (let i = 0, date = start; date <= lastDay; date = calendarDate(start, ++i)) {
      const column = Math.floor((i + origin) / 7) + 2;
      const row = (i + origin) % 7 + 2;
      if (date.getDate() === 1) {
        children.push(h('span', { class: 'activity-month-label', style: { gridRow: 1, gridColumn: column } }, monthLabel.format(date)));
      }
      const day = activityDay(date, counts);
      children.push(heatCell(day, today, { gridRow: row, gridColumn: column }));
      byMonth[date.getMonth()] += day.count;
      total += day.count;
      if (day.count) activeDays++;
    }
    grid.setAttribute('aria-label', t('Atividade em {year}', { year }));
    grid.replaceChildren(...children);
    const months = byMonth.map((count, month) => {
      const date = new Date(year, month, 1, 12);
      const key = nowParts(date).date.slice(0, 7);
      const description = monthLabel.format(date) + ' · ' + t(count === 1 ? '{count} ação' : '{count} ações', { count: formatCount.format(count) });
      return { date, key, count, description };
    });
    trend.replaceChildren(activityTrend(months, today.slice(0, 7), { title: t('Ações por mês'), dateFormat: monthLabel }));
    const actions = t(total === 1 ? '{count} ação' : '{count} ações', { count: total });
    const active = t(activeDays === 1 ? '{count} dia ativo' : '{count} dias ativos', { count: activeDays });
    totals.textContent = t('{actions} em {days}', { actions, days: active });
  }
  select.addEventListener('change', render);
  dialog.body.append(
    h('div', { class: 'activity-dialog-head' }, select, totals),
    h('p', { class: 'muted small' }, t('Cada ação é uma abertura de página ou uma edição no canvas.')),
    h('div', { class: 'activity-calendar-scroll', tabindex: '0', 'aria-label': t('Calendário de atividade') }, grid),
    h('div', { class: 'activity-legend' }, t('Menos'),
      [0, 1, 2, 3, 4].map((level) => h('span', { class: 'activity-heat-cell', dataset: { level }, 'aria-hidden': 'true' })), t('Mais')),
    trend);
  render();
  select.focus();
}

export function initWorkspacePanel(toolbar, { openPage, renameSpace, workspaces }) {
  const dock = $('#activity-dock');
  let closeTimer, open = false, frame = 0, keyboard = false, favoriteDrag, favoriteDrop;
  const handle = h('button', { class: 'activity-handle', type: 'button', title: t('Painel do workspace'),
    'aria-label': t('Painel do workspace'), 'aria-controls': 'activity-panel', 'aria-expanded': 'false' });
  const panel = h('section', { id: 'activity-panel', 'aria-labelledby': 'activity-title', inert: true, 'aria-hidden': 'true' });
  const mcpStatus = h('span', { class: 'mcp-status', role: 'status', hidden: true });
  dock.append(handle, h('div', { class: 'activity-drawer' }, panel), mcpStatus);
  const mcpActions = {
    list_models: 'Listar modelos', read_model: 'Ler modelo', manage_model: 'Gerenciar modelos',
    count_spaces: 'Contar Spaces', list_spaces: 'Listar Spaces', read_space: 'Ler Space', read_card: 'Ler bloco',
    list_documents: 'Listar documentos', read_document: 'Ler documento', search: 'Buscar',
    export_space: 'Exportar Space', create_space: 'Criar Space', import_space: 'Importar Space',
    edit_canvas: 'Editar canvas', canvas_schema: 'Consultar ferramentas', read_canvas_data: 'Ler dados do bloco', put_canvas_image: 'Adicionar imagem',
    create_card: 'Criar bloco', create_bookmark: 'Criar Bookmark', update_card: 'Editar bloco', create_topic: 'Criar tópico',
    update_document: 'Editar documento', export_workspace: 'Exportar workspace',
    restore_workspace: 'Restaurar workspace',
  };
  const mcpStates = { running: 'Em andamento', done: 'Concluído', error: 'Falhou', rejected: 'Rejeitada', interrupted: 'Interrompido' };
  const mcpDuration = new Intl.NumberFormat(interfaceLanguage(), { style: 'unit', unit: 'millisecond', maximumFractionDigits: 2 });
  const mcpTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' });
  let pollTimer;
  let mcpMode = false, events = [], feedRoot, cursor, lastFullRead = 0, lastMutation, refreshPending = false;

  function showMcpStatus() {
    const active = events.some((event) => event.status === 'running');
    const latest = events.at(-1);
    const recent = latest?.ended && Date.now() - latest.ended < 2200;
    mcpStatus.hidden = !active && !recent;
    const activeValue = String(active);
    if (dock.dataset.mcpActive !== activeValue) dock.dataset.mcpActive = activeValue;
    const message = active ? t('MCP em atividade')
      : recent && ['error', 'rejected'].includes(latest.status) ? t('Operação MCP falhou') : t('Operação MCP concluída');
    if (!mcpStatus.hidden && mcpStatus.textContent !== message) mcpStatus.textContent = message;
  }

  async function pollMcp() {
    pollTimer = undefined;
    let changed = false;
    let notify = false;
    const root = ws.root;
    try {
      if (!root) return;
      if (feedRoot !== root) {
        feedRoot = root;
        events = [];
        cursor = lastMutation = undefined;
        lastFullRead = 0;
        refreshPending = false;
        showMcpStatus();
        if (mcpMode) requestRender();
      }
      const full = Date.now() - lastFullRead > 60000;
      const snapshot = await api.mcpActivity(full ? undefined : cursor);
      if (ws.root !== root) return;
      if (snapshot) {
        if (full) lastFullRead = Date.now();
        changed = snapshot.cursor !== cursor && !!snapshot.cursor;
        const initial = cursor === undefined;
        cursor = snapshot.cursor;
        // Fast tools can start and finish between polls. Announce each new
        // batch once, never replay completed history on open or workspace switch.
        const previousIds = new Set(events.map(event => event.id));
        notify = snapshot.events.some(event => !previousIds.has(event.id) &&
          (event.status === 'running' || (!initial && event.ended > Date.now() - 2200)));
        const known = new Set(events.filter(event => event.status === 'done').map(event => event.id));
        if (!full || known.size) {
          for (const event of snapshot.events) {
            const topic = /^topics\/(topic_[a-z0-9]{8})\.md$/.exec(event.path || '');
            if (topic && event.tool === 'update_document' && event.status === 'done' && !known.has(event.id)) {
              bus.emit('topic:changed', { id: topic[1] });
            }
          }
        }
        if (snapshot.events.some(event => event.tool === 'manage_model' && event.status === 'done' && !known.has(event.id))) {
          bus.emit('models:changed', root);
        }
        events = snapshot.events;
        const mutation = events.filter((event) => event.write && event.status === 'done')
          .map((event) => event.id).join(',');
        if (lastMutation !== mutation && mutation) refreshPending = true;
        lastMutation = mutation;
        if ((changed || full) && mcpMode && open) requestRender();
      }
      showMcpStatus();
      if (notify && !mcpStatus.hidden) signalMcp().catch(() => {});
      if (refreshPending && ws.board && !ws.dirty && ws.saveState === 'saved' && !ws.syncedDraft) {
        await checkExternalChange(true);
        refreshPending = ws.dirty || ws.saveState !== 'saved';
      }
    } catch {
      // An unavailable activity feed must not block the editor.
    } finally {
      const running = dock.dataset.mcpActive === 'true';
      const recent = events.at(-1)?.ended > Date.now() - 2200;
      const followActivity = changed || running || recent || (mcpMode && open);
      pollTimer = setTimeout(pollMcp, document.hidden ? 3000 : followActivity ? 450 : 1300);
    }
  }

  function mcpRows() {
    if (!events.length) return blank(t('Nenhuma atividade MCP neste workspace.'));
    const fields = { content: 'conteúdo', color: 'cor', border: 'borda', position: 'posição', size: 'tamanho',
      create: 'criar', update: 'editar', topic: 'inserir tópico', records: 'editar registros',
      format: 'copiar formato', arrange: 'distribuir', group: 'agrupar', ungroup: 'desagrupar',
      remove: 'remover do canvas', sync: 'sincronizar', lock: 'travar ou destravar', move: 'mover' };
    const failures = { stale_revision: 'O Space mudou. Releia antes de editar.',
      workspace_busy: 'Workspace em uso por outra gravação. Tente novamente.',
      workspace_access_blocked: 'Acesso MCP bloqueado neste workspace.',
      tool_error: 'A ferramenta devolveu um erro ao cliente.' };
    const counts = { spaces: ['Space', 'Spaces'], cards: ['bloco', 'blocos'],
      documents: ['documento', 'documentos'], hits: ['resultado', 'resultados'] };
    const reasons = { required: 'campo obrigatório', wrong_type: 'tipo inválido', out_of_range: 'fora do limite',
      unknown_field: 'campo desconhecido' };
    const types = { number: 'número', integer: 'inteiro', string: 'texto', boolean: 'booleano', object: 'objeto',
      array: 'lista', 'array with 1 to 60 items': 'lista de 1 a 60 itens', 'known field': 'campo da ferramenta' };
    const blockTypes = { note: 'Nota', text: 'Texto', title: 'Título', todo: 'Tarefa', quote: 'Citação', code: 'Código',
      board: 'Space', 'image-frame': 'Imagem', bookmark: 'Bookmark', divider: 'Divisor' };
    return h('ol', { class: 'mcp-timeline', 'aria-label': t('Histórico do MCP') },
      events.slice().reverse().map((entry) => {
        const path = entry.path ?? (typeof entry.space === 'string' ? entry.space || t('Meu canvas') : null);
        const type = entry.blockType && (t(blockTypes[entry.blockType]) || entry.blockType);
        const details = [];
        if (Number.isFinite(entry.durationMs)) {
          const call = Number.isInteger(entry.requestNumber)
            ? ' · ' + t('Chamada {number} da sessão', { number: entry.requestNumber }) : '';
          details.push(t('No servidor {duration}{call}', { duration: mcpDuration.format(entry.durationMs), call }));
        }
        if (entry.diagnostic?.field) {
          const { field, reason, expected } = entry.diagnostic;
          details.push(field + ' · ' + t(reasons[reason] || reason) + ' · ' + t('Esperado {value}', { value: t(types[expected] || expected) }));
        }
        if (failures[entry.failure]) details.push(t(failures[entry.failure]));
        if (entry.query) details.push(t('Busca por “{query}”', { query: entry.query }));
        if (Number.isInteger(entry.count) && counts[entry.countKind]) {
          const unit = counts[entry.countKind][entry.count === 1 ? 0 : 1];
          details.push(t('{count} {unit}', { count: entry.count, unit: t(unit) }));
        }
        if (entry.firstHit) details.push(t('Primeiro resultado em {ms}', { ms: entry.firstHit }));
        if (entry.fields?.length) {
          const changed = entry.fields.map((field) => fields[field] ? t(fields[field]) : field).join(', ');
          details.push((entry.status === 'done' ? t('Campos gravados') : t('Campos solicitados')) + ' · ' + changed);
        }
        return h('li', { class: 'mcp-event' },
          h('strong', {}, t(mcpActions[entry.tool] || entry.tool)),
          h('span', {}, (entry.write ? t('Escrita') : t('Leitura')), ' · ', t(mcpStates[entry.status] || entry.status), ' · ', entry.client || 'MCP'),
          h('time', { datetime: new Date(entry.started).toISOString() }, mcpTime.format(entry.started)),
          entry.title && h('span', {}, entry.title),
          entry.target && h('span', {}, entry.target),
          path && h('span', { title: path }, path),
          (type || entry.cardId) && h('span', {}, [type, entry.cardId].filter(Boolean).join(' · ')),
          details.map((detail) => h('span', { class: 'mcp-event-detail' }, detail)));
      }));
  }

  function setOpen(value) {
    clearTimeout(closeTimer);
    if (open === value) return;
    open = value;
    dock.classList.toggle('activity-open', open);
    panel.inert = !open;
    panel.setAttribute('aria-hidden', String(!open));
    handle.setAttribute('aria-expanded', String(open));
    if (open) render();
    else { keyboard = false; clearFavoriteDrag(); }
  }
  function leave(event) {
    if (!open || keyboard || favoriteDrag || dock.contains(event.relatedTarget) || toolbar.contains(event.relatedTarget)) return;
    if ($('.modal-back')) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (!$('.modal-back')) setOpen(false); }, 260);
  }
  dock.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  handle.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse' && !$('.modal-back')) setOpen(true); });
  dock.addEventListener('pointerleave', leave);
  toolbar.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  toolbar.addEventListener('pointerleave', leave);
  handle.addEventListener('click', (event) => {
    keyboard = !event.detail;
    if (keyboard || event.pointerType === 'touch') setOpen(!open);
    else setOpen(true);
  });
  dock.addEventListener('keydown', (event) => {
    if (event.target.closest('button, summary') && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation();
  });
  dock.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) keyboard = true; });
  dock.addEventListener('focusout', (event) => {
    if (keyboard && event.relatedTarget && !dock.contains(event.relatedTarget) && !$('.modal-back')) setOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (open && !dock.contains(event.target) && !toolbar.contains(event.target) && !$('.modal-back')) setOpen(false);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (!open || event.key !== 'Escape' || $('.modal-back')) return;
    event.preventDefault();
    event.stopPropagation();
    handle.focus({ preventScroll: true });
    setOpen(false);
  }, true);
  bus.on('synced:editing', (draft) => {
    if (draft) setOpen(false);
    handle.disabled = Boolean(draft);
  });

  const focusHandle = () => handle.focus({ preventScroll: true });
  const displayPage = async (page, cardId) => {
    setOpen(false);
    if (!page) { toast(t('A página de origem não está disponível.'), 'error'); return; }
    try { await openPage(page, cardId); }
    catch (error) { toast(error.message || String(error), 'error'); }
  };
  const textButton = (text, action) => h('button', { type: 'button', class: 'activity-text-btn', onClick: action }, text);
  const section = (title, action, body) => h('section', { class: 'activity-section' },
    h('div', { class: 'activity-section-head' }, h('h3', {}, title), action), body);

  const workspaceName = h('span', { class: 'activity-row-name' });
  const workspaceRows = h('div', { class: 'activity-workspace-list' });
  const workspacePicker = workspaces && h('details', { class: 'activity-workspaces' },
    h('summary', { class: 'activity-row', dataset: { focus: 'workspace' } },
      glyph('folder'), workspaceName, glyph('down', 14)),
    workspaceRows,
    h('div', { class: 'activity-workspace-actions' },
      textButton(t('Renomear workspace…'), workspaces.rename),
      textButton(t('Novo workspace…'), workspaces.create),
      textButton(t('Abrir pasta…'), workspaces.pick)));

  const sections = h('div');
  panel.append(...(workspacePicker ? [workspacePicker] : []), sections);

  workspacePicker?.addEventListener('toggle', async () => {
    if (!workspacePicker.open) return;
    const { recents } = await readRecents();
    if (!workspacePicker.open) return;
    const paths = [...new Set(recents)].filter((path) => path !== ws.root);
    workspaceRows.replaceChildren(...paths.map((path) => h('button', {
      type: 'button', class: 'activity-row', title: path, async onClick() {
        try { await workspaces.open(path); }
        catch (error) { toast(error.message || String(error), 'error'); }
      },
    }, glyph('folder'), h('span', { class: 'activity-row-name' },
      workspaceLabel(path)))));
  });

  function clearFavoriteDrop() {
    favoriteDrop?.row.removeAttribute('data-favorite-drop');
    favoriteDrop = undefined;
  }

  function clearFavoriteDrag() {
    clearFavoriteDrop();
    favoriteDrag?.row.classList.remove('activity-favorite-dragging');
    favoriteDrag = undefined;
  }

  function markFavoriteDrop(list, y) {
    if (!favoriteDrag || favoriteDrag.row.parentElement !== list) return;
    const rows = [...list.children].filter((row) => row !== favoriteDrag.row);
    const next = rows.find((row) => {
      const bounds = row.getBoundingClientRect();
      return y < bounds.top + bounds.height / 2;
    });
    const row = next || rows.at(-1);
    if (!row) return;
    const after = !next;
    if (favoriteDrop?.row === row && favoriteDrop.after === after) return;
    clearFavoriteDrop();
    favoriteDrop = { row, after };
    row.dataset.favoriteDrop = after ? 'after' : 'before';
  }

  function favoritesList(pages) {
    return h('div', { class: 'activity-page-list',
      onDragover(event) {
        if (!favoriteDrag) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        markFavoriteDrop(event.currentTarget, event.clientY);
      },
      onDragleave(event) {
        const list = event.currentTarget, hit = document.elementFromPoint(event.clientX, event.clientY);
        if (!list.contains(event.relatedTarget) && !list.contains(hit)) clearFavoriteDrop();
      },
      onDrop(event) {
        if (!favoriteDrag) return;
        event.preventDefault();
        markFavoriteDrop(event.currentTarget, event.clientY);
        const id = favoriteDrag.id, drop = favoriteDrop;
        clearFavoriteDrag();
        if (drop) moveFavorite(id, drop.row.dataset.favoriteId, drop.after);
        render();
      },
    }, pages.length ? pages.map((page) => pageRow(page, true, 'f', pages.length > 1)) : blank(t('Nenhuma página favoritada.')));
  }

  function pageRow(page, favorite, group, reorder = false) {
    const row = h('div', { class: 'activity-page-row', 'data-favorite-id': reorder ? page.id : undefined,
      draggable: reorder ? 'true' : undefined,
      onDragstart: reorder && ((event) => {
        if (event.target !== row) return;
        clearTimeout(closeTimer);
        favoriteDrag = { id: page.id, row };
        row.classList.add('activity-favorite-dragging');
        event.dataTransfer.setData('application/x-tela-favorite', page.id);
        event.dataTransfer.effectAllowed = 'move';
      }),
      onDragend: reorder && ((event) => {
        if (!favoriteDrag) return;
        clearFavoriteDrag();
        render();
        leave({ relatedTarget: document.elementFromPoint(event.clientX, event.clientY) });
      }),
    },
      reorder && h('button', { type: 'button', class: 'activity-favorite-handle',
        'aria-label': t('Mover {title}', { title: page.title }), 'aria-keyshortcuts': 'ArrowUp ArrowDown',
        title: t('Arraste ou use as setas para mover'), dataset: { focus: 'move' + page.id }, html: icon('more', 15),
        onKeydown(event) {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          event.stopPropagation();
          const after = event.key === 'ArrowDown';
          const neighbor = after ? row.nextElementSibling : row.previousElementSibling;
          if (neighbor) moveFavorite(page.id, neighbor.dataset.favoriteId, after);
        },
      }),
      h('button', { type: 'button', class: 'activity-row activity-page-name', title: page.title,
        'aria-current': page.id === ws.board?.id ? 'page' : null, onClick: () => displayPage(page) },
      glyph('board'), h('span', { class: 'activity-label' }, page.title)),
      h('button', { type: 'button', class: 'activity-icon-btn activity-star', 'aria-pressed': String(favorite),
        title: favorite ? t('Remover dos favoritos') : t('Favoritar página'),
        'aria-label': (favorite ? t('Remover dos favoritos') : t('Favoritar')) + ' ' + page.title,
        dataset: { focus: group + page.id }, html: icon('star', 16), onClick: () => toggleFavorite(page.id) }));
    return row;
  }

  function alarmRow(entry, notification = false, afterOpen) {
    const detail = h('span', { class: 'activity-row-detail' }, dateLabel(entry.at, entry.dateOnly) + ' · ' + entry.pageTitle);
    return h('button', { type: 'button', class: 'activity-row activity-alarm-row', title: entry.label,
      dataset: { unread: Boolean(notification && !entry.read) },
      onClick() {
        if (notification) readNotifications(entry.key);
        afterOpen?.();
        displayPage(alarmSource(entry.cardId) || activityPage(entry.pageId), entry.cardId);
      } },
    glyph(entry.audible ? 'bell' : 'clock'), h('span', { class: 'activity-label' },
      h('span', { class: 'activity-row-name' }, entry.label), detail),
    notification && !entry.read && h('span', { class: 'activity-unread-dot', role: 'img', 'aria-label': t('Não lida') }));
  }

  function listDialog(kind) {
    setOpen(false);
    const notifications = kind === 'notifications';
    let unsubscribe;
    const dialog = modal({ title: notifications ? t('Notificações') : t('Próximos alarmes e lembretes'), trapFocus: true,
      onClose() { unsubscribe?.(); focusHandle(); } });
    const list = h('div', { class: 'activity-dialog-list' });
    const mark = textButton(t('Marcar todas como lidas'), () => readNotifications());
    function renderList() {
      const items = notifications ? activityState().notifications : activityAlarms();
      mark.disabled = !items.some((entry) => !entry.read);
      list.replaceChildren(...(items.length ? items.map((entry) => alarmRow(entry, notifications, dialog.close)) :
        [blank(notifications ? t('Nenhuma notificação.') : t('Nenhum alarme ou lembrete agendado.'))]));
    }
    unsubscribe = bus.on('activity:changed', renderList);
    dialog.body.append(notifications ? mark : null, list);
    renderList();
    (notifications && !mark.disabled ? mark : dialog.el.querySelector('.modal-head button')).focus();
  }

  function render() {
    cancelAnimationFrame(frame);
    frame = 0;
    const state = activityState();
    const unread = state.notifications.filter((entry) => !entry.read).length;
    dock.dataset.unread = String(unread > 0);
    handle.title = unread ? t('Painel do workspace · {count} não lidas', { count: unread }) : t('Painel do workspace');
    if (!open || favoriteDrag) return;
    const favoriteScroll = $('.activity-page-list', panel)?.scrollTop || 0;
    const current = activityPage(ws.board?.id);
    const currentStarred = current && state.favorites.includes(current.id);
    const starred = state.favorites.map(activityPage).filter(Boolean);
    const recent = state.recent.map(activityPage).filter(Boolean).slice(0, 5);
    const alarms = activityAlarms();
    const active = document.activeElement;
    const focus = active && panel.contains(active) ? active.dataset.focus : null;
    const modeButton = api.mcpActivity && h('button', {
      type: 'button', class: 'activity-text-btn', dataset: { focus: 'mcp-mode' },
      'aria-label': mcpMode ? t('Voltar ao painel do workspace') : t('Ver atividade do MCP'),
      onClick() {
        mcpMode = !mcpMode;
        render();
        panel.scrollTop = 0;
      },
    }, mcpMode ? 'Workspace' : 'MCP');
    if (workspacePicker) workspacePicker.hidden = mcpMode;
    if (mcpMode) {
      const heading = h('div', { class: 'activity-panel-head' },
        h('h2', { id: 'activity-title' }, t('Atividade MCP')), modeButton);
      const previousHeading = $('.activity-panel-head', panel);
      if (previousHeading) previousHeading.replaceWith(heading);
      else panel.prepend(heading);
      sections.replaceChildren(mcpRows());
      if (focus === 'mcp-mode') modeButton.focus({ preventScroll: true });
      return;
    }
    const heading = h('div', { class: 'activity-panel-head' },
      h('h2', { id: 'activity-title', title: ws.board?.title }, ws.board?.title || t('Painel do workspace')),
      ws.board && h('button', { type: 'button', class: 'activity-icon-btn activity-rename',
        title: t('Renomear Space'), 'aria-label': t('Renomear Space'), dataset: { focus: 'rename' },
        html: icon('edit', 15), async onClick() {
          await renameSpace();
          panel.querySelector('.activity-rename')?.focus({ preventScroll: true });
        } }),
      current && h('button', { type: 'button', class: 'activity-icon-btn activity-star',
        'aria-pressed': String(currentStarred),
        title: currentStarred ? t('Desfavoritar página atual') : t('Favoritar página atual'),
        'aria-label': currentStarred ? t('Desfavoritar página atual') : t('Favoritar página atual'),
        dataset: { focus: 'current' }, html: icon('star', 18), onClick: () => toggleFavorite(current.id) }), modeButton);
    if (workspacePicker) {
      workspaceName.textContent = ws.settings.name;
      workspaceName.title = ws.root;
    }
    const previousHeading = $('.activity-panel-head', panel);
    if (previousHeading) previousHeading.replaceWith(heading);
    else panel.prepend(heading);
    sections.replaceChildren(section(t('Recentes'), null, h('div', { class: 'activity-recent-list' },
        recent.length ? recent.map((page) => pageRow(page, state.favorites.includes(page.id), 'r')) :
          blank(t('Nenhuma página visitada.')))),
      section(t('Favoritas'), null, favoritesList(starred)),
      section(t('Últimos 21 dias'), textButton(t('Ver heatmap'), () => { setOpen(false); heatDialog(focusHandle); }), recentHeat(state.days)),
      section(t('Notificações'), textButton(unread ? t('Ver todas ({count})', { count: unread }) : t('Ver todas'), () => listDialog('notifications')),
        state.notifications.length ? state.notifications.slice(0, 2).map((item) => alarmRow(item, true)) : blank(t('Nenhuma notificação.'))),
      section(t('Próximos alarmes'), alarms.length > 3 ? textButton(t('Ver todos'), () => listDialog('alarms')) : null,
        alarms.length ? alarms.slice(0, 3).map((item) => alarmRow(item)) : blank(t('Nenhum alarme ou lembrete agendado.'))));
    $('.activity-page-list', panel).scrollTop = favoriteScroll;
    if (focus && !$('.modal-back')) {
      const target = [...panel.querySelectorAll('[data-focus]')].find((element) => element.dataset.focus === focus);
      target?.focus({ preventScroll: true });
      if (target?.classList.contains('activity-favorite-handle') && keyboard) target.scrollIntoView({ block: 'nearest' });
    }
  }
  const requestRender = () => { if (!frame) frame = requestAnimationFrame(render); };
  bus.on('activity:changed', requestRender);
  bus.on('settings:changed', requestRender);
  if (api.mcpActivity) {
    pollMcp();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || pollTimer === undefined) return;
      clearTimeout(pollTimer);
      pollMcp();
    });
  }
  render();
}

