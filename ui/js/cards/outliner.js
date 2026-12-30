import { t } from '../i18n.js';
import { isTauri } from '../core/api.js';
import * as workspace from '../core/workspace.js';
import { h as element } from '../core/util.js';
import { observeSpellView } from '../spell/checker.js';
import { bus } from '../core/bus.js';
import { isCardLocked } from '../core/format.js';
import { branchEnd, documentPreset, documentSizes, formatOutlineCode, isNumberedTopic, newTopic, outlineCode, outlineLayout, outlineParent, parseOutline, pastedOutline, relocateOutlineBranch, serializeOutline, withOutlineLayout } from '../core/outliner.js';
import { createScrollDots } from '../core/scroll-dots.js';
import { mountOutlineThreads } from './outline-threads.js';
import { mediaReferences } from '../core/media.js';
import { createOutlineContent, isOutlineMedia, mountOutlineCommands, outlineImageFiles, renderOutlineMedia } from './outliner-content.js';
import { navigateResults, modal, menu } from '../dialogs.js';
import { followFolderLink } from '../object-dialogs.js';
import { enhancePageLinks } from '../page-links.js';
import { enhanceTextFormat } from './text-format.js';
import { enhanceVisualEditor } from './visual-editor.js';
import { editRange } from './note-editor.js';
import { paintCode } from './code-syntax.js';
import { codeLanguagePicker } from './code-language.js';

const headingPrefix = (text) => /^###[ \t]+/.exec(text)?.[0] || '';
const isBlank = (row) => !row.marker && !row.text.trim();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollBehavior = () => reducedMotion() ? 'instant' : 'smooth';

function chooseTopic() {
  const root = workspace.ws.root;
  return new Promise((resolve) => {
    let choice = null;
    const dialog = modal({ title: t('Adicionar bloco Tópicos'), trapFocus: true, onClose: () => resolve(choice) });
    const search = element('input', { class: 'field', type: 'search', 'aria-label': t('Buscar tópicos'), placeholder: t('Buscar tópicos') });
    const list = element('div', { class: 'topic-picker-list', 'aria-label': t('Tópicos existentes') });
    const create = element('button', { class: 'btn primary', type: 'button', onClick: async () => {
      create.disabled = true;
      try {
        const title = t('Novos tópicos');
        choice = { id: await workspace.createTopic(title), title, fresh: true };
        dialog.close();
      } catch (error) {
        choice = null;
        list.textContent = error.message || String(error);
        create.disabled = false;
      }
    } }, t('Criar tópico novo'));
    navigateResults(search, list);
    dialog.body.append(create, search, list);
    list.textContent = t('Carregando tópicos…');
    search.focus();
    workspace.listTopics().then((topics) => {
      if (root !== workspace.ws.root) return dialog.close();
      function render() {
        const needle = search.value.trim().toLocaleLowerCase();
        const visible = topics.filter(({ title }) => title.toLocaleLowerCase().includes(needle));
        list.replaceChildren(...visible.map((topic) => element('button', { type: 'button', class: 'btn', onClick: () => {
          choice = topic;
          dialog.close();
        } }, topic.title || t('Tópico sem título'))));
        if (!visible.length) list.textContent = t('Nenhum tópico encontrado.');
      }
      search.addEventListener('input', render);
      render();
    }).catch((error) => { list.textContent = error.message || String(error); });
  });
}

export const doc = {
  type: 'doc', label: t('Tópicos'), icon: 'doc', size: documentSizes.standard, minSize: { w: 188, h: 108 },
  initialSize: (viewport) => documentPreset('standard', viewport),
  create: async () => {
    const chosen = await chooseTopic();
    return chosen ? { body: chosen.title, props: { topicId: chosen.id }, edit: chosen.fresh } : { cancel: true };
  },

  mount(host, _, ctx) {
    const { h, icon, workspace: W } = ctx;
    const title = h('input', { class: 'outline-doc-title', 'aria-label': t('Título do bloco Tópicos'), spellcheck: 'false', 'data-no-drag': '', placeholder: t('Novos tópicos') });
    const expand = h('button', { class: 'outline-doc-action', type: 'button', title: t('Expandir para leitura'),
      'aria-label': t('Expandir para leitura'), html: icon('fit', 17), onClick: expandDocument, 'data-no-drag': '' });
    const size = h('button', { class: 'outline-doc-action outline-doc-size', type: 'button',
      'aria-label': t('Tamanho do bloco Tópicos'), 'aria-haspopup': 'menu', title: t('Tamanho do bloco Tópicos'),
      'data-no-drag': '', onClick: chooseSize }, t('Tamanho'));
    const status = h('span', { class: 'outline-doc-status', role: 'status' });
    const tail = h('button', { class: 'outline-doc-tail', type: 'button', onClick: () => addTopic(),
      'aria-label': t('Escrever novo tópico'), 'data-no-drag': '' },
    h('span', { 'aria-hidden': 'true' }, '•'), h('span', {}, t('Escreva aqui…')));
    const grip = h('button', { class: 'outline-card-grip card-grip-top', type: 'button',
      title: t('Selecionar ou mover o bloco Tópicos'), 'aria-label': t('Selecionar bloco Tópicos'),
      onKeydown: keepButtonActivation, onClick(event) { if (!event.detail) ctx.selectCard(); } });
    const leftEdge = h('div', { class: 'outline-card-edge card-grip-left', 'aria-hidden': 'true', title: t('Selecionar ou mover o bloco Tópicos') });
    const list = h('ul', { class: 'outline-topics', 'aria-label': t('Lista de tópicos') });
    const tree = h('div', { class: 'outline-topic-tree' }, list);
    const threads = mountOutlineThreads(tree);
    const scroll = h('div', { class: 'outline-doc-scroll', tabindex: 0, role: 'region',
      'aria-label': t('Conteúdo do bloco Tópicos'), 'data-no-drag': '' }, tree, tail);
    const area = h('div', { class: 'outline-doc-area' }, scroll);
    const dots = createScrollDots(area, [scroll], {
      label: t('dos tópicos'), railClass: 'outline-doc-rail', dotClass: 'outline-scroll-dot',
    });
    const shell = h('div', { class: 'outline-doc' }, h('header', { class: 'outline-doc-head' },
      h('span', { class: 'outline-doc-icon', html: icon('doc', 17), 'aria-hidden': 'true' }), !ctx.embedded && title, status, !ctx.embedded && size, expand),
    area);
    if (ctx.embedded) host.append(shell);
    else host.append(grip, leftEdge, shell);
    const folded = new Set();
    const nodes = new Map();
    const media = new Map();
    const viewport = document.querySelector('#viewport');
    const history = [];
    const redo = [];
    let rows = [];
    let record;
    let file;
    let saved;
    let lastTitle;
    let writing;
    let current;
    let reading;
    let frame;
    let revision = 0;
    let destroyed = false;
    let loading = false;
    let dragRow;
    let dropIndicator;
    let loadError = false;

    const pathFor = (ref) => W.join(ctx.boardPath, ref);
    const readonly = () => Boolean(ctx.readOnly || W.ws.syncedDraft);
    const visibleHere = () => !destroyed && host.isConnected && ctx.isActive();
    const topicEditable = () => visibleHere() && !readonly() && !loading && !loadError && !W.ws.objectBusy;
    const getName = () => title.value.trim() || t('Novos tópicos');

    const presetSize = (key) => documentPreset(key, { width: viewport.clientWidth, height: viewport.clientHeight });

    function chooseSize() {
      const card = ctx.card;
      if (!card || isCardLocked(card)) return;
      menu(size, Object.entries(documentSizes).map(([key, { label }]) => {
        const preset = presetSize(key);
        return {
          label: t(label), hint: preset.w + ' × ' + preset.h, active: card.props.docSize === key,
          run() {
            if (!ctx.resizeToFit(preset)) {
              ctx.toast(t('Mova o bloco Tópicos para abrir espaço para esse tamanho.'), 'info');
              size.focus({ preventScroll: true });
              return;
            }
            ctx.setProp('docSize', key);
            ctx.commit('tamanho do documento');
            size.focus({ preventScroll: true });
            measure();
          },
        };
      }), { align: 'right', keyboard: true });
    }

    function updateControls() {
      title.readOnly = readonly() || loading || loadError;
      tail.hidden = readonly() || loading || loadError;
      expand.disabled = loading || loadError;
      size.disabled = isCardLocked(ctx.card);
      if (!loading && !loadError) title.value = lastTitle;
    }

    function load(force = false) {
      if (!visibleHere() && !host.parentElement) return;
      const card = ctx.card;
      if (!card || destroyed || writing || current) return;
      const topicId = card.props.topicId;
      const nextFile = topicId ? W.topicFile(topicId) : card.props.ref ? pathFor(card.props.ref) : '';
      if (nextFile === file && record && !loadError) {
        if (!force) return;
        if (lastTitle !== saved.title || serializeOutline(rows) !== saved.text) {
          persist();
          return;
        }
      }
      const ticket = ++revision;
      const finish = (doc) => {
        if (ticket !== revision || destroyed) return;
        const changed = !record || file !== nextFile || doc.text !== saved?.text;
        file = nextFile;
        record = doc;
        lastTitle = (topicId ? doc.title || card.body : card.body || doc.title) || t('Novos tópicos');
        saved = { title: lastTitle, text: doc.text };
        loading = loadError = false;
        status.textContent = readonly() ? t('Leitura') : '';
        updateControls();
        if (changed) {
          rows = parseOutline(doc.text);
          history.length = redo.length = 0;
          folded.clear();
          render();
        } else measure();
      };
      if (!nextFile) {
        finish({ title: card.body, text: '', meta: {} });
        return;
      }
      loading = true;
      status.textContent = t('Carregando…');
      updateControls();
      return (topicId ? W.readTopic(topicId) : W.readDoc(nextFile)).then(finish).catch(() => {
        if (ticket !== revision || destroyed) return;
        loading = false;
        loadError = true;
        status.textContent = t('Tópicos indisponíveis');
        updateControls();
      });
    }

    function persist() {
      if (!topicEditable() || !record || writing) return;
      writing = W.trackBoardTask(Promise.resolve().then(async () => {
        let next = { title: lastTitle, text: serializeOutline(rows) };
        if (next.title === saved?.title && next.text === saved?.text) return;
        status.textContent = t('Salvando…');
        if (!file) {
          const id = await W.createTopic(next.title, next.text);
          file = W.topicFile(id);
          ctx.setProp('topicId', id);
          ctx.commit('criar tópico');
          record = await W.readTopic(id);
          saved = next;
          next = { title: lastTitle, text: serializeOutline(rows) };
        }
        while (next.title !== saved.title || next.text !== saved.text) {
          const topicId = ctx.card.props.topicId;
          const doc = { ...record, ...next };
          record.diskSource = topicId
            ? await W.writeTopic(topicId, doc, record.diskSource)
            : await W.writeDoc(file, doc, record.diskSource);
          saved = next;
          next = { title: lastTitle, text: serializeOutline(rows) };
        }
        status.textContent = '';
      }).catch((error) => {
        status.textContent = t('Falha ao salvar');
        ctx.toast(t('Não foi possível salvar o documento. {error}', { error: error.message || error }), 'error');
      }).finally(() => { writing = null; }));
    }

    function rename() {
      const value = getName();
      if (value === lastTitle || !topicEditable()) return;
      lastTitle = title.value = value;
      ctx.setBody(value);
      ctx.commit('renomear documento');
      if (reading) reading.head.textContent = value;
      persist();
    }

    function render() {
      const keep = new Set(rows);
      for (const row of nodes.keys()) {
        if (!keep.has(row)) { nodes.delete(row); folded.delete(row); }
      }
      const rendered = [];
      const entries = [];
      const ancestors = [];
      const numberedSiblings = new Map();
      let next = rows.length;
      const expandedChildren = new Set();
      for (let index = rows.length - 1; index >= 0; index--) {
        if (isBlank(rows[index])) continue;
        if (rows[index].marker && rows[next]?.marker && rows[next].depth > rows[index].depth) expandedChildren.add(rows[index]);
        next = index;
      }
      for (let index = 0; index < rows.length; index++) {
        const row = rows[index];
        if (isBlank(row)) {
          rendered.push(h('li', { class: 'outline-topic-space', 'aria-hidden': 'true' }));
          continue;
        }
        const children = expandedChildren.has(row);
        const node = nodes.get(row) || mountRow(row);
        node.el.style.setProperty('--depth', row.depth);
        node.el.toggleAttribute('data-topic-highlight', Boolean(row.highlight));
        node.bullet.hidden = !row.marker;
        node.bullet.disabled = readonly();
        if (row.marker) {
          while (ancestors.length && ancestors.at(-1).depth >= row.depth) ancestors.pop();
          const parent = ancestors.at(-1);
          if (isNumberedTopic(row)) {
            const number = (numberedSiblings.get(parent) || 0) + 1;
            numberedSiblings.set(parent, number);
            node.bullet.textContent = number + '.';
            node.bullet.setAttribute('data-numbered', '');
          } else {
            node.bullet.textContent = '';
            node.bullet.removeAttribute('data-numbered');
          }
          entries.push({ marker: node.bullet, parent: parent?.marker });
          ancestors.push({ depth: row.depth, marker: node.bullet });
        } else {
          ancestors.length = 0;
          numberedSiblings.delete(undefined);
        }
        node.fold.hidden = !children;
        node.fold.setAttribute('aria-label', folded.has(row) ? t('Expandir subtópicos') : t('Recolher subtópicos'));
        node.fold.setAttribute('aria-expanded', String(!folded.has(row)));
        if (node.text !== row.text) paintRow(node, row);
        rendered.push(node.el);
        if (children && folded.has(row)) index = branchEnd(rows, index) - 1;
      }
      const fragment = document.createDocumentFragment();
      for (const item of rendered) fragment.append(item);
      list.replaceChildren(fragment);
      threads.setEntries(entries);
      scroll.classList.toggle('outline-doc-empty', !rendered.some((item) => item.classList.contains('outline-topic')));
      releaseUnusedMedia();
      measure();
    }

    function mountRow(row) {
      const bullet = h('button', { class: 'outline-topic-marker', type: 'button', 'aria-label': t('Ações do tópico'),
        title: t('Clique para ver ações · Arraste para mover'), 'aria-haspopup': 'menu', 'data-no-drag': '',
        onClick: () => topicMenu(row, bullet),
        onKeydown: keepButtonActivation });
      const fold = h('button', { class: 'outline-topic-fold', type: 'button',
        'data-no-drag': '', onClick: () => {
          if (folded.has(row)) folded.delete(row);
          else folded.add(row);
          render();
          fold.focus({ preventScroll: true });
        }, onKeydown: keepButtonActivation });
      const view = h('div', { class: 'outline-topic-preview md', onClick: (event) => {
        if (topicEditable() && !event.target.closest('a, input, select, button')) editRow(row, { event });
      } });
      observeSpellView(view, (event) => editRow(row, { event }));
      const el = h('li', { class: 'outline-topic' + (row.marker ? '' : ' plain'), 'data-no-drag': '',
        onContextMenu: (event) => ctx.itemContext(event, (point) => topicMenu(row, bullet, point)),
      }, bullet, row.marker ? h('span', { class: 'outline-fold-slot' }, fold) : null, view);
      bullet.draggable = Boolean(row.marker) && !readonly();
      bullet.addEventListener('dragstart', (event) => {
        if (!topicEditable()) { event.preventDefault(); return; }
        dragRow = row;
        event.dataTransfer.setData('application/x-tela-topic', '');
        event.dataTransfer.effectAllowed = 'move';
      });
      bullet.addEventListener('dragend', endDrag);
      el.addEventListener('dragover', (event) => {
        if (!dragRow) return;
        showDrop(event, planDrop(event, row, el));
      });
      el.addEventListener('dragleave', (event) => { if (!el.contains(event.relatedTarget)) clearDrop(); });
      el.addEventListener('drop', (event) => {
        if (!dragRow) return;
        commitDrop(event, planDrop(event, row, el));
      });
      if (!row.marker) {
        view.tabIndex = 0;
        view.addEventListener('keydown', (event) => {
          if (event.target !== view || !topicEditable() || ![' ', 'Enter'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === ' ') convertToTopic(row, 0);
          else editRow(row);
        });
      }
      const node = { el, bullet, fold, view };
      nodes.set(row, node);
      return node;
    }

    function neighborTopic(row, step) {
      const from = rows.indexOf(row);
      for (let i = step > 0 ? branchEnd(rows, from) : from - 1; i >= 0 && i < rows.length; i += step) {
        const item = rows[i];
        if (isBlank(item)) continue;
        if (!item.marker || item.depth < row.depth) return null;
        if (item.depth === row.depth) return item;
      }
      return null;
    }

    function moveBranch(source, target, position) {
      const from = rows.indexOf(source);
      const to = rows.indexOf(target);
      const previous = serializeOutline(rows);
      if (!relocateOutlineBranch(rows, from, to, position)) return;
      checkpoint(from, previous);
      if (position === 'child') folded.delete(target);
      structureChanged();
      nodes.get(source)?.bullet.focus({ preventScroll: true });
      const el = nodes.get(source)?.el;
      if (el) showInScroll(el);
    }

    function positionEmbed(wrapper, { align, width }) {
      wrapper.dataset.align = align;
      const content = wrapper.firstElementChild;
      content.style.width = width === 'auto' ? '' : width + '%';
      content.classList.toggle('outline-sized', width !== 'auto');
    }

    function embedLayoutPanel(row) {
      const initial = outlineLayout(row.text);
      function choices(property, title, options) {
        const group = h('div', { class: 'menu-inline-choices', role: 'group', 'aria-label': title });
        const buttons = options.map(([value, label, glyph]) => h('button', {
          class: 'menu-inline-option', type: 'button', role: 'menuitemradio', title: label, 'aria-label': label,
          'aria-checked': String(initial[property] === value),
          html: glyph ? icon(glyph, 15) : undefined,
          onClick() {
            const index = rows.indexOf(row);
            const node = nodes.get(row);
            const wrapper = node?.view.firstElementChild;
            if (index < 0 || !topicEditable() || !wrapper?.matches('.outline-embed-position')) return;
            const layout = outlineLayout(row.text);
            if (layout[property] === value) return;
            checkpoint(index);
            layout[property] = value;
            node.text = row.text = withOutlineLayout(layout.text, layout);
            positionEmbed(wrapper, layout);
            buttons.forEach((button, i) => button.setAttribute('aria-checked', String(options[i][0] === value)));
            measure();
            persist();
          },
        }, glyph ? null : label));
        group.append(...buttons);
        return h('div', { class: 'menu-inline-field' }, h('span', {}, title), group);
      }

      return h('div', { class: 'menu-inline-panel' },
        choices('align', t('Posição'), [['left', t('Esquerda'), 'align-left'], ['center', t('Meio'), 'align-center'], ['right', t('Direita'), 'align-right']]),
        choices('width', t('Tamanho'), [['auto', t('Auto')], ['25', '25%'], ['50', '50%'], ['75', '75%'], ['100', '100%']]));
    }

    function changeTopicStyle(row, anchor, numbered) {
      const index = rows.indexOf(row);
      if (index < 0 || !topicEditable()) return;
      checkpoint(index);
      if (numbered === undefined) {
        row.highlight = !row.highlight;
        nodes.get(row).el.toggleAttribute('data-topic-highlight', row.highlight);
      } else {
        row.marker = numbered ? '1.' : '-';
        render();
      }
      persist();
      anchor.focus({ preventScroll: true });
    }

    function topicMenu(row, anchor, point) {
      if (!topicEditable()) return;
      const previous = neighborTopic(row, -1);
      const next = neighborTopic(row, 1);
      const { text } = outlineLayout(row.text);
      const resize = isOutlineMedia(text) || outlineCode(text);
      menu(anchor, [
        { label: t('Editar tópico'), icon: 'text', run: () => editRow(row) },
        { label: isNumberedTopic(row) ? t('Usar marcador') : t('Usar número'),
          glyph: isNumberedTopic(row) ? '•' : '1.', run: () => changeTopicStyle(row, anchor, !isNumberedTopic(row)) },
        { label: row.highlight ? t('Remover destaque') : t('Destacar tópico'), icon: 'rectangle',
          run: () => changeTopicStyle(row, anchor) },
        ...(resize ? [{ label: t('Posição e tamanho'), icon: 'rectangle', panel: embedLayoutPanel(row) }] : []),
        { label: t('Mover para cima'), disabled: !previous, run: () => moveBranch(row, previous, 'before') },
        { label: t('Mover para baixo'), disabled: !next, run: () => moveBranch(row, next, 'after') },
        { sep: true },
        { label: t('Excluir tópico'), icon: 'trash', run() {
          const index = rows.indexOf(row);
          if (index < 0) return;
          checkpoint(index);
          rows.splice(index, branchEnd(rows, index) - index);
          structureChanged();
          scroll.focus({ preventScroll: true });
        } },
      ], { keyboard: true, className: 'outline-topic-menu', point });
    }

    function clearDrop() {
      if (dropIndicator) delete dropIndicator.dataset.drop;
      dropIndicator = null;
    }

    function endDrag() {
      clearDrop();
      dragRow = null;
    }

    function showDrop(event, plan) {
      clearDrop();
      if (!plan) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      dropIndicator = nodes.get(plan.row)?.el;
      if (plan.position === 'after' && !folded.has(plan.row)) {
        const last = rows[branchEnd(rows, rows.indexOf(plan.row)) - 1];
        if (nodes.get(last)?.el.isConnected) dropIndicator = nodes.get(last).el;
      }
      if (dropIndicator) dropIndicator.dataset.drop = plan.position;
    }

    function commitDrop(event, plan) {
      if (!plan) return;
      event.preventDefault();
      event.stopPropagation();
      moveBranch(dragRow, plan.row, plan.position);
      endDrag();
    }

    function planFromGutter(event) {
      if (!dragRow) return null;
      for (const [row, { el }] of nodes) {
        if (!el.isConnected) continue;
        const rect = el.getBoundingClientRect();
        if (event.clientY >= rect.top && event.clientY <= rect.bottom) return planDrop(event, row, el);
      }
      return null;
    }

    function planDrop(event, row, element) {
      if (!dragRow || !row.marker) return null;
      const rect = element.getBoundingClientRect();
      const scale = rect.width / Math.max(1, element.offsetWidth);
      const middle = (event.clientY - rect.top) / Math.max(1, rect.height);
      const indent = event.clientX - rect.left;
      let at = rows.indexOf(row);
      let position = middle < .5 ? 'before' : 'after';
      if (indent > 34 * scale && middle >= .23 && middle <= .77) position = 'child';
      else {
        const levels = Math.max(0, Math.ceil((-indent - 5 * scale) / (16 * scale)));
        for (let level = 0; level < levels; level++) {
          const parent = outlineParent(rows, at);
          if (parent < 0) break;
          at = parent;
          position = 'after';
        }
      }
      const from = rows.indexOf(dragRow);
      if (Math.min(from, at) < 0 || at >= from && at < branchEnd(rows, from)) return null;
      return { row: rows[at], position };
    }

    function convertToTopic(row, caret) {
      const index = rows.indexOf(row);
      if (index < 0 || row.marker || outlineCode(outlineLayout(row.text).text)) return;
      checkpoint(index);
      current?.finish();
      const topic = newTopic(0, row.text);
      rows[index] = topic;
      structureChanged(topic, caret);
    }

    function leaseFor(ref) {
      if (!media.has(ref)) media.set(ref, W.acquireBannerAsset(ref, ctx.boardPath));
      return media.get(ref);
    }

    function releaseUnusedMedia(all = false) {
      if (!media.size) return;
      const used = all ? new Set() : new Set(rows.flatMap((row) => mediaReferences(row.text)));
      for (const [ref, asset] of media) {
        if (used.has(ref)) continue;
        media.delete(ref);
        asset.then((lease) => lease.release(), () => {});
      }
    }

    function paintRow(node, row) {
      const task = row.marker && /^\[([ xX])\]\s+(.*)$/s.exec(row.text);
      node.text = row.text;
      node.el.classList.toggle('outline-topic-heading', Boolean(headingPrefix(row.text)));
      node.view.replaceChildren();
      const layout = outlineLayout(row.text);
      const code = !task && outlineCode(layout.text);
      const place = (element) => {
        const wrapper = h('div', { class: 'outline-embed-position' }, element);
        positionEmbed(wrapper, layout);
        node.view.append(wrapper);
      };
      if (code) {
        const source = h('code');
        paintCode(source, code.text, code.language);
        const picker = codeLanguagePicker((value) => {
          if (!topicEditable()) return;
          checkpoint(rows.indexOf(row));
          row.text = withOutlineLayout(formatOutlineCode({ ...code, language: value }, code.text), layout);
          paintRow(node, row);
          node.view.querySelector('select')?.focus({ preventScroll: true });
          persist();
        }, { disabled: readonly() });
        picker.setLanguage(code.language);
        place(h('div', { class: 'outline-code-preview' },
          h('div', { class: 'outline-code-head' }, picker.el), h('pre', {}, source)));
      } else if (task) {
        const checkbox = h('input', { type: 'checkbox', 'aria-label': t('Concluir tópico'), 'data-no-drag': '',
          onChange: () => {
            if (!topicEditable()) return;
            checkpoint(rows.indexOf(row));
            row.text = (checkbox.checked ? '[x] ' : '[ ] ') + task[2];
            paintRow(node, row);
            node.view.querySelector('input')?.focus({ preventScroll: true });
            persist();
          } });
        checkbox.checked = task[1].toLowerCase() === 'x';
        checkbox.disabled = readonly();
        node.view.append(checkbox, h('span', { class: checkbox.checked ? 'outline-topic-done' : '', html: ctx.md(task[2]) }));
      } else {
        const embedded = renderOutlineMedia(layout.text, ctx, leaseFor, measure);
        if (embedded) place(embedded);
        else node.view.innerHTML = layout.text ? ctx.md(layout.text) : `<span class="outline-topic-placeholder">${t('Digite um tópico ou /')}</span>`;
      }
    }

    function measure() {
      if (frame || destroyed) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!visibleHere()) return;
        const card = ctx.card;
        if (!ctx.embedded && !reading && card && !isCardLocked(card) && !W.ws.objectBusy && Object.hasOwn(documentSizes, card.props.docSize)) {
          const desired = presetSize(card.props.docSize);
          if (desired.w !== card.w || desired.h !== card.h) ctx.resizeToFit(desired, { automatic: true });
        } else if (!ctx.embedded && !reading && card && !isCardLocked(card) && !W.ws.objectBusy && scroll.scrollHeight > scroll.clientHeight + 1) {
          const zoom = Number.parseFloat(getComputedStyle(host.closest('#world-scale')).zoom) || 1;
          const limit = Math.min(680, Math.floor(document.querySelector('#viewport').clientHeight * .76 / zoom));
          const height = Math.min(limit, card.h + scroll.scrollHeight - scroll.clientHeight);
          if (height > card.h + 1) ctx.growToContent({ w: card.w, h: height });
        }
        threads.render();
        dots.refresh();
      });
    }

    function keepButtonActivation(event) {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    }

    function showInScroll(element, behavior = scrollBehavior()) {
      const viewport = scroll.getBoundingClientRect();
      const target = element.getBoundingClientRect();
      const scale = viewport.height / Math.max(1, scroll.offsetHeight);
      const gap = 8;
      let { top, bottom } = target;
      if (element instanceof HTMLTextAreaElement && target.height > viewport.height - 2 * gap) {
        const ratio = element.selectionEnd / Math.max(1, element.value.length);
        top = target.top + Math.max(0, target.height - 20 * scale) * ratio;
        bottom = top + 20 * scale;
      }
      const delta = top < viewport.top + gap ? top - viewport.top - gap
        : Math.max(0, bottom - viewport.bottom + gap);
      if (delta && scale) scroll.scrollBy({ top: delta / scale, behavior });
    }

    function editRow(row, { event, caret, transient = false } = {}) {
      if (!topicEditable() || !nodes.get(row)?.el.isConnected) return;
      if (current?.row === row) return;
      current?.finish();
      const node = nodes.get(row);
      let clickedText;
      if (event) {
        const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
        if (range?.startContainer.nodeType === Node.TEXT_NODE && node.view.contains(range.startContainer)) {
          const prefix = document.createRange();
          prefix.selectNodeContents(node.view);
          prefix.setEnd(range.startContainer, range.startOffset);
          clickedText = prefix.toString();
        }
      }
      const input = h('textarea', { class: 'outline-topic-editor', rows: 1, 'aria-label': row.marker ? t('Editar tópico') : t('Editar Markdown'),
        'data-no-drag': '', 'data-escape-local': '', spellcheck: 'false' });
      const layout = outlineLayout(row.text);
      const code = outlineCode(layout.text);
      input.classList.toggle('outline-code-editor', Boolean(code));
      const visual = !code && !W.ws.settings.showMarkdownSource;
      let prefix = visual ? headingPrefix(layout.text) : '';
      input.value = code ? code.text : layout.text.slice(prefix.length);
      node.view.hidden = true;
      node.el.append(input);
      const editor = visual ? enhanceVisualEditor(input, { ownHistory: false }) : null;
      const rawSpell = !visual && !code && isTauri ? enhanceVisualEditor(input, { raw: true, ownHistory: false }) : null;
      const text = () => withOutlineLayout(
        code ? formatOutlineCode(code, input.value) : prefix + (editor?.source ?? input.value), layout,
      );
      const formatHeading = {
        active: () => Boolean(headingPrefix(text())),
        toggle() {
          if (editor) {
            prefix = prefix ? '' : '### ';
            input.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            const existing = headingPrefix(input.value);
            editRange(input, 0, existing.length, existing ? '' : '### ');
          }
        },
      };
      const format = code ? null : enhanceTextFormat(input, {
        visualEditor: editor, heading: formatHeading, anchorElement: input, scrollArea: scroll, onLeave: finish,
      });
      const slice = (from, to) => editor ? editor.sourceRange(from, to) : input.value.slice(from, to);
      current = { row, input, finish, slice, code, transient };
      if (!code) enhancePageLinks(input);
      const disposeCommands = code ? null : mountOutlineCommands(input, scroll, (command) => insertContent(command, row));
      const fit = () => {
        input.style.height = 'auto';
        input.style.height = input.scrollHeight + 'px';
      };
      node.el.classList.toggle('outline-topic-heading', formatHeading.active());
      fit();
      input.focus({ preventScroll: true });
      const offset = caret ?? (clickedText !== undefined && input.value.startsWith(clickedText)
        ? clickedText.length : input.value.length);
      input.setSelectionRange(offset, offset);
      showInScroll(input);
      let typedAt = 0;
      input.addEventListener('input', (event) => {
        const now = performance.now();
        if (!typedAt || now - typedAt > 400 || event.inputType !== 'insertText') checkpoint(rows.indexOf(row));
        typedAt = event.inputType === 'insertText' ? now : 0;
        row.text = text();
        node.el.classList.toggle('outline-topic-heading', formatHeading.active());
        fit();
        persist();
        measure();
        showInScroll(input);
      });
      input.addEventListener('paste', (event) => pasteTopics(event, row, input));
      function finish() {
        if (current?.input !== input) return;
        const discard = current.transient && !row.text && rows.includes(row);
        current = null;
        disposeCommands?.();
        format?.dispose();
        if (editor || rawSpell) (editor || rawSpell).dispose();
        else input.remove();
        node.view.hidden = false;
        if (discard) {
          rows.splice(rows.indexOf(row), 1);
          render();
        } else paintRow(node, row);
        releaseUnusedMedia();
        persist();
        measure();
      }
      input.addEventListener('blur', (event) => {
        if (!format?.ownsFocus(event.relatedTarget)) finish();
      });
      input.addEventListener('keydown', (event) => editKey(event, row, input));
      return input;
    }

    function checkpoint(index, text = serializeOutline(rows)) {
      history.push({ text, index });
      if (history.length > 80) history.shift();
      redo.length = 0;
    }

    function useHistory(event) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return false;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return false;
      event.preventDefault();
      event.stopPropagation();
      if (!topicEditable()) return true;
      const forward = key === 'y' || event.shiftKey;
      const from = forward ? redo : history;
      const to = forward ? history : redo;
      const state = from.pop();
      if (!state) return true;
      to.push({ text: serializeOutline(rows), index: rows.indexOf(current?.row) });
      current?.finish();
      rows = parseOutline(state.text);
      folded.clear();
      render();
      persist();
      if (rows[state.index]) editRow(rows[state.index]);
      else scroll.focus({ preventScroll: true });
      return true;
    }

    function structureChanged(row, caret) {
      current?.finish();
      // Indentation is normalized together after a tree edit so legacy 4-space lists stay nested correctly.
      for (const item of rows) if (item.marker) item.raw = undefined;
      render();
      persist();
      if (row) editRow(row, { caret });
    }

    function pasteImages(files, row = current?.row) {
      if (!files.length || !topicEditable()) return false;
      outlineImageFiles(files, W).then((content) => {
        if (!topicEditable()) return;
        const index = rows.indexOf(row);
        const depth = index >= 0 ? row.depth : 0;
        checkpoint(index);
        if (index >= 0 && !row.text.trim()) {
          row.text = content.shift();
          if (current?.row === row) current.transient = false;
        }
        const at = index < 0 ? rows.length : branchEnd(rows, index);
        const inserted = content.map((text) => newTopic(depth, text));
        rows.splice(at, 0, ...inserted);
        structureChanged();
        const last = inserted.at(-1) || row;
        if (nodes.get(last)?.el) showInScroll(nodes.get(last).el);
      }).catch((error) => ctx.toast(error.message || String(error), 'error'));
      return true;
    }

    function pasteTopics(event, row, input) {
      if (event.defaultPrevented || current?.row !== row || current.code || !topicEditable()) return;
      const text = event.clipboardData?.getData('text/plain') || '';
      if (!/[\r\n]/.test(text.trim())) return;
      const incoming = pastedOutline(text);
      if (!incoming.length) return;
      event.preventDefault();
      const at = rows.indexOf(row);
      checkpoint(at);
      const heading = W.ws.settings.showMarkdownSource ? '' : headingPrefix(row.text);
      const left = heading + current.slice(0, input.selectionStart);
      const right = current.slice(input.selectionEnd);
      incoming[0].text = left + incoming[0].text;
      if (row.highlight) incoming[0].highlight = true;
      incoming.at(-1).text += right;
      for (const item of incoming) item.depth += row.depth;
      current.transient = false;
      current.finish();
      // Keep the current topic's children with its first replacement.
      rows[at] = incoming[0];
      const index = branchEnd(rows, at);
      rows.splice(index, 0, ...incoming.slice(1));
      structureChanged(incoming.at(-1));
    }

    function editKey(event, row, input) {
      if (event.isComposing) return;
      const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
      event.stopPropagation();
      if (key === 'Escape') {
        event.preventDefault();
        input.blur();
        scroll.focus({ preventScroll: true });
        return;
      }
      if (useHistory(event) || ctrlKey || metaKey || altKey) return;
      if (current.code) {
        if (key === 'Tab') {
          event.preventDefault();
          editRange(input, input.selectionStart, input.selectionEnd, '  ');
        }
        return;
      }
      if (!row.marker) {
        if (key === ' ') { event.preventDefault(); convertToTopic(row, input.selectionStart); }
        else if (key === 'Enter' && !shiftKey) { event.preventDefault(); addTopic(row); }
        return;
      }
      const index = rows.indexOf(row);
      if (key === 'Enter' && !shiftKey) {
        event.preventDefault();
        checkpoint(index);
        const next = newTopic(row.depth, current.slice(input.selectionEnd), isNumberedTopic(row) ? '1.' : '-');
        current.transient = false;
        const heading = W.ws.settings.showMarkdownSource ? '' : headingPrefix(row.text);
        row.text = heading + current.slice(0, input.selectionStart);
        rows.splice(branchEnd(rows, index), 0, next);
        structureChanged(next, 0);
      } else if (key === 'Tab') {
        event.preventDefault();
        let previous = index - 1;
        while (previous >= 0 && (isBlank(rows[previous]) || rows[previous].depth > row.depth)) previous--;
        const end = branchEnd(rows, index);
        if (shiftKey) {
          while (previous >= 0 && (isBlank(rows[previous]) || rows[previous].marker && rows[previous].depth >= row.depth)) previous--;
          if (!rows[previous]?.marker || !row.depth) return;
          checkpoint(index);
          const afterParent = branchEnd(rows, previous);
          const branch = rows.splice(index, end - index);
          for (const item of branch) if (item.marker) item.depth--;
          rows.splice(afterParent - branch.length, 0, ...branch);
        } else {
          if (!rows[previous]?.marker || rows[previous].depth !== row.depth) return;
          checkpoint(index);
          for (const item of rows.slice(index, end)) if (item.marker) item.depth++;
          folded.delete(rows[previous]);
        }
        structureChanged(row, input.selectionStart);
      } else if (key === 'Backspace' && !input.value && rows.length > 1 && branchEnd(rows, index) === index + 1) {
        event.preventDefault();
        checkpoint(index);
        rows.splice(index, 1);
        const neighbor = rows.slice(0, index).findLast((candidate) => nodes.get(candidate)?.el.isConnected)
          || rows.slice(index).find((candidate) => nodes.get(candidate)?.el.isConnected);
        structureChanged(neighbor);
      }
    }

    async function insertContent(command, row) {
      const target = current?.row === row ? current.input : null;
      if (!target || !topicEditable()) return;
      const before = rows.indexOf(row);
      checkpoint(before);
      row.text = '';
      current.transient = false;
      current.finish();
      try {
        const content = await createOutlineContent(command, W);
        const index = rows.indexOf(row);
        if (!visibleHere() || index < 0 || row.text || !content.length) return;
        checkpoint(index);
        row.text = content[0];
        const children = branchEnd(rows, index);
        rows.splice(children, 0, ...content.slice(1).map((text) => newTopic(row.depth, text)));
        structureChanged(command === 'code' ? row : undefined, 0);
        if (command !== 'code' && nodes.get(row)?.el) showInScroll(nodes.get(row).el);
      } catch (error) { ctx.toast(error.message || String(error), 'error'); }
    }

    function addTopic(after) {
      if (!topicEditable()) return;
      if (!after && current?.transient && !current.row.text) {
        current.input.focus({ preventScroll: true });
        return;
      }
      current?.finish();
      const topic = newTopic();
      const at = after ? rows.indexOf(after) + 1 : rows.length;
      checkpoint(at - 1);
      rows.splice(at, 0, topic);
      render();
      editRow(topic, { caret: 0, transient: true });
    }

    function expandDocument() {
      if (reading || !record || !visibleHere()) return;
      const start = scroll.scrollTop;
      const returnFocus = document.activeElement;
      current?.finish();
      reading = modal({ title: lastTitle, wide: true, trapFocus: true, className: 'outline-reading', onClose() {
        current?.finish();
        host.append(shell);
        reading = null;
        expand.hidden = size.hidden = false;
        scroll.scrollTop = start;
        measure();
        returnFocus?.focus({ preventScroll: true });
      } });
      expand.hidden = size.hidden = true;
      reading.body.append(shell);
      scroll.scrollTop = start;
      scroll.focus({ preventScroll: true });
      measure();
    }

    async function reveal({ linkIndex, line } = {}) {
      await load();
      if (loadError) return false;
      if (Number.isInteger(linkIndex)) {
        const linksFor = (row) => {
          const holder = document.createElement('div');
          holder.innerHTML = ctx.md(row.text);
          return holder.querySelectorAll('a[data-wiki]').length;
        };
        for (const row of rows) {
          const count = linksFor(row);
          if (linkIndex < count) {
            folded.clear();
            render();
            const link = nodes.get(row)?.view.querySelectorAll('a[data-wiki]')[linkIndex];
            if (link) {
              link.classList.add('reference-target');
              showInScroll(link, 'instant');
              link.focus({ preventScroll: true });
            }
            return true;
          }
          linkIndex -= count;
        }
      }
      if (Number.isInteger(line)) {
        const row = rows.findLast((item) => !isBlank(item) && item.line + (record.lineOffset || 0) < line);
        if (row) {
          folded.clear();
          render();
          const el = nodes.get(row)?.el;
          if (el) showInScroll(el, 'instant');
          return true;
        }
      }
      scroll.focus({ preventScroll: true });
      return true;
    }

    title.addEventListener('change', rename);
    title.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        title.blur();
      }
    });
    shell.addEventListener('keydown', (event) => {
      if (!event.target.closest('input, textarea')) useHistory(event);
    });
    for (const button of [size, expand, tail]) button.addEventListener('keydown', keepButtonActivation);
    scroll.addEventListener('keydown', (event) => {
      if (event.target !== scroll || ![' ', 'Enter'].includes(event.key) || !topicEditable()) return;
      event.preventDefault();
      event.stopPropagation();
      addTopic();
    });
    scroll.addEventListener('dragover', (event) => {
      if (dragRow) showDrop(event, planFromGutter(event));
    });
    scroll.addEventListener('drop', (event) => {
      if (dragRow) commitDrop(event, planFromGutter(event));
    });
    scroll.addEventListener('dragleave', (event) => {
      if (!scroll.contains(event.relatedTarget)) clearDrop();
    });
    scroll.addEventListener('dragend', endDrag);
    shell.addEventListener('paste', (event) => {
      if (event.defaultPrevented || current?.code) return;
      if (!pasteImages(W.clipboardImages(event.clipboardData))) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    shell.addEventListener('click', (event) => {
      const link = event.target.closest('a[data-wiki], a[data-ext]');
      if (!link || !reading) return;
      event.preventDefault();
      if (link.hasAttribute('data-ext')) ctx.openUrl(link.getAttribute('href')).catch((error) => ctx.toast(error.message, 'error'));
      else followFolderLink(link.dataset.wiki, ctx.boardPath, { anchor: link, beforeOpen: () => reading?.close() })
        .catch((error) => ctx.toast(error.message, 'error'));
    });
    const resize = new ResizeObserver(measure);
    resize.observe(scroll);
    resize.observe(list);
    resize.observe(viewport);
    const remeasure = bus.on('board:changed', measure);
    const reloadTopic = bus.on('topic:changed', ({ id }) => {
      if (id === ctx.card?.props.topicId && visibleHere() && !writing && !current) load(true);
    });
    load();
    return {
      update() {
        size.disabled = isCardLocked(ctx.card);
        if (!ctx.card.props.topicId && !current && !writing && ctx.card.body && document.activeElement !== title && ctx.card.body !== lastTitle) {
          lastTitle = ctx.card.body;
          title.value = lastTitle;
        }
        load();
      },
      resume: () => load(true),
      edit() {
        if (!topicEditable()) return;
        title.focus({ preventScroll: true });
        title.select();
      },
      reveal,
      get canCopySource() { return Boolean(record) && !loading && !loadError; },
      copySource() {
        if (!this.canCopySource) return;
        // Include folded branches and pending edits, without canvas layout markers.
        const body = serializeOutline(rows.map((row) => ({
          ...row, text: outlineLayout(row.text).text, highlight: false,
        })));
        return '# ' + getName() + (body ? '\n\n' + body : '');
      },
      finishEditing: () => current?.finish(),
      pasteImages,
      get editing() { return Boolean(current) || document.activeElement === title || Boolean(reading); },
      destroy() {
        reading?.close();
        current?.finish();
        destroyed = true;
        resize.disconnect();
        remeasure();
        reloadTopic();
        releaseUnusedMedia(true);
        cancelAnimationFrame(frame);
        dots.destroy();
      },
    };
  },
};

