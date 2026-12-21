// markdown.js — renderizador Markdown com HTML restrito aos estilos de texto aceitos.
// Suporta: títulos, **negrito**, *itálico*, ~~riscado~~, `código`, blocos ```,
// listas, listas de tarefas (- [ ] / - [x]), citações, ---, tabelas e links http(s)/mailto.
import { alignmentStyle, inlineStyles, inlineStyleText, inlineUrl, readAlignedLine } from './inline-format.js';
import { t } from '../i18n.js';

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Accept only complete CSS hexadecimal colors in escaped text.
export const hexColors = (escaped) => escaped.replace(
  /(?<![\p{L}\p{N}_#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\p{L}\p{N}_-])/giu,
  (color) => `<span class="hex-color" style="color:${color}">${color}</span>`,
);

const wikiPattern = /\[\[([^\[\]\r\n]+)\]\]/g;
const wikiLink = (text) => `<a href="#pasta" data-wiki="${text}" data-no-drag>${text}</a>`;
export const renderFolderLinks = (text) => esc(text).replace(wikiPattern, (_, name) => wikiLink(name.trim()));
export const folderLinkText = (text) => text.replace(wikiPattern, (_, name) => name.trim());

export function renderInline(raw) {
  const literals = [];
  const preserve = (html) => { literals.push(html); return `\u0000${literals.length - 1}\u0000`; };
  const expand = (html) => html.replace(/\u0000(\d+)\u0000/g, (_, i) => expand(literals[i] || ''));
  const anchor = (url, label) => `<a href="${esc(url)}" data-ext="1" data-no-drag>${label}</a>`;
  const emphasis = (value) => hexColors(esc(value))
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  let s = String(raw).replace(/\u0000/g, '\ufffd');
  s = s.replace(/`([^`\n]+)`|\\([\\*[\]])/g, (_, code, literal) =>
    preserve(code === undefined ? esc(literal) : `<code>${hexColors(esc(code))}</code>`));
  s = s.replace(/\[\[([^\[\]\r\n\u0000]+)\]\]|\[([^\[\]\n]+)\]\(([^\s)\u0000]+)\)/g,
    (match, page, label, href) => {
      if (page !== undefined) return preserve(wikiLink(esc(page.trim())));
      const url = inlineUrl(href);
      return url ? preserve(anchor(url, emphasis(label))) : match;
    });
  s = s.replace(/(^|[\s(>])(https?:\/\/[^\s<>)"\u0000]+)/g, (match, before, href) => {
    const url = inlineUrl(href);
    return url ? before + preserve(anchor(url, esc(href))) : match;
  });
  for (let depth = 0; depth < 12; depth++) {
    const next = s.replace(/<span style="([^"\n]+)">((?:(?!<\/?span\b)[^\n])*)<\/span>/g, (match, css, content) => {
      const align = alignmentStyle(css);
      if (align) return preserve(`<span class="text-aligned-line" data-text-align="${align}">${emphasis(content)}</span>`);
      const style = inlineStyleText(inlineStyles(css));
      return style && css === style ? preserve(`<span style="${style}">${emphasis(content)}</span>`) : match;
    });
    if (next === s) break;
    s = next;
  }
  return expand(emphasis(s));
}
const inline = renderInline;
export function renderTextLines(raw, separator = '\n') {
  if (!raw.includes('<span style="text-align:')) return inline(raw).replace(/\n/g, () => separator);
  let previousWasAligned = false;
  return raw.split('\n').map((line, i) => {
    const align = !!readAlignedLine(line).align;
    const before = i && !align && !previousWasAligned ? separator : '';
    previousWasAligned = align;
    return before + inline(line);
  }).join('');
}
let inlineTextTemplate;

export function inlinePlainText(raw) {
  inlineTextTemplate ??= document.createElement('template');
  inlineTextTemplate.innerHTML = renderInline(raw);
  return inlineTextTemplate.content.textContent;
}

function splitTableLine(line) {
  const text = line.trim().replace(/^\|/, '').replace(/\u0000/g, '\ufffd');
  const parts = text.replace(/\\([\\|])/g, (match, escaped) => escaped === '|' ? '\u0000' : match)
    .split('|');
  if (text.endsWith('|') && parts.at(-1) === '') parts.pop();
  return parts.map((part) => part.trim().replace(/\u0000/g, '|'));
}

function tableHeader(line, delimiter) {
  if (!line?.includes('|') || !/^\s*[:|\-]/.test(delimiter || '')
      || /^(?: {4}|\t| {0,3}(?:#{1,6}\s|>))/.test(line) || markdownListItem(line)) return null;
  const columns = splitTableLine(delimiter);
  if (!columns.length || columns.some((cell) => !/^:?-+:?$/.test(cell))) return null;
  const head = splitTableLine(line);
  if (head.length !== columns.length) return null;
  const align = columns.map((cell) => cell.endsWith(':') ? (cell.startsWith(':') ? 'center' : 'right') : '');
  return { head, align };
}

export function markdownTableAt(lines, index) {
  const header = tableHeader(lines[index], lines[index + 1]);
  if (!header) return null;
  const rows = [];
  let end = index + 2;
  for (; end < lines.length; end++) {
    const line = lines[end];
    if (!line.trim() || /^(?: {0,3}(?:#{1,6}\s|>|(?:[-*_][ \t]*){3,}$))/.test(line)
        || fenceStart(line) || markdownListItem(line)) break;
    rows.push(splitTableLine(line));
  }
  return { ...header, rows, end };
}

function renderMarkdownTable({ head, align, rows }) {
  const row = (cells, tag) => '<tr>' + head.map((_, i) => {
    const style = align[i] ? ' style="text-align:' + align[i] + '"' : '';
    return '<' + tag + style + '>' + inline(cells[i] || '') + '</' + tag + '>';
  }).join('') + '</tr>';
  return '<table><thead>' + row(head, 'th') + '</thead>'
    + (rows.length ? '<tbody>' + rows.map((cells) => row(cells, 'td')).join('') + '</tbody>' : '') + '</table>';
}

// Text cards preserve their existing inline formatting around Markdown tables.
export function renderTextWithTables(raw, { alignOrderedLists = false } = {}) {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const fenced = markdownCodeLines(lines);
  const html = [];
  let previous = 0;
  const addText = (end) => {
    if (end <= previous) return;
    const text = renderTextLines(lines.slice(previous, end).join('\n'));
    const trailingBlank = lines[end - 1] === '' ? '<br>' : '';
    html.push('<div>' + text + trailingBlank + '</div>');
  };
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const table = markdownTableAt(lines, i);
    const first = table ? null : markdownListItem(lines[i]);
    if (!table && !first) continue;
    addText(i);
    let end = table?.end || i + 1;
    if (first) {
      const ordered = first.number !== null;
      while (end < lines.length && !fenced[end]) {
        const item = markdownListItem(lines[end]);
        if (!item || (item.number !== null) !== ordered) break;
        end++;
      }
      html.push(renderList(lines, i, end, first, alignOrderedLists));
    } else html.push(renderMarkdownTable(table));
    previous = end;
    i = end - 1;
  }
  if (!html.length) return renderTextLines(raw);
  addText(lines.length);
  return html.join('');
}

const fenceStart = (line) => /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
const fenceEnd = (line, fence) => {
  const mark = line.trim();
  return mark.startsWith(fence) && [...mark].every((ch) => ch === fence[0]);
};

export function markdownListItem(line) {
  const match = /^([ \t]*)([-*+]|\d+\.)([ \t]+|$)/.exec(line);
  const indent = match?.[1] ?? /^[ \t]*/.exec(line)[0];
  const bullet = match?.[2] ?? '-';
  const start = match?.[0].length ?? indent.length;
  const number = /^\d+\.$/.test(bullet) ? bullet.slice(0, -1) : null;
  const task = number === null && /^\[([ xX]?)\](?:[ \t]+|$)/.exec(line.slice(start));
  if (task) {
    const prefix = line.slice(0, start + task[0].length);
    return { indent, bullet, number, task: task[1].toLowerCase() === 'x', prefix, text: line.slice(prefix.length) };
  }
  if (!match?.[3]) return null;
  return { indent, bullet, number, prefix: match[0], text: line.slice(start) };
}

export function markdownCodeLines(lines) {
  let fence;
  return lines.map((line) => {
    if (fence) {
      if (fenceEnd(line, fence)) fence = undefined;
      return true;
    }
    fence = fenceStart(line);
    return !!fence;
  });
}

function renderList(lines, from, to, first, visualLayout) {
  const ordered = first.number !== null;
  const items = [];
  for (let i = from; i < to; i++) {
    const item = markdownListItem(lines[i]);
    const depth = Math.min(3, Math.floor(item.indent.replace(/\t/g, '  ').length / 2));
    const indent = depth ? ' style="margin-left:' + depth * 16 + 'px"' : '';
    const text = inline(item.text);
    if (ordered && visualLayout) {
      items.push('<li><span class="note-list-number" aria-hidden="true">' + esc(item.prefix) + '</span>' + text + '</li>');
    } else if (visualLayout) {
      const task = item.task !== undefined;
      const tag = task ? 'label' : 'span';
      const marker = '<' + tag + ' class="note-marker" data-marker="' + (task ? 'task" data-no-drag="' : 'bullet') + '">'
        + '<span aria-hidden="true">' + esc(item.prefix.slice(item.indent.length)) + '</span>'
        + (task ? '<input type="checkbox" aria-label="' + esc(t('Marcar tarefa')) + '" data-line="' + i + '"' + (item.task ? ' checked' : '') + '>' : '')
        + '</' + tag + '>';
      const taskClass = task ? ' class="task' + (item.task ? ' done' : '') + '"' : '';
      items.push('<li' + taskClass + '>' + esc(item.indent) + marker + '<span>' + text + '</span></li>');
    } else if (item.task !== undefined) {
      const checked = item.task ? ' checked' : '';
      const done = item.task ? ' done' : '';
      items.push('<li class="task' + done + '"' + indent + '><input type="checkbox" aria-label="' + esc(t('Marcar tarefa')) + '" data-line="' + i
        + '"' + checked + '> <span>' + text + '</span></li>');
    } else items.push('<li' + indent + '>' + text + '</li>');
  }
  const tag = ordered ? 'ol' : 'ul';
  const start = ordered && first.number !== '1' ? ' start="' + first.number + '"' : '';
  const layout = visualLayout ? (ordered ? ' class="note-ordered-list"' : ' class="note-bullet-list"') : '';
  return '<' + tag + start + layout + '>' + items.join('') + '</' + tag + '>';
}

export function renderMarkdown(src, { alignOrderedLists = false } = {}) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const listLayout = alignOrderedLists && markdownCodeLines(lines).some((code, i) =>
    !code && markdownListItem(lines[i]));
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    const fence = fenceStart(line);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !fenceEnd(lines[i], fence)) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*$/.test(line)) {
      if (listLayout) out.push('<div class="note-blank-line" aria-hidden="true"><br></div>');
      i++;
      continue;
    }

    const hd = line.match(/^(#{1,6})\s+(.*)$/);
    if (hd) { out.push(`<h${hd[1].length}>${inline(hd[2])}</h${hd[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${renderTextLines(buf.join('\n'), '<br>')}</blockquote>`);
      continue;
    }

    const table = markdownTableAt(lines, i);
    if (table) {
      out.push(renderMarkdownTable(table));
      i = table.end;
      continue;
    }

    const first = markdownListItem(line);
    if (first) {
      const start = i++;
      const ordered = first.number !== null;
      while (i < lines.length) {
        const item = markdownListItem(lines[i]);
        if (!item || (item.number !== null) !== ordered) break;
        i++;
      }
      out.push(renderList(lines, start, i, first, alignOrderedLists));
      continue;
    }

    const buf = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^(#{1,6}\s|>\s?)/.test(lines[i]) && !fenceStart(lines[i]) && !markdownListItem(lines[i])
      && !tableHeader(lines[i], lines[i + 1])
    ) buf.push(lines[i++]);
    out.push(`<p>${renderTextLines(buf.join('\n'), '<br>')}</p>`);
  }
  return out.join('');
}

/** Alterna `- [ ]`/`- [x]` na linha `lineIdx` do texto-fonte. */
export function toggleTask(src, lineIdx) {
  const lines = String(src).split('\n');
  const item = markdownListItem(lines[lineIdx] ?? '');
  if (item?.task === undefined) return src;
  lines[lineIdx] = lines[lineIdx].replace(/^(.*?\[)[ xX]?\]/, (_, prefix) => `${prefix}${item.task ? ' ' : 'x'}]`);
  return lines.join('\n');
}
