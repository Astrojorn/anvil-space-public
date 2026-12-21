import { t } from '../i18n.js';
import { api } from '../core/api.js';
import { tagEntries } from '../core/tags.js';
import { isCardLocked } from '../core/format.js';
import { debounce, h, icon } from '../core/util.js';
import { flush, ws } from '../core/workspace.js';

const keepButtonKey = (event) => {
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
};

const locked = (ctx) => isCardLocked(ctx.card) || !ctx.isActive();

export const rating = {
  type: 'rating', label: t('Estrelas'), icon: 'star', size: { w: 234, h: 56 }, minSize: { w: 210, h: 52 },
  create: () => ({ body: '0' }),
  mount(el, _card, ctx) {
    function set(value) {
      if (locked(ctx) || value === score()) return;
      ctx.setBody(String(value));
      ctx.commit('avaliar com estrelas');
      update();
    }
    const score = () => Math.max(0, Math.min(5, Number(ctx.card.body) || 0));
    const stars = Array.from({ length: 5 }, (_, i) => h('button', {
      class: 'rating-star', type: 'button', 'data-no-drag': '',
      'aria-label': i === 0 ? t('1 estrela') : t('{count} estrelas', { count: i + 1 }),
      html: icon('star', 20), onKeyDown: keepButtonKey, onClick: () => set(i + 1),
    }));
    const reset = h('button', { class: 'rating-reset', type: 'button', 'data-no-drag': '',
      onKeyDown: keepButtonKey, title: t('Zerar avaliação'), 'aria-label': t('Zerar avaliação'), onClick: () => set(0) });
    el.append(h('div', { class: 'rating-row', role: 'group', 'aria-label': t('Avaliação de 0 a 5') }, stars, reset));
    function update() {
      const value = score();
      stars.forEach((button, i) => {
        button.classList.toggle('filled', i < value);
        button.setAttribute('aria-pressed', String(i + 1 === value));
        button.disabled = locked(ctx);
      });
      reset.textContent = value + '/5';
      reset.disabled = locked(ctx) || !value;
    }
    update();
    return { update };
  },
};

let nextList = 0;
export const tag = {
  type: 'tag', label: t('Tag ou menção'), icon: 'hash', size: { w: 266, h: 56 }, minSize: { w: 188, h: 52 },
  mount(el, _card, ctx) {
    let prefix = '#', results = [], selection = -1, generation = 0, editing = -1, readOnly = false;
    const id = 'label-results-' + ++nextList;
    const pills = h('span', { class: 'tag-pills' });
    const overflow = h('button', { type: 'button', class: 'tag-overflow', 'data-no-drag': '', hidden: true,
      'aria-label': t('Mostrar todas as marcações'), title: t('Mostrar todas as marcações'),
      html: icon('more', 15), onKeyDown: keepButtonKey, onClick: () => edit() });
    const trigger = h('button', { type: 'button', class: 'tag-pill', 'data-no-drag': '',
      'aria-label': t('Editar tag ou menção'), onKeyDown: keepButtonKey, onClick: () => edit() }, pills);
    const input = h('input', { class: 'field', maxlength: 100, autocomplete: 'off', role: 'combobox',
      'aria-label': t('Tag ou menção'), 'aria-controls': id, 'aria-expanded': 'false', 'aria-autocomplete': 'list' });
    const list = h('div', { id, class: 'tag-suggestions', hidden: true, role: 'listbox' });
    const modes = ['#', '@'].map((value) => h('button', { type: 'button', 'aria-label': value === '#' ? t('Tag') : t('Menção'),
      onClick() { prefix = value; input.focus(); updateResults(); } }, value));
    const saved = h('div', { class: 'tag-saved', 'aria-label': t('Marcações do bloco') });
    const apply = h('button', { type: 'submit', class: 'tag-apply', title: t('Adicionar marcação'),
      'aria-label': t('Adicionar marcação'), html: icon('plus', 16) });
    const entry = h('div', { class: 'tag-entry' }, h('div', { class: 'tag-modes' }, modes), input, apply, list);
    const editor = h('form', { class: 'tag-editor', hidden: true, 'data-no-drag': '', onSubmit(event) {
      event.preventDefault();
      save(selection >= 0 ? results[selection] : label());
    } }, entry, saved);
    el.append(trigger, overflow, editor);

    function measureOverflow() {
      overflow.hidden = trigger.hidden || !pills.clientHeight || (pills.scrollHeight <= pills.clientHeight + 1
        && !Array.from(pills.children).some((pill) => pill.scrollWidth > pill.clientWidth + 1));
    }
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(pills);

    function label() {
      const raw = input.value.trim();
      const value = raw.replace(/^[#@]+\s*/u, '').replace(/\s+/gu, ' ').slice(0, 100);
      return value ? (/^[#@]/.test(raw) ? raw[0] : prefix) + value : '';
    }
    function paint() {
      modes.forEach((button, i) => button.setAttribute('aria-pressed', String(prefix === ['#', '@'][i])));
      list.hidden = !results.length;
      input.setAttribute('aria-expanded', String(!list.hidden));
      list.replaceChildren(...results.map((item, index) => h('div', { id: id + '-' + index,
        class: 'tag-option', role: 'option', 'aria-selected': String(index === selection),
        onPointerdown: (event) => event.preventDefault(), onClick: () => save(item) }, item)));
      if (selection >= 0) input.setAttribute('aria-activedescendant', id + '-' + selection);
      else input.removeAttribute('aria-activedescendant');
    }
    const suggest = debounce(async (turn) => {
      const root = ws.root, term = label();
      try {
        if (!ws.syncedDraft) await flush();
        const hits = await api.search(term, 10, { block: prefix === '@' ? 'mention' : 'tag', suggestions: true });
        if (turn !== generation || root !== ws.root || !ctx.isActive() || editor.hidden) return;
        const entries = new Set(tagEntries(ctx.card.body).map((value) => value.toLowerCase()));
        results = hits.map(({ text }) => text).filter((value) => !entries.has(value.toLowerCase()));
        paint();
      } catch { /* a tag digitada continua disponível */ }
    }, 150);
    function updateResults() {
      results = [];
      selection = -1;
      paint();
      suggest.cancel();
      generation++;
      input.placeholder = prefix === '@' ? t('Adicionar menção') : t('Adicionar tag');
      if (label()) suggest(generation);
    }
    function edit() {
      if (!ctx.isActive() || !editor.hidden) return;
      readOnly = locked(ctx);
      entry.hidden = readOnly;
      editor.hidden = false;
      el.closest('.card')?.classList.add('tag-editing');
      trigger.hidden = true;
      overflow.hidden = true;
      paintSaved();
      if (readOnly) saved.querySelector('button')?.focus();
      else prepare();
    }
    function prepare(index = -1) {
      editing = index;
      const value = tagEntries(ctx.card.body)[index] || '';
      prefix = value.startsWith('@') ? '@' : '#';
      input.value = value.slice(1);
      input.placeholder = prefix === '@' ? t('Adicionar menção') : t('Adicionar tag');
      apply.title = index < 0 ? t('Adicionar marcação') : t('Salvar alteração');
      apply.setAttribute('aria-label', apply.title);
      apply.innerHTML = icon(index < 0 ? 'plus' : 'todo', 16);
      input.focus();
      input.select();
      updateResults();
    }
    function paintSaved() {
      const entries = tagEntries(ctx.card.body);
      saved.hidden = !entries.length;
      saved.replaceChildren(...entries.map((value, index) => h('div', { class: 'tag-saved-row' },
        readOnly ? h('span', { class: 'tag-saved-value' }, value)
          : h('button', { type: 'button', class: 'tag-saved-value', onClick: () => prepare(index),
            'aria-label': t('Editar {value}', { value }) }, value),
        !readOnly && h('button', { type: 'button', class: 'tag-remove', title: t('Remover {value}', { value }),
          'aria-label': t('Remover {value}', { value }), html: icon('x', 15), onClick() {
            if (locked(ctx)) return;
            input.focus();
            entries.splice(index, 1);
            persist(entries);
            prepare();
            paintSaved();
          } }))));
      if (readOnly) saved.append(h('button', { type: 'button', class: 'tag-saved-value', onClick: () => close(true) }, t('Fechar')));
    }
    function close(focus) {
      generation++;
      suggest.cancel();
      editor.hidden = true;
      el.closest('.card')?.classList.remove('tag-editing');
      trigger.hidden = false;
      measureOverflow();
      if (focus) (trigger.disabled ? overflow : trigger).focus({ preventScroll: true });
    }
    function persist(entries) {
      const body = entries.join('\n');
      if (body === ctx.card.body) return;
      ctx.setBody(body);
      ctx.commit('marcar tags ou menções');
      update();
    }
    function save(value) {
      if (!value || locked(ctx)) return;
      const entries = tagEntries(ctx.card.body);
      if (entries.some((entry, index) => index !== editing && entry.toLowerCase() === value.toLowerCase())) {
        close(true);
        return;
      }
      if (editing < 0) entries.push(value);
      else entries[editing] = value;
      persist(entries);
      close(true);
    }
    function update() {
      const entries = tagEntries(ctx.card.body);
      pills.replaceChildren(...(entries.length ? entries : [t('# Tag ou @menção')]).map((value) =>
        h('span', { class: 'tag-chip' }, value)));
      trigger.title = entries.join('\n');
      trigger.disabled = locked(ctx);
      measureOverflow();
    }
    input.addEventListener('input', () => {
      if (/^[#@]/.test(input.value)) {
        prefix = input.value[0];
        input.value = input.value.slice(1);
      }
      updateResults();
    });
    editor.addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLButtonElement) keepButtonKey(event);
      if (event.target === input && !event.isComposing && (event.key === '#' || event.key === '@')
          && (!input.value || (input.selectionStart === 0 && input.selectionEnd === input.value.length))) {
        event.preventDefault();
        prefix = event.key;
        input.value = '';
        updateResults();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.target === input && results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        selection = selection < 0 && event.key === 'ArrowUp' ? results.length - 1
          : (selection + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        paint();
      }
    });
    editor.addEventListener('focusout', (event) => {
      if (!editor.contains(event.relatedTarget)) close(false);
    });
    update();
    return { update, edit, resume: update, suspend: () => close(false), destroy() {
      observer.disconnect();
      close(false);
    } };
  },
};
