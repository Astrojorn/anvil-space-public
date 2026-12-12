import { api, searchLocation } from './api.js';
import { parseBoard, parseDoc } from './format.js';
import { isSyncedPath } from './groups.js';
import { renderMarkdown, renderTextLines, renderTextWithTables } from './markdown.js';
import { parseTable } from './table.js';
import { createPageResolver } from './page-references.js';
import * as W from './workspace.js';

const cardRenderers = {
  note: renderMarkdown, text: renderTextWithTables, title: renderTextLines,
  todo: renderTextLines, frame: renderTextLines, quote: renderTextLines,
  table: (body) => parseTable(body)?.rows.map(({ cells }) =>
    cells.map((cell) => '<p>' + renderTextLines(cell) + '</p>').join('')).join('') || '',
};
const block = 'p, li, blockquote, td, th, h1, h2, h3, h4, h5, h6';

export async function findBacklinks(target, signal) {
  const root = W.ws.root;
  const active = () => !signal.aborted && W.ws.root === root;
  await W.flushBoardTasks();
  await W.flush();
  if (!active()) return [];
  const [pages, files] = await Promise.all([W.listBoards(), api.linkSources()]);
  const resolve = createPageResolver(pages);
  const byPath = new Map(pages.map((page) => [W.boardDir(page.path), page]));
  const targetKey = W.boardDir(target);
  const template = document.createElement('template');

  function match(body, path, sourceId, render) {
    if (!body.includes('[[')) return null;
    template.innerHTML = render(body);
    const anchors = [...template.content.querySelectorAll('a[data-wiki]')];
    const linkIndex = anchors.findIndex((anchor) => {
      const matches = resolve(anchor.dataset.wiki, path, sourceId);
      return matches.length === 1 && W.boardDir(matches[0].path) === targetKey;
    });
    if (linkIndex < 0) return null;
    const anchor = anchors[linkIndex];
    const name = anchor.textContent.trim();
    const text = (anchor.closest(block) || template.content).textContent.replace(/\s+/g, ' ').trim();
    const start = Math.max(0, text.indexOf(name) - 55);
    return { linkIndex, name, excerpt: `${start ? '…' : ''}${text.slice(start, start + 170)}${text.length - start > 170 ? '…' : ''}` };
  }

  async function scan(file) {
    const { board: path, kind, name } = searchLocation(file);
    const page = byPath.get(W.boardDir(path));
    const synced = isSyncedPath(path);
    if (!page && !synced) return [];
    try {
      const contents = await api.readText(file);
      if (!active()) return [];
      const shared = synced ? parseBoard(kind === 'page' ? contents : await api.readText(W.boardFile(path))) : null;
      const title = page?.title || shared.title;
      const sourceId = shared?.meta.syncSourceId;
      if (kind === 'document') {
        const doc = parseDoc(contents);
        const found = match(doc.text, path, sourceId, renderMarkdown);
        return found ? [{ ...found, kind, path, file, title: doc.title || name, pageTitle: title }] : [];
      }
      const board = shared || parseBoard(contents);
      const results = [];
      for (const [cardIndex, card] of board.cards.entries()) {
        const render = Object.hasOwn(cardRenderers, card.type) && cardRenderers[card.type];
        const found = render && match(card.body, path, sourceId, render);
        if (found) results.push({ ...found, kind: 'card', path, cardId: card.id, cardIndex, cardType: card.type, pageTitle: title });
      }
      return results;
    } catch {
      // O arquivo pode ter sido movido ou removido durante a busca.
      return [];
    }
  }

  const results = [];
  for (let i = 0; active() && i < files.length; i += 8) {
    for (const matches of await Promise.all(files.slice(i, i + 8).map(scan))) results.push(...matches);
  }
  return results.sort((a, b) => a.pageTitle.localeCompare(b.pageTitle, 'pt-BR') || W.boardDir(a.path).localeCompare(W.boardDir(b.path)));
}
