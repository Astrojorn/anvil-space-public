// Teste do formato .md — roda com: node tests/format.test.mjs
import assert from 'node:assert/strict';
import { parseBoard, serializeBoard, newBoard, parseFrontmatter, parseDoc, serializeDoc, parseWorkspace, serializeWorkspace, logHeader, logLine, slugify } from '../ui/js/core/format.js';
import { formatInlineSelection, inlineSelectionRange, inlineUrl, readInlineSelection, selectionInlineStyles } from '../ui/js/core/inline-format.js';
import { renderInline, renderMarkdown } from '../ui/js/core/markdown.js';
import { editorSource } from '../ui/js/core/editor-source.js';
import { branchEnd, documentPreset, newTopic, outlineCode, outlineParent, parseOutline, pastedOutline, relocateOutlineBranch, serializeOutline } from '../ui/js/core/outliner.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('ida e volta preserva tudo', () => {
  const b = newBoard('tarefas');
  b.intro = 'Texto livre do usuário.\nSegunda linha.';
  b.meta = { custom: 'valor' };
  b.cards = [
    { id: 'c_1', type: 'text', x: 480, y: 120, w: 260, h: 60, props: { size: 'l' }, body: 'tasks' },
    { id: 'c_2', type: 'todo', x: 480, y: 200, w: 260, h: 80, props: { checked: 'true', color: 'green' }, body: 'criar meu app pkms // zettelkasten' },
    { id: 'c_3', type: 'note', x: 10, y: 20, w: 300, h: 200, props: {}, body: '# Título\n\n- [ ] item\n\ncódigo:\n```js\nlet a = 1;\n```' },
    { id: 'a_1', type: 'arrow', x: 0, y: 0, w: 0, h: 0, props: { from: 'c_1', to: 'c_2' }, body: '' },
  ];
  const text = serializeBoard(b);
  const p = parseBoard(text);
  assert.equal(p.id, b.id);
  assert.equal(p.title, 'tarefas');
  assert.equal(p.intro, b.intro);
  assert.equal(p.meta.custom, 'valor');
  assert.equal(p.cards.length, 4);
  for (let i = 0; i < 4; i++) assert.deepEqual(p.cards[i], b.cards[i], `card ${i}`);
  // idempotente
  assert.equal(serializeBoard(p), text);
});

t('corpo com ::: dentro usa cerca maior', () => {
  const b = newBoard('x');
  b.cards = [{ id: 'c_1', type: 'note', x: 0, y: 0, w: 100, h: 100, props: {}, body: 'antes\n:::\nmeio\n::: card id=fake type=note\ndepois' }];
  const text = serializeBoard(b);
  assert.match(text, /^:::: card /m);
  const p = parseBoard(text);
  assert.equal(p.cards.length, 1);
  assert.equal(p.cards[0].body, b.cards[0].body);
});

t('atributos com espaços e aspas', () => {
  const b = newBoard('x');
  b.cards = [{ id: 'c_1', type: 'link', x: 1, y: 2, w: 3, h: 4, props: { url: 'https://a.com/?q=1 2', title: 'olá "mundo"' }, body: '' }];
  const p = parseBoard(serializeBoard(b));
  assert.deepEqual(p.cards[0].props, b.cards[0].props);
});

t('card editado à mão (sem aspas, sem id, CRLF) é tolerado', () => {
  const txt = '---\r\ntela: 1\r\nkind: board\r\ntitle: Manual\r\n---\r\n\r\n::: card type=note x=10 y=20\r\nolá\r\n:::\r\n';
  const p = parseBoard(txt);
  assert.equal(p.title, 'Manual');
  assert.equal(p.cards.length, 1);
  assert.equal(p.cards[0].type, 'note');
  assert.equal(p.cards[0].x, 10);
  assert.equal(p.cards[0].w, 0);
  assert.equal(p.cards[0].body, 'olá');
  assert.match(p.cards[0].id, /^c_/);
});

t('arquivo sem frontmatter e card sem fechamento não quebram', () => {
  const p = parseBoard('::: card id=c_9 type=note x=1 y=1 w=1 h=1\nsem fim');
  assert.equal(p.cards.length, 1);
  assert.equal(p.cards[0].body, 'sem fim');
  assert.equal(parseBoard('').cards.length, 0);
});

t('título com caracteres especiais no frontmatter', () => {
  const b = newBoard('Ideias: 2026 # "teste"');
  const p = parseBoard(serializeBoard(b));
  assert.equal(p.title, 'Ideias: 2026 # "teste"');
  const b2 = newBoard('123');
  assert.equal(parseBoard(serializeBoard(b2)).title, '123');
});

t('doc e workspace', () => {
  const d = parseDoc(serializeDoc({ title: 'Ideias', text: '# Oi\n\ncorpo' }));
  assert.equal(d.title, 'Ideias');
  assert.equal(d.text, '# Oi\n\ncorpo');
  const w = parseWorkspace(serializeWorkspace({ name: 'Meu espaço', grid: 20, snap: true, theme: 'dark' }));
  assert.deepEqual(w, { name: 'Meu espaço', grid: 20, snap: true, theme: 'dark' });
});

t('log e slug', () => {
  assert.match(logHeader('2026-11-22'), /kind: log/);
  assert.equal(logLine('03:40:12', 'info', 'a\nb'), '- 03:40:12 `info` a ⏎ b\n');
  assert.equal(slugify('Ação & Ideias!'), 'acao-ideias');
  assert.equal(slugify('???'), 'sem-nome');
});

t('formatação preserva prefixos de listas e rótulos de links', () => {
  const url = inlineUrl('example.com/?q=(lista)&b=2', true);
  const options = { color: '#102030', background: '#f0e0d0', bold: true, italic: true, url };
  const src = formatInlineSelection('- [x] [coisa]\n- outra', options);
  assert.match(src, /^- \[x\] <span/);
  assert.deepEqual(readInlineSelection(src.split('\n')[0].slice(6)), { text: '[coisa]', ...options });
  assert.match(renderMarkdown(src), /<li class="task done">/);
  assert.match(renderMarkdown(src), /href="https:\/\/example.com\/\?q=%28lista%29&amp;b=2"[^>]+>\[coisa\]<\/a>/);
});

t('formatação escapa HTML, preserva código e restringe estilos e protocolos', () => {
  const html = renderInline('<img src=x onerror=alert(1)> <span style="position:fixed">fora</span> [link](javascript:alert) `<span style="color:#ffffff">código</span>`');
  assert.doesNotMatch(html, /<(?:img|a)\b|<span style="position/);
  assert.match(html, /<code>&lt;span/);
  assert.equal(inlineUrl('javascript:alert(1)', true), '');
  assert.equal(renderInline('<span style="color:#ff0000">um <span style="font-weight:700">dois</span></span>'),
    '<span style="color:#ff0000">um <span style="font-weight:700">dois</span></span>');
});

t('cores hexadecimais completas aparecem no texto sem alterar links nem atributos', () => {
  assert.match(renderInline('Cor #aB3 e #ff0011'), /color:#aB3.*color:#ff0011/);
  assert.equal(renderInline('Nome#abc #12345 #abc-no'), 'Nome#abc #12345 #abc-no');
  assert.match(renderInline('[#246](https://example.com/#abc)'), /href="https:\/\/example.com\/#abc".*color:#246/);
});

t('edição visual preserva Markdown ao alterar seleções dentro e fora da formatação', () => {
  const src = 'A <span style="color:#123456">[água](https://example.com)</span> B\n**forte**';
  const model = editorSource(src);
  assert.equal(model.text, 'A água B\nforte');
  assert.equal(model.slice(0, Infinity), src);
  assert.equal(model.replace(3, 3, '['), 'A <span style="color:#123456">[á\\[gua](https://example.com)</span> B\n**forte**');
  assert.equal(model.replace(0, 3, 'O '), 'O <span style="color:#123456">[gua](https://example.com)</span> B\n**forte**');
  assert.equal(editorSource('```txt\n<span style="color:#123456">íntegro</span>\n```').text,
    '```txt\n<span style="color:#123456">íntegro</span>\n```');
});

t('alinhar parágrafos preserva as demais linhas e suas formatações', () => {
  const source = editorSource('Primeira\n**Linha** do meio\nÚltima');
  const start = source.text.indexOf('Linha');
  const end = source.text.indexOf('\n', start);
  const aligned = source.align(start, end, 'center');
  assert.equal(aligned, 'Primeira\n<span style="text-align:center">**Linha** do meio</span>\nÚltima');
  const model = editorSource(aligned);
  assert.equal(model.text, source.text);
  assert.equal(model.alignment(start, end), 'center');
  assert.equal(model.format(start, start + 'Linha'.length, { italic: true }),
    'Primeira\n<span style="text-align:center"><span style="font-weight:700;font-style:italic">Linha</span> do meio</span>\nÚltima');
  assert.match(renderMarkdown(aligned), /Primeira<span class="text-aligned-line" data-text-align="center"><strong>Linha<\/strong> do meio<\/span>Última/);
});

t('aplicar cor ou link preserva os outros estilos de cada linha', () => {
  const original = '<span style="color:#abcdef">[um](https://example.com/antigo)</span>\n**dois**';
  const styles = selectionInlineStyles(original);
  assert.equal(styles.color, null);
  assert.equal(styles.bold, null);
  const changed = formatInlineSelection(original, { url: 'https://example.com/novo' });
  assert.equal(changed, '<span style="color:#abcdef">[um](https://example.com/novo)</span>\n<span style="font-weight:700">[dois](https://example.com/novo)</span>');
  assert.equal(formatInlineSelection(changed, { url: undefined }),
    '<span style="color:#abcdef">um</span>\n<span style="font-weight:700">dois</span>');
  const src = 'Antes ' + original;
  const wordStart = src.indexOf('[um]') + 1;
  assert.equal(src.slice(...inlineSelectionRange(src, wordStart, wordStart + 2)), original.split('\n')[0]);
});

t('outliner preserva Markdown legado e distingue os subtópicos de código', () => {
  const text = '# Plano\n\n- Prioridade\n    - Tarefa filha\n- Revisão\n\n~~~md\n- exemplo dentro do código\n~~~';
  const rows = parseOutline(text);
  assert.equal(serializeOutline(rows), text);
  const bullets = rows.filter((row) => row.marker);
  assert.deepEqual(bullets.map(({ depth, text: topic }) => [depth, topic]), [
    [0, 'Prioridade'], [1, 'Tarefa filha'], [0, 'Revisão'],
  ]);
  const parent = rows.indexOf(bullets[0]);
  assert.equal(branchEnd(rows, parent), parent + 2);
  bullets[1].text = 'Tarefa filha editada';
  assert.equal(serializeOutline(rows), text.replace('Tarefa filha', 'Tarefa filha editada'));
});

t('código de subtópicos preserva linhas internas e irmãos no Markdown', () => {
  const input = [newTopic(0, 'Pai'), newTopic(1, '~~~js\n- dentro\n\nlet x = 1;\n~~~'), newTopic(0, 'Irmão')];
  const source = serializeOutline(input);
  const parsed = parseOutline(source);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[1].depth, 1);
  assert.equal(outlineCode(parsed[1].text).text, '- dentro\n\nlet x = 1;');
  assert.equal(serializeOutline(parsed), source);
});

t('presets do Documento respondem à janela e têm as referências 2K esperadas', () => {
  const large = { width: 2560, height: 1360 };
  assert.deepEqual(documentPreset('compact', large), { w: 520, h: 384 });
  assert.deepEqual(documentPreset('standard', large), { w: 790, h: 920 });
  assert.deepEqual(documentPreset('wide', large), { w: 1080, h: 1160 });
  const small = { width: 850, height: 520 };
  const middle = documentPreset('standard', small);
  const biggest = documentPreset('wide', small);
  assert.ok(biggest.w > middle.w && biggest.h > middle.h && biggest.h < small.height);
});

t('colagem no outliner cria tópicos por parágrafo e mantém listas aninhadas', () => {
  assert.deepEqual(pastedOutline('Primeiro\n\nSegundo\n\nTerceiro\n').map(({ text }) => text),
    ['Primeiro', 'Segundo', 'Terceiro']);
  assert.deepEqual(pastedOutline('Um\r\nDois\r\n').map(({ text }) => text), ['Um', 'Dois']);
  assert.deepEqual(pastedOutline('- Pai\n    - Filho\n- Irmão').map(({ text, depth }) => [text, depth]),
    [['Pai', 0], ['Filho', 1], ['Irmão', 0]]);
});

t('arraste altera a hierarquia de um ramo e impede ciclos', () => {
  const rows = [newTopic(0, 'A'), newTopic(0, 'B'), newTopic(1, 'Filho de B'), newTopic(0, 'C')];
  assert.equal(relocateOutlineBranch(rows, 1, 2, 'child'), false);
  assert.equal(relocateOutlineBranch(rows, 1, 0, 'child'), true);
  assert.deepEqual(rows.map(({ depth }) => depth), [0, 1, 2, 0]);
  assert.equal(outlineParent(rows, 1), 0);
  assert.equal(relocateOutlineBranch(rows, 1, 0, 'after'), true);
  assert.deepEqual(rows.map(({ depth }) => depth), [0, 0, 1, 0]);
});

console.log(`\n${n} testes ok`);
