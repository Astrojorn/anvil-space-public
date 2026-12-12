import { editorLineHtml, editorSource } from '../core/editor-source.js';
import { selectedLines } from '../core/inline-format.js';
import { markdownCodeLines, markdownListItem, toggleTask } from '../core/markdown.js';
import { bus } from '../core/bus.js';
import { esc } from '../core/markdown.js';
import { observeSpellMirror, spellingEnabled } from '../spell/checker.js';
import { clamp, h } from '../core/util.js';
import { editRange, listSelectionOffset, renumberAfterListDeletion } from './note-editor.js';

function changedRange(old, next, before) {
  const [start, end] = before || [];
  if (start !== undefined) {
    if (next.startsWith(old.slice(0, start)) && next.endsWith(old.slice(end))
        && next.length >= start + old.length - end) {
      return [start, end, next.slice(start, next.length - (old.length - end))];
    }
    if (start === end && next.length < old.length) {
      const count = old.length - next.length;
      for (const from of [start - count, start]) {
        if (from >= 0 && old.slice(0, from) + old.slice(from + count) === next) return [from, from + count, ''];
      }
    }
  }
  let from = 0, tail = 0;
  while (from < next.length && from < old.length && old[from] === next[from]) from++;
  while (tail < next.length - from && tail < old.length - from && old.at(-tail - 1) === next.at(-tail - 1)) tail++;
  return [from, old.length - tail, next.slice(from, next.length - tail)];
}

function mirrorRange(mirror, start, end) {
  const walker = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let from = 0, started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const to = from + node.length;
    if (!started && start < to) {
      range.setStart(node, start - from);
      started = true;
    }
    if (started && end <= to) {
      range.setEnd(node, end - from);
      return range;
    }
    from = to;
  }
  return null;
}

export function enhanceVisualEditor(input, { note = false, ownHistory = true, raw = false } = {}) {
  const surface = h('div', { class: 'visual-editor' });
  const mirror = h('div', { class: 'visual-editor-mirror', 'aria-hidden': 'true', hidden: true });
  input.before(surface);
  surface.append(input, mirror);
  const parse = raw ? (text) => ({ text, alignment: () => null }) : editorSource;
  let source = input.value, model = parse(source);
  observeSpellMirror(mirror, input);
  const defaultAlign = input.style.textAlign;
  let previousSelection, internal = false, selectionSnapshot;
  const undo = [], redo = [];
  const events = new AbortController();
  const { signal } = events;
  let highlight, selectedRange;
  if (globalThis.CSS?.highlights && globalThis.Highlight) {
    highlight = CSS.highlights.get('selecao-editor') || new Highlight();
    CSS.highlights.set('selecao-editor', highlight);
  }

  function syncSelection() {
    if (!highlight) return;
    if (selectedRange) highlight.delete(selectedRange);
    const { selectionStart: start, selectionEnd: end } = input;
    selectedRange = !mirror.hidden && start !== end ? mirrorRange(mirror, start, end) : null;
    if (selectedRange) highlight.add(selectedRange);
    surface.toggleAttribute('data-mirror-selection', Boolean(selectedRange));
  }

  function syncMirror() {
    if (mirror.hidden) return;
    const style = getComputedStyle(input);
    for (const key of ['font', 'padding', 'textAlign', 'letterSpacing', 'lineHeight', 'tabSize']) mirror.style[key] = style[key];
    mirror.style.borderWidth = style.borderWidth;
    const hasScrollbar = input.scrollHeight > input.clientHeight && style.overflowY !== 'hidden';
    mirror.style.width = hasScrollbar
      ? `${input.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)}px` : '';
    mirror.scrollTop = input.scrollTop;
    mirror.scrollLeft = input.scrollLeft;
  }

  function paint() {
    input.style.textAlign = model.alignment(0, model.text.length) || defaultAlign;
    const lines = model.text.split('\n');
    const code = note ? markdownCodeLines(lines) : [];
    const items = note && !raw ? lines.map((line, i) => !code[i] && markdownListItem(line)) : [];
    const decorated = model.decorated || items.some(Boolean) || spellingEnabled();
    mirror.hidden = !decorated;
    surface.classList.toggle('visual-editor-decorated', decorated);
    if (!decorated) {
      mirror.replaceChildren();
      syncSelection();
      return;
    }
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const [i, line] of lines.entries()) {
      const item = items[i];
      const html = raw ? esc(line) : editorLineHtml(model.lines[i], item ? item.prefix.length : 0);
      const text = h('span', { html, class: item?.task ? 'note-task-done' : undefined });
      if (item) {
        const kind = item.task !== undefined ? 'task' : item.number !== null ? 'ordered' : 'bullet';
        const mark = h('span', { class: 'note-marker', 'data-marker': kind }, item.prefix.slice(item.indent.length));
        if (item.task !== undefined) {
          const from = offset;
          mark.append(h('input', {
            type: 'checkbox', tabindex: -1, checked: item.task, 'data-no-drag': '',
            onPointerdown: (event) => event.preventDefault(),
            onClick: () => {
              const start = input.selectionStart, end = input.selectionEnd;
              editRange(input, from, from + item.prefix.length, markdownListItem(toggleTask(line, 0)).prefix);
              input.setSelectionRange(start, end);
            },
          }));
        }
        fragment.append(item.indent, mark);
      }
      fragment.append(text);
      if (i < lines.length - 1) fragment.append('\n');
      offset += line.length + 1;
    }
    mirror.replaceChildren(fragment);
    syncMirror();
    syncSelection();
  }

  function setSource(next, start, end = start, notify = true) {
    source = next;
    model = parse(source);
    if (input.value !== model.text) input.value = model.text;
    input.setSelectionRange(start, end);
    if (notify) {
      internal = true;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      internal = false;
    }
    paint();
  }

  const snapshot = () => ({ source, start: input.selectionStart, end: input.selectionEnd });
  function remember(old, merge = false) {
    if (!ownHistory) return;
    if (!merge) undo.push(old);
    if (undo.length > 80) undo.shift();
    redo.length = 0;
  }

  function history(backwards) {
    const from = backwards ? undo : redo;
    const next = from.pop();
    if (!next) return;
    (backwards ? redo : undo).push(snapshot());
    selectionSnapshot = undefined;
    setSource(next.source, next.start, next.end);
  }

  input.addEventListener('beforeinput', (event) => {
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      if (ownHistory) {
        event.preventDefault();
        history(event.inputType === 'historyUndo');
      }
    } else previousSelection = [input.selectionStart, input.selectionEnd];
  }, { signal });
  input.addEventListener('input', (event) => {
    if (internal || input.value === model.text) return;
    if (raw && !note) { source = input.value; model = parse(source); paint(); return; }
    const start = input.selectionStart, end = input.selectionEnd;
    const [from, to, addition] = changedRange(model.text, input.value, previousSelection);
    const typed = raw ? input.value : model.replace(from, to, addition);
    const updated = note && event.inputType?.startsWith('delete') ? renumberAfterListDeletion(source, typed) : typed;
    const after = parse(updated);
    const delta = after.text.length - input.value.length;
    const now = Date.now();
    const merge = event.inputType === 'insertText' && from === to && !addition.includes('\n')
      && selectionSnapshot?.cursor === from && now - selectionSnapshot.time < 650;
    remember({ source, start: from, end: to }, merge);
    selectionSnapshot = event.inputType === 'insertText' && from === to ? { cursor: start + delta, time: now } : undefined;
    previousSelection = undefined;
    source = updated;
    model = after;
    if (delta || input.value !== after.text) {
      const adjust = (offset) => clamp(updated !== typed ? listSelectionOffset(input.value, after.text, offset) : offset + delta, 0, after.text.length);
      const low = adjust(start), high = adjust(end);
      input.value = after.text;
      input.setSelectionRange(low, high);
    }
    paint();
  }, { capture: true, signal });
  input.addEventListener('keydown', (event) => {
    if (!ownHistory || event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    history(key === 'z' && !event.shiftKey);
  }, { capture: true, signal });
  const stopSpell = bus.on('spell:state', paint);
  input.addEventListener('scroll', syncMirror, { signal });
  input.addEventListener('select', syncSelection, { signal });
  input.addEventListener('selectionchange', syncSelection, { signal });
  let mirrorFrame = 0;
  const observer = new ResizeObserver(() => {
    if (!mirrorFrame) mirrorFrame = requestAnimationFrame(() => {
      mirrorFrame = 0;
      syncMirror();
    });
  });
  observer.observe(input);
  const initial = Math.min(model.text.length, input.selectionStart);
  setSource(source, initial, Math.min(model.text.length, input.selectionEnd), false);

  return {
    get source() { return source; },
    sourceRange: (from, to) => model.slice(from, to),
    selectedSource: () => model.slice(input.selectionStart, input.selectionEnd),
    selectedAlignment: () => model.alignment(input.selectionStart, input.selectionEnd),
    toggleCase() {
      const start = input.selectionStart;
      const next = model.toggleCase(start, input.selectionEnd);
      if (next.source === source) return;
      remember(snapshot());
      selectionSnapshot = undefined;
      setSource(next.source, start, next.end);
    },
    format(patch) {
      const start = input.selectionStart, end = input.selectionEnd;
      const next = patch.align
        ? model.align(...selectedLines(model.text, start, end), patch.align)
        : model.format(start, end, patch);
      if (next === source) return;
      remember(snapshot());
      selectionSnapshot = undefined;
      setSource(next, start, end);
    },
    dispose() {
      stopSpell();
      if (selectedRange) highlight.delete(selectedRange);
      observer.disconnect();
      cancelAnimationFrame(mirrorFrame);
      events.abort();
      surface.remove();
    },
  };
}
