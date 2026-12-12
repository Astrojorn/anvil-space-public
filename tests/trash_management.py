"""Regression tests for the Trash panel and workspace retention."""

from playwright.sync_api import expect


def objects_panel(page):
    page.evaluate("""async () => {
      const {openObjects} = await import('/js/object-dialogs.js');
      openObjects({ mode: 'trash', onLocate: () => {} });
    }""")
    return page.get_by_role('dialog', name='Objetos do workspace')


def check_trash_management(page):
    page.evaluate("""async () => {
      const {api} = await import('/js/core/api.js');
      const {stringifyFrontmatter} = await import('/js/core/format.js');
      const now = Date.now();
      for (let index = 0; index < 61; index++) {
        await api.writeText(`.trash/${now}-Item ${index}.txt`, 'Texto');
      }
      const cards = ['Primeiro', 'Segundo'].map((body, index) => ({
        id: 'archive-' + index, type: 'bookmark', x: 0, y: 0, w: 150, h: 80, body,
        props: {url: 'https://example.invalid/' + index},
      }));
      await api.writeText('.trash/objetos_group001/entry.md',
        stringifyFrontmatter({tela: 1, kind: 'trash-item'}) +
        JSON.stringify({ source: [], date: new Date(now).toISOString(), cards, files: {}, folders: {} }));
    }""")
    panel = objects_panel(page)
    expect(panel.get_by_text('63 resultados')).to_be_visible()
    panel.locator('[data-trash-path=".trash/objetos_group001"]').first.check()
    expect(panel.get_by_text('1 selecionados')).to_be_visible()
    expect(panel.locator('[data-trash-path=".trash/objetos_group001"]').last).to_be_checked()
    panel.get_by_role('checkbox', name='Selecionar todos', exact=True).check()
    expect(panel.get_by_text('62 selecionados')).to_be_visible()
    panel.get_by_role('button', name='Próxima').click()
    expect(panel.locator('[data-trash-path]').first).to_be_checked()
    panel.get_by_role('button', name='Excluir selecionados').click()
    confirm = page.get_by_role('dialog', name='Excluir definitivamente')
    expect(confirm.get_by_text('Excluir definitivamente 62 entradas', exact=False)).to_be_visible()
    confirm.get_by_role('button', name='Excluir definitivamente').click()
    expect(panel.get_by_text('A lixeira está vazia.')).to_be_visible()


def check_trash_retention(page):
    page.evaluate("""async () => {
      const {api} = await import('/js/core/api.js');
      const {stringifyFrontmatter} = await import('/js/core/format.js');
      const date = (days) => new Date(Date.now() - days * 86400000);
      for (const [name, age] of [['Recente', 6], ['Semana', 8], ['TresSemanas', 22], ['Mes', 31]]) {
        const stamp = Math.floor(date(age).getTime() / 1000);
        await api.writeText(`.trash/${stamp}-${name}.txt`, 'Teste');
      }
      await api.writeText('.trash/arquivo-sem-data.txt', 'Teste legado');
      await api.writeText('.trash/objetos_expired1/entry.md',
        stringifyFrontmatter({tela: 1, kind: 'trash-item'}) +
        JSON.stringify({source: [], date: date(32).toISOString(), files: {}, folders: {},
          cards: [{id: 'expired', type: 'bookmark', body: 'Bookmark expirado', props: {url: 'https://example.invalid'}}]}));
    }""")
    panel = objects_panel(page)
    retention = panel.get_by_role('combobox', name='Exclusão automática')
    expect(retention).to_have_value('0')
    expect(panel.get_by_text('6 resultados')).to_be_visible()
    for days, remaining in [(30, 4), (21, 3), (7, 2)]:
        retention.select_option(str(days))
        expect(panel.get_by_text(f'{remaining} resultados')).to_be_visible()
        expect(retention).to_be_enabled()
    expect(panel.get_by_text('arquivo-sem-data.txt', exact=True)).to_be_visible()
    page.reload()
    page.locator('#app.ready').wait_for()
    panel = objects_panel(page)
    expect(panel.get_by_role('combobox', name='Exclusão automática')).to_have_value('7')
    expect(panel.get_by_text('2 resultados')).to_be_visible()

    retention = panel.get_by_role('combobox', name='Exclusão automática')
    retention.select_option('0')
    expect(retention).to_be_enabled()
    page.evaluate("""async () => {
      const {api} = await import('/js/core/api.js');
      const {purgeExpiredTrash} = await import('/js/core/objects.js');
      const stamp = Math.floor(Date.now() / 1000) - 40 * 86400;
      const file = `.trash/${stamp}-NaoApagar.txt`;
      await api.writeText(file, 'Preservar com a política desligada');
      await purgeExpiredTrash();
      if (!await api.stat(file)) throw new Error('Um item expirado foi removido com a política desligada.');
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    panel = objects_panel(page)
    expect(panel.get_by_role('combobox', name='Exclusão automática')).to_have_value('0')
    expect(panel.get_by_text('3 resultados')).to_be_visible()
