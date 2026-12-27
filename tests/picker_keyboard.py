"""Keyboard regression checks for Space references and destination pickers."""
from playwright.sync_api import expect
from browser import APP_URL, open_page


def check_pickers(page):
    page.set_default_timeout(5000)
    page.wait_for_selector('#app.ready')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      for (const name of ['Setup A', 'Setup B', 'Setup C']) await W.createChildBoard(name);
    }""")
    tool = page.locator('#toolbar [data-tool="board"]')
    tool.click()
    page.get_by_role('menuitem', name='Space de referência').click()
    page.mouse.click(480, 360)
    query = page.locator('.board-picker input')
    expect(query).to_be_focused()
    query.fill('Setup')
    choices = page.locator('.board-picker-item')
    expect(choices).to_have_count(3)
    query.press('ArrowLeft')
    expect(query).to_be_focused()
    query.press('ArrowUp')
    expect(choices.last).to_be_focused()
    page.keyboard.press('ArrowDown')
    expect(choices.first).to_be_focused()
    page.keyboard.press('ArrowUp')
    expect(query).to_be_focused()
    query.fill('missing-name')
    query.press('ArrowDown')
    query.press('Enter')
    expect(query).to_be_focused()
    query.fill('Setup')
    query.press('ArrowDown')
    page.keyboard.press('ArrowDown')
    expect(choices.nth(1)).to_be_focused()
    chosen = choices.nth(1).locator('.board-picker-title').inner_text()
    page.keyboard.press('Enter')
    expect(query).to_have_count(0)
    page.wait_for_function("""async title => (await import('/js/core/workspace.js')).ws.board.cards
        .some(c => c.type === 'board' && c.props.followTitle === 'true' && c.body === title)""", arg=chosen)
    page.evaluate("""async () => {
      const {chooseFolder} = await import('/js/object-dialogs.js');
      chooseFolder({title: 'Picker', boards: Array.from({length: 80}, (_,i) => ({title:'Item '+i, path:[String(i)]})),
        onChoose: () => {window.chosen = true}});
    }""")
    search = page.locator('.object-panel input[type=search]')
    search.press('ArrowUp')
    last = page.locator('.object-panel button.object-result').last
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport()
    page.keyboard.press('Escape')
    expect(search).to_have_count(0)
    assert not page.evaluate('window.chosen')
    page.evaluate("""async () => {
      const {modal, navigateResults} = await import('/js/dialogs.js');
      const {createEmojiPicker} = await import('/js/emoji-picker.js');
      const dialog = modal({title:'Grid'});
      const input = document.createElement('input');
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid; grid-template-columns:repeat(3,1fr)';
      for (let i = 0; i < 5; ++i) grid.append(document.createElement('button'));
      grid.id = 'test-grid';
      navigateResults(input, grid, {grid:true});
      dialog.body.append(input, grid, createEmojiPicker(() => dialog.close()).view);
      input.focus();
    }""")
    grid = page.locator('#test-grid button')
    for key, index in [('ArrowDown', 0), ('ArrowRight', 1), ('ArrowDown', 4), ('ArrowUp', 1)]:
        page.keyboard.press(key)
        expect(grid.nth(index)).to_be_focused()
    emoji = page.locator('.emoji-picker input')
    options = page.locator('.emoji-picker .board-emoji-option')
    expect(options.first).to_be_visible()
    emoji.press('ArrowUp')
    expect(options.last).to_be_focused()
    page.keyboard.press('Enter')
    expect(emoji).to_have_count(0)


if __name__ == '__main__':
    with open_page() as page:
        page.goto(APP_URL)
        check_pickers(page)
