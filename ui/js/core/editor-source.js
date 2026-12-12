import { alignLine, formatInlineSelection, inlineStyleText, inlineStyles, inlineUrl, readAlignedLine } from './inline-format.js';
import { esc, hexColors, markdownCodeLines } from './markdown.js';

const tokens = /<span style="([^"\n]+)">|\[\[([^\[\]\n]+)\]\]|\[((?:\\.|[^\\\[\]\n])+)\]\(([^\s)]+)\)|(`)([^`]+)`|(\*\*\*|\*\*|\*|~~)([^*~\n]+)\7|\\([\\\[\]*])/g;
const escapedLinkText = (text) => text.replace(/[\\\[\]]/g, '\\$&');
function plain(text, raw = text, code = false) {
  const escaped = esc(text);
  const html = code ? escaped : hexColors(escaped);
  return { text, raw, html, decorated: html !== escaped };
}

function spanEnd(line, from) {
  const tags = /<span style="[^"\n]+">|<\/span>/g;
  tags.lastIndex = from;
  let depth = 1;
  for (let match; (match = tags.exec(line));) {
    depth += match[0] === '</span>' ? -1 : 1;
    if (!depth) return match.index;
  }
  return -1;
}

function inlineNodes(line, depth = 0) {
  if (depth >= 12) return [plain(line)];
  const pattern = new RegExp(tokens);
  const nodes = [];
  let start = 0;
  for (let match; (match = pattern.exec(line));) {
    const [raw, css, wiki, label, href, tick, code, mark, emphasized, escaped] = match;
    const from = match.index;
    let end = pattern.lastIndex;
    let node;
    const wrap = (inner, prefix, suffix, html, encode) => {
      const children = inlineNodes(inner, depth + 1);
      const text = children.map((child) => child.text).join('');
      return { text, raw: line.slice(from, end), prefix, suffix, children, encode, decorated: true,
        html: html(children.map((child) => child.html).join('')) };
    };
    if (css) {
      const close = spanEnd(line, end);
      if (close < 0 || inlineStyleText(inlineStyles(css)) !== css) continue;
      const inner = line.slice(end, close);
      end = close + '</span>'.length;
      node = wrap(inner, raw, '</span>', (html) => `<span style="${css}">${html}</span>`);
    } else if (label && inlineUrl(href)) {
      node = wrap(label, '[', `](${href})`, (html) => `<span class="editor-link">${html}</span>`, escapedLinkText);
    } else if (mark && emphasized.trim() && (mark !== '*' || /^\S/.test(emphasized))) {
      const tags = { '*': ['em'], '**': ['strong'], '***': ['strong', 'em'], '~~': ['s'] }[mark];
      node = wrap(emphasized, mark, mark, (html) =>
        tags.reduceRight((inner, tag) => `<${tag}>${inner}</${tag}>`, html));
    } else if (escaped) {
      node = plain(escaped, raw);
    } else if (wiki || tick) {
      // Preserve wiki syntax for page suggestions and inline code for Markdown editing.
      node = { ...plain(raw, raw, !!code), keepCase: Boolean(wiki) };
    } else continue;
    if (from > start) nodes.push(plain(line.slice(start, from)));
    nodes.push(node);
    start = pattern.lastIndex = end;
  }
  if (start < line.length) nodes.push(plain(line.slice(start)));
  return nodes;
}

function sourceSlice(nodes, from, to) {
  let offset = 0;
  const parts = [];
  for (const node of nodes) {
    const end = offset + node.text.length;
    const a = Math.max(0, from - offset), b = Math.min(node.text.length, to - offset);
    if (!node.text && from <= offset && offset < to) parts.push(node.raw);
    if (b > a) {
      if (a === 0 && b === node.text.length) parts.push(node.raw);
      else if (node.children) parts.push(node.prefix + sourceSlice(node.children, a, b) + node.suffix);
      else parts.push(node.text.slice(a, b));
    }
    if (end >= to) break;
    offset = end;
  }
  return parts.join('');
}

function replaceText(nodes, from, to, text, encode = (s) => s) {
  let offset = 0;
  for (const node of nodes) {
    const end = offset + node.text.length;
    if (node.children && from >= offset && to <= end && (from !== to || (from > offset && from < end)) && !text.includes('\n')) {
      const inside = replaceText(node.children, from - offset, to - offset, text, node.encode || encode);
      const chunk = inside ? node.prefix + inside + node.suffix : '';
      return sourceSlice(nodes, 0, offset) + chunk + sourceSlice(nodes, end, Infinity);
    }
    if (end > to) break;
    offset = end;
  }
  return sourceSlice(nodes, 0, from) + encode(text) + sourceSlice(nodes, to, Infinity);
}

function changeCase(nodes, from, to, transform) {
  let offset = 0;
  return nodes.map((node) => {
    const start = offset;
    offset += node.text.length;
    if (to <= start || from >= offset || node.keepCase) return node.raw;
    const a = Math.max(0, from - start), b = Math.min(node.text.length, to - start);
    if (node.children) return node.prefix + changeCase(node.children, a, b, transform) + node.suffix;
    if (node.raw !== node.text) return node.raw;
    return node.raw.slice(0, a) + transform(node.raw.slice(a, b)) + node.raw.slice(b);
  }).join('');
}

export function editorSource(source) {
  const lines = source.split('\n');
  const code = markdownCodeLines(lines);
  const parsed = lines.map((line, i) => {
    const { text, align } = code[i] ? { text: line } : readAlignedLine(line);
    const nodes = code[i] ? [plain(text, text, true)] : inlineNodes(text);
    return { raw: line, align, nodes, text: nodes.map((node) => node.text).join('') };
  });
  function editLines(from, to, replace) {
    let offset = 0;
    return parsed.map(({ raw, align, nodes, text }, i) => {
      const start = offset;
      offset += text.length + 1;
      // A selection ending at a line break belongs to the preceding line.
      if (start > to || (start === to && to > from) || offset - 1 < from || code[i]) return raw;
      return alignLine(replace(nodes, Math.max(0, from - start), Math.min(text.length, to - start), i), align);
    }).join('\n');
  }
  const text = parsed.map((line) => line.text).join('\n');
  return {
    text,
    lines: parsed.map(({ nodes }) => nodes),
    decorated: parsed.some(({ nodes }) => nodes.some((node) => node.decorated)),
    slice(from, to) {
      const nodes = parsed.flatMap(({ nodes }, i) => i ? [plain('\n'), ...nodes] : nodes);
      return sourceSlice(nodes, from, to);
    },
    replace(from, to, value) {
      let offset = 0;
      for (const [i, { align, nodes, text }] of parsed.entries()) {
        const end = offset + text.length;
        if (from >= offset && to <= end) {
          const next = lines.slice();
          const line = replaceText(nodes, from - offset, to - offset, value);
          next[i] = align ? line.split('\n').map((part) => alignLine(part, align)).join('\n') : line;
          return next.join('\n');
        }
        offset = end + 1;
      }
      const nodes = parsed.flatMap(({ nodes, align, raw, text }, i) => {
        const line = align ? [{ text, raw, children: nodes, prefix: '', suffix: '' }] : nodes;
        return i ? [plain('\n'), ...line] : line;
      });
      return replaceText(nodes, from, to, value);
    },
    toggleCase(from, to) {
      const selected = text.slice(from, to);
      const upper = selected === selected.toLowerCase();
      let end = to;
      const next = editLines(from, to, (nodes, start, finish) => changeCase(nodes, start, finish, (part) => {
        const changed = upper ? part.toUpperCase() : part.toLowerCase();
        end += changed.length - part.length;
        return changed;
      }));
      return { source: next, end };
    },
    format(from, to, patch) {
      return editLines(from, to, (nodes, start, end) => sourceSlice(nodes, 0, start)
        + formatInlineSelection(sourceSlice(nodes, start, end), patch) + sourceSlice(nodes, end, Infinity));
    },
    alignment(from, to) {
      let offset = 0;
      const lines = parsed.filter(({ text }) => {
        const start = offset;
        offset += text.length + 1;
        return text.trim() && offset - 1 >= from && (start < to || (from === to && start === to));
      });
      const align = lines[0]?.align;
      return lines.every((line) => line.align === align) ? align : null;
    },
    align(from, to, value) {
      let offset = 0;
      return parsed.map(({ raw, align, text }, i) => {
        const start = offset;
        offset += text.length + 1;
        return !code[i] && text.trim() && offset - 1 >= from && start <= to
          ? alignLine(align ? readAlignedLine(raw).text : raw, value) : raw;
      }).join('\n');
    },
  };
}

export function editorLineHtml(nodes, skip = 0) {
  return nodes.map((node) => {
    if (!skip) return node.html;
    const remaining = Math.max(0, skip - node.text.length);
    const html = skip < node.text.length ? hexColors(esc(node.text.slice(skip))) : '';
    skip = remaining;
    return html;
  }).join('');
}
