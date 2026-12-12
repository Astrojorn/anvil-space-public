"""Checks for the editable table card, including pointer reordering."""

from playwright.sync_api import expect


def check_tables(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['tabelas-teste']);
    }""")
    page.get_by_role('button', name='Mais', exact=True).click()
    page.get_by_role('menuitem', name='Tabela', exact=True).click()
    page.mouse.click(200, 160)
    table = page.locator('.card[data-type="table"]')
    expect(table.locator('tbody tr')).to_have_count(3)
    expect(table.locator('tbody tr').first.locator('.table-cell')).to_have_count(3)

    def cell(row, col):
        return table.locator('tbody tr').nth(row).locator('.table-cell-value').nth(col)

    def enter(row, col, value):
        cell(row, col).click()
        editor = table.locator('.table-cell-editor')
        editor.fill(value)
        editor.press('Enter')
        expect(cell(row, col)).to_have_text(value)

    def axis(index, name):
        return table.get_by_role('button', name=f'Mover ou editar {name} {index}')

    def show_axis(index, name):
        origin = cell(index - 1, 0) if name == 'linha' else cell(0, index - 1)
        origin.hover()
        handle = axis(index, name)
        expect(handle).to_have_css('opacity', '1')
        return handle

    add_row = table.get_by_role('button', name='Adicionar linha')
    add_column = table.get_by_role('button', name='Adicionar coluna')
    page.mouse.move(930, 460)
    expect(add_row).to_have_css('opacity', '1')
    expect(add_column).to_have_css('opacity', '1')
    expect(table.locator('[data-table-revealed]')).to_have_count(0)
    page.mouse.click(930, 460)
    expect(add_row).to_have_css('opacity', '0')
    expect(add_column).to_have_css('opacity', '0')
    cell(1, 1).hover()
    expect(add_row).to_have_css('opacity', '1')
    expect(add_column).to_have_css('opacity', '1')
    expect(axis(2, 'linha')).to_have_css('opacity', '1')
    expect(axis(2, 'coluna')).to_have_css('opacity', '1')
    expect(axis(1, 'linha')).to_have_css('opacity', '0')
    expect(axis(3, 'coluna')).to_have_css('opacity', '0')
    expect(table.locator('[data-table-revealed]')).to_have_count(2)
    cell(0, 0).hover()
    expect(axis(1, 'linha')).to_have_css('opacity', '1')
    expect(axis(1, 'coluna')).to_have_css('opacity', '1')
    expect(axis(2, 'linha')).to_have_css('opacity', '0')
    expect(axis(2, 'coluna')).to_have_css('opacity', '0')
    expect(table.locator('[data-table-revealed]')).to_have_count(2)
    page.mouse.move(930, 460)
    expect(table.locator('[data-table-revealed]')).to_have_count(0)
    expect(add_row).to_have_css('opacity', '0')

    def drag(source, target):
        a, b = source.bounding_box(), target.bounding_box()
        page.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 2)
        page.mouse.down()
        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2, steps=10)
        page.mouse.up()

    enter(0, 0, 'Tarefa')
    enter(0, 1, 'Estado')
    enter(1, 0, 'Primeiro')
    enter(1, 1, 'Em andamento')
    enter(2, 0, 'Segundo')
    show_axis(2, 'linha').click()
    page.get_by_role('menuitemradio', name='Verde', exact=True).click()
    show_axis(2, 'coluna').click()
    page.get_by_role('menuitemradio', name='Azul', exact=True).click()
    drag(show_axis(2, 'linha'), cell(2, 0))
    expect(axis(3, 'linha')).to_have_css('opacity', '1')
    expect(axis(2, 'linha')).to_have_css('opacity', '0')
    drag(show_axis(2, 'coluna'), cell(0, 0))
    expect(axis(1, 'coluna')).to_have_css('opacity', '1')
    expect(axis(2, 'coluna')).to_have_css('opacity', '0')
    expect(cell(2, 0)).to_have_text('Em andamento')
    expect(cell(2, 1)).to_have_text('Primeiro')
    assert cell(2, 0).locator('..').evaluate("""el =>
      el.style.getPropertyValue('--table-row-color') === 'var(--c-green)' &&
      el.style.getPropertyValue('--table-column-color') === 'var(--c-blue)'
    """)
    table.get_by_role('button', name='Adicionar linha').click()
    expect(table.locator('tbody tr')).to_have_count(4)
    show_axis(4, 'linha').click()
    page.get_by_role('menuitem', name='Excluir linha').click()
    expect(table.locator('tbody tr')).to_have_count(3)
    table.get_by_role('button', name='Adicionar coluna').click()
    expect(table.locator('tbody tr').first.locator('.table-cell')).to_have_count(4)
    show_axis(4, 'coluna').click()
    page.get_by_role('menuitem', name='Excluir coluna').click()
    expect(table.locator('tbody tr').first.locator('.table-cell')).to_have_count(3)
    page.keyboard.press('Control+z')
    expect(table.locator('tbody tr').first.locator('.table-cell')).to_have_count(4)
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.flush();
      await W.openBoard([]);
      await W.openBoard(['tabelas-teste']);
    }""")
    expect(cell(2, 0)).to_have_text('Em andamento')
    show_axis(1, 'coluna').click()
    expect(page.get_by_role('menuitemradio', name='Azul')).to_have_attribute('aria-checked', 'true')
    page.keyboard.press('Escape')

    page.evaluate("""async (body) => {
      const { createCard } = await import('/js/canvas.js');
      await createCard('text', { x: 120, y: 330, w: 300, h: 100 }, {body, edit: false});
    }""", '| Nome | Quantidade |\n| --- | ---: |\n| Café \\| chá | **12** |')
    markdown = page.locator('.card[data-type="text"] .txt table')
    expect(markdown.locator('td').first).to_have_text('Café | chá')
    expect(markdown.locator('td strong')).to_have_text('12')
    expect(markdown.locator('td').last).to_have_css('text-align', 'right')
    page.get_by_role('button', name='Converter', exact=True).click()
    page.get_by_role('menuitem', name='Tabela', exact=True).click()
    expect(table).to_have_count(2)
    expect(table.last.get_by_role('button', name='Adicionar linha')).to_be_in_viewport()
    assert table.last.evaluate('''table => {
      const bounds = (selector) => table.querySelector(selector).getBoundingClientRect();
      const grid = bounds('.table-grid');
      const row = bounds('.table-add-row');
      const column = bounds('.table-add-column');
      return Math.abs(row.height - column.width) < .1 &&
        Math.abs(row.top - grid.bottom) < .1 && Math.abs(column.left - grid.right) < .1;
    }''')
    expect(table.last.locator('tbody tr').nth(1).locator('td.table-cell').first).to_have_text('Café | chá')

