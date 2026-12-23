import { t } from '../i18n.js';
import { bus } from '../core/bus.js';
import { editorSource } from '../core/editor-source.js';
import { alignLine, formatInlineSelection, inlineSelectionRange, inlineUrl, readAlignedLine, selectedLines, selectionInlineStyles } from '../core/inline-format.js';
import { markdownCodeLines } from '../core/markdown.js';
import { clamp, h, icon } from '../core/util.js';
import { editRange } from './note-editor.js';
import { TEXT_ALIGNMENTS } from './typography.js';
import { colorEditor } from '../color-picker.js';

// Original hues of the selection bar, with shades suited to text and highlights.
const presets = [
  ['Vermelho', '#aa3037', '#ff9292', '#f8c8c8', '#792e3a'],
  ['Laranja', '#97461b', '#ffac70', '#fad7b7', '#74411f'],
  ['Amarelo', '#795e00', '#f4d866', '#f6e89e', '#66561e'],
  ['Verde', '#236b3b', '#85d899', '#c4ebcf', '#285d3b'],
  ['Turquesa', '#166a65', '#65d9cd', '#b9eae3', '#225a55'],
  ['Azul', '#234fa9', '#92b7ff', '#cddfff', '#314b81'],
  ['Roxo', '#6941a4', '#c4a8ff', '#e5d9fb', '#523974'],
  ['Rosa', '#9a3271', '#ffa1d4', '#f5d0e7', '#733459'],
];

function palette(label, field, apply, onOpen, focusEditor) {
  const title = t(label);
  const isBackground = field === 'background';
  const dark = document.documentElement.dataset.theme === 'dark';
  const shade = (isBackground ? 3 : 1) + Number(dark);
  const choices = [[t(isBackground ? 'Sem cor de fundo' : 'Cor padrão da fonte'), undefined],
    ...presets.map((preset) => [t(preset[0]), preset[shade]])];
  const buttons = choices.map(([name, color]) => h('button', {
    type: 'button', class: `text-format-swatch${color ? '' : ' text-format-default'}`,
    title: name, 'aria-label': name, 'aria-pressed': 'false',
    style: color ? { backgroundColor: color } : undefined,
    onClick: () => apply({ [field]: color }),
  }));
  let customColor = presets[0][shade];
  const picker = colorEditor({ label: t('Cor personalizada · {label}', { label: title }), value: customColor,
    onApply: (color) => apply({ [field]: color }),
  });
  picker.el.hidden = true;
  const custom = h('button', {
    type: 'button', class: 'text-format-custom', title: t('Escolher cor personalizada · {label}', { label: title }),
    'aria-label': t('Cor personalizada · {label}', { label: title }), 'aria-expanded': 'false',
    onClick() {
      if (!picker.el.hidden) { focusEditor(); close(); return; }
      picker.el.hidden = false;
      custom.setAttribute('aria-expanded', 'true');
      picker.reset(customColor, true);
      onOpen();
    },
  });
  function close() {
    picker.el.hidden = true;
    custom.setAttribute('aria-expanded', 'false');
  }
  return {
    el: h('div', { class: 'text-format-palette', role: 'group', 'aria-label': t(isBackground ? 'Cor de fundo' : 'Cor da fonte') },
      h('span', {}, title), h('div', { class: 'text-format-swatches' }, buttons, custom), picker.el),
    close,
    update(value) {
      for (const [i, button] of buttons.entries()) button.setAttribute('aria-pressed', String(value === choices[i][1]));
      if (value) customColor = value;
      custom.style.setProperty('--custom-color', customColor);
    },
  };
}

export function enhanceTextFormat(input, { onLeave, visualEditor, dock, heading, anchorElement, scrollArea } = {}) {
  let current = {};
  let visible = false;
  const bold = h('button', {
    class: 'sb-btn text-format-bold', type: 'button', title: t('Negrito'), 'aria-label': t('Negrito'),
    onClick: () => apply({ bold: !current.bold }),
  }, 'B');
  const italic = h('button', {
    class: 'sb-btn text-format-italic', type: 'button', title: t('Itálico'), 'aria-label': t('Itálico'),
    onClick: () => apply({ italic: !current.italic }),
  }, 'I');
  const caseButton = h('button', {
    class: 'sb-btn text-format-case', type: 'button', title: t('Alternar maiúsculas e minúsculas'),
    'aria-label': t('Alternar maiúsculas e minúsculas'), onClick: toggleCase,
  }, 'Aa');
  const link = h('button', {
    class: 'sb-btn text-format-link', type: 'button', title: t('Editar link (Ctrl+K)'),
    'aria-expanded': 'false', onClick: () => form.hidden ? openLink() : closeLink(),
  }, h('span', { html: icon('link', 17), 'aria-hidden': 'true' }), 'Link');
  const address = h('input', {
    class: 'field', type: 'text', inputmode: 'url', placeholder: 'https://…',
    spellcheck: 'false', 'aria-label': t('Endereço do link'),
    onInput: () => address.setCustomValidity(''),
  });
  const unlink = h('button', {
    type: 'button', class: 'sb-btn', title: t('Remover link'), 'aria-label': t('Remover link'),
    html: icon('x', 17), onClick: () => apply({ url: undefined }),
  });
  const form = h('form', {
    class: 'text-format-address', hidden: true,
    onSubmit(event) {
      event.preventDefault();
      const url = inlineUrl(address.value, true);
      if (!url && address.value.trim()) {
        address.setCustomValidity(t('Use um endereço http, https ou mailto válido.'));
        address.reportValidity();
        return;
      }
      apply({ url: url || undefined });
    },
  }, address,
  h('button', { type: 'submit', class: 'btn primary', title: t('Salvar link'), 'aria-label': t('Salvar link'), html: icon('check', 17) }),
  unlink);
  const focusEditor = () => input.focus({ preventScroll: true });
  const foreground = palette('Fonte', 'color', apply, () => background.close(), focusEditor);
  const background = palette('Fundo', 'background', apply, () => foreground.close(), focusEditor);
  const alignment = Object.entries(TEXT_ALIGNMENTS).map(([align, label]) => [align, h('button', {
    class: 'sb-btn', type: 'button', title: t(label), 'aria-label': t(label),
    html: icon(`align-${align}`, 17), onClick: () => apply({ align }),
  })]);
  const h3 = heading && h('button', {
    class: 'sb-btn', type: 'button', title: t('Título H3'), 'aria-label': t('Título H3'),
    onClick() { focusEditor(); heading.toggle(); refresh(); },
  }, 'H3');
  const bar = h('div', {
    class: dock ? 'text-format-bar docked' : 'text-format-bar', role: 'group', 'aria-label': t('Formatação do texto'), hidden: true,
    'data-escape-local': '',
  }, h('div', { class: 'text-format-actions' }, bold, italic, caseButton, link, h3,
    h('div', { class: 'sb-group text-format-alignment', role: 'group', 'aria-label': t('Alinhamento da seleção') },
      alignment.map(([, button]) => button))), foreground.el, background.el, form);
  const ownsFocus = (target) => target === input || (target instanceof Node && bar.contains(target));
  const selectionRange = () => inlineSelectionRange(input.value, input.selectionStart, input.selectionEnd);
  const selectedText = () => input.value.slice(input.selectionStart, input.selectionEnd);
  const anchor = () => anchorElement || input.closest('.card, .doc-split') || input;

  function place() {
    if (!visible || dock) return;
    const rect = anchor().getBoundingClientRect();
    const view = input.closest('#viewport')?.getBoundingClientRect();
    const top = Math.max(8, view?.top ?? 0);
    const bottom = Math.min(window.innerHeight - 8, view?.bottom ?? window.innerHeight);
    const width = bar.offsetWidth, height = bar.offsetHeight;
    const below = rect.bottom + 8;
    const above = rect.top - height - 8;
    const y = below + height > bottom && above >= top ? above : below;
    bar.style.top = `${clamp(y, top, Math.max(top, bottom - height))}px`;
    bar.style.left = `${clamp(rect.left, 8, Math.max(8, innerWidth - width - 8))}px`;
  }

  function show(open) {
    visible = open;
    if (dock) {
      if (open) bar.hidden = false;
      dock(bar, open);
    } else bar.hidden = !open;
  }

  function refresh() {
    const value = selectedText();
    const rect = anchor().getBoundingClientRect();
    const intersects = (view) => !view || (rect.bottom > view.top && rect.top < view.bottom
      && rect.right > view.left && rect.left < view.right);
    const inView = intersects(input.closest('#viewport')?.getBoundingClientRect()) && intersects(scrollArea?.getBoundingClientRect());
    show(input.isConnected && !input.readOnly && ownsFocus(document.activeElement) && !!value.trim() && inView);
    if (!visible) return;
    if (!dock && !bar.isConnected) (input.closest('[aria-modal=true]') || document.body).append(bar);
    current = selectionInlineStyles(visualEditor?.selectedSource() ?? input.value.slice(...selectionRange()));
    h3?.setAttribute('aria-pressed', String(heading.active()));
    bold.setAttribute('aria-pressed', String(!!current.bold));
    italic.setAttribute('aria-pressed', String(!!current.italic));
    link.classList.toggle('linked', !!current.url);
    unlink.hidden = !current.url;
    foreground.update(current.color);
    background.update(current.background);
    const lines = input.value.slice(...selectedLines(input.value, input.selectionStart, input.selectionEnd)).split('\n').filter((line) => line.trim());
    const rawAlign = readAlignedLine(lines[0] || '').align;
    const selected = visualEditor ? visualEditor.selectedAlignment()
      : lines.every((line) => readAlignedLine(line).align === rawAlign) ? rawAlign : null;
    for (const [align, button] of alignment) button.setAttribute('aria-pressed', String(align === selected));
    place();
  }

  function openLink() {
    refresh();
    if (!visible) return false;
    address.value = current.url || '';
    address.setCustomValidity('');
    form.hidden = false;
    link.setAttribute('aria-expanded', 'true');
    place();
    address.focus({ preventScroll: true });
    foreground.close();
    background.close();
    address.select();
    return true;
  }

  function closeLink() {
    focusEditor();
    foreground.close();
    background.close();
    form.hidden = true;
    link.setAttribute('aria-expanded', 'false');
    refresh();
  }

  function toggleCase() {
    if (!selectedText().trim()) return;
    focusEditor();
    if (visualEditor) visualEditor.toggleCase();
    else {
      const [start, end] = selectionRange();
      const original = input.value.slice(start, end);
      const model = editorSource(original);
      const replacement = model.toggleCase(0, model.text.length).source;
      if (replacement !== original) editRange(input, start, end, replacement);
      input.setSelectionRange(start, start + replacement.length);
    }
    closeLink();
  }

  function apply(patch) {
    if (visualEditor) {
      if (!selectedText().trim()) return;
      focusEditor();
      visualEditor.format(patch);
      closeLink();
      return;
    }
    const [start, end] = selectionRange();
    const original = input.value.slice(start, end);
    if (!original.trim()) return;
    focusEditor();
    if (patch.align) {
      const [from, to] = selectedLines(input.value, start, end);
      const code = markdownCodeLines(input.value.split('\n'));
      const first = input.value.slice(0, from).split('\n').length - 1;
      const replacement = input.value.slice(from, to).split('\n').map((line, i) =>
        code[first + i] ? line : alignLine(readAlignedLine(line).text, patch.align)).join('\n');
      if (replacement !== input.value.slice(from, to)) editRange(input, from, to, replacement);
      input.setSelectionRange(from, from + replacement.length);
      closeLink();
      return;
    }
    const replacement = formatInlineSelection(original, patch);
    if (replacement !== original) editRange(input, start, end, replacement);
    input.setSelectionRange(start, start + replacement.length);
    closeLink();
  }

  bar.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  bar.addEventListener('focusout', (event) => {
    if (ownsFocus(event.relatedTarget)) return;
    show(false);
    onLeave?.();
  });
  bar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeLink();
    }
    event.stopPropagation();
  });
  const listeners = new AbortController();
  const { signal } = listeners;
  for (const event of ['select', 'pointerup', 'keyup', 'input', 'focus']) input.addEventListener(event, refresh, { signal });
  input.addEventListener('blur', (event) => {
    if (ownsFocus(event.relatedTarget)) return;
    show(false);
    form.hidden = true;
    link.setAttribute('aria-expanded', 'false');
  }, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    let handled;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') handled = openLink();
    if (event.altKey && event.key === 'F10') {
      refresh();
      if (visible) {
        bold.focus({ preventScroll: true });
        handled = true;
      }
    }
    if (handled) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true, signal });
  input.addEventListener('paste', (event) => {
    if (input.readOnly || !selectedText().trim()) return;
    const text = event.clipboardData?.getData('text/plain').trim() || '';
    const url = inlineUrl(text, /^www\./i.test(text));
    if (!url) return;
    event.preventDefault();
    apply({ url });
  }, { signal });
  const unsubscribe = bus.on('view:changed', refresh);
  const observer = !dock && new ResizeObserver(place);
  observer?.observe?.(bar);
  window.addEventListener('resize', refresh, { signal });
  scrollArea?.addEventListener('scroll', refresh, { signal, passive: true });
  refresh();
  return {
    ownsFocus,
    dispose() {
      unsubscribe();
      observer?.disconnect?.();
      listeners.abort();
      if (dock) show(false);
      else bar.remove();
    },
  };
}
