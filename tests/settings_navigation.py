from playwright.sync_api import expect

def check_settings_navigation(page, version='Modo navegador', capture=None):
    gear = page.get_by_role('button', name='Configurações', exact=True)
    gear.click()
    dialog = page.get_by_role('dialog', name='Configurações')
    nav = dialog.get_by_role('navigation', name='Categorias das configurações')
    workspace = nav.get_by_role('button', name='Workspace', exact=True)
    canvas = nav.get_by_role('button', name='Canvas', exact=True)
    appearance = nav.get_by_role('button', name='Aparência', exact=True)
    pane = dialog.locator('.settings-content')
    brand = pane.locator('.settings-brand')
    search = dialog.get_by_role('searchbox', name='Buscar configuração')
    workspace.click()
    expect(workspace).to_have_attribute('aria-current', 'location')
    expect(brand.get_by_text('Anvil Space', exact=True)).to_be_visible()
    expect(brand.get_by_text(version, exact=True)).to_be_visible()
    logo = brand.locator('img')
    expect(logo).to_have_attribute('width', '64')
    assert logo.evaluate('async el => { await el.decode(); return el.naturalWidth > 0; }')
    assert page.title().endswith('Anvil Space')
    if capture:
        capture('workspace')
    pane.hover()
    pane.evaluate('el => { el.scrollTop = el.scrollHeight; }')
    page.mouse.wheel(0, 240)
    expect(canvas).to_have_attribute('aria-current', 'location')
    expect(pane.locator('section:visible')).to_have_count(1)
    expect(pane.get_by_role('region', name='Workspace')).to_have_count(0)
    # Back-to-back wheel events from the same gesture cannot skip a category.
    pane.evaluate("""el => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, cancelable: true }));
    }""")
    expect(canvas).to_have_attribute('aria-current', 'location')
    pane.evaluate('el => { el.scrollTop = 0; }')
    page.wait_for_timeout(260)  # New gesture after the previous category turn.
    page.mouse.wheel(0, -240)
    expect(workspace).to_have_attribute('aria-current', 'location')
    canvas.click()
    page.keyboard.press('ArrowDown')
    expect(appearance).to_have_attribute('aria-current', 'location')
    expect(appearance).to_be_focused()
    pane.evaluate("el => { el.style.maxHeight = '230px'; }")
    assert pane.evaluate('el => el.scrollHeight > el.clientHeight + 1')

    def reach_edge(direction):
        # Do not let a delay between Playwright commands simulate a new gesture.
        pane.evaluate("""(el, direction) => {
          const start = performance.now() - 60;
          const bottom = el.scrollHeight - el.clientHeight;
          const wheel = (deltaY, ms) => {
            const event = new WheelEvent('wheel', { deltaY, cancelable: true });
            Object.defineProperty(event, 'timeStamp', { value: start + ms });
            return el.dispatchEvent(event);
          };
          el.scrollTop = direction > 0 ? bottom - 8 : 8;
          if (!wheel(direction * 120, 0)) throw new Error('Rolagem interna bloqueada');
          el.scrollTop = direction > 0 ? bottom : 0;
          for (const ms of [12, 24, 36]) {
            if (wheel(direction * 120, ms)) throw new Error('Inércia liberada no limite');
          }
        }""", direction)
        expect(appearance).to_have_attribute('aria-current', 'location')

    reach_edge(-1)
    page.wait_for_timeout(260)
    reach_edge(1)
    page.wait_for_timeout(260)
    # A light nudge at the boundary is insufficient on its own.
    pane.dispatch_event('wheel', {'deltaY': 20, 'cancelable': True})
    expect(appearance).to_have_attribute('aria-current', 'location')
    pane.hover(position={'x': 150, 'y': 100})
    page.mouse.wheel(0, 240)
    pane.evaluate("el => { el.style.maxHeight = ''; }")
    editor = nav.get_by_role('button', name='Editor', exact=True)
    expect(editor).to_have_attribute('aria-current', 'location')
    expect(pane.locator('section:visible')).to_have_count(1)
    page.keyboard.press('Control+f')
    expect(search).to_be_focused()
    search.fill('grade tamanho')
    expect(dialog.get_by_role('combobox', name='Tamanho da grade')).to_be_visible()
    expect(dialog.get_by_role('switch', name='Mostrar grade')).to_be_hidden()
    expect(canvas).to_have_attribute('aria-current', 'location')
    search.fill('aparencia abas')
    expect(appearance).to_have_attribute('aria-current', 'location')
    expect(dialog.get_by_role('combobox', name='Largura das abas')).to_be_visible()
    if capture:
        capture('busca')
    search.fill('opção impossível')
    expect(dialog.get_by_role('status')).to_have_text('Nenhuma configuração encontrada.')
    search.press('Escape')
    expect(search).to_have_value('')
    expect(editor).to_have_attribute('aria-current', 'location')
    page.evaluate("""async () => {
        const {api} = await import('/js/core/api.js');
        api.openUrl = url => { window.testFeedbackUrl = url; };
    }""")
    shortcuts = nav.get_by_role('button', name='Atalhos', exact=True)
    shortcuts.click()
    field = pane.get_by_role('searchbox', name='Buscar atalho')
    results = pane.locator('.shortcut-settings .key:visible')
    field.fill('copiar selecao')
    expect(results).to_have_count(1)
    expect(results).to_contain_text('Ctrl+C')
    field.fill('control + z')
    expect(results).to_have_count(1)
    expect(results).to_contain_text('Desfazer')
    field.fill('F2')
    expect(results).to_have_count(1)
    field.fill('xyz987')
    expect(pane.get_by_text('Nenhum atalho encontrado.')).to_be_visible()
    detect = pane.get_by_role('button', name='Detectar teclas')
    detect.click()
    page.keyboard.press('Control+Shift+z')
    expect(field).to_have_value('Ctrl+Shift+Z')
    expect(results).to_have_count(1)
    expect(results).to_contain_text('Refazer')
    detect.click()
    page.keyboard.press('Control+f')
    expect(field).to_have_value('Ctrl+F')
    expect(field).to_be_focused()

    def wheel_at_bottom(deltas):
        pane.evaluate("""(el, deltas) => {
          el.scrollTop = el.scrollHeight;
          for (const deltaY of deltas) {
            el.dispatchEvent(new WheelEvent('wheel', {deltaY, cancelable:true}));
          }
        }""", deltas)

    wheel_at_bottom([600] * 5)
    expect(shortcuts).to_have_attribute('aria-current', 'location')
    field.press('Escape')
    expect(field).to_have_value('')
    wheel_at_bottom([900, 120])
    expect(shortcuts).to_have_attribute('aria-current', 'location')
    wheel_at_bottom([120])
    expect(shortcuts).not_to_have_attribute('aria-current', 'location')
    nav.get_by_role('button', name='Sobre', exact=True).click()
    dialog.get_by_role('button', name='Enviar feedback', exact=True).click()
    assert page.evaluate('window.testFeedbackUrl') == 'https://github.com/Astrojorn/anvil-space-public/issues/new/choose'
    search.press('Escape')
    expect(gear).to_be_focused()
    print('OK: marca, versão, navegação, scroll, busca, feedback e foco.')
