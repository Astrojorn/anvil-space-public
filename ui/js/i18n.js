import { messages } from './i18n-catalog.js';

export const languages = [
  ['pt-BR', 'Português (Brasil)'], ['en-US', 'English (United States)'], ['es', 'Español'],
  ['fr', 'Français'], ['zh-CN', '简体中文'], ['ru', 'Русский'],
];
const key = 'anvi:interface-language';
function storedLanguage() {
  try {
    const saved = globalThis.localStorage?.getItem(key);
    if (languages.some(([id]) => id === saved)) return saved;
  } catch { /* Usa o idioma padrão quando o armazenamento estiver indisponível. */ }
  return 'pt-BR';
}
const current = storedLanguage();

export const interfaceLanguage = () => current;

export function t(message, fields) {
  const index = languages.findIndex(([id]) => id === current) - 1;
  const result = messages.get(message)?.[index] || message;
  return fields ? result.replace(/\{(\w+)\}/g, (match, name) => String(fields[name] ?? match)) : result;
}

export function loadInterfaceLanguage() {
  document.documentElement.lang = current;
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const value = element.getAttribute('data-i18n');
    if (value) element.textContent = t(value);
  }
  for (const element of document.querySelectorAll('[aria-label], [title]')) {
    for (const attribute of ['aria-label', 'title']) {
      const value = element.getAttribute(attribute);
      if (value) element.setAttribute(attribute, t(value));
    }
  }
}

export function saveInterfaceLanguage(id) {
  if (languages.some(([available]) => available === id)) localStorage.setItem(key, id);
}
