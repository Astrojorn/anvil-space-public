import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachedCardIds, findCardSnap, findVerticalInsertion, limitCardGrowth, planDropInsertion, planTaskInsertion } from '../ui/js/core/layout.js';
import { openingView } from '../ui/js/core/opening-view.js';

const card = (id, x, y, w, h, type = 'todo') => ({ id, type, x, y, w, h });
const moves = (insertion) => insertion.moves.map(({ card, y }) => [card.id, y]);

test('expansão para no primeiro contato, inclusive ao crescer na diagonal', () => {
  const source = card('db', 10, 20, 100, 80, 'database');
  const obstacle = card('note', 150, 130, 100, 100, 'note');
  assert.deepEqual(limitCardGrowth(source, { w: 200, h: 140 }, [source, obstacle]),
    { w: 150, h: 110, blocked: true });
  assert.deepEqual(limitCardGrowth(source, { w: 200, h: 90 }, [source, obstacle]),
    { w: 200, h: 90, blocked: false });
  const touching = card('border', 110, 50, 70, 70);
  assert.deepEqual(limitCardGrowth(source, { w: 200, h: 140 }, [source, touching]),
    { w: 100, h: 80, blocked: true });
});

test('a abertura em 100% centraliza a região mais densa apesar de cards distantes', () => {
  const cards = [
    card('A', 100, 120, 140, 100),
    card('B', 300, 205, 160, 100),
    card('C', 180, 310, 180, 120),
    card('D', -4700, 3100, 300, 240),
    card('E', 6000, -4500, 300, 240),
    card('F', -5000, -5000, 10000, 10000, 'frame'),
  ];
  assert.deepEqual(openingView(cards, { width: 800, height: 600 }), { zoom: 1, x: 120, y: 25 });
});

test('a abertura posiciona o banner mais alto perto do topo e centraliza a imagem', () => {
  const cards = [card('A', 20, 450, 300, 210, 'banner'), card('B', -800, -340, 320, 230, 'banner')];
  assert.deepEqual(openingView(cards, { width: 1000, height: 700 }), { zoom: 1, x: 1140, y: 348 });
  assert.deepEqual(openingView([], { width: 1000, height: 700 }), { zoom: 1, x: 72, y: 72 });
});

test('insere a cópia abaixo e abre espaço em toda a sequência', () => {
  const source = card('A', -20, 10, 240, 96);
  const next = card('B', -20, 106, 240, 48);
  const third = card('C', -20, 166, 240, 80, 'note');
  const adjacent = card('D', 220, 106, 180, 60);
  const distant = card('E', -20, 400, 240, 60);
  const frame = card('F', -50, 80, 600, 400, 'frame');
  const arrow = card('G', -20, 115, 240, 90, 'arrow');
  const insertion = planTaskInsertion(source, [distant, source, third, adjacent, next, frame, arrow]);
  assert.deepEqual([insertion.x, insertion.y], [-20, 106]);
  assert.deepEqual(moves(insertion), [['B', 202], ['C', 262]]);
  assert.equal(next.y, 106);
});

test('um espaço com altura suficiente interrompe o deslocamento', () => {
  const source = card('A', 12, 16, 120, 48);
  const alignedAfterGap = card('B', 12, 112, 120, 96);
  const insertion = planTaskInsertion(source, [source, alignedAfterGap]);
  assert.deepEqual([insertion.x, insertion.y], [12, 64]);
  assert.deepEqual(moves(insertion), []);
});

test('um card travado interrompe o arraste em sequência e protege sua posição em inserções', () => {
  const source = card('A', 0, 0, 120, 60);
  const locked = { ...card('B', 0, 60, 120, 60), props: { locked: 'true' } };
  const next = card('C', 0, 120, 120, 60);
  assert.deepEqual(attachedCardIds([source, locked, next], ['A']), new Set(['A']));
  assert.equal(planDropInsertion({ ...source, y: 60 }, [locked, next]), null);
  assert.deepEqual(planTaskInsertion(source, [next, source, locked]), { x: 0, y: 180, moves: [] });
});

test('dois cards lado a lado podem descer juntos sem mudar de ordem', () => {
  const source = card('A', 0, 0, 200, 80);
  const left = card('B', 0, 80, 90, 32);
  const right = card('C', 110, 80, 90, 64);
  const leftBelow = card('D', 0, 112, 90, 32);
  const rightBelow = card('E', 110, 144, 90, 64);
  assert.deepEqual(moves(planTaskInsertion(source, [left, right, leftBelow, rightBelow])),
    [['B', 160], ['C', 160], ['D', 192], ['E', 224]]);
});

test('alinha bordas e encaixa o card abaixo mesmo fora da grade', () => {
  const target = card('A', 100, 100, 120, 75);
  const moving = card('B', 104, 181, 100, 40);
  const snap = findCardSnap(moving, [target], 1);
  assert.deepEqual(snap.x, { offset: -4, at: 100, target });
  assert.deepEqual(snap.y, { offset: -6, at: 175, target });
});

test('encaixa nas laterais e alinha pelo centro quando ele é o ponto mais próximo', () => {
  const target = card('A', 100, 100, 120, 80);
  const moving = card('B', 226, 122, 80, 40);
  const snap = findCardSnap(moving, [target], 1);
  assert.deepEqual(snap.x, { offset: -6, at: 220, target });
  assert.deepEqual(snap.y, { offset: -2, at: 140, target });
});

test('a distância de encaixe é medida na tela e ignora cards distantes', () => {
  const target = card('A', 100, 100, 120, 75);
  const moving = card('B', 106, 181, 120, 40);
  assert.deepEqual(findCardSnap(moving, [target], 2), { x: null, y: null });
  const distant = { ...moving, y: 400 };
  assert.deepEqual(findCardSnap(distant, [target], 1), { x: null, y: null });
});

test('arrastar o topo inclui vários cards abaixo em sequência', () => {
  const top = card('A', 0, 0, 120, 60);
  const middle = card('B', 0, 60, 140, 50);
  const bottom = card('C', 10, 110, 110, 60, 'note');
  const distant = card('D', 0, 171, 110, 60);
  assert.deepEqual(attachedCardIds([bottom, distant, middle, top], ['A']), new Set(['A', 'B', 'C']));
  assert.deepEqual(attachedCardIds([bottom, distant, middle, top], ['B']), new Set(['B', 'C']));
});

test('arrastar da esquerda percorre a linha e os descendentes de cada encaixe', () => {
  const left = card('A', 0, 0, 100, 100, 'note');
  const middle = card('B', 100, 0, 100, 100, 'board');
  const right = card('C', 200, 0, 100, 100, 'note');
  const branch = card('D', 205, 100, 100, 70);
  const above = card('E', 212, -100, 100, 100);
  assert.deepEqual(attachedCardIds([branch, above, right, middle, left], ['A']), new Set(['A', 'B', 'C', 'D']));
  assert.deepEqual(attachedCardIds([branch, above, right, middle, left], ['B']), new Set(['B', 'C', 'D']));
});

test('contato de canto, quadros e setas ficam fora da sequência automática', () => {
  const anchor = card('A', 0, 0, 100, 100);
  const corner = card('B', 100, 100, 100, 100);
  const frame = card('C', 0, 100, 100, 100, 'frame');
  const arrow = card('D', 100, 0, 100, 100, 'arrow');
  assert.deepEqual(attachedCardIds([anchor, corner, frame, arrow], ['A']), new Set(['A']));
});

test('um espaço horizontal ou vertical interrompe a sequência', () => {
  const anchor = card('A', 0, 0, 100, 100);
  const below = card('B', 0, 100.01, 100, 100);
  const right = card('C', 100.01, 0, 100, 100);
  assert.deepEqual(attachedCardIds([anchor, below, right], ['A']), new Set(['A']));
});

test('um encaixe continua válido com coordenadas fracionárias', () => {
  const anchor = card('A', 0, 0.1, 100, 80.2);
  const below = card('B', 0, 80.3, 100, 100);
  assert.deepEqual(attachedCardIds([anchor, below], ['A']), new Set(['A', 'B']));
});

test('soltar no meio ocupa o espaço disponível e desloca só os cards necessários', () => {
  const upper = card('A', 100, 80, 120, 72);
  const lower = card('B', 100, 180, 120, 60);
  const next = card('C', 100, 240, 120, 65);
  const distant = card('D', 100, 340, 120, 72);
  const neighbor = card('E', 220, 170, 120, 90);
  const moving = card('F', 100, 135, 120, 60, 'note');
  const targets = [next, upper, distant, lower, neighbor];
  const slot = findVerticalInsertion(moving, targets, 170, null, 1);
  assert.deepEqual(slot, { y: 152, upper, lower });
  assert.deepEqual(moves({ moves: planDropInsertion({ ...moving, y: slot.y }, targets) }), [['B', 212], ['C', 272]]);
});

test('a guia entre cards colados permite inserir mesmo segurando o card longe da guia', () => {
  const upper = card('A', 100, 50, 120, 60);
  const lower = card('B', 100, 110, 120, 60);
  const moving = card('C', 100, 110, 120, 72);
  const guide = { at: 110, target: lower };
  assert.deepEqual(findVerticalInsertion(moving, [upper, lower], 150, guide, 1), { y: 110, upper, lower });
  assert.deepEqual(planDropInsertion(moving, [upper, lower]), [{ card: lower, y: 182 }]);
});

test('pegar uma guia fora da coluna ou um espaço que já cabe não desloca cards', () => {
  const upper = card('A', 100, 50, 120, 60);
  const lower = card('B', 100, 190, 120, 60);
  const neighbor = card('C', 250, 110, 120, 90);
  const moving = card('D', 100, 110, 120, 72);
  assert.equal(findVerticalInsertion(moving, [upper, lower], 140, null, 1), null);
  assert.equal(findVerticalInsertion(moving, [upper, neighbor], 150, { at: 110, target: neighbor }, 1), null);
  assert.equal(findVerticalInsertion(moving, [upper], 110, { at: 110, target: upper }, 1), null);
});

test('alinhar as bordas inferiores do card arrastado e do superior não insere no meio', () => {
  const upper = card('A', 100, 50, 120, 60);
  const lower = card('B', 100, 120, 120, 60);
  const moving = card('C', 100, 70, 120, 40);
  assert.equal(findVerticalInsertion(moving, [upper, lower], 90, { at: 110, target: upper }, 1), null);
});

test('uma coluna longa descarta bloqueadores passados sem mudar o encaixe', () => {
  const inserted = { x: 12, y: 12, w: 100, h: 14 };
  const targets = Array.from({ length: 2000 }, (_, i) => ({
    id: 'stack-' + i, type: 'note', x: 12, y: 12 + i * 14, w: 100, h: 14,
  }));
  const moves = planDropInsertion(inserted, targets);
  assert.equal(moves.length, targets.length);
  for (let i = 0; i < targets.length; i++) {
    assert.equal(moves[i].card, targets[i]);
    assert.equal(moves[i].y, targets[i].y + 14);
  }
});
