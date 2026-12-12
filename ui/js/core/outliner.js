import { responsiveCardSize } from './card-sizes.js';

export const documentSizes = {
  compact: { label: 'Pequeno', w: 520, h: 384 },
  standard: { label: 'Médio', w: 790, h: 920 },
  wide: { label: 'Grande', w: 1080, h: 1160 },
};

export function documentPreset(key, viewport) {
  return responsiveCardSize(documentSizes[key], viewport, { w: 188, h: 108 });
}

const layoutPattern = /\n<!-- tela:layout align=(left|center|right) width=(auto|25|50|75|100) -->$/;

export function outlineLayout(source) {
  const match = layoutPattern.exec(source);
  return match ? { text: source.slice(0, match.index), align: match[1], width: match[2] }
    : { text: source, align: 'left', width: 'auto' };
}

export function withOutlineLayout(text, { align, width }) {
  if (align === 'left' && width === 'auto') return text;
  return text + '\n<!-- tela:layout align=' + align + ' width=' + width + ' -->';
}

export function outlineCode(text) {
  const match = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n\1[ \t]*$/.exec(text);
  return match && { marker: match[1], language: match[2], text: match[3] };
}

export function formatOutlineCode(code, value) {
  const char = code.marker[0];
  let length = code.marker.length;
  for (const line of value.split('\n')) {
    const mark = line.trim();
    if (mark && [...mark].every((letter) => letter === char)) length = Math.max(length, mark.length + 1);
  }
  const fence = char.repeat(length);
  return fence + code.language + '\n' + value + '\n' + fence;
}

const highlightTag = '\n<!-- tela:highlight -->';
export const isNumberedTopic = (row) => /^\d+[.)]$/.test(row?.marker || '');

const bulletLine = /^([ \t]*)([-+*]|\d+[.)])([ \t]+)(.*)$/;
const indentation = (value) => value.replace(/\t/g, '    ').length;

const fenceStart = (line) => /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
const fenceEnd = (line, fence) => {
  const mark = line.trim();
  return mark.length >= fence.length && [...mark].every((char) => char === fence[0]);
};

export function parseOutline(text) {
  if (!text) return [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const rows = [];
  let levels = [];
  function add(raw, text, depth, marker, line, columns = 0) {
    const row = { raw, originalText: text, originalDepth: depth, originalMarker: marker, text, depth, marker, line, columns };
    rows.push(row);
    return row;
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const bullet = bulletLine.exec(line);
    if (bullet) {
      const columns = indentation(bullet[1]);
      while (levels.length && levels.at(-1) > columns) levels.pop();
      if (!levels.length || levels.at(-1) < columns) levels.push(columns);
      const start = i;
      const fence = fenceStart(bullet[4]);
      const body = [bullet[4]];
      if (fence) {
        const offset = columns + bullet[2].length + bullet[3].length;
        const prefix = new RegExp('^[ ]{0,' + offset + '}');
        while (i + 1 < lines.length && indentation(lines[i + 1].match(/^[ \t]*/)[0]) >= offset) {
          const continuation = lines[++i].replace(/\t/g, '    ').replace(prefix, '');
          body.push(continuation);
          if (fenceEnd(continuation, fence)) break;
        }
      }
      add(lines.slice(start, i + 1).join('\n'), body.join('\n'), levels.length - 1, bullet[2], start, columns);
      continue;
    }
    const previous = rows.at(-1);
    if (previous?.marker && line.trim() && indentation(line.match(/^[ \t]*/)[0]) > previous.columns) {
      previous.raw += '\n' + line;
      const offset = previous.columns + previous.marker.length + 1;
      const prefix = new RegExp('^[ ]{0,' + offset + '}');
      previous.text += '\n' + line.replace(/\t/g, '    ').replace(prefix, '');
      previous.originalText = previous.text;
      continue;
    }
    const start = i;
    // Keep fences, tables, paragraphs and blank separators in their Markdown form.
    if (line.trim()) {
      levels = [];
      const fence = fenceStart(line);
      if (fence) {
        while (i + 1 < lines.length && !fenceEnd(lines[++i], fence)) { /* inclui as linhas de código */ }
      } else {
        while (i + 1 < lines.length && lines[i + 1].trim() && !bulletLine.test(lines[i + 1])
            && !fenceStart(lines[i + 1])) i++;
      }
    }
    const raw = lines.slice(start, i + 1).join('\n');
    add(raw, raw, 0, null, start);
  }
  for (const row of rows) {
    if (row.marker && row.text.endsWith(highlightTag)) {
      row.text = row.originalText = row.text.slice(0, -highlightTag.length);
      row.highlight = row.originalHighlight = true;
    }
  }
  return rows;
}

export function outlineText(row) {
  if (row.raw !== undefined && row.text === row.originalText && row.depth === row.originalDepth
      && row.marker === row.originalMarker && Boolean(row.highlight) === Boolean(row.originalHighlight)) return row.raw;
  if (!row.marker) return row.text;
  const columns = row.raw !== undefined && row.depth === row.originalDepth ? row.columns : row.depth * 2;
  const pad = ' '.repeat(columns);
  const prefix = pad + row.marker + ' ';
  const text = row.highlight ? row.text + highlightTag : row.text;
  return prefix + text.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
}

export function pastedOutline(source) {
  const rows = parseOutline(source.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, ''));
  const separateLines = !rows.some((row) => !row.text.trim());
  return rows.flatMap((row) => {
    if (row.marker) {
      const topic = newTopic(row.depth, row.text, isNumberedTopic(row) ? '1.' : '-');
      if (row.highlight) topic.highlight = true;
      return [topic];
    }
    if (!row.text.trim()) return [];
    if (!separateLines || outlineCode(row.text) || /\n\s*\|?[\s:|-]*---/.test(row.text) || row.text.startsWith('>')) {
      return [newTopic(0, row.text)];
    }
    return row.text.split('\n').map((line) => newTopic(0, line));
  });
}

export function outlineParent(rows, index) {
  const depth = rows[index]?.depth;
  if (!depth) return -1;
  for (let i = index - 1; i >= 0; i--) {
    const row = rows[i];
    if (!row.marker && row.text.trim()) return -1;
    if (row.marker && row.depth < depth) return i;
  }
  return -1;
}

export function relocateOutlineBranch(rows, from, to, position) {
  if (Math.min(from, to) < 0 || !rows[from]?.marker || !rows[to]?.marker) return false;
  const end = branchEnd(rows, from);
  if (to >= from && to < end) return false;
  const insertion = position === 'before' ? to : branchEnd(rows, to);
  const shift = rows[to].depth + Number(position === 'child') - rows[from].depth;
  if ((insertion === from || insertion === end) && !shift) return false;
  const branch = rows.splice(from, end - from);
  for (const row of branch) if (row.marker) row.depth += shift;
  rows.splice(insertion > from ? insertion - branch.length : insertion, 0, ...branch);
  return true;
}

export const serializeOutline = (rows) => rows.map(outlineText).join('\n');
export const newTopic = (depth = 0, text = '', marker = '-') => ({ depth, text, marker });

export function branchEnd(rows, index) {
  let end = index + 1;
  for (let i = end; i < rows.length; i++) {
    const row = rows[i];
    if (!row.marker && !row.text.trim()) continue;
    if (!row.marker || row.depth <= rows[index].depth) break;
    end = i + 1;
  }
  return end;
}

