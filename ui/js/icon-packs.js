import { navigateResults, modal } from './dialogs.js';
import { uid } from './core/format.js';
import { h } from './core/util.js';
import { t } from './i18n.js';

// Packs stay on this device. Only a chosen PNG enters the workspace.
async function packs(mode, run) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('anvil-icon-packs', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('packs', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('packs', mode);
      const request = run(tx.objectStore('packs'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Draw as an isolated image, never inject the contents of an SVG into the DOM.
async function rasterize(file) {
  if (file.size > 4 * 1024 * 1024) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 16777216) return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ratio = 128 / Math.max(img.naturalWidth, img.naturalHeight);
    const w = img.naturalWidth * ratio, height = img.naturalHeight * ratio;
    canvas.getContext('2d').drawImage(img, (128 - w) / 2, (128 - height) / 2, w, height);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    return png && { name: file.name.replace(/\.[^.]+$/, ''), png };
  } catch { return null; }
  finally { URL.revokeObjectURL(url); }
}

export function iconPacks(choose) {
  const files = h('input', { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp,.gif,.svg', hidden: true });
  const folder = h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true });
  const add = h('button', { class: 'btn', onClick: () => folder.click() }, t('Importar pasta'));
  const select = h('button', { class: 'btn', onClick: () => files.click() }, t('Escolher arquivos'));
  const status = h('div', { class: 'small muted', role: 'status' });
  const pack = h('select', { class: 'field', 'aria-label': t('Pacotes de ícones') });
  const remove = h('button', { class: 'btn' }, t('Remover'));
  const query = h('input', { type: 'search', class: 'field', placeholder: t('Buscar ícone…'), 'aria-label': t('Buscar ícone…') });
  const grid = h('div', { class: 'pack-grid' });
  const library = h('div', { class: 'pack-library', hidden: true }, h('div', { class: 'pack-actions' }, pack, remove), query, grid);
  const panel = h('div', { id: 'board-icon-packs', role: 'tabpanel', 'aria-labelledby': 'board-icon-pack-tab', hidden: true },
    h('div', { class: 'pack-actions' }, add, select, files, folder),
    h('p', { class: 'small muted' }, 'PNG, SVG, WebP, JPG, GIF · 256 ' + t('ícones por pacote') + ' · 4 MB'), status, library);
  let loaded = false, entries = [], urls = [];
  function release() {
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
  }
  function render() {
    release();
    const term = query.value.trim().toLowerCase();
    const items = entries.find(entry => entry.id === pack.value)?.items || [];
    grid.replaceChildren(...items.filter(item => item.name.toLowerCase().includes(term)).map(({ name, png }) => {
      const url = URL.createObjectURL(png);
      urls.push(url);
      return h('button', { type: 'button', title: name, 'aria-label': name,
        onClick: () => choose(new File([png], 'icone.png', { type: 'image/png' })) },
        h('img', { alt: '', src: url, loading: 'lazy' }));
    }));
    grid.scrollTop = 0;
    if (!grid.childElementCount) grid.append(h('span', { class: 'muted small' }, t('Nenhum ícone encontrado.')));
  }
  async function refresh(id) {
    entries = await packs('readonly', store => store.getAll());
    if (!panel.isConnected) return;
    loaded = true;
    library.hidden = !entries.length;
    pack.replaceChildren(...entries.map(entry => h('option', { value: entry.id }, entry.name + ' (' + entry.items.length + ')')));
    if (id) pack.value = id;
    query.value = '';
    render();
  }
  const fail = error => { status.textContent = error.message || String(error); };
  async function importFiles(event) {
    const input = event.target;
    const images = [...input.files].filter(file => /\.(svg|png|webp|jpe?g|gif)$/i.test(file.name));
    input.value = '';
    if (!images.length || images.length > 256) { status.textContent = t('Escolha de 1 a 256 imagens.'); return; }
    const name = images[0].webkitRelativePath?.split('/')[0] || images[0].name.replace(/\.[^.]+$/, '');
    add.disabled = select.disabled = remove.disabled = true;
    try {
      const items = [];
      for (const [i, image] of images.entries()) {
        if (!panel.isConnected) return;
        status.textContent = (i + 1) + ' / ' + images.length;
        const item = await rasterize(image);
        if (item) items.push(item);
      }
      if (!items.length) { status.textContent = t('Nenhum ícone encontrado.'); return; }
      const id = uid('pack');
      await packs('readwrite', store => store.add({ id, name, items }));
      await refresh(id);
      status.textContent = t('Ícones importados') + ' ' + items.length + ' / ' + images.length;
    } catch (error) { fail(error); }
    finally { add.disabled = select.disabled = remove.disabled = false; }
  }
  files.onchange = folder.onchange = importFiles;
  navigateResults(query, grid, { grid: true });
  query.oninput = render;
  pack.onchange = () => { query.value = ''; render(); };
  remove.onclick = () => {
    const id = pack.value;
    const dialog = modal({ title: pack.selectedOptions[0].textContent, className: 'pack-confirm',
      trapFocus: true, onClose: () => remove.focus() });
    const cancel = h('button', { class: 'btn', onClick: dialog.close }, t('Cancelar'));
    const accept = h('button', { class: 'btn primary', async onClick() {
      dialog.close();
      try {
        await packs('readwrite', store => store.delete(id));
        status.textContent = '';
        await refresh();
        if (library.hidden) add.focus();
      } catch (error) { fail(error); }
    } }, t('Remover'));
    dialog.body.append(h('p', {}, t('Remover o pacote deste dispositivo? Os ícones já aplicados serão mantidos.')),
      h('div', { class: 'modal-actions' }, cancel, accept));
    cancel.focus();
  };
  return { panel, release, open() { if (!loaded) refresh().catch(fail); } };
}
