import { contactsInBoard, isSyncedPath } from './groups.js';
import { parseBoard } from './format.js';
import { tagEntries } from './tags.js';

const marker = (card) => card.type === 'tag' || card.type === 'rating';
const labelOf = (card) => card.type === 'rating' ? '★ ' + card.body + '/5'
  : (card.type === 'tag' ? tagEntries(card.body).join(' · ') : card.body.trim().replace(/\s+/g, ' ')).slice(0, 140);

export function blockSearch(path, text, query, { block, contextual, suggestions }, limit) {
  const synced = isSyncedPath(path.split('/'));
  if (!block && (!contextual || (!synced && !/(?:type=tag|type=rating|context=true|groupId=|contactId=)/.test(text)))) return null;
  const ranges = [];
  const { cards } = parseBoard(text, (card, first, last) => ranges.push({ card, first, last }));
  const byId = new Map(cards.map((card) => [card.id, card]));
  const graph = new Map();
  const add = (from, to) => {
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push(to);
  };
  if (!suggestions) {
    const groups = new Map();
    for (const card of cards) {
      if (card.type === 'arrow') continue;
      const group = synced ? '' : card.props.groupId;
      if (!synced && !group) continue;
      const previous = groups.get(group);
      if (previous) { add(previous, card); add(card, previous); }
      groups.set(group, card);
    }
    for (const [a, b] of contactsInBoard(cards)) { add(a, b); add(b, a); }
  }
  for (const { type, props } of suggestions ? [] : cards) {
    if (type !== 'arrow') continue;
    const from = byId.get(props.from), to = byId.get(props.to);
    if (!from || !to || from === to || !(props.context === 'true' || marker(from) || marker(to))) continue;
    add(from, to);
    add(to, from);
  }
  function hit(card, line, text) {
    const result = { path, line, text };
    if (!card) return result;
    result.cardId = card.id;
    if (suggestions || !graph.has(card)) return result;
    const seen = new Set([card]), queue = [card], context = new Set();
    for (let at = 0; at < queue.length && queue.length < 32 && context.size < 8; at++) {
      for (const next of graph.get(queue[at]) || []) {
        if (seen.has(next)) continue;
        seen.add(next);
        const label = labelOf(next);
        if (label) context.add(label);
        queue.push(next);
        if (queue.length >= 32 || context.size >= 8) break;
      }
    }
    return { ...result, context: [...context] };
  }
  const results = [];
  if (block) {
    const term = query.replace(/^[#@★⭐]+/u, '').trim();
    for (const { card, first } of ranges) {
      if (block === 'rating' && card.type === 'rating') {
        const value = card.body.trim();
        if (/^[0-5]$/.test(value) && (!term || value === term)) results.push(hit(card, first, labelOf(card)));
      } else if (card.type === 'tag' && block !== 'rating') {
        for (const value of tagEntries(card.body)) {
          if (value.startsWith(block === 'tag' ? '#' : '@') && value.toLowerCase().includes(term)) {
            results.push(hit(card, first, value));
            if (!suggestions && results.length >= limit) return results;
          }
        }
      }
      if (!suggestions && results.length >= limit) break;
    }
  } else {
    let index = 0;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length && results.length < limit; i++) {
      if (!lines[i].toLowerCase().includes(query)) continue;
      const line = i + 1;
      while (ranges[index]?.last < line) index++;
      const entry = ranges[index];
      results.push(hit(entry?.first <= line ? entry.card : null, line, lines[i].trim().slice(0, 200)));
    }
  }
  return results;
}
