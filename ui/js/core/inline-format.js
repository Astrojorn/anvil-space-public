const COLOR = /^#[0-9a-f]{6}$/i;
export const alignmentStyle = (style) => /^text-align:(left|center|right)$/.exec(style)?.[1];

export function inlineUrl(value, addProtocol = false) {
  let address = value.trim();
  if (addProtocol && /^(?:localhost|[^\s/:]+\.[^\s/:]+)(?:[/?#:]|$)/i.test(address)) {
    address = `https://${address}`;
  }
  if (!/^(?:https?:\/\/|mailto:)[^\s]+$/i.test(address)) return '';
  try {
    return new URL(address).href.replace(/[()]/g, (ch) => ch === '(' ? '%28' : '%29');
  } catch {
    return '';
  }
}

export function inlineStyles(style) {
  const result = {};
  for (const declaration of style.split(';')) {
    const [name, value] = declaration.split(':');
    if (name === 'color' && COLOR.test(value)) result.color = value;
    if (name === 'background-color' && COLOR.test(value)) result.background = value;
    if (name === 'font-weight' && value === '700') result.bold = true;
    if (name === 'font-style' && value === 'italic') result.italic = true;
  }
  return result;
}

export function inlineStyleText({ color, background, bold, italic }) {
  return [
    COLOR.test(color) ? `color:${color}` : '',
    COLOR.test(background) ? `background-color:${background}` : '',
    bold ? 'font-weight:700' : '',
    italic ? 'font-style:italic' : '',
  ].filter(Boolean).join(';');
}

const styled = /^<span style="([^"\n]+)">([^\n]*)<\/span>$/;
const linked = /^\[((?:\\.|[^\\\]\n])+)\]\(([^\s)]+)\)$/;

export function inlineSelectionRange(value, start, end) {
  if (start === end) return [start, end];
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = value.indexOf('\n', start);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  if (end > lineEnd) return [start, end];
  const line = value.slice(lineStart, lineEnd);
  for (const match of line.matchAll(/\[((?:\\.|[^\\\[\]])+)\]\(([^\s)]+)\)/g)) {
    const pos = lineStart + match.index;
    if (start === pos + 1 && end === start + match[1].length && inlineUrl(match[2])) {
      start = pos;
      end = pos + match[0].length;
      break;
    }
  }
  for (const match of line.matchAll(/(<span style="([^"]+)">)((?:(?!<\/?span\b).)*)<\/span>/g)) {
    const pos = lineStart + match.index;
    if (start === pos + match[1].length && end === start + match[3].length
        && inlineStyleText(inlineStyles(match[2])) === match[2]) return [pos, pos + match[0].length];
  }
  return [start, end];
}

export function readInlineSelection(value) {
  let text = value;
  const style = styled.exec(text);
  let options = {};
  if (style && !/<\/?span\b/.test(style[2]) && inlineStyleText(inlineStyles(style[1])) === style[1]) {
    options = inlineStyles(style[1]);
    text = style[2];
  }
  const link = linked.exec(text);
  if (link && inlineUrl(link[2])) {
    options.url = link[2];
    text = link[1].replace(/\\([\\\[\]])/g, '$1');
  }
  for (const [marker, names] of [['***', ['bold', 'italic']], ['**', ['bold']], ['*', ['italic']]]) {
    if (text.length > marker.length * 2 && text.startsWith(marker) && text.endsWith(marker)
        && !text.slice(marker.length, -marker.length).includes('*')) {
      for (const name of names) options[name] = true;
      text = text.slice(marker.length, -marker.length);
      break;
    }
  }
  return { text, ...options };
}

const linePrefix = (line) => /^(?:[ \t]*(?:[-*+] |\d+\. )(?:\[[ xX]?\] )?|#{1,6} |>[ \t]?)/.exec(line)?.[0] || '';

export function readAlignedLine(value) {
  const prefix = linePrefix(value);
  const match = /^<span style="text-align:(left|center|right)">(.+)<\/span>$/.exec(value.slice(prefix.length));
  return match ? { text: prefix + match[2], align: match[1] } : { text: value };
}

export function alignLine(value, align) {
  const prefix = linePrefix(value);
  if (!/^(?:left|center|right)$/.test(align) || !value.slice(prefix.length).trim()) return value;
  return `${prefix}<span style="text-align:${align}">${value.slice(prefix.length)}</span>`;
}

export function selectedLines(text, start, end) {
  const first = text.slice(0, start).lastIndexOf('\n') + 1;
  const last = text.indexOf('\n', end > start && text[end - 1] === '\n' ? end - 1 : end);
  return [first, last < 0 ? text.length : last];
}

export function selectionInlineStyles(value) {
  const lines = value.split('\n').map((line) => line.slice(linePrefix(line).length)).filter((line) => line.trim());
  const styles = lines.map(readInlineSelection);
  const common = {};
  for (const key of ['bold', 'italic', 'color', 'background', 'url']) {
    const first = styles[0]?.[key];
    common[key] = styles.every((entry) => entry[key] === first) ? first : null;
  }
  return common;
}

export function formatInlineSelection(value, patch) {
  return value.split('\n').map((line) => {
    const { text: unaligned, align } = readAlignedLine(line);
    const prefix = linePrefix(unaligned);
    const content = unaligned.slice(prefix.length);
    if (!content.trim()) return line;
    const { text, ...current } = readInlineSelection(content);
    const options = { ...current, ...patch };
    const style = inlineStyleText(options);
    const label = options.url ? `[${text.replace(/[\\\[\]]/g, '\\$&')}](${options.url})` : text;
    return alignLine(prefix + (style ? `<span style="${style}">${label}</span>` : label), align);
  }).join('\n');
}
