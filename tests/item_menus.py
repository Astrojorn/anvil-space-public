"""Menu contextual de elementos e criação de registro na tabela."""

from playwright.sync_api import expect

def check_item_menus(page):
    page.evaluate("""() => { void (async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      const D = await import('/js/core/database-model.js');
      const { newTable } = await import('/js/core/table.js');
      await W.openBoard(['menus']);
      const db = D.newDatabase();
      db.properties.push({ id: 'p_value', name: 'Valor', type: 'number' });
      db.records.push({ id: 'r_initial', name: 'Primeiro', values: { p_value: 15 } });
      const ref = await W.createDoc('Tópicos');
      await W.writeDoc(W.docFullPath(ref), {title: 'Tópicos', text: '- Primeiro tópico'});
      const table = newTable();
      table.rows[0].cells[0] = 'Um valor';
      W.addCard({id:'menu-db',type:'database',x:95,y:58,w:445,h:265,
        props:{databaseAutoExpand:'false'},body:D.databaseBody(db)});
      W.addCard({id:'menu-doc',type:'doc',x:560,y:64,w:420,h:220,body:'Tópicos',props:{ref}});
      W.addCard({id:'menu-table',type:'table',x:95,y:348,w:440,h:215,body:JSON.stringify(table)});
      W.addCard({id:'menu-code',type:'code',x:560,y:348,w:420,h:210,body:'let value = 1;'});
      W.commit();
      Object.assign(C.view, {x: 0, y: 0, zoom: 1});
      C.applyView();
    })(); }""")
    db = page.locator('[data-id=menu-db]')
    db.get_by_role('button', name='Novo registro', exact=True).click()
    draft = db.locator('tbody > tr.db-draft-row').get_by_role('textbox', name='Nome do novo registro')
    expect(draft).to_be_focused()
    draft.fill('Teste cancelado')
    draft.press('Escape')
    expect(draft).to_have_count(0)
    expect(db.get_by_role('button', name='Novo registro', exact=True)).to_be_focused()
    db.get_by_role('button', name='Novo registro', exact=True).click()
    draft.fill('Registro em linha')
    draft.press('Enter')
    expect(db.get_by_role('button', name='Abrir registro Registro em linha', exact=True)).to_be_visible()
    expect(draft).to_have_count(0)
    expect(db.get_by_role('button', name='Registro em linha', exact=True)).to_be_focused()

    def action(target, label):
        target.click(button='right')
        chosen = page.get_by_role('menuitem', name=label, exact=True)
        expect(chosen).to_be_visible()
        expect(page.get_by_role('menuitem', name='Travar', exact=True)).to_have_count(0)
        return chosen

    action(db.get_by_role('button', name='Editar propriedade Valor'), 'Ordenar decrescente')
    page.keyboard.press('Escape')
    action(db.get_by_role('button', name='Valor · Primeiro: 15'), 'Limpar valor').click()
    expect(db.get_by_role('button', name='Valor · Primeiro: —')).to_be_visible()
    action(db.get_by_role('button', name='Primeiro', exact=True), 'Duplicar registro').click()
    expect(db.get_by_role('button', name='Abrir registro Primeiro', exact=True)).to_have_count(2)

    topic = page.locator('[data-id=menu-doc] .outline-topic-preview')
    action(topic, 'Destacar tópico').click()
    expect(page.locator('[data-id=menu-doc] .outline-topic')).to_have_attribute('data-topic-highlight', '')
    table = page.locator('[data-id=menu-table]')
    action(table.locator('.table-cell').first, 'Ações da coluna…').click()
    expect(page.get_by_role('menuitem', name='Duplicar coluna')).to_be_visible()
    page.keyboard.press('Escape')
    action(table.locator('.table-cell').first, 'Limpar célula').click()
    expect(table.locator('.table-cell').first).not_to_contain_text('Um valor')
    code = page.locator('[data-id=menu-code]')
    action(code.locator('.code-card-preview'), 'Editar código').click()
    editor = code.get_by_role('textbox', name='Editar código')
    expect(editor).to_be_focused()
    editor.press('Escape')
    for card in (db, page.locator('[data-id=menu-doc]'), table, code):
        card.locator('.card-grip-top').click(button='right')
        expect(page.get_by_role('menuitem', name='Travar', exact=True)).to_be_visible()
        page.keyboard.press('Escape')
    print('OK: criação em linha, ação dos elementos e menu do card nas alças')
