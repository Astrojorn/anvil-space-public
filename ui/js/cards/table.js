import { t } from '../i18n.js';
import { h, icon, writeClipboardText } from '../core/util.js';
import { renderTextLines } from '../core/markdown.js';
import { insertTableAxis, moveTableAxis, newTable, readTable, removeTableAxis, tableColors } from '../core/table.js';
import { menu } from '../dialogs.js';

const control = (className, label, props = {}) => h('button', {
  type: 'button', class: 'table-control ' + className, title: label, 'aria-label': label, 'data-no-drag': true,
  onKeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); },
  ...props,
});

export const tableCard = {
  type: 'table', label: t('Tabela'), icon: 'table', size: { w: 432, h: 168 }, minSize: { w: 156, h: 144 },
  create: () => ({ body: JSON.stringify(newTable()), edit: false }),
  mount(host, initial, ctx) {
    let body = initial.body;
    let model = readTable(body);
    let editor;
    let closeAxisMenu;
    let cancelDrag;
    const grid = h('table', { class: 'table-grid', 'aria-label': t('Tabela editável') });
    const scroller = h('div', { class: 'table-scroll', 'data-table-scroll': true }, grid);
    let pointer;
    let hoveredCell;
    let revealed = [];
    function revealAt(target) {
      const cell = target?.closest('td, th');
      if (cell === hoveredCell) return;
      hoveredCell = cell;
      const { tableRow, tableColumn } = cell?.dataset || {};
      const rowGrip = grid.tBodies[0]?.rows[tableRow]?.cells[0]?.firstElementChild;
      const columnGrip = grid.tHead?.rows[0]?.cells[Number(tableColumn) + 1]?.firstElementChild;
      const overCell = cell?.classList.contains('table-cell');
      const next = [rowGrip, columnGrip].filter((grip) => grip && (overCell || revealed.includes(grip)));
      for (const grip of revealed) if (!next.includes(grip)) grip.removeAttribute('data-table-revealed');
      for (const grip of next) if (!revealed.includes(grip)) grip.setAttribute('data-table-revealed', '');
      grid.toggleAttribute('data-table-hover', next.length > 0);
      revealed = next;
    }
    scroller.addEventListener('pointermove', (event) => {
      if (cancelDrag) return;
      pointer = [event.clientX, event.clientY];
      revealAt(event.target);
    });
    scroller.addEventListener('pointerleave', () => { pointer = undefined; revealAt(); });
    scroller.addEventListener('scroll', () => {
      if (!pointer || cancelDrag) return;
      const hit = document.elementFromPoint(...pointer);
      revealAt(grid.contains(hit) ? hit : undefined);
    });

    const labelFor = (axis) => axis === 'row' ? 'linha' : 'coluna';
    const entries = (axis) => axis === 'row' ? model.rows : model.columns;

    const add = (axis) => control('table-add table-add-' + axis, t(axis === 'row' ? 'Adicionar linha' : 'Adicionar coluna'), {
      html: icon('plus', 11),
      onClick() {
        const index = entries(axis).length;
        change('adicionar ' + labelFor(axis), () => insertTableAxis(model, axis, index));
        getCell(axis === 'row' ? index : 0, axis === 'column' ? index : 0)?.focus();
      },
    });
    if (!ctx.readOnly) ctx.mountDragGrips(host, 'bloco de tabela');
    host.append(h('div', { class: 'table-shell' }, scroller, add('column'), add('row')));

    function save(label) {
      const value = JSON.stringify(model);
      if (!ctx.isActive() || value === body) return;
      body = value;
      ctx.setBody(value);
      ctx.commit(label);
    }

    function change(label, mutate) {
      if (!ctx.isActive()) return;
      editor?.blur();
      mutate();
      paint();
      save(label);
    }

    function getCell(row, col) {
      return grid.tBodies[0]?.rows[row]?.cells[col + 1]?.querySelector('.table-cell-value');
    }

    function editCell(view, row, col) {
      if (!ctx.isActive()) return;
      editor?.blur();
      ctx.selectCard();
      const cell = view.parentElement;
      const value = model.rows[row].cells[col];
      const input = h('textarea', {
        class: 'table-cell-editor', 'aria-label': t('Editar linha {row}, coluna {column}', { row: row + 1, column: col + 1 }),
        rows: 1, spellcheck: false,
      });
      input.value = value;
      editor = input;
      view.hidden = true;
      cell.append(input);
      const fit = () => {
        input.style.height = '0px';
        input.style.height = Math.min(160, input.scrollHeight + 2) + 'px';
      };
      fit();

      let cancelled = false;
      input.addEventListener('input', fit);
      input.addEventListener('blur', () => {
        if (editor !== input) return;
        editor = undefined;
        input.remove();
        view.hidden = false;
        if (cancelled || !ctx.isActive() || input.value === value) return;
        model.rows[row].cells[col] = input.value;
        view.innerHTML = renderTextLines(input.value);
        save('editar célula da tabela');
      });
      input.addEventListener('keydown', (event) => {
        if (event.isComposing) return;
        const { key, shiftKey } = event;
        if (key === 'Enter' && shiftKey) return;
        if (key === 'Escape' || key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          cancelled = key === 'Escape';
          input.blur();
          view.focus({ preventScroll: true });
        } else if (key === 'Tab') {
          const width = model.columns.length;
          const next = row * width + col + (shiftKey ? -1 : 1);
          const target = getCell(Math.floor(next / width), next % width);
          event.stopPropagation();
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }
      });
      input.focus({ preventScroll: true });
      input.setSelectionRange(value.length, value.length);
    }

    function openAxisMenu(anchor, axis, index) {
      if (!ctx.isActive()) return;
      editor?.blur();
      ctx.selectCard();
      const noun = labelFor(axis);
      const copy = (position, from) => insertTableAxis(model, axis, position, from);
      const action = (label, glyph, mutate, options) => ({
        label: t(label), glyph, ...options, run: () => {
          change(label.toLowerCase(), mutate);
          const controls = grid.querySelectorAll('.table-' + axis + '-grip');
          controls[Math.min(index, controls.length - 1)]?.focus({ preventScroll: true });
        },
      });
      const active = entries(axis)[index].color;
      closeAxisMenu = menu(anchor, [
        { header: t(axis === 'row' ? 'Linha {number}' : 'Coluna {number}', { number: index + 1 }) },
        action(axis === 'row' ? 'Inserir linha acima' : 'Inserir coluna à esquerda', '+', () => copy(index)),
        action(axis === 'row' ? 'Inserir linha abaixo' : 'Inserir coluna à direita', '+', () => copy(index + 1)),
        action(axis === 'row' ? 'Duplicar linha' : 'Duplicar coluna', '⧉', () => copy(index + 1, index)),
        { sep: true },
        action(axis === 'row' ? 'Mover para cima' : 'Mover para a esquerda', axis === 'row' ? '↑' : '←',
          () => moveTableAxis(model, axis, index, index - 1), { disabled: index === 0 }),
        action(axis === 'row' ? 'Mover para baixo' : 'Mover para a direita', axis === 'row' ? '↓' : '→',
          () => moveTableAxis(model, axis, index, index + 1), { disabled: index === entries(axis).length - 1 }),
        { sep: true },
        { header: t(axis === 'row' ? 'Cor da linha' : 'Cor da coluna') },
        { swatches: tableColors.map(([value, label]) => ({
          label: t(label), color: value ? 'var(--c-' + value + ')' : '', active: active === value,
          run: () => {
            change('alterar cor da ' + noun, () => { entries(axis)[index].color = value; });
            grid.querySelectorAll('.table-' + axis + '-grip')[index]?.focus({ preventScroll: true });
          },
        })) },
        { sep: true },
        action(axis === 'row' ? 'Limpar linha' : 'Limpar coluna', '⌫', () => {
          if (axis === 'row') model.rows[index].cells.fill('');
          else for (const item of model.rows) item.cells[index] = '';
        }),
        { label: t(axis === 'row' ? 'Excluir linha' : 'Excluir coluna'), icon: 'trash', className: 'table-menu-delete', disabled: entries(axis).length === 1,
          run: () => {
            change('excluir ' + noun, () => removeTableAxis(model, axis, index));
            grid.querySelectorAll('.table-' + axis + '-grip')[Math.min(index, entries(axis).length - 1)]?.focus({ preventScroll: true });
          } },
      ], { side: 'right', className: 'table-axis-menu' });
    }

    function startDrag(event, anchor, axis, index) {
      if (event.button !== 0 || event.shiftKey || !ctx.isActive()) return;
      editor?.blur();
      ctx.selectCard();
      closeAxisMenu?.();
      cancelDrag?.();
      const { clientX, clientY, pointerId } = event;
      let dragging = false;
      let last;
      let frame = 0;
      let marker;
      let destination = index;
      const attribute = 'data-table-' + axis;
      const axisKey = axis === 'row' ? 'tableRow' : 'tableColumn';
      const axisMark = (at) => grid.querySelectorAll('[' + attribute + '="' + at + '"]');
      const cleanMarker = () => marker?.forEach((cell) => cell.removeAttribute('data-table-drop'));
      const update = () => {
        frame = 0;
        const bounds = scroller.getBoundingClientRect();
        if (!last || last.x < bounds.left || last.x >= bounds.right || last.y < bounds.top || last.y >= bounds.bottom) {
          cleanMarker();
          destination = index;
          return;
        }
        const vertical = axis === 'row';
        const offset = vertical ? last.y : last.x;
        const start = vertical ? bounds.top : bounds.left;
        const end = vertical ? bounds.bottom : bounds.right;
        const speed = offset < start + 28 ? Math.max(-18, (offset - start - 28) * .5)
          : offset > end - 28 ? Math.min(18, (offset - end + 28) * .5) : 0;
        const old = vertical ? scroller.scrollTop : scroller.scrollLeft;
        if (vertical) scroller.scrollTop += speed;
        else scroller.scrollLeft += speed;
        const hit = document.elementFromPoint(last.x, last.y)?.closest('[' + attribute + ']');
        const target = grid.contains(hit) ? Number(hit.dataset[axisKey]) : index;
        if (target !== destination) {
          cleanMarker();
          destination = target;
          if (destination !== index) {
            marker = axisMark(destination);
            const side = destination < index ? 'before' : 'after';
            marker.forEach((cell) => { cell.dataset.tableDrop = axis + '-' + side; });
          }
        }
        if (old !== (vertical ? scroller.scrollTop : scroller.scrollLeft)) frame = requestAnimationFrame(update);
      };
      function move(next) {
        if (next.pointerId !== pointerId) return;
        if (!dragging && Math.hypot(next.clientX - clientX, next.clientY - clientY) < 5) return;
        if (!dragging) {
          dragging = true;
          anchor.setAttribute('data-grabbing', '');
        }
        last = { x: next.clientX, y: next.clientY };
        if (!frame) frame = requestAnimationFrame(update);
      }
      function finish(next) {
        if (next?.pointerId !== undefined && next.pointerId !== pointerId) return;
        if (frame) cancelAnimationFrame(frame);
        if (dragging && next?.type === 'pointerup') {
          last = { x: next.clientX, y: next.clientY };
          update();
          if (frame) cancelAnimationFrame(frame);
        }
        cleanMarker();
        anchor.removeAttribute('data-grabbing');
        anchor.removeEventListener('pointermove', move);
        anchor.removeEventListener('pointerup', finish);
        anchor.removeEventListener('pointercancel', finish);
        anchor.removeEventListener('lostpointercapture', finish);
        if (anchor.hasPointerCapture(pointerId)) anchor.releasePointerCapture(pointerId);
        cancelDrag = undefined;
        if (next?.type !== 'pointerup') return;
        const hit = document.elementFromPoint(next.clientX, next.clientY);
        pointer = scroller.contains(hit) ? [next.clientX, next.clientY] : undefined;
        revealAt(grid.contains(hit) ? hit : undefined);
        if (!dragging) openAxisMenu(anchor, axis, index);
        else if (destination !== index) {
          change('mover ' + labelFor(axis), () => moveTableAxis(model, axis, index, destination));
          grid.querySelectorAll('.table-' + axis + '-grip')[destination]?.focus({ preventScroll: true });
        }
      }
      cancelDrag = finish;
      anchor.setPointerCapture(pointerId);
      anchor.addEventListener('pointermove', move);
      anchor.addEventListener('pointerup', finish);
      anchor.addEventListener('pointercancel', finish);
      anchor.addEventListener('lostpointercapture', finish);
    }

    function grip(axis, index) {
      const button = control('table-grip table-' + axis + '-grip',
        t(axis === 'row' ? 'Mover ou editar linha {number}' : 'Mover ou editar coluna {number}', { number: index + 1 }), {
        'aria-haspopup': 'menu',
        onPointerdown: (event) => startDrag(event, button, axis, index),
        onClick(event) { if (!event.detail) openAxisMenu(button, axis, index); },
        onContextmenu(event) {
          ctx.itemContext(event, () => openAxisMenu(button, axis, index));
        },
      });
      button.append(h('span', { class: 'table-grip-dots', 'aria-hidden': 'true' },
        Array.from({ length: 6 }, () => h('i'))));
      return button;
    }

    function openCellMenu(anchor, row, col, point) {
      if (ctx.readOnly) return;
      const value = model.rows[row].cells[col];
      closeAxisMenu = menu(anchor, [
        { label: t('Editar célula'), icon: 'text', run: () => editCell(anchor.querySelector('.table-cell-value'), row, col) },
        { label: t('Copiar célula'), icon: 'copy', disabled: !value,
          run: () => writeClipboardText(value).catch((error) => ctx.toast(error.message, 'error')) },
        { label: t('Limpar célula'), icon: 'trash', disabled: !value,
          run: () => change('limpar célula da tabela', () => { model.rows[row].cells[col] = ''; }) },
        { sep: true },
        { label: t('Ações da linha…'), icon: 'outline', run: () => openAxisMenu(anchor, 'row', row) },
        { label: t('Ações da coluna…'), icon: 'table', run: () => openAxisMenu(anchor, 'column', col) },
      ], { keyboard: true, className: 'table-axis-menu', point });
    }

    grid.addEventListener('contextmenu', (event) => {
      const rail = event.target.closest('.table-row-rail, .table-column-rail');
      if (!rail) return;
      const isRow = rail.hasAttribute('data-table-row');
      const index = Number(isRow ? rail.dataset.tableRow : rail.dataset.tableColumn);
      ctx.itemContext(event, () => openAxisMenu(rail.firstElementChild, isRow ? 'row' : 'column', index));
    });

    function paint() {
      const { scrollTop, scrollLeft } = scroller;
      const head = h('thead', { class: 'table-control' }, h('tr', {},
        h('td', { class: 'table-corner' }),
        model.columns.map((col, index) => h('td', { class: 'table-column-rail', 'data-table-column': index },
          grip('column', index)))));
      const rows = model.rows.map((row, y) => h('tr', {},
        h('td', { class: 'table-control table-row-rail', 'data-table-row': y }, grip('row', y)),
        row.cells.map((value, x) => {
          const col = model.columns[x];
          const view = h('div', {
            class: 'table-cell-value', role: 'button', tabindex: '0', 'data-no-drag': true,
            'aria-label': t('Editar linha {row}, coluna {column}', { row: y + 1, column: x + 1 }),
            html: renderTextLines(value),
            onClick(event) {
              if (!event.target.closest('a')) editCell(view, y, x);
            },
            onKeydown(event) {
              if (event.target !== view || !['Enter', ' '].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              editCell(view, y, x);
            },
          });
          const shade = (value) => value ? 'var(--c-' + value + ')' : undefined;
          const cell = h(y ? 'td' : 'th', {
            class: 'table-cell', 'data-table-row': y, 'data-table-column': x,
            scope: y ? undefined : 'col',
            onContextMenu: (event) => ctx.itemContext(event, (point) => openCellMenu(cell, y, x, point)),
            style: { textAlign: col.align },
          }, view);
          if (col.color) cell.style.setProperty('--table-column-color', shade(col.color));
          if (row.color) cell.style.setProperty('--table-row-color', shade(row.color));
          return cell;
        })));
      grid.style.setProperty('--table-data-width', model.columns.length * 109 + 'px');
      revealAt();
      grid.replaceChildren(head, h('tbody', {}, rows));
      scroller.scrollTop = scrollTop;
      scroller.scrollLeft = scrollLeft;
      if (pointer && !cancelDrag) {
        const hit = document.elementFromPoint(...pointer);
        revealAt(grid.contains(hit) ? hit : undefined);
      }
    }

    paint();
    return {
      get editing() { return !!editor; },
      update(card) {
        if (card.body === body) return;
        closeAxisMenu?.();
        cancelDrag?.();
        body = card.body;
        model = readTable(body);
        paint();
      },
      destroy() {
        closeAxisMenu?.();
        cancelDrag?.();
      },
    };
  },
};

