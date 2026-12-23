import { t } from './i18n.js';
import { h, icon } from './core/util.js';
import * as W from './core/workspace.js';
import { modal } from './dialogs.js';
import { iconPacks } from './icon-packs.js';
import { createEmojiPicker, rememberEmoji } from './emoji-picker.js';

const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

export function boardIconGlyph(tab, fallback = 'board') {
  const glyph = h('span', { class: 'tab-icon', 'aria-hidden': 'true' });
  if (tab.icon?.emoji) glyph.textContent = tab.icon.emoji;
  else {
    glyph.innerHTML = icon(fallback, 17);
    if (tab.icon?.image) {
      W.assetURL(tab.icon.image, tab.path).then((src) => {
        const img = h('img', { alt: '', onLoad: () => glyph.replaceChildren(img) });
        img.src = src;
      }).catch(() => {});
    }
  }
  return glyph;
}

export function openBoardPicker({ anchor, onOpen, onCreate, onSelect, title = t('Abrir uma aba') }) {
  const dialog = modal({ title, className: 'board-picker', trapFocus: true,
    onClose: () => anchor?.isConnected && anchor.focus({ preventScroll: true }),
  });
  const query = h('input', {
    class: 'field', type: 'search', placeholder: t('Buscar Spaces…'), 'aria-label': t('Buscar Spaces'),
  });
  const results = h('div', { class: 'board-picker-results', 'aria-busy': 'true' }, h('p', { class: 'muted' }, t('Carregando Spaces…')));
  const create = onCreate && h('button', { class: 'btn primary', onClick: () => { dialog.close(); onCreate(); } }, t('Novo Space'));
  dialog.body.append(h('div', { class: 'board-picker-head' }, query, create), results);

  let boards;
  function render() {
    if (!boards) return;
    const term = query.value.trim().toLocaleLowerCase();
    const matches = boards.filter(({ title, path }) => `${title} ${W.boardDir(path)}`.toLocaleLowerCase().includes(term));
    results.replaceChildren(...matches.map((tab) => h('button', {
      class: 'result board-picker-item', onClick: () => {
        dialog.close();
        if (onSelect) onSelect(tab);
        else onOpen(tab.path);
      },
    }, boardIconGlyph(tab), h('span', { class: 'board-picker-label' },
      h('span', { class: 'board-picker-title' }, tab.title),
      tab.path.length ? h('span', { class: 'r-path' }, tab.path.join(' › ')) : null))));
    if (!matches.length) results.append(h('p', { class: 'muted' }, t('Nenhum Space encontrado.')));
  }

  query.addEventListener('input', render);
  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') results.querySelector('button')?.click();
  });
  query.focus();
  W.listBoards().then((list) => {
    boards = list;
    results.setAttribute('aria-busy', 'false');
    if (dialog.el.isConnected) render();
  }).catch(() => {
    if (!dialog.el.isConnected) return;
    results.setAttribute('aria-busy', 'false');
    results.replaceChildren(h('p', { role: 'alert' }, t('Não foi possível listar os Spaces.')));
  });
}

async function iconFile(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const size = Math.min(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 64, 64);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(t('Não foi possível converter essa imagem.'));
  return new File([blob], 'icone-do-board.png', { type: 'image/png' });
}

export function editBoardIcon(tab, anchor) {
  openIconPicker({
    title: t('Ícone do Space'), target: tab,
    onSave: (choice) => W.setBoardIcon(tab.path, choice),
    onClose() {
      const focus = anchor.isConnected ? anchor : document.querySelector('#board-tabs [aria-selected="true"]');
      focus?.focus({ preventScroll: true });
    },
  });
}

export function openIconPicker({ title, target, fallback, onSave, onClose }) {
  const packs = iconPacks(file => save({ packFile: file }));
  const dialog = modal({ title, className: 'board-icon-editor', trapFocus: true, onClose() {
    packs.release();
    onClose?.();
  } });
  const picker = h('input', { type: 'file', hidden: true, accept: IMAGE_TYPES, 'aria-label': t('Arquivo de ícone') });
  const status = h('p', { class: 'small', role: 'status' });
  let saving = false;

  async function save(choice) {
    if (saving) return;
    saving = true;
    status.textContent = t('Salvando…');
    status.className = 'small muted';
    try {
      const file = choice.packFile || (choice.file ? await iconFile(choice.file) : null);
      if (!dialog.el.isConnected) return;
      await onSave({ emoji: choice.emoji, file });
      if (choice.emoji) rememberEmoji(choice.emoji);
      dialog.close();
    } catch (error) {
      status.textContent = t('Não foi possível salvar o ícone. {error}', { error: error.message || error });
      status.className = 'small err';
    } finally { saving = false; }
  }

  picker.addEventListener('change', () => {
    if (picker.files[0]) save({ file: picker.files[0] });
    picker.value = '';
  });
  const emojiPicker = createEmojiPicker((emoji) => save({ emoji }), target.icon?.emoji);
  const upload = h('button', { class: 'btn primary', onClick: () => { if (!saving) picker.click(); } }, t('Enviar imagem'));
  const panels = [
    h('div', { id: 'board-icon-emojis', role: 'tabpanel', 'aria-labelledby': 'board-icon-emoji-tab' }, emojiPicker.view),
    h('div', { id: 'board-icon-imagem', role: 'tabpanel', 'aria-labelledby': 'board-icon-image-tab', hidden: true },
      h('div', { class: 'board-image-picker' }, upload, h('span', { class: 'muted small' }, t('PNG, JPG, WebP ou GIF')), picker)),
    packs.panel,
  ];
  const modes = [
    h('button', { id: 'board-icon-emoji-tab', role: 'tab', 'aria-controls': panels[0].id, onClick: () => selectMode(0) }, t('Emojis')),
    h('button', { id: 'board-icon-image-tab', role: 'tab', 'aria-controls': panels[1].id, onClick: () => selectMode(1) }, t('Imagem')),
    h('button', { id: 'board-icon-pack-tab', role: 'tab', 'aria-controls': panels[2].id, onClick: () => selectMode(2) }, t('Pacotes de ícones')),
  ];
  function selectMode(index) {
    if (index === 2) packs.open();
    modes.forEach((mode, i) => {
      mode.tabIndex = i === index ? 0 : -1;
      mode.setAttribute('aria-selected', String(i === index));
      panels[i].hidden = i !== index;
    });
  }
  const modeBar = h('div', { class: 'board-icon-modes', role: 'tablist', 'aria-label': t('Tipo de ícone'), onKeydown: (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? modes.length - 1
      : (modes.indexOf(event.target) + offset + modes.length) % modes.length;
    if (!modes[index]) return;
    event.preventDefault();
    selectMode(index);
    modes[index].focus();
  } }, modes);
  selectMode(0);
  dialog.body.append(
    h('div', { class: 'board-icon-editor-title' }, boardIconGlyph(target, fallback), h('span', { class: 'board-icon-target' }, target.title),
      target.icon ? h('button', { class: 'board-icon-remove', onClick: () => save({}) }, t('Remover ícone')) : null),
    modeBar, ...panels,
    status,
  );
  emojiPicker.focus();
}
