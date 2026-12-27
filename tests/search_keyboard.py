from browser import APP_URL,open_page,expect
def check_search(page):
    page.wait_for_selector('#app.ready')
    page.evaluate("""async () => {
      const w = await import('/js/core/workspace.js');
      w.addCard({id:'preview',type:'note',x:44,y:88,w:250,h:140,body:'1.<span style="color:#85d899">Minecraft</span> Mundo'});
      w.addCard({id:'second',type:'note',x:400,y:88,w:250,h:140,body:'Minecraft Desobediência'});
      w.commit('fixture');
      await w.flush();
    }""")
    page.keyboard.press('Control+k')
    panel = page.get_by_role('dialog', name='Buscar')
    field = panel.get_by_role('searchbox')
    field.fill('desobediencia')
    expect(panel.locator('.result mark')).to_have_text('Desobediência')
    panel.get_by_role('radio').nth(1).click()
    expect(panel.get_by_role('radio').nth(1)).to_be_checked()
    panel.get_by_role('radio').first.click()
    field.fill('minecraft')
    hit = panel.locator('.result').first
    expect(hit).to_contain_text('Minecraft Mundo')
    assert 'span' not in hit.inner_text() and '.md' not in hit.inner_text()
    field.press('Tab')
    buttons = panel.get_by_role('radio')
    expect(buttons.first).to_be_focused()
    page.keyboard.press('ArrowRight')
    expect(buttons.nth(1)).to_be_checked()
    page.keyboard.press('End')
    expect(buttons.last).to_be_checked()
    page.keyboard.press('Shift+Tab')
    expect(field).to_be_focused()
    expect(hit).to_be_visible()
    field.press('ArrowDown')
    expect(hit).to_be_focused()
    page.keyboard.press('PageDown')
    expect(panel.locator('.result').last).to_be_focused()
    page.keyboard.press('Home')
    expect(hit).to_be_focused()
    page.keyboard.press('Enter')
    expect(panel).not_to_be_visible()
    page.wait_for_selector('[data-id=preview].selected')
if __name__ == '__main__':
    with open_page() as page:
        page.goto(APP_URL)
        check_search(page)
        print('OK')
