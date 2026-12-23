import { t } from '../i18n.js';
import { editRange } from './note-editor.js';
import { paintCode } from './code-syntax.js';
import { searchableCodeLanguage } from './code-language.js';
import { responsiveCardSize } from '../core/card-sizes.js';
import { isCardLocked } from '../core/format.js';
import { menu } from '../dialogs.js';
import { writeClipboardText } from '../core/util.js';
import { createScrollDots } from '../core/scroll-dots.js';

const minimum = { w: 200, h: 100 };
const sizes = [
  { label: t('Pequeno'), w: 400, h: 220 },
  { label: t('Médio'), w: 650, h: 400 },
  { label: t('Grande'), w: 940, h: 650 },
];

export const codeBlock = {
  type: 'code', label: t('Bloco de código'), icon: 'code', size: { w: sizes[0].w, h: sizes[0].h }, minSize: minimum,
  mount(host, _, ctx) {
    const { h, icon } = ctx;
    const picker = searchableCodeLanguage((value) => {
      if (!ctx.isActive()) return;
      ctx.setProp('language', value);
      ctx.commit('linguagem do código');
      ctrl.update();
    }, { disabled: Boolean(ctx.readOnly) });
    const action = (label, glyph, onClick, attrs) => h('button', {
      class: 'code-card-action', type: 'button', 'aria-label': label, title: label, 'data-no-drag': true,
      html: icon(glyph, 15), onClick, ...attrs,
      onKeydown(event) {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      },
    });
    const size = action(t('Tamanho do bloco de código'), 'size', chooseSize, { 'aria-haspopup': 'menu' });
    const copy = action(t('Copiar todo o código'), 'copy', copyCode);
    async function copyCode(value) {
      const card = ctx.card;
      if (!card) return;
      try {
        await writeClipboardText(typeof value === 'string' ? value : ctrl.editing ? editor.value : card.body);
        ctx.toast(t('Código copiado.'));
      } catch {
        ctx.toast(t('Não foi possível copiar o código.'), 'error');
      }
    }
    function chooseSize() {
      const card = ctx.card;
      if (!card || !ctx.isActive() || ctx.readOnly || isCardLocked(card)) return;
      const viewport = host.closest('#viewport');
      const bounds = { width: viewport?.clientWidth || innerWidth, height: viewport?.clientHeight || innerHeight };
      menu(size, sizes.map((preset) => {
        const next = responsiveCardSize(preset, bounds, minimum);
        return { label: preset.label, hint: next.w + ' × ' + next.h,
          active: card.w === next.w && card.h === next.h,
          run() {
            if (!ctx.resizeToFit(next)) ctx.toast(t('Mova o bloco de código para abrir espaço para esse tamanho.'));
            else ctx.commit('tamanho do bloco de código');
            size.focus({ preventScroll: true });
          },
        };
      }), { align: 'right', keyboard: true });
    }
    const head = h('div', { class: 'code-card-head' },
      h('span', { class: 'code-card-icon', html: icon('code', 17), 'aria-hidden': 'true' }),
      picker.el, h('div', { class: 'code-card-actions' }, size, copy));
    const source = h('code');
    const preview = h('pre', { class: 'code-card-preview', tabindex: '0' }, source);
    const editor = h('textarea', { class: 'code-card-editor', 'aria-label': t('Editar código'),
      'data-no-drag': '', spellcheck: 'false', autocomplete: 'off', wrap: 'off', hidden: true });
    const area = h('div', { class: 'code-scroll-area' }, preview, editor);
    const dots = createScrollDots(area, [preview, editor], {
      current: () => editor.hidden ? preview : editor,
      label: t('do código'), railClass: 'code-scroll-rail', dotClass: 'code-scroll-dot',
    });
    const resize = new ResizeObserver(dots.refresh);
    resize.observe(area);
    editor.addEventListener('input', dots.refresh);
    if (!ctx.readOnly) ctx.mountDragGrips(host, 'bloco de código');
    host.append(head, area);
    const ctrl = {
      editing: false,
      destroy() {
        resize.disconnect();
        dots.destroy();
        picker.destroy();
      },
      update() {
        const card = ctx.card;
        if (!card) return;
        picker.setLanguage(card.props.language);
        size.disabled = Boolean(ctx.readOnly) || isCardLocked(card);
        paintCode(source, card.body || t('Clique para escrever código…'), card.body ? card.props.language : '');
        preview.classList.toggle('code-empty', !card.body);
        dots.refresh();
      },
      edit() {
        if (ctrl.editing || ctx.readOnly || !ctx.card) return;
        ctrl.editing = true;
        editor.value = ctx.card.body;
        const top = preview.scrollTop, left = preview.scrollLeft;
        preview.hidden = true;
        editor.hidden = false;
        editor.focus({ preventScroll: true });
        editor.setSelectionRange(editor.value.length, editor.value.length);
        editor.scrollTop = top;
        editor.scrollLeft = left;
        dots.refresh();
      },
    };
    editor.addEventListener('blur', () => {
      if (!ctrl.editing) return;
      ctrl.editing = false;
      if (ctx.card && editor.value !== ctx.card.body) {
        ctx.setBody(editor.value);
        ctx.commit('editar código');
      }
      const top = editor.scrollTop, left = editor.scrollLeft;
      editor.hidden = true;
      preview.hidden = false;
      ctrl.update();
      preview.scrollTop = top;
      preview.scrollLeft = left;
    });
    editor.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      event.stopPropagation();
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        editor.blur();
      } else if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        editRange(editor, editor.selectionStart, editor.selectionEnd, '  ');
      }
    });
    preview.addEventListener('contextmenu', (event) => ctx.itemContext(event, (point) => {
      const selection = window.getSelection();
      const selected = preview.contains(selection?.anchorNode) && preview.contains(selection?.focusNode)
        ? selection.toString() : '';
      menu(preview, [
        { label: t('Editar código'), icon: 'text', disabled: ctx.readOnly, run: () => ctrl.edit() },
        { label: t('Linguagem do código…'), icon: 'code', disabled: ctx.readOnly, run: () => picker.el.click() },
        ...(selected ? [{ label: t('Copiar seleção'), icon: 'copy', run: () => copyCode(selected) }] : []),
        { label: t('Copiar todo o código'), icon: 'copy', run: copyCode },
      ], { keyboard: true, point });
    }));
    preview.addEventListener('click', (event) => {
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !window.getSelection()?.toString()) ctrl.edit();
    });
    ctrl.update();
    return ctrl;
  },
};
