import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { newBoard, parseBoard, serializeBoard, setBoardCodec } from '../ui/js/core/format.js';

const directory = resolve(process.argv[2] || 'target/board-wasm');
const module = await import(pathToFileURL(join(directory, 'tela_format.js')));
await module.default({ module_or_path: await readFile(join(directory, 'tela_format_bg.wasm')) });

let reads = 0, writes = 0;
const codec = {
  scanBoard(text) { reads++; return module.scanBoard(text); },
  assembleBoard(...args) { writes++; return module.assembleBoard(...args); },
};

function inspect(text, backend) {
  setBoardCodec(backend);
  const positions = [];
  const board = parseBoard(text, (_, first, last, index) => positions.push([first, last, index]));
  return { board, positions };
}

const board = {
  ...newBoard('Revisão: "🎨"'),
  id: 'b_demo',
  created: '2026-11-27T12:00:00.000Z',
  intro: 'Referência [[Tópicos]]',
  meta: { custom: '007', enabled: true, threshold: -13.5 },
  cards: [
    { id: 'c_note', type: 'note', x: -1.5, y: 22.4, w: 200, h: 144,
      body: '9. Primeiro\r\n:::: card id=texto\r\n10. Segundo\r\n\r\n',
      props: { source: 'A "B" \\ C', enabled: true, empty: '', disabled: false } },
    { id: 'c_ext', type: 'plugin-example', x: 0, y: 0, w: 280, h: 96,
      body: 'Conteúdo 😀', props: { 'custom-key': 'https://example.org/?query=1' } },
  ],
};
const canonical = serializeBoard(board);
const fixtures = [
  canonical,
  '\uFEFF' + canonical.replaceAll('\n', '\r\n'),
  canonical.replaceAll('\n', '\r'),
  canonical + '::: card id=tail type=note\nsem fechamento\n',
  canonical + '::: card id=tail\n',
  canonical + '::: card id=tail',
  canonical + '::: card id=tail type=text',
  canonical + '::: card id=tail type=text\u2028quebra\n:::\n',
  canonical + '::: card \u2028id=tail type=text\nquebra\n:::\n',
  '---\nid: b_2\ncreated: fixed\ntitle: "42"\n---\nPrefácio\n# Título real\nPosfácio\n::: card id="c com espaço" type=note y=garbage\nabc\n:::\n',
  '---\nid: b_3\ncreated: fixed\n---resto\n::: card id=c1 type=plugin-code\n',
];
for (const text of fixtures) {
  const expected = inspect(text);
  assert.deepEqual(inspect(text, codec), expected);
  setBoardCodec(undefined);
  const saved = serializeBoard(expected.board);
  setBoardCodec(codec);
  assert.equal(serializeBoard(expected.board), saved);
  assert.deepEqual(inspect(saved, codec), inspect(saved));
}

// The writer must match JS rounding, quoting and fence selection before
// canonicalization, including props introduced by local plugins.
setBoardCodec(codec);
assert.equal(serializeBoard(board), canonical);
assert.equal(reads, fixtures.length * 2);
assert.equal(writes, fixtures.length + 1);

// Surrogate code units that UTF-8 cannot carry still use the JS codec.
const illFormed = canonical.replace('Conteúdo 😀', 'Lone \ud800 unit');
const previousReads = reads;
assert.deepEqual(inspect(illFormed, codec), inspect(illFormed));
assert.equal(reads, previousReads);

const failing = {
  scanBoard() { throw new Error('probe'); },
  assembleBoard() { throw new Error('probe'); },
};
assert.deepEqual(inspect(canonical, failing), inspect(canonical));
setBoardCodec(failing);
assert.equal(serializeBoard(board), canonical);
console.log('Ida e volta JS ↔ WebAssembly, linhas, Markdown legado e fallback validados.');
