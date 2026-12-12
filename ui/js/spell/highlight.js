const KEY = 'erro-ortografico';

export const highlightSupported = () => Boolean(globalThis.CSS?.highlights && globalThis.Highlight);

export function showSpellRanges(ranges) {
  if (!highlightSupported()) return;
  if (!ranges.length) CSS.highlights.delete(KEY);
  else {
    const highlight = new Highlight();
    for (const range of ranges) highlight.add(range);
    CSS.highlights.set(KEY, highlight);
  }
}

export function textRuns(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const runs = [];
  let offset = 0;
  for (let node; (node = walker.nextNode());) {
    if (!node.length) continue;
    runs.push({ node, start: offset, end: offset + node.length,
      skipped: Boolean(node.parentElement.closest('code, pre, a, [data-wiki], .note-marker, .placeholder, [hidden]')) });
    offset += node.length;
  }
  return runs;
}

export function wordRange(runs, start, end) {
  const first = runs.find((entry) => start < entry.end);
  const last = runs.find((entry) => end <= entry.end);
  if (!first || !last || first.skipped || last.skipped) return null;
  const range = new Range();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range;
}
