import { rating, tag } from './metadata.js';
// builtin.js — tipos de card e ferramentas embutidos. Registrados pela MESMA API
// que a interface usa (`tela.registerCardType` / `tela.registerTool`).
//
// Regras para quem escreve um tipo de card:
//  • use sempre `ctx.card` (nunca o `card` capturado): desfazer troca os objetos;
//  • mude `ctx.setBody/ctx.setProp` e termine com `ctx.commit('rótulo')`;
//  • exponha `editing` (bool) enquanto houver edição aberta, para o canvas não remontar o card.
import { t } from '../i18n.js';
import { renderTextLines, renderTextWithTables, toggleTask } from '../core/markdown.js';
import { bus } from '../core/bus.js';
import { toast } from '../core/util.js';
import { boardDir, ws } from '../core/workspace.js';
import { createCard, imageTool, dockSelectionFormat, state } from '../canvas.js';
import { boardIconGlyph, editBoardIcon, openBoardPicker, openIconPicker } from '../board-dialogs.js';
import { enhanceNoteEditor } from './note-editor.js';
import { enhancePageLinks } from '../page-links.js';
import { banner } from './banner.js';
import { image, framedImage } from './image.js';
import { bookmark, buttonMark } from './bookmark.js';
import { titleLevel } from './typography.js';
import { syncedGroup } from './synced-group.js';
import { enhanceTextFormat } from './text-format.js';
import { isTauri } from '../core/api.js';
import { observeSpellView } from '../spell/checker.js';
import { enhanceVisualEditor } from './visual-editor.js';
import { audioCard } from './audio.js';
import { divider, rectangle } from './shapes.js';
import { line } from './line.js';
import { database, databaseQuery } from './database.js';
import { mountQuoteIcon } from './quote-icon.js';
import { doc } from './outliner.js';
import { codeBlock } from './code-block.js';
import { alarmCard } from './alarm.js';
import { tableCard } from './table.js';

import { contrastingTextColor, normalizeHex } from '../color-picker.js';

const SIZES = { s: 14, m: 17, l: 26, xl: 40 };

/** Edição em linha com <textarea>. Confirma ao sair (blur/Esc/Enter em linha única). */
function editText(host, initial, { multiline = false, placeholder = '', className = '', style, caret, selectAll = false, pageLinks = false, lists = false, onControlEnter, onDone }) {
  const ta = document.createElement('textarea');
  ta.className = `card-editor ${className}`;
  Object.assign(ta.style, style);
  ta.value = initial;
  ta.placeholder = placeholder;
  ta.spellcheck = false;
  const fit = () => {
    const body = ta.closest('.card-body');
    const scroll = body?.scrollTop;
    ta.style.height = '0px';
    ta.style.height = `${ta.scrollHeight + 1}px`;
    if (scroll) body.scrollTop = scroll;
  };
  let width = 0, resizeFrame = 0;
  const sizeObserver = new ResizeObserver(() => {
    if (width === ta.clientWidth) return;
    width = ta.clientWidth;
    if (!resizeFrame) resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      fit();
    });
  });
  let finished = false;
  let formatting;
  let visualEditor, rawSpell;
  const finish = () => {
    if (finished) return;
    finished = true;
    const scrollTop = lists ? ta.closest('.card-body')?.scrollTop : undefined;
    formatting?.dispose();
    sizeObserver.disconnect();
    cancelAnimationFrame(resizeFrame);
    const v = visualEditor?.source ?? ta.value;
    visualEditor?.dispose();
    rawSpell?.dispose();
    ta.remove();
    onDone(v, scrollTop);
  };
  ta.addEventListener('input', fit);
  ta.addEventListener('blur', (event) => {
    if (!formatting?.ownsFocus(event.relatedTarget)) finish();
  });
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing || e.defaultPrevented) return;
    if (e.key === 'Enter' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && onControlEnter) {
      e.preventDefault();
      if (!e.repeat) { finish(); onControlEnter(); }
    } else if (e.key === 'Escape') { e.preventDefault(); ta.blur(); }
    else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); ta.blur(); }
  });
  host.append(ta);
  if (pageLinks && !ws.settings.showMarkdownSource) visualEditor = enhanceVisualEditor(ta, { note: lists });
  else if (pageLinks && (isTauri || lists)) rawSpell = enhanceVisualEditor(ta, { raw: true, note: lists, ownHistory: lists });
  fit();
  width = ta.clientWidth;
  sizeObserver.observe(ta);
  ta.focus({ preventScroll: true });
  if (selectAll) ta.select();
  else {
    const position = caret ? caretInEditor(ta.value, caret) : ta.value.length;
    ta.setSelectionRange(position, position);
  }
  if (pageLinks) enhancePageLinks(ta);
  if (pageLinks) {
    const card = ta.closest('#viewport .card[data-id]');
    formatting = enhanceTextFormat(ta, { onLeave: finish, visualEditor,
      dock: card ? (panel, open) => dockSelectionFormat(card, panel, open) : undefined });
  }
  return ta;
}

function caretInEditor(value, { text, offset, approximate }) {
  let best = -1;
  for (let at = value.indexOf(text); at !== -1; at = value.indexOf(text, at + text.length)) {
    if (best < 0 || Math.abs(at + offset - approximate) < Math.abs(best + offset - approximate)) best = at;
  }
  return best < 0 ? Math.min(value.length, approximate) : best + offset;
}

function editFromText(view, edit, doubleClickTarget = view) {
  let down;
  const interactive = (target) => target.closest('a, input, textarea, button, [data-no-drag]');
  view.addEventListener('pointerdown', (event) => {
    down = state.tool === 'select' && event.button === 0 && !interactive(event.target) && !event.shiftKey && !event.ctrlKey
      && !event.metaKey && !event.altKey ? [event.clientX, event.clientY] : null;
  });
  view.addEventListener('click', (event) => {
    if (!down || state.tool !== 'select' || !event.detail || interactive(event.target)
        || Math.hypot(event.clientX - down[0], event.clientY - down[1]) >= 4) return;
    const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY)
      || document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const node = caret?.startContainer ?? caret?.offsetNode;
    if (node?.nodeType !== Node.TEXT_NODE || !node.data.trim() || !view.contains(node)) return;
    const glyph = document.createRange();
    const offset = caret.startOffset ?? caret.offset;
    glyph.setStart(node, Math.max(0, Math.min(offset - 1, node.length - 1)));
    glyph.setEnd(node, Math.min(node.length, offset + 1));
    if (![...glyph.getClientRects()].some((rect) => event.clientX >= rect.left - 3 && event.clientX <= rect.right + 3
      && event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    const preceding = document.createRange();
    preceding.selectNodeContents(view);
    preceding.setEnd(node, offset);
    edit({ text: node.data, offset, approximate: preceding.toString().length });
  });
  doubleClickTarget.addEventListener('dblclick', (event) => {
    if (!interactive(event.target) && state.tool === 'select') {
      event.stopPropagation();
      edit();
    }
  });
}

// ------------------------------------------------------------------ nota e texto

function mountTextCard(el, ctx, placeholder, action, { note = false, lists = note, render = renderTextLines } = {}) {
  const view = ctx.h('div', { class: note ? 'md' : lists ? 'txt text-with-lists' : 'txt' });
  el.append(view);
  const ctrl = {
    editing: false,
    update() { this.paint(); },
    paint() {
      const c = ctx.card;
      view.style.fontSize = String(SIZES[c.props.size] || (note ? SIZES.s : SIZES.m)) + 'px';
      const text = note ? c.body.trim() : c.body;
      if (text) view.innerHTML = render(c.body);
      else if (note) view.replaceChildren(ctx.h('p', { class: 'placeholder' }, placeholder));
      else view.textContent = placeholder;
      if (!note) view.classList.toggle('placeholder', !text);
    },
    edit(caret) {
      if (ctrl.editing) return;
      ctrl.editing = true;
      const scroll = el.scrollTop;
      view.style.display = 'none';
      const host = note ? ctx.h('div', { class: 'note-editor' }) : el;
      if (note) el.append(host);
      const raw = ws.settings.showMarkdownSource;
      const input = editText(host, ctx.card.body, {
        multiline: true, placeholder, className: raw ? 'mono' : note ? '' : 'text-editor',
        pageLinks: true, lists, caret,
        style: !raw || !note ? { fontSize: view.style.fontSize } : undefined,
        onDone(value, savedScroll) {
          if (note) host.remove();
          ctrl.editing = false;
          view.style.display = '';
          if (value !== ctx.card.body) { ctx.setBody(value); ctx.commit(action); }
          ctrl.paint();
          if (lists) el.scrollTop = savedScroll ?? scroll;
        },
      });
      if (lists) el.scrollTop = scroll;
      if (lists) enhanceNoteEditor(input);
      return input;
    },
  };
  observeSpellView(view, (caret) => ctrl.edit(caret));
  editFromText(view, (caret) => ctrl.edit(caret), lists ? el : view);
  if (lists) view.addEventListener('click', (event) => {
    const check = event.target.closest('input[type=checkbox][data-line]');
    if (!check) return;
    ctx.setBody(toggleTask(ctx.card.body, Number(check.dataset.line)));
    ctx.commit('marcar tarefa');
    ctrl.paint();
  });
  ctrl.paint();
  return ctrl;
}

const note = {
  type: 'note', label: t('Nota'), icon: 'note', size: { w: 288, h: 192 }, minSize: { w: 96, h: 72 },
  mount: (el, _card, ctx) => mountTextCard(el, ctx, t('Clique para escrever'), 'editar nota', {
    note: true, render: (body) => ctx.md(body, { alignOrderedLists: !ws.settings.showMarkdownSource }),
  }),
};

const text = {
  type: 'text', label: t('Texto'), icon: 'text', size: { w: 288, h: 72 }, minSize: { w: 48, h: 40 },
  create: () => ({ body: '' }),
  mount: (el, _card, ctx) => mountTextCard(el, ctx, t('Texto'), 'editar texto', {
    lists: true, render: (body) => renderTextWithTables(body, { alignOrderedLists: !ws.settings.showMarkdownSource }),
  }),
};

const quote = {
  type: 'quote', label: 'Quote Block', icon: 'quote', size: { w: 288, h: 72 }, minSize: { w: 120, h: 48 },
  mount(el, _card, ctx) {
    const content = ctx.h('blockquote', { class: 'quote-content' });
    const badge = mountQuoteIcon(ctx);
    el.append(ctx.h('div', { class: 'quote-block' }, badge.button, content));
    const editor = mountTextCard(content, ctx, t('Escreva uma citação…'), 'editar citação');
    return {
      get editing() { return editor.editing; },
      edit: editor.edit,
      update() { badge.update(); editor.update(); },
      destroy: badge.destroy,
    };
  },
};

// ------------------------------------------------------------------ título

const title = {
  type: 'title', label: t('Título'), icon: 'title', size: { w: 360, h: 112 }, minSize: { w: 120, h: 64 },
  mount(el, _c, ctx) {
    const content = ctx.h('div', { class: 'title-content' });
    el.append(content);
    const ctrl = {
      editing: false,
      update() {
        const card = ctx.card;
        content.replaceChildren(ctx.h(titleLevel(card), {
          class: card.body ? 'title-text' : 'title-text placeholder',
          html: renderTextLines(card.body || t('Título')),
        }));
      },
      edit(caret) {
        if (ctrl.editing) return;
        ctrl.editing = true;
        content.replaceChildren();
        return editText(content, ctx.card.body, {
          placeholder: t('Título'), pageLinks: true, caret,
          onDone(value) {
            ctrl.editing = false;
            if (value !== ctx.card.body) { ctx.setBody(value); ctx.commit('editar título'); }
            else ctrl.update();
          },
        });
      },
    };
    observeSpellView(content, (caret) => ctrl.edit(caret));
    editFromText(content, (caret) => ctrl.edit(caret));
    ctrl.update();
    return ctrl;
  },
};

// ------------------------------------------------------------------ tarefa (to-do)

const todo = {
  type: 'todo', label: t('Tarefa'), icon: 'todo', size: { w: 288, h: 96 }, minSize: { w: 120, h: 48 },
  create: () => ({ body: '' }),
  mount(el, _c, ctx) {
    const box = ctx.h('button', { class: 'check', 'data-no-drag': '', title: t('Concluir'), 'aria-label': t('Concluir') });
    const label = ctx.h('div', { class: 'todo-text' });
    el.append(ctx.h('div', { class: 'todo' }, box, label));
    const ctrl = {
      editing: false,
      update() { this.paint(); },
      paint() {
        const c = ctx.card;
        const on = c.props.checked === 'true';
        box.classList.toggle('on', on);
        box.innerHTML = on ? ctx.icon('check', 14) : '';
        label.parentElement.classList.toggle('done', on);
        label.innerHTML = renderTextLines(c.body || t('Nova tarefa'));
        label.classList.toggle('placeholder', !c.body);
      },
      edit(caret) {
        if (ctrl.editing) return;
        ctrl.editing = true;
        label.style.display = 'none';
        return editText(label.parentElement, ctx.card.body, {
          multiline: true, placeholder: 'Descreva a tarefa', className: 'todo-edit', pageLinks: true, caret,
          onControlEnter: () => ctx.insertTaskAfter(),
          onDone(v) {
            ctrl.editing = false;
            label.style.display = '';
            if (v !== ctx.card.body) { ctx.setBody(v); ctx.commit('editar tarefa'); }
            ctrl.paint();
          },
        });
      },
    };
    box.addEventListener('click', () => {
      ctx.setProp('checked', ctx.card.props.checked === 'true' ? '' : 'true');
      ctx.commit('concluir tarefa');
      ctrl.paint();
    });
    observeSpellView(label, (caret) => ctrl.edit(caret));
    editFromText(label, (caret) => ctrl.edit(caret));
    ctrl.paint();
    return ctrl;
  },
};

// ------------------------------------------------------------------ board (pasta)

function createReference(ctx, create, label, paint) {
  let pending;
  return async () => {
    const card = ctx.card;
    if (!card || card.props.ref) return card?.props.ref;
    pending ??= ctx.workspace.trackBoardTask(create(card).then((ref) => {
      if (!ctx.card) return;
      ctx.setProp('ref', ref);
      ctx.commit(label);
      paint();
      return ref;
    }).finally(() => { pending = null; }));
    return pending;
  };
}

function spaceReferenceProps(space) {
  return { target: boardDir(space.path) || '/', targetId: space.id ? String(space.id) : null, followTitle: 'true' };
}

function placeSpaceReference(at) {
  const board = ws.board;
  openBoardPicker({
    anchor: document.querySelector('[data-tool="board"]'),
    title: t('Escolher Space de referência'),
    onSelect(space) {
      if (ws.board === board) createCard('board', at, {
        body: space.title, props: spaceReferenceProps(space), edit: false,
      }).catch((error) => toast(String(error), 'error'));
    },
  });
}

const board = {
  type: 'board', label: t('Space'), icon: 'board', size: { w: 240, h: 96 }, minSize: { w: 120, h: 64 },
  // A pasta só nasce quando o nome é confirmado (ver ensureRef): evita "novo-board/" no disco.
  create: () => ({ body: t('Novo Space'), props: ws.syncedDraft ? { pendingChild: true } : {} }),
  mount(el, _c, ctx) {
    const ownIcon = (card) => {
      if (!card || card.props.followTitle === 'true') return null;
      return card.props.iconEmoji ? { emoji: card.props.iconEmoji }
        : card.props.iconImage ? { image: card.props.iconImage } : null;
    };
    const title = ctx.h('div', { class: 'ref-title' });
    const sub = ctx.h('div', { class: 'ref-sub' });
    const iconButton = ctx.h('button', {
      class: 'ref-ico board-card-icon', type: 'button', title: t('Alterar ícone da página'), 'data-no-drag': '',
      onKeydown: (event) => { if (event.key === ' ' || event.key === 'Enter') event.stopPropagation(); },
      onClick: async () => {
        try {
          const card = ctx.card;
          if (!card) return;
          const localIcon = ownIcon(card);
          if (card.props.followTitle !== 'true' && (card.props.target || localIcon)) {
            openIconPicker({
              title: t('Ícone do atalho de Space'),
              target: { path: ctx.boardPath, title: card.body, icon: localIcon },
              async onSave({ emoji, file }) {
                const image = file ? await ctx.workspace.saveAsset(file) : null;
                if (ctx.card !== card || !iconButton.isConnected) return;
                ctx.setProp('iconEmoji', emoji || null);
                ctx.setProp('iconImage', image);
                ctx.commit('alterar ícone do atalho');
              },
              onClose: () => iconButton.focus({ preventScroll: true }),
            });
            return;
          }
          const info = await ctx.workspace.resolveBoardReference(card, ctx.boardPath);
          if (iconButton.isConnected && ctx.card === card) editBoardIcon(info, iconButton);
        } catch (error) { ctx.toast(t('Não foi possível abrir o ícone: {error}', { error: error.message || error }), 'error'); }
      },
    });
    const referenceButton = ctx.h('button', {
      class: 'ref-ico board-card-icon ref-target-button', type: 'button', 'data-no-drag': '',
      title: t('Trocar Space de referência'), 'aria-label': t('Trocar Space de referência'),
      onKeydown: (event) => { if (event.key === ' ' || event.key === 'Enter') event.stopPropagation(); },
      onClick() {
        const card = ctx.card;
        openBoardPicker({
          anchor: referenceButton, title: t('Escolher Space de referência'),
          onSelect(space) {
            if (!el.isConnected || ctx.card !== card) return;
            const props = spaceReferenceProps(space);
            if (card.props.target === props.target && (card.props.targetId || null) === props.targetId) return;
            ctx.setBody(space.title);
            for (const [key, value] of Object.entries(props)) ctx.setProp(key, value);
            ctx.commit(t('Trocar Space de referência'));
          },
        });
      },
    });
    referenceButton.append(boardIconGlyph({}, 'link'));
    const followsTitle = ctx.card.props.followTitle === 'true';
    if (ctx.card.props.target || followsTitle) {
      const titleLine = ctx.h('div', { class: 'ref-title-line' }, title,
        ctx.h('span', { class: 'ref-shortcut-mark', 'aria-hidden': 'true' }, '↗'));
      el.append(ctx.h('div', { class: 'ref' }, iconButton, ctx.h('div', { class: 'ref-main' }, titleLine, sub), followsTitle ? referenceButton : null));
    } else {
      el.append(ctx.h('div', { class: 'ref' }, iconButton, ctx.h('div', { class: 'ref-main' }, title, sub)));
    }
    let loadedPath;
    let linkKey;
    let resolvedTitle;
    let missingTarget = false;
    let glyphKey;
    let iconRevision = 0;
    function paintIcon(info = {}) {
      const key = JSON.stringify(info.icon ? [info.path, info.icon] : null);
      if (glyphKey === key) return;
      glyphKey = key;
      iconButton.replaceChildren(boardIconGlyph(info));
    }
    const unsubscribe = bus.on('board:icon-changed', (info) => {
      if (ownIcon(ctx.card) || ctx.workspace.boardDir(info.path) !== loadedPath) return;
      iconRevision++;
      paintIcon(info);
    });
    const refreshLink = bus.on('objects:changed', () => { if (ctx.card?.props.target) ctrl.paint(true); });
    const refreshTitle = bus.on('board:background-edit', ({ path }) => {
      if (ctx.card?.props.followTitle === 'true' && loadedPath === boardDir(path)) ctrl.paint(true);
    });
    const ctrl = {
      editing: false,
      destroy() { iconRevision++; unsubscribe(); refreshLink(); refreshTitle(); },
      resume() { ctrl.paint(true); },
      ensureRef: createReference(ctx, (c) => ctx.workspace.createChildBoard(c.body || t('Novo Space')), 'criar board', () => ctrl.paint()),
      update() { this.paint(); },
      paint(force = false) {
        const c = ctx.card;
        const followsTitle = c.props.followTitle === 'true';
        const key = c.props.target || c.props.ref;
        const localIcon = ownIcon(c);
        const revisionKey = JSON.stringify([key, c.props.targetId, localIcon]);
        if (linkKey !== revisionKey) {
          loadedPath = null;
          resolvedTitle = undefined;
          missingTarget = false;
          paintIcon(localIcon ? { path: ctx.boardPath, icon: localIcon } : {});
        }
        title.textContent = (followsTitle && resolvedTitle) || c.body || t('Space sem nome');
        sub.textContent = followsTitle ? t(missingTarget ? 'Space indisponível' : 'Space de referência')
          : c.props.target ? t('Atalho para Space · dois cliques para abrir')
          : c.props.pendingChild ? t('Criar ao aplicar')
          : c.props.ref ? t('{path}/ · dois cliques para abrir', { path: c.props.ref }) : t('dois cliques para abrir');
        iconButton.setAttribute('aria-label', t('Alterar ícone da página {title}', { title: title.textContent }));
        iconButton.disabled = !key;
        if (!force && linkKey === revisionKey) return;
        linkKey = revisionKey;
        const revision = ++iconRevision;
        if (key) ctx.workspace.resolveBoardReference(c, ctx.boardPath).then((info) => {
          if (iconRevision !== revision) return;
          loadedPath = ctx.workspace.boardDir(info.path);
          if (!localIcon) paintIcon(info);
          if (followsTitle) {
            resolvedTitle = info.title;
            missingTarget = false;
            ctrl.paint();
          }
        }).catch(() => {
          if (iconRevision !== revision) return;
          loadedPath = null;
          if (!localIcon) paintIcon();
          if (followsTitle) {
            resolvedTitle = undefined;
            missingTarget = true;
            ctrl.paint();
          }
        });
      },
      edit() {
        if (ctx.card.props.followTitle === 'true') { referenceButton.click(); return; }
        if (ctrl.editing) return;
        ctrl.editing = true;
        title.style.display = 'none';
        editText(title.parentElement, ctx.card.body, {
          placeholder: t('Nome do Space'), className: 'ref-edit', selectAll: !ctx.card.props.ref && !ctx.card.props.target,
          onDone(v) {
            ctrl.editing = false;
            title.style.display = '';
            const nv = v.trim() || ctx.card.body || t('Novo Space');
            if (nv !== ctx.card.body) {
              ctx.setBody(nv);
              ctx.commit('renomear board');
              if (ctx.card.props.ref) ctx.workspace.trackBoardTask(ctx.workspace.renameChildBoard(ctx.card.props.ref, nv));
            }
            ctrl.paint();
            if (!ws.syncedDraft && !ctx.card.props.target) ctrl.ensureRef().catch((e) => ctx.toast(t('Não foi possível criar a página: {error}', { error: e }), 'error'));
          },
        });
      },
    };
    el.addEventListener('dblclick', async (e) => {
      if (state.tool !== 'select' || e.target.closest('textarea, [data-no-drag]')) return;
      e.stopPropagation();
      const reuseCurrentTab = e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;
      if (ws.syncedDraft) {
        ctx.toast(t('Aplique ou cancele a edição do grupo primeiro.'), 'info');
        return;
      }
      const source = ctx.workspace.ws.path;
      try {
        if (!ctx.card.props.target) await ctrl.ensureRef();
        if (!ctx.card || !el.isConnected) return;
        const { path } = await ctx.workspace.resolveBoardReference(ctx.card, source);
        await ctx.workspace.openBoard(path, { existingOnly: true, reuseCurrentTab });
      } catch (error) { ctx.toast(t('Não foi possível abrir: {error}', { error: error.message || error }), 'error'); }
    });
    ctrl.paint();
    return ctrl;
  },
};

// ------------------------------------------------------------------ quadro (frame)

const frame = {
  type: 'frame', label: t('Quadro'), icon: 'frame', size: { w: 480, h: 336 }, minSize: { w: 144, h: 96 },
  create: () => ({ body: t('Quadro') }),
  mount(el, _c, ctx) {
    const title = ctx.h('div', { class: 'frame-title' });
    el.append(title);
    const ctrl = {
      editing: false,
      update() { this.paint(); },
      paint() {
        el.dataset.titleSize = ctx.card.props.size || 'm';
        title.innerHTML = renderTextLines(ctx.card.body || t('Quadro'));
      },
      edit(caret) {
        if (ctrl.editing) return;
        ctrl.editing = true;
        title.style.display = 'none';
        return editText(el, ctx.card.body, {
          placeholder: t('Título do quadro'), className: 'frame-edit', pageLinks: true, caret,
          onDone(v) {
            ctrl.editing = false;
            title.style.display = '';
            if (v !== ctx.card.body) { ctx.setBody(v); ctx.commit('renomear quadro'); }
            ctrl.paint();
          },
        });
      },
    };
    editFromText(title, (caret) => ctrl.edit(caret));
    ctrl.paint();
    return ctrl;
  },
};

// ------------------------------------------------------------------ link

const link = {
  type: 'link', label: 'Link', icon: 'link', size: { w: 288, h: 72 }, minSize: { w: 120, h: 48 },
  mount(el, _c, ctx) {
    const t = ctx.h('div', { class: 'ref-title' });
    const u = ctx.h('div', { class: 'ref-sub' });
    el.append(ctx.h('div', { class: 'ref' }, ctx.h('span', { class: 'ref-ico', html: ctx.icon('link', 20) }), ctx.h('div', { class: 'ref-main' }, t, u)));
    const ctrl = {
      update() { this.paint(); },
      paint() { const c = ctx.card; t.textContent = c.body || c.props.url || 'Link'; u.textContent = c.props.url || ''; },
    };
    el.addEventListener('dblclick', (e) => { e.stopPropagation(); const url = ctx.card?.props.url; if (/^https?:|^mailto:/.test(url || '')) ctx.openUrl(url); });
    ctrl.paint();
    return ctrl;
  },
};

// ------------------------------------------------------------------ desenho livre

const draw = {
  type: 'draw', label: 'Desenho', icon: 'draw', size: { w: 60, h: 60 }, minSize: { w: 4, h: 4 }, resizable: false,
  mount(el, _c, ctx) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'ink-svg');
    s.style.overflow = 'visible';
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('class', 'ink');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    s.append(p);
    el.append(s);
    const ctrl = {
      update() { this.paint(); },
      paint() {
        const c = ctx.card;
        const pts = c.body.trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((a) => a.length === 2 && a.every(Number.isFinite));
        p.setAttribute('d', pts.length ? `M${pts.map((a) => `${a[0]} ${a[1]}`).join(' L')}` : '');
        p.setAttribute('stroke-width', c.props.sw || '3');
        s.setAttribute('width', c.w); s.setAttribute('height', c.h);
      },
    };
    ctrl.paint();
    return ctrl;
  },
};

const hexColor = {
  type: 'hex-color', label: t('Cor HEX'), icon: 'rectangle', size: { w: 144, h: 72 }, minSize: { w: 96, h: 48 },
  create: () => ({ body: '#5b8def' }),
  mount(el, _card, ctx) {
    const view = ctx.h('code', { class: 'hex-color-code' });
    el.append(view);
    const ctrl = {
      editing: false,
      update() {
        const color = normalizeHex(ctx.card.body) || '#5b8def';
        const contrast = contrastingTextColor(color);
        el.style.backgroundColor = color;
        el.style.color = contrast;
        el.parentElement.style.setProperty('--hex-contrast', contrast);
        view.textContent = color.toUpperCase();
      },
      edit() {
        if (ctrl.editing) return;
        ctrl.editing = true;
        view.hidden = true;
        return editText(el, ctx.card.body, { selectAll: true, placeholder: '#5b8def', onDone(value) {
          ctrl.editing = false;
          view.hidden = false;
          const color = normalizeHex(value);
          if (color && color !== ctx.card.body) {
            ctx.setBody(color);
            ctx.commit('editar cor HEX');
          } else if (!color) ctx.toast(t('Use uma cor como #5B8DEF ou #ABC.'), 'error');
          ctrl.update();
        } });
      },
    };
    editFromText(view, () => ctrl.edit());
    ctrl.update();
    return ctrl;
  },
};

// ------------------------------------------------------------------ registro

export function registerBuiltins(tela) {
  for (const def of [note, text, title, todo, quote, hexColor, rating, tag, codeBlock, alarmCard, board, doc, image, framedImage, banner, frame, link, bookmark, buttonMark, rectangle, divider, draw, line, syncedGroup,
    tableCard, database, databaseQuery, audioCard]) tela.registerCardType(def);

  tela.registerTool({ id: 'select', label: t('Selecionar (V)'), icon: 'select', key: 'v', order: 0, mode: 'select' });
  tela.registerTool({ id: 'note', label: t('Nota (N)'), icon: 'note', key: 'n', order: 10, create: { cardType: 'note' } });
  tela.registerTool({ id: 'text', label: t('Texto (T)'), icon: 'text', key: 't', order: 20, create: { cardType: 'text' } });
  tela.registerTool({ id: 'title', label: t('Título'), icon: 'title', order: 25, create: { cardType: 'title', drag: false } });
  tela.registerTool({ id: 'board', label: t('Space (B)'), icon: 'board', key: 'b', order: 30, toolbarGroup: 'board', create: { cardType: 'board', drag: false } });
  tela.registerTool({ id: 'space-reference', label: t('Space de referência'), icon: 'shortcut', order: 31, toolbarGroup: 'board', action: placeSpaceReference });
  tela.registerTool({ id: 'image', label: t('Imagem (I)'), icon: 'image', key: 'i', order: 40, run: imageTool.run });
  tela.registerTool({ id: 'bookmark', label: 'Bookmark', icon: 'bookmark', order: 45, create: { cardType: 'bookmark', drag: false } });
  tela.registerTool({ id: 'doc', label: t('Tópicos (D)'), icon: 'doc', key: 'd', order: 50, create: { cardType: 'doc', drag: false } });
  tela.registerTool({ id: 'frame', label: t('Quadro (F)'), icon: 'frame', key: 'f', order: 60, create: { cardType: 'frame' } });
  tela.registerTool({ id: 'todo', label: t('Tarefa (C)'), icon: 'todo', key: 'c', order: 70, create: { cardType: 'todo', drag: false } });
  tela.registerTool({ id: 'rating', label: t('Estrelas'), icon: 'star', order: 72, toolbarGroup: 'metadata', create: { cardType: 'rating', drag: false } });
  tela.registerTool({ id: 'tag', label: t('Tag ou menção'), icon: 'hash', order: 74, toolbarGroup: 'metadata', create: { cardType: 'tag', drag: false } });
  tela.registerTool({ id: 'draw', label: t('Desenhar (P)'), icon: 'draw', key: 'p', order: 80, menu: true, mode: 'draw' });
  tela.registerTool({ id: 'arrow', label: t('Seta (A)'), icon: 'arrow', key: 'a', order: 90, mode: 'arrow' });
  tela.registerTool({ id: 'format-copy', label: t('Copiar formato'), icon: 'format-copy', order: 91 });
  tela.registerTool({ id: 'scratchpad', label: t('Salvar formato'), icon: 'floppy', order: 92 });

  // menu "…"
  tela.registerTool({ id: 'image-frame', label: t('Imagem com moldura'), icon: 'image', menu: true, order: 93, run: imageTool.runFramed });
  tela.registerTool({ id: 'audio', label: t('Adicionar áudio'), icon: 'audio', menu: true, order: 93.5, create: { cardType: 'audio', drag: false } });
  tela.registerTool({ id: 'code', label: t('Bloco de código'), icon: 'code', menu: true, order: 94, create: { cardType: 'code' } });
  tela.registerTool({ id: 'hex-color', label: t('Cor HEX'), icon: 'rectangle', menu: true, order: 96, create: { cardType: 'hex-color' } });
  tela.registerTool({ id: 'quote', label: 'Quote Block', icon: 'quote', menu: true, order: 95, create: { cardType: 'quote' } });
  tela.registerTool({ id: 'rectangle', label: t('Retângulo'), icon: 'rectangle', menu: true, order: 100, create: { cardType: 'rectangle' } });
  tela.registerTool({ id: 'divider', label: t('Divisor'), icon: 'divider', menu: true, order: 105, create: { cardType: 'divider', drag: false } });
  tela.registerTool({ id: 'database', label: t('Base de dados'), icon: 'table', menu: true, order: 107, create: { cardType: 'database' } });
  tela.registerTool({ id: 'alarm', label: t('Alarme ou lembrete'), icon: 'bell', menu: true, order: 109, create: { cardType: 'alarm', drag: false } });
  tela.registerTool({ id: 'database-query', label: t('Consulta de dados'), icon: 'link', menu: true, order: 108, create: { cardType: 'database-query' } });
  tela.registerTool({ id: 'table', label: t('Tabela'), icon: 'table', menu: true, order: 110, create: { cardType: 'table' } });
}
