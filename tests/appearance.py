import json
from pathlib import Path

from playwright.sync_api import expect


def check_appearance(page):
    def open_settings():
        page.get_by_role('button', name='Configurações', exact=True).click()
        page.get_by_role('button', name='Aparência').click()
        return page.get_by_role('region', name='Aparência', exact=True)

    html = page.locator('html')
    appearance = open_settings()
    field_forge = appearance.get_by_role('button', name='Forja de Campo', exact=True)
    expect(field_forge.locator('.style-preview')).to_be_visible()
    field_forge.click()
    expect(html).to_have_attribute('data-style', 'field-forge')
    expect(html).to_have_css('--sel-bg', '#d3bde1')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(23, 25, 22)')
    page.reload()
    page.locator('#app.ready').wait_for()
    appearance = open_settings()
    expect(appearance.get_by_role('button', name='Forja de Campo', exact=True)).to_have_attribute('aria-pressed', 'true')

    aurora = appearance.get_by_role('button', name='Forja de Campo · Aurora', exact=True)
    expect(aurora.locator('.style-preview')).to_be_visible()
    aurora.click()
    expect(html).to_have_attribute('data-style', 'field-forge-aurora')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(19, 29, 25)')
    expect(html).to_have_css('--sel-bg', '#cbb6e1')
    expect(html).to_have_css('--c-teal', '#7fc4b1')
    page.reload()
    page.locator('#app.ready').wait_for()
    appearance = open_settings()
    expect(aurora).to_have_attribute('aria-pressed', 'true')

    gruvbox = appearance.get_by_role('button', name='Gruvbox Dark', exact=True)
    expect(gruvbox.locator('.style-preview')).to_be_visible()
    gruvbox.focus()
    page.keyboard.press('Enter')
    expect(html).to_have_attribute('data-style', 'gruvbox-dark')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(29, 32, 33)')
    expect(gruvbox).to_have_attribute('aria-pressed', 'true')
    appearance.get_by_role('button', name='Novo estilo').click()
    editor = page.get_by_role('dialog', name='Novo estilo', exact=True)
    editor.get_by_role('textbox', name='Nome', exact=True).fill('Meu outono')
    expect(editor.get_by_role('textbox', name='Canvas', exact=True)).to_have_value('#1d2021')
    editor.get_by_role('textbox', name='Canvas', exact=True).fill('#302820')
    expect(editor.locator('.style-preview')).to_have_css('background-color', 'rgb(48, 40, 32)')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(29, 32, 33)')
    editor.get_by_role('button', name='Salvar e aplicar').click()
    own = appearance.get_by_role('button', name='Meu outono')
    expect(own).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(48, 40, 32)')
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(48, 40, 32)')
    appearance = open_settings()
    appearance.get_by_role('button', name='Editar estilo').click()
    editor = page.get_by_role('dialog', name='Editar estilo', exact=True)
    editor.get_by_role('textbox', name='Nome', exact=True).fill('Outono')
    editor.get_by_role('button', name='Salvar e aplicar').click()
    expect(appearance.get_by_role('button', name='Outono')).to_have_attribute('aria-pressed', 'true')
    appearance.get_by_role('button', name='Claro', exact=True).click()
    expect(html).to_have_attribute('data-theme', 'light')
    expect(page.locator('#viewport')).to_have_css('background-color', 'rgb(244, 243, 240)')
    appearance.get_by_role('button', name='Outono').click()
    appearance.get_by_role('button', name='Editar estilo').click()
    editor.get_by_role('button', name='Excluir estilo').click()
    editor.get_by_role('button', name='Confirmar exclusão').click()
    expect(appearance.get_by_role('button', name='Automático')).to_have_attribute('aria-pressed', 'true')
    expect(appearance.get_by_role('button', name='Outono')).to_have_count(0)



    expect(appearance.get_by_role('button', name='Forja Anvil', exact=True)).to_be_visible()
    appearance.get_by_role('button', name='Forja Anvil', exact=True).click()
    with page.expect_download() as saved:
        appearance.get_by_role('button', name='Exportar tema', exact=True).click()
    exported = saved.value
    assert exported.suggested_filename == 'forja-anvil.anvil-theme.json'
    payload = json.loads(Path(exported.path()).read_text(encoding='utf-8'))
    assert (payload['format'], payload['version'], payload['base']) == ('anvil-space-theme', 1, 'dark')
    assert payload['palette']['topbar'] == '#01143e'
    file = appearance.get_by_label('Arquivo de tema JSON', exact=True)
    file.set_input_files({'name':'theme.json','mimeType':'application/json','buffer':json.dumps(payload).encode()})
    copy = appearance.get_by_role('button', name='Forja Anvil (2)', exact=True)
    expect(copy).to_have_attribute('aria-pressed', 'true')
    expect(html).to_have_css('--topbar', '#01143e')
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(html).to_have_css('--topbar', '#01143e')
    appearance = open_settings()
    expect(appearance.get_by_role('button', name='Forja Anvil (2)', exact=True)).to_have_attribute('aria-pressed', 'true')
    invalid = {**payload, 'name': 'Invalid theme', 'palette': {'bg': 'red'}}
    appearance.get_by_label('Arquivo de tema JSON', exact=True).set_input_files(
        {'name':'invalid.json','mimeType':'application/json','buffer':json.dumps(invalid).encode()})
    expect(page.get_by_text('Arquivo de tema JSON inválido.', exact=True)).to_be_visible()
    expect(appearance.get_by_role('button', name='Invalid theme', exact=True)).to_have_count(0)
