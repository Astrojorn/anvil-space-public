from playwright.sync_api import expect


def check_spell_browser(page):
    gear = page.get_by_role('button', name='Configurações', exact=True)
    gear.click()
    page.get_by_role('button', name='Idiomas e ortografia', exact=True).click()
    dialog = page.get_by_role('dialog', name='Configurações')
    notice = dialog.get_by_text('A correção ortográfica está disponível no aplicativo desktop.', exact=True)
    expect(notice).to_be_visible()
    expect(dialog.get_by_role('button', name='Atualizar catálogo')).to_have_count(0)
    assert page.evaluate("""async () => {
      const { api, isTauri } = await import('/js/core/api.js');
      return !isTauri && !api.spellCheckWords && !CSS.highlights.has('erro-ortografico');
    }""")
    locale = dialog.get_by_role('combobox', name='Idioma da interface')
    locale.select_option('en-US')
    expect(page.locator('#app.ready')).to_be_visible()
    expect(page.locator('html')).to_have_attribute('lang', 'en-US')
    expect(page.get_by_role('button', name='Note (N)', exact=True)).to_be_visible()
    page.get_by_role('button', name='Settings', exact=True).click()
    page.get_by_role('button', name='Languages and spelling', exact=True).click()
    locale = page.get_by_role('combobox', name='Interface language', exact=True)
    expect(locale).to_have_value('en-US')
    locale.select_option('zh-CN')
    expect(page.locator('html')).to_have_attribute('lang', 'zh-CN')
    expect(page.get_by_role('button', name='设置', exact=True)).to_be_visible()
    print('OK: navegador sem IPC e idioma da interface salvo após recarregar.')
