import json

from playwright.sync_api import expect

from browser import ROOT


def check_plugin_trust(page):
    manifest = (ROOT / 'plugins-example' / 'exemplo-relogio' / 'plugin.json').read_text(encoding='utf-8')
    page.evaluate(r'''async (manifest) => {
      const {api} = await import('/js/core/api.js');
      const {ws} = await import('/js/core/workspace.js');
      const code = "globalThis.qaPluginRan = true; export default function() {}";
      for (const id of ['exemplo-relogio', 'legacy']) {
        await api.writeText('plugins/' + id + '/plugin.js', code);
        localStorage.setItem('anvi:plugin-trust:v1:' + JSON.stringify([ws.root, id]), 'source:' + code);
      }
      await api.writeText('plugins/exemplo-relogio/plugin.json', manifest);
      const base = {schema: 1, name: 'Etiqueta', template: 'label', text: '<img src=x onerror=alert(1)>'};
      await api.writeText('plugins/label/plugin.json', JSON.stringify(base));
      await api.writeText('plugins/invalid/plugin.json', JSON.stringify({...base, script: code}));
      const {newBoard, serializeBoard} = await import('/js/core/format.js');
      const board = newBoard('Extensões');
      board.cards = [
        {id: 'legacy-clock', type: 'clock', x: 0, y: 0, w: 240, h: 96, props: {}, body: ''},
        {id: 'new-label', type: 'extension-label', x: 280, y: 0, w: 240, h: 96, props: {}, body: ''},
      ];
      await api.writeText('board.md', serializeBoard(board));
    }''', manifest)
    page.wait_for_function("Object.keys(JSON.parse(localStorage.getItem('tela:vfs:v1') || '{}')).includes('plugins/invalid/plugin.json')")
    page.reload()
    expect(page.locator('#app.ready')).to_be_visible()
    assert page.evaluate('typeof window.qaPluginRan') == 'undefined'
    expect(page.locator('.card[data-type="clock"] .extension-clock-time')).to_be_visible()
    label = page.locator('.card[data-type="extension-label"] .extension-label')
    expect(label).to_have_text('<img src=x onerror=alert(1)>')
    expect(label.locator('img')).to_have_count(0)
    page.click('#toolbar .tool[title="Mais"]')
    page.locator('.menu-item', has_text='Exemplo: Relógio').click()
    page.mouse.click(880, 500)
    expect(page.locator('.card[data-type="extension-exemplo-relogio"] .extension-clock-time')).to_be_visible()
    page.get_by_role('button', name='Configurações', exact=True).click()
    page.get_by_role('button', name='Anvil Mods', exact=True).click()
    expect(page.get_by_text('Anvil Mods são plugins de terceiros.', exact=False)).to_be_visible()
    expect(page.get_by_text('formato antigo · requer migração', exact=True)).to_be_visible()
    expect(page.get_by_text('Manifesto de extensão inválido.', exact=True)).to_be_visible()

    disabled = json.dumps({'schema': 1, 'name': 'Etiqueta', 'template': 'label', 'text': 'Texto', 'enabled': False})
    page.evaluate(r'''async (manifest) => {
      const {api} = await import('/js/core/api.js');
      await api.writeText('plugins/label/plugin.json', manifest);
    }''', disabled)
    page.wait_for_function("(manifest) => JSON.parse(localStorage.getItem('tela:vfs:v1'))['plugins/label/plugin.json'].c === manifest", arg=disabled)
    page.reload()
    expect(page.locator('#app.ready')).to_be_visible()
    expect(page.locator('.unknown', has_text='extension-label')).to_be_visible()
    assert page.evaluate("JSON.parse(localStorage.getItem('tela:vfs:v1'))['board.md'].c.includes('type=extension-label')")
    print('OK: extensões declarativas, texto literal, código legado inerte e dados preservados.')

