from playwright.sync_api import expect


def check_spell_browser(page):
    note = page.locator('.card[data-type="note"]').first
    note.locator('.md p').first.dblclick()
    editor = page.locator('.note-editor textarea')
    body = 'Configurações · Settings · Olá 世界\n**Título**\n- item'
    editor.fill(body)
    editor.press('Control+a')
    expect(note.locator('[data-mirror-selection]')).to_be_visible()
    assert editor.evaluate("""el => {
      CSS.highlights.delete('selecao-editor');
      const color = getComputedStyle(el, '::selection').backgroundColor;
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3] > 0;
    }""")
    editor.press('Escape')
    def read_notes():
        return page.evaluate("""async () => (await import('/js/core/workspace.js')).ws.board.cards
            .filter(c => c.type === 'note').map(c => c.body)""")
    original = read_notes()
    assert body in original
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
    assert read_notes() == original
    assert page.evaluate(r"""async () => {
      const {newBoard, parseBoard, serializeBoard} = await import('/js/core/format.js');
      const {t} = await import('/js/i18n.js');
      const legacy = parseBoard('---\ntela: 1\nkind: board\nid: b_test\n---\n\n::: card type=note id=c_test\nConfigurações\n:::\n');
      const saved = parseBoard(serializeBoard(legacy));
      return [newBoard().title, legacy.title, saved.title, saved.cards[0].body,
              t('Selecionar'), t('Não foi possível acessar o microfone.')];
    }""") == ['Untitled', 'Sem título', 'Sem título', 'Configurações', 'Select',
               'Could not access the microphone.']
    page.get_by_role('button', name='Settings', exact=True).click()
    page.get_by_role('button', name='Languages and spelling', exact=True).click()
    locale = page.get_by_role('combobox', name='Interface language', exact=True)
    expect(locale).to_have_value('en-US')
    locale.select_option('zh-CN')
    expect(page.locator('html')).to_have_attribute('lang', 'zh-CN')
    expect(page.get_by_role('button', name='设置', exact=True)).to_be_visible()
    page.wait_for_selector('#app.ready')
    assert read_notes() == original
    print('OK: navegador sem IPC e idioma da interface salvo após recarregar.')
