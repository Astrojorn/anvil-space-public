"""Ações de uma aba preservam o menu da pilha enquanto são exibidas."""

from uuid import uuid4

from playwright.sync_api import expect

from browser import hover_visible_tab


def check_stacked_tab_context(page):
    prefix = f'Pilha contexto {uuid4().hex[:5]}'
    a, b, c = [f'{prefix} {suffix}' for suffix in 'ABC']
    previous = page.evaluate("""async ([a, b, c]) => {
      const W = await import('/js/core/workspace.js');
      const previous = W.ws.path;
      for (const name of [a, b, c]) await W.openBoard([name]);
      await W.stackBoardTabs([b], [a]);
      await W.stackBoardTabs([c], [a]);
      await W.openBoard([]);
      return previous;
    }""", [a, b, c])
    stack = page.get_by_role('tab', name=f'{c}, 3 abas na pilha')
    popup = page.locator('.tab-stack-hover')
    entry = popup.get_by_role('menuitem').filter(has_text=a)
    actions = page.locator('.menu-context')
    hover_visible_tab(page, stack)
    entry.click(button='right')
    expect(actions).to_be_visible()
    expect(popup).to_be_visible()

    close = actions.get_by_role('menuitem', name='Fechar aba')
    close.hover()
    page.wait_for_timeout(200)  # O tempo de fechamento por hover é de 160 ms.
    expect(popup).to_be_visible()
    page.keyboard.press('Escape')
    expect(actions).to_have_count(0)
    expect(popup).to_be_visible()
    expect(entry).to_be_focused()

    entry.press('Shift+F10')
    expect(actions).to_be_visible()
    expect(popup).to_be_visible()
    close.click()
    expect(actions).to_have_count(0)
    expect(page.get_by_role('tab', name=f'{c}, 2 abas na pilha')).to_be_visible()
    assert page.evaluate("""async (name) => !(await import('/js/core/workspace.js')).ws.tabs
      .some(tab => tab.path[0] === name)""", a)

    page.evaluate("""async ([b, c, previous]) => {
      const W = await import('/js/core/workspace.js');
      for (const name of [b, c]) await W.closeBoardTab([name]);
      await W.openBoard(previous, { existingOnly: true });
    }""", [b, c, previous])
    print('OK: pilha visível no menu de contexto, foco restaurado e fechamento da aba correta.')



def check_tab_dragging(page):
    prefix = f'QA {uuid4().hex[:5]}'
    a, b, c, d, e = [f'{prefix} {suffix}' for suffix in 'ABCDE']
    previous = page.evaluate("""async ([a, b, c, d, e]) => {
      const W = await import('/js/core/workspace.js');
      const previous = W.ws.path;
      for (const name of [a, b, c, d, e]) await W.openBoard([name]);
      await W.stackBoardTabs([b], [a]);
      await W.toggleBoardTabPinned([d]);
      await W.openBoard([]);
      return previous;
    }""", [a, b, c, d, e])

    def compact_tabs():
        page.locator('#board-tabs').evaluate("""el => {
          el.style.setProperty('--board-tab-width', '104px');
          el.scrollLeft = el.scrollWidth;
        }""")

    def groups():
        return page.evaluate("""async (prefix) => {
          const W = await import('/js/core/workspace.js');
          return W.boardTabGroups().map(group => group.map(tab => tab.path[0])
            .filter(name => name?.startsWith(prefix))).filter(group => group.length);
        }""", prefix)

    def drag(source, target, x_ratio=.5, y_ratio=.5):
        source.scroll_into_view_if_needed()
        target.scroll_into_view_if_needed()
        box = target.bounding_box()
        source.drag_to(target, target_position={'x': box['width'] * x_ratio, 'y': box['height'] * y_ratio})
        page.evaluate("async () => (await import('/js/core/workspace.js')).flushNavigation()")

    compact_tabs()
    stack = page.get_by_role('tab', name=f'{b}, 2 abas na pilha')
    popup = page.locator('.tab-stack-list')
    hover_visible_tab(page, stack)
    rows = popup.locator('.tab-stack-page')
    drag(rows.filter(has_text=a), rows.filter(has_text=b), y_ratio=.8)
    expect(popup).to_be_visible()
    expect(rows.first).to_contain_text(b)
    expect(rows.last).to_contain_text(a)
    page.keyboard.press('Escape')
    expect(popup).to_have_count(0)
    assert page.get_by_role('tab', name=d, exact=True).get_attribute('draggable') is None
    c_tab = page.get_by_role('tab', name=c, exact=True)
    e_tab = page.get_by_role('tab', name=e, exact=True)
    drag(c_tab, e_tab, x_ratio=.95)
    assert groups() == [[d], [b, a], [e], [c]], groups()
    drag(stack, c_tab, x_ratio=.95)
    assert groups() == [[d], [e], [c], [b, a]], groups()
    drag(e_tab, stack)
    expect(popup).to_be_visible()
    expect(popup.locator('.tab-stack-page')).to_have_count(3)
    assert groups() == [[d], [c], [b, a, e]], groups()

    page.reload()
    page.locator('#app.ready').wait_for()
    assert groups() == [[d], [c], [b, a, e]], groups()
    page.evaluate("""async ([previous, ...names]) => {
      const W = await import('/js/core/workspace.js');
      await W.toggleBoardTabPinned([names[3]]);
      for (const name of names) await W.closeBoardTab([name]);
      await W.openBoard(previous, { existingOnly: true });
    }""", [previous, a, b, c, d, e])
    print('OK: reordenação interna sem fechar, abas e pilhas móveis, agrupamento e persistência.')

def check_tab_and_frame_colors(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['Curta']);
    }""")
    page.get_by_role('tab', name='Curta').click(button='right')
    page.get_by_role('menuitemradio', name='Azul').click()
    page.wait_for_selector('.board-tab[data-tab-color="blue"]')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const name = 'Nome longo para verificar a quebra de linha na pilha sem perder o final do título';
      await W.openBoard([name]);
      await W.stackBoardTabs([name], ['Curta']);
    }""")
    stack = page.locator('.board-tab:has(.board-tab-count)')
    stack.hover()
    row = page.locator('.tab-stack-page').filter(has_text='Nome longo')
    assert row.locator('.ml').evaluate('el => el.offsetHeight > 30 && el.scrollWidth <= el.clientWidth')
    row.click(button='right')
    for color in ('Verde', 'Verde'):
        page.locator('.menu-context').get_by_role('menuitemradio', name=color).click()
        expect(row).to_have_attribute('data-tab-color', 'green')
        expect(page.locator('.tab-stack-hover')).to_be_visible()
        expect(page.locator('.menu-context')).to_have_count(0)
        row.click(button='right')
    page.keyboard.press('Escape')
    page.evaluate("async () => (await import('/js/core/workspace.js')).flushTabSession()")
    page.reload()
    page.wait_for_selector('#app.ready')
    stack.hover()
    for color in ('green', 'blue'):
        page.wait_for_selector(f'.tab-stack-page[data-tab-color="{color}"]')
    row.click(button='right')
    page.locator('.menu-context').get_by_role('menuitemradio', name='Sem cor').click()
    expect(stack).not_to_have_attribute('data-tab-color', 'green')
    expect(row).to_be_visible()
    expect(row).not_to_have_attribute('data-tab-color', 'green')
    page.keyboard.press('Escape')
    expect(row).not_to_be_visible()
    page.mouse.move(720, 340)
    page.keyboard.press('f')
    page.mouse.click(720, 340)
    page.keyboard.press('Escape')
    frame = page.locator('.card[data-type="frame"]')
    expect(frame).to_be_visible()
    page.evaluate("""async id => (await import('/js/canvas.js')).select([id])""", frame.get_attribute('data-id'))

    def apply_color(value):
        dialog = page.get_by_role('dialog')
        dialog.get_by_role('textbox', name='HEX', exact=True).fill(value)
        dialog.get_by_role('button', name='Aplicar cor').click()

    page.get_by_role('button', name='Mais ações').click()
    page.get_by_role('menuitem', name='Cor personalizada…', exact=True).click()
    apply_color('#00cc99')
    page.locator('[data-block-border]').click()
    apply_color('#fe2266')
    page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
    page.reload()
    expect(frame).to_have_attribute('data-color', '#00cc99')
    expect(frame).to_have_css('border-top-color', 'rgb(254, 34, 102)')


def check_tall_stack(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      for (let i = 0; i < 11; i++) {
        const path = ['Stack navigation example ' + i];
        await W.openBoard(path);
        if (i) await W.stackBoardTabs(path, ['Stack navigation example 0']);
        if (i % 3 === 1) await W.toggleStackDivider(path);
      }
    }""")
    stack = page.locator('.board-tab:has(.board-tab-count)')
    popup = page.locator('.tab-stack-list')
    page.keyboard.press('Escape')
    stack.hover()
    expect(popup).to_be_visible()
    expect(popup.locator('.tab-stack-divider')).to_have_count(4)

    def check_bounds(menu):
        assert menu.evaluate("""el => {
          const box = el.getBoundingClientRect();
          const strip = document.querySelector('#tab-strip').getBoundingClientRect();
          return box.top >= strip.bottom && box.bottom <= innerHeight - 7
            && el.offsetWidth - el.clientWidth <= 9
            && el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth;
        }"""), menu.bounding_box()

    check_bounds(popup)
    page.set_viewport_size({'width': 890, 'height': 425})
    page.wait_for_function("document.querySelector('.tab-stack-list').getBoundingClientRect().bottom <= innerHeight")
    check_bounds(popup)
    popup.locator('.tab-stack-page').first.click(button='right')
    actions = page.locator('.menu-context')
    expect(actions).to_be_visible()
    assert actions.bounding_box()['y'] >= page.locator('#tab-strip').evaluate('el => el.getBoundingClientRect().bottom')
    page.keyboard.press('Escape')
    popup.locator('.menu-item').last.scroll_into_view_if_needed()
    assert popup.evaluate('el => el.scrollTop > 0')
    check_bounds(popup)
    page.keyboard.press('Escape')
    expect(popup).to_have_count(0)
    stack.click(button='right')
    expect(popup).to_be_visible()
    check_bounds(popup)
    page.locator('.board-tab:not(:has(.board-tab-count))').first.click()
    expect(popup).to_have_count(0)


def check_stack_dividers(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      for (const name of ['A', 'B', 'C', 'D']) {
        await W.openBoard([name]);
        if (name !== 'A') await W.stackBoardTabs([name], ['A']);
      }
    }""")
    stack = page.locator('.board-tab:has(.board-tab-count)')
    stack.hover()
    rows = page.locator('.tab-stack-list .tab-stack-page')
    line = page.locator('.tab-stack-divider')
    rows.nth(1).click(button='right')
    page.get_by_text('Inserir separador abaixo', exact=True).click()
    expect(line).to_have_count(1)
    expect(rows).to_have_count(4)
    # Activating a divider must neither delete it nor dismiss the stack.
    line.click()
    expect(line).to_be_visible()
    line.press('Enter')
    expect(line).to_be_visible()
    delete = page.locator('.menu-context').get_by_role('menuitem', name='Excluir', exact=True)
    page.evaluate("""() => {
      window.menuEvents = [];
      window.addEventListener('contextmenu', event => window.menuEvents.push(event.defaultPrevented));
    }""")
    line.click(button='right')
    expect(delete).to_be_visible()
    page.keyboard.press('Escape')
    expect(delete).to_have_count(0)
    expect(line).to_be_visible()
    page.locator('.tab-stack-list .menu-head').first.click(button='right')
    assert page.evaluate('window.menuEvents') == [True, True]
    expect(line).to_be_visible()
    line.drag_to(rows.first, target_position={'x': 40, 'y': 30})
    page.evaluate("async () => (await import('/js/core/workspace.js')).flushNavigation()")
    expect(page.locator('.tab-stack-divider + .tab-stack-page .ml')).to_have_text('B')
    rows.nth(2).click(button='right')
    page.get_by_text('Inserir separador abaixo', exact=True).click()
    expect(line).to_have_count(2)
    page.evaluate("async () => (await import('/js/core/workspace.js')).flushTabSession()")
    page.reload()
    stack.hover()
    expect(page.locator('.tab-stack-divider + .tab-stack-page .ml')).to_have_text(['B', 'D'])
    line.last.click()
    expect(line).to_have_count(2)
    line.last.click(button='right')
    delete.click()
    expect(page.locator('.tab-stack-divider + .tab-stack-page .ml')).to_have_text('B')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.closeBoardTab(['B']);
    }""")
    page.keyboard.press('Escape')
    hover_visible_tab(page, stack)
    expect(page.locator('.tab-stack-divider + .tab-stack-page .ml')).to_have_text('C')
    line.press('Shift+F10')
    expect(delete).to_be_focused()
    page.keyboard.press('Enter')
    expect(line).to_have_count(0)
    expect(rows).to_have_count(3)
