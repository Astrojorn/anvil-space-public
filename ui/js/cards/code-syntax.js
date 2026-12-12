import { codeLanguage } from './code-language.js';

let prism;
let loading;
const snapshots = new WeakMap();

function appendTokens(target, tokens) {
  for (const item of tokens) {
    if (typeof item === 'string') {
      target.append(document.createTextNode(item));
    } else {
      const span = document.createElement('span');
      span.className = 'token ' + item.type;
      appendTokens(span, Array.isArray(item.content) ? item.content : [item.content]);
      target.append(span);
    }
  }
}

function tint(target, content, key) {
  if (!Object.hasOwn(prism.languages, key)) return;
  try {
    const fragment = document.createDocumentFragment();
    appendTokens(fragment, prism.tokenize(content, prism.languages[key]));
    target.replaceChildren(fragment);
  } catch { /* o código permanece legível em texto simples */ }
}

export function paintCode(target, content, language) {
  const key = codeLanguage(language);
  const previous = snapshots.get(target);
  if (previous?.content === content && previous.key === key) return;
  const snapshot = { content, key };
  snapshots.set(target, snapshot);
  target.dataset.language = key;
  target.textContent = content;
  if (!key || content.length > 90_000) return;
  if (prism) {
    tint(target, content, key);
    return;
  }
  loading ||= import('../../vendor/prism.js').then((module) => { prism = module.default; })
    .catch(() => { loading = null; });
  loading.then(() => {
    if (prism && snapshots.get(target) === snapshot) tint(target, content, key);
  });
}
