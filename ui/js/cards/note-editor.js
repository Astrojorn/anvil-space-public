import { markdownCodeLines, markdownListItem } from '../core/markdown.js';

export function editRange(input, from, to, value) {
  input.setSelectionRange(from, to);
  // Keep automatic edits in the textarea's native undo history in WebView2.
  const command = value ? 'insertText' : 'delete';
  if (document.execCommand(command, false, value)) return;
  input.setRangeText(value, from, to, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function currentLine(input) {
  const before = input.value.slice(0, input.selectionStart);
  const lines = before.split('\n');
  if (markdownCodeLines(lines).at(-1)) return null;
  const from = input.selectionStart - lines.at(-1).length;
  const end = input.value.indexOf('\n', from);
  return { from, to: end === -1 ? input.value.length : end };
}

function continueList(input, event) {
  if (event.defaultPrevented || event.isComposing || event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const line = currentLine(input);
  if (!line) return;
  const item = markdownListItem(input.value.slice(line.from, line.to));
  if (!item || input.selectionStart < line.from + item.prefix.length || input.selectionEnd > line.to) return;
  event.preventDefault();
  if (!item.text.trim()) {
    editRange(input, line.from, line.to, '');
    return;
  }
  const marker = item.number === null ? item.bullet : `${BigInt(item.number) + 1n}.`;
  const task = item.task === undefined ? '' : '[ ] ';
  editRange(input, input.selectionStart, input.selectionEnd, `\n${item.indent}${marker} ${task}`);
}

export function renumberAfterListDeletion(before, after) {
  const old = before.split('\n'), lines = after.split('\n');
  let changed = 0, oldEnd = old.length, end = lines.length;
  while (changed < oldEnd && changed < end && old[changed] === lines[changed]) changed++;
  while (oldEnd > changed && end > changed && old[oldEnd - 1] === lines[end - 1]) { oldEnd--; end--; }
  const oldCode = markdownCodeLines(old), code = markdownCodeLines(lines);
  const ordered = (content, fences, index) => {
    const item = !fences[index] && markdownListItem(content[index] || '');
    return item?.number != null ? item : null;
  };
  const removed = old.slice(changed, oldEnd).map((_, i) => ordered(old, oldCode, changed + i)).filter(Boolean);
  const remaining = lines.slice(changed, end).filter((_, i) => ordered(lines, code, changed + i));
  if (removed.length <= remaining.length) return after;
  const empty = ordered(old, oldCode, changed);
  const following = ordered(old, oldCode, changed + 1);
  if (empty?.text === '' && following && lines[changed] === empty.prefix + old[changed + 1]) {
    lines[changed] = empty.prefix + following.text;
  }

  let start = changed;
  while (start > 0 && ordered(old, oldCode, start - 1)) start--;
  const counters = new Map();
  for (let i = start; i < lines.length; i++) {
    const item = ordered(lines, code, i);
    if (!item) {
      if (i === changed && !lines[i].trim()) continue;
      break;
    }
    const depth = item.indent.replace(/\t/g, '    ').length;
    for (const previous of counters.keys()) if (previous > depth) counters.delete(previous);
    const original = removed.find((entry) => entry.indent === item.indent);
    const number = i < changed ? BigInt(item.number)
      : counters.has(depth) ? counters.get(depth) + 1n
      : BigInt(original?.number ?? item.number);
    counters.set(depth, number);
    if (i >= changed && String(number) !== item.number) {
      lines[i] = item.indent + String(number) + lines[i].slice(item.indent.length + item.number.length);
    }
  }
  return lines.join('\n');
}

export function listSelectionOffset(before, after, offset) {
  if (before === after) return offset;
  const previous = before.slice(0, offset).split('\n');
  const index = previous.length - 1;
  const column = previous[index].length;
  const lines = after.split('\n');
  const oldLine = before.split('\n')[index];
  const delta = (lines[index]?.length || 0) - oldLine.length;
  const prefix = markdownListItem(oldLine)?.prefix.length || 0;
  return lines.slice(0, index).reduce((total, line) => total + line.length + 1, 0)
    + Math.max(0, column + (column >= prefix ? delta : 0));
}

export function enhanceNoteEditor(input) {
  input.addEventListener('keydown', (event) => continueList(input, event));
  input.addEventListener('beforeinput', (event) => {
    if (event.isComposing || event.inputType !== 'insertText' || event.data !== ']') return;
    const line = currentLine(input);
    if (!line || input.selectionEnd > line.to) return;
    const match = /^([ \t]*)(?:([-*+])[ \t]+)?\[$/.exec(input.value.slice(line.from, input.selectionStart));
    if (!match) return;
    event.preventDefault();
    editRange(input, line.from, input.selectionEnd, `${match[1]}${match[2] || '-'} [ ] `);
  });
}
