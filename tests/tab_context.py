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
