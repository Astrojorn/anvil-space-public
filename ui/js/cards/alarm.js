import { t } from '../i18n.js';
import { alarmDate, dateLabel } from '../core/activity.js';
import { modal } from '../dialogs.js';
import { boardIconGlyph, openIconPicker } from '../board-dialogs.js';
import { state } from '../canvas.js';
import { nowParts } from '../core/util.js';

function alarmFields(card) {
  if (card.props.alarmDay || card.props.alarmClock) {
    return { day: card.props.alarmDay || '', clock: card.props.alarmClock || '' };
  }
  const at = alarmDate(card);
  if (!Number.isFinite(at)) return { day: '', clock: '' };
  const local = nowParts(new Date(at));
  return { day: local.date, clock: local.time.slice(0, 5) };
}

function alarmIcon(card) {
  const { alarmEmoji, alarmImage } = card.props;
  return alarmImage ? { image: alarmImage } : alarmEmoji ? { emoji: alarmEmoji } : null;
}

function deadline(day, clock) {
  if (!day && !clock) return null;
  const now = new Date();
  const time = clock || '00:00';
  let at = new Date((day || nowParts(now).date) + 'T' + time);
  if (!day && at <= now) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    at = new Date(nowParts(tomorrow).date + 'T' + time);
  }
  return Number.isFinite(at.valueOf()) ? at.toISOString() : null;
}

export const alarmCard = {
  type: 'alarm', label: t('Alarme'), icon: 'bell', size: { w: 310, h: 116 }, minSize: { w: 190, h: 102 },
  mount(host, _, ctx) {
    const { h } = ctx;
    let shownIcon, down, choosing = false;
    const iconButton = h('button', { class: 'alarm-icon', type: 'button', 'data-no-drag': '',
      'aria-haspopup': 'dialog', onClick: chooseIcon });
    const label = h('span');
    const title = h('strong', { class: 'alarm-title' });
    const time = h('button', { class: 'alarm-time', type: 'button', 'data-no-drag': '', onClick: () => ctrl.edit() });
    for (const button of [iconButton, time]) button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    const moved = (event) => down && Math.hypot(event.clientX - down.x, event.clientY - down.y) >= 4;
    host.addEventListener('pointerdown', (event) => {
      down = state.tool === 'select' && event.button === 0 && !event.target.closest('button') &&
        !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
        ? { x: event.clientX, y: event.clientY } : null;
    });
    host.addEventListener('pointermove', (event) => { if (moved(event)) down = null; });
    host.addEventListener('pointerleave', () => { down = null; });
    host.addEventListener('pointercancel', () => { down = null; });
    host.addEventListener('click', (event) => {
      const edit = down && !moved(event) && event.detail && state.tool === 'select' && !event.target.closest('button');
      down = null;
      if (edit) ctrl.edit();
    });
    host.append(h('div', { class: 'alarm-card-content' },
      h('div', { class: 'alarm-kind' }, iconButton, label),
      title, time));
    function chooseIcon() {
      const card = ctx.card;
      if (!card || !ctx.isActive() || ctx.readOnly || choosing) return;
      choosing = true;
      openIconPicker({
        title: t('Ícone do alarme'), fallback: 'bell',
        target: { path: ctx.boardPath, title: card.body || t('Alarme ou lembrete'), icon: alarmIcon(card) },
        onClose() {
          choosing = false;
          iconButton.focus({ preventScroll: true });
        },
        onSave: ({ emoji, file }) => ctx.workspace.trackBoardTask((async () => {
          if (ctx.card !== card || !ctx.isActive() || !iconButton.isConnected) return;
          const image = file ? await ctx.workspace.saveAsset(file) : null;
          if (ctx.card !== card || !ctx.isActive() || !iconButton.isConnected) return;
          ctx.setProp('alarmImage', image);
          ctx.setProp('alarmEmoji', emoji);
          ctx.commit('alterar ícone do alarme');
        })()),
      });
    }

    const ctrl = {
      editing: false,
      update() {
        const card = ctx.card;
        if (!card) return;
        const icon = alarmIcon(card);
        const iconKey = icon?.image || icon?.emoji || '';
        if (shownIcon !== iconKey) {
          shownIcon = iconKey;
          iconButton.replaceChildren(boardIconGlyph({ path: ctx.boardPath, icon }, 'bell'));
        }
        iconButton.title = icon ? t('Alterar ícone do alarme') : t('Adicionar ícone ao alarme');
        iconButton.setAttribute('aria-label', iconButton.title);
        iconButton.disabled = Boolean(ctx.readOnly);
        label.textContent = card.props.alarmMode === 'reminder' ? t('Lembrete') : t('Alarme');
        title.textContent = card.body || t('Sem título');
        const at = alarmDate(card);
        const { day, clock } = alarmFields(card);
        time.textContent = !Number.isFinite(at) ? t('Definir data ou hora') :
          (!day && clock ? clock : dateLabel(at, !clock));
        time.disabled = Boolean(ctx.readOnly);
      },
      edit() {
        const card = ctx.card;
        if (!card || ctx.readOnly || !ctx.isActive() || ctrl.editing) return;
        ctrl.editing = true;
        const dialog = modal({ title: t('Alarme ou lembrete'), trapFocus: true, onClose() {
          ctrl.editing = false;
          time.focus({ preventScroll: true });
        } });
        const field = h('input', { class: 'field', value: card.body, maxlength: 120, placeholder: t('Ex. Revisar o planejamento') });
        const scheduled = alarmDate(card);
        const original = alarmFields(card);
        const fresh = !Number.isFinite(scheduled) && card.props.alarmSchedule !== 'none';
        const useDay = h('input', { type: 'checkbox', checked: fresh || Boolean(original.day) });
        const useClock = h('input', { type: 'checkbox', checked: fresh || Boolean(original.clock) });
        const day = h('input', { class: 'field', type: 'date', value: original.day || nowParts().date, 'aria-label': t('Data') });
        const clock = h('input', { class: 'field', type: 'time', value: original.clock, 'aria-label': t('Hora') });
        const mode = h('select', { class: 'field' }, h('option', { value: 'alarm' }, t('Alarme com som')),
          h('option', { value: 'reminder' }, t('Lembrete silencioso')));
        mode.value = card.props.alarmMode === 'reminder' ? 'reminder' : 'alarm';
        const hint = h('p', { class: 'muted small alarm-schedule-hint', role: 'status' });
        function updateSchedule() {
          day.required = useDay.checked;
          day.disabled = !useDay.checked;
          clock.required = useClock.checked;
          clock.disabled = !useClock.checked;
          hint.textContent = useDay.checked && !useClock.checked ? t('O aviso dispara no início do dia escolhido.') :
            !useDay.checked && useClock.checked ? t('O aviso dispara uma vez na próxima ocorrência da hora escolhida.') :
            !useDay.checked && !useClock.checked ? t('Sem agendamento.') : '';
        }
        useDay.addEventListener('change', updateSchedule);
        useClock.addEventListener('change', updateSchedule);
        updateSchedule();
        const form = h('form', { class: 'alarm-form', onSubmit(event) {
          event.preventDefault();
          if (!ctx.isActive()) { dialog.close(); return; }
          const nextDay = useDay.checked ? day.value : '';
          const nextClock = useClock.checked ? clock.value : '';
          const unchanged = original.day === nextDay && original.clock === nextClock && Number.isFinite(scheduled);
          const value = unchanged ? card.props.alarmAt : deadline(nextDay, nextClock);
          if (!value && (nextDay || nextClock)) { hint.textContent = t('Confira a data e a hora informadas.'); return; }
          ctx.setBody(field.value.trim());
          ctx.setProp('alarmMode', mode.value);
          ctx.setProp('alarmAt', value);
          ctx.setProp('alarmDay', nextDay);
          ctx.setProp('alarmClock', nextClock);
          ctx.setProp('alarmSchedule', value ? null : 'none');
          ctx.commit(value ? 'agendar alarme ou lembrete' : 'desativar alarme ou lembrete');
          ctrl.update();
          dialog.close();
        } },
        h('label', {}, t('Título'), field),
        h('div', { class: 'alarm-schedule' },
          h('div', {}, h('label', { class: 'alarm-toggle' }, useDay, t('Usar data')), day),
          h('div', {}, h('label', { class: 'alarm-toggle' }, useClock, t('Usar hora')), clock)),
        hint, h('label', {}, t('Tipo'), mode),
        h('div', { class: 'modal-actions' },
          h('button', { type: 'button', class: 'btn', onClick: dialog.close }, t('Cancelar')),
          h('button', { type: 'submit', class: 'btn primary' }, t('Salvar'))));
        dialog.body.append(form);
        field.focus();
      },
    };
    ctrl.update();
    return ctrl;
  },
};

