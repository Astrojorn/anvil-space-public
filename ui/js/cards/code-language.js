import { t } from '../i18n.js';
import { bus } from '../core/bus.js';
import { h, icon } from '../core/util.js';

const languages = {
  '': t('Texto simples'), bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#', css: 'CSS',
  go: 'Go', html: 'HTML', java: 'Java', javascript: 'JavaScript', json: 'JSON',
  kotlin: 'Kotlin', markdown: 'Markdown', php: 'PHP', powershell: 'PowerShell',
  python: 'Python', ruby: 'Ruby', rust: 'Rust', sql: 'SQL', swift: 'Swift',
  toml: 'TOML', typescript: 'TypeScript', xml: 'XML', yaml: 'YAML',
};
const aliases = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', ps1: 'powershell', rs: 'rust' };
export const codeLanguage = (value) => {
  const key = String(value || '').trim().split(/\s/)[0].toLowerCase();
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
};

export function codeLanguagePicker(onChange, { disabled = false } = {}) {
  const select = h('select', { class: 'code-language', 'aria-label': t('Linguagem do código'),
    title: t('Linguagem do código'), 'data-no-drag': '', disabled,
    onChange: () => onChange(select.value),
  });
  select.append(...Object.entries(languages).map(([value, label]) => h('option', { value }, label)));
  return {
    el: select,
    setLanguage(value) {
      const key = codeLanguage(value);
      const custom = select.querySelector('[data-custom-language]');
      if (custom?.value !== key) custom?.remove();
      if (!Object.hasOwn(languages, key) && !Array.from(select.options).some((option) => option.value === key)) {
        select.append(h('option', { value: key, 'data-custom-language': '' }, key));
      }
      select.value = key;
    },
  };
}

let nextPicker = 0;

export function searchableCodeLanguage(onChange, { disabled = false } = {}) {
  const id = 'code-languages-' + ++nextPicker;
  let key = '';
  let closePopup;
  const label = h('span');
  const button = h('button', { class: 'code-language-trigger', type: 'button', title: t('Linguagem do código'),
    'aria-label': t('Linguagem do código'), 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    'data-no-drag': true, disabled,
    onPointerdown(event) { if (closePopup && event.button === 0) event.preventDefault(); },
    onKeydown(event) {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    },
    onClick() {
      if (closePopup) closePopup(true);
      else open();
    },
  }, label, h('span', { class: 'code-language-caret', 'aria-hidden': 'true', html: icon('down', 13) }));

  function open() {
    const input = h('input', { class: 'field', type: 'search', role: 'combobox', placeholder: t('Buscar linguagem…'),
      'aria-label': t('Buscar linguagem'), 'aria-expanded': 'true', 'aria-autocomplete': 'list', 'aria-controls': id });
    const list = h('div', { id, class: 'code-language-results', role: 'listbox', 'aria-label': t('Linguagens') });
    const empty = h('p', { class: 'code-language-empty', role: 'status', hidden: true }, t('Nenhuma linguagem encontrada.'));
    const panel = h('div', { class: 'menu code-language-menu', role: 'dialog', 'aria-label': t('Selecionar linguagem') }, input, list, empty);
    const entries = Object.entries(languages);
    if (!Object.hasOwn(languages, key)) entries.push([key, key]);
    let options = [];
    let index = 0;
    const stopPage = bus.on('board:opened', () => close());

    function close(refocus = false) {
      if (!closePopup) return;
      closePopup = undefined;
      stopPage();
      button.setAttribute('aria-expanded', 'false');
      if (refocus && button.isConnected) button.focus({ preventScroll: true });
      panel.remove();
    }
    function choose(value) {
      close(true);
      if (value !== key) onChange(value);
    }
    function highlight() {
      for (const [i, option] of options.entries()) option.setAttribute('aria-selected', String(i === index));
      const active = options[index];
      if (active) {
        input.setAttribute('aria-activedescendant', active.id);
        active.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    }
    function render() {
      const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
      const query = normalize(input.value.trim());
      const exact = Object.hasOwn(aliases, query) ? aliases[query] : query;
      const matches = entries.filter(([value, name]) =>
        value === exact || normalize(value + ' ' + name).includes(query));
      const first = query && matches.findIndex(([value, name]) => value === exact || normalize(name) === query);
      if (first > 0) matches.unshift(matches.splice(first, 1)[0]);
      options = matches.map(([value, name], i) => h('div', {
        id: id + '-' + i, class: 'code-language-option', role: 'option', 'data-language': value,
        onPointerdown: (event) => event.preventDefault(), onClick: () => choose(value),
      }, name, value === key ? h('span', { 'aria-hidden': 'true', html: icon('check', 14) }) : null));
      index = query ? 0 : Math.max(0, options.findIndex((option) => option.dataset.language === key));
      empty.hidden = !!options.length;
      list.replaceChildren(...options);
      highlight();
    }

    closePopup = close;
    button.setAttribute('aria-expanded', 'true');
    input.addEventListener('input', render);
    input.addEventListener('blur', () => close());
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || !['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'Tab'].includes(event.key)) return;
      event.stopPropagation();
      if (event.key === 'Tab') { close(true); return; }
      event.preventDefault();
      if (event.key === 'Escape') close(true);
      else if (event.key === 'Enter' && options[index]) choose(options[index].dataset.language);
      else if (options.length && event.key !== 'Enter') {
        index = (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        highlight();
      }
    });
    document.getElementById('overlay-root').append(panel);
    render();
    const rect = button.getBoundingClientRect();
    const width = panel.offsetWidth, height = panel.offsetHeight;
    panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px';
    const top = rect.bottom + height + 12 <= innerHeight ? rect.bottom + 4 : rect.top - height - 4;
    panel.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + 'px';
    input.focus({ preventScroll: true });
  }

  return {
    el: button,
    setLanguage(value) {
      key = codeLanguage(value);
      label.textContent = Object.hasOwn(languages, key) ? languages[key] : key;
    },
    destroy() { closePopup?.(); },
  };
}

