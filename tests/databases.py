"""Fluxo de uso das bases relacionais em duas páginas do canvas."""
from playwright.sync_api import expect


def check_databases(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['projetos-db']);
        await W.openBoard(['tarefas-db']);
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")

    def place(label, x=90, y=155):
        page.get_by_role('button', name='Mais', exact=True).click()
        page.get_by_role('menuitem', name=label, exact=True).click()
        page.mouse.click(x, y)

    def rename(card, name):
        card.get_by_role('button', name='Renomear base de dados').click()
        box = card.get_by_role('textbox', name='Nome da base de dados')
        expect(box).to_be_focused()
        box.fill(name)
        box.press('Enter')
        expect(card.get_by_role('heading', name=name)).to_be_visible()

    def property_form(card, name, kind):
        card.get_by_role('button', name='Adicionar propriedade').click()
        labels = {'checkbox': 'Caixa de seleção', 'number': 'Número', 'select': 'Seleção',
                  'multi': 'Seleção múltipla', 'relation': 'Relação', 'rollup': 'Resumo'}
        page.get_by_role('menuitem', name=labels[kind], exact=True).click()
        dialog = page.get_by_role('dialog', name='Adicionar propriedade')
        dialog.get_by_role('textbox', name='Nome da propriedade').fill(name)
        return dialog

    def save(dialog):
        dialog.get_by_role('button', name='Salvar', exact=True).click()
        expect(dialog).to_be_hidden()

    def record(card, name):
        card.get_by_role('button', name='Novo registro').click()
        box = card.get_by_role('textbox', name='Nome do novo registro', exact=True)
        box.fill(name)
        box.press('Enter')
        expect(card.get_by_role('button', name=f'Abrir registro {name}', exact=True)).to_be_visible()

    def cell(card, field, name, value):
        return card.get_by_role('button', name=f'{field} · {name}: {value}', exact=True)

    def number(card, name, before, after):
        cell(card, 'Horas', name, before).click()
        box = card.get_by_role('spinbutton', name='Horas')
        expect(box).to_be_focused()
        box.fill(after)
        box.press('Enter')
        expect(cell(card, 'Horas', name, after.replace('.', ','))).to_be_visible()

    def tab(name):
        page.get_by_role('tab', name=name, exact=True).click()

    place('Base de dados')
    base = page.locator('.card[data-type=database]')
    rename(base, 'Tarefas')
    save(property_form(base, 'Concluída', 'checkbox'))
    save(property_form(base, 'Horas', 'number'))
    record(base, 'Revisar pesquisa')
    number(base, 'Revisar pesquisa', '—', '3.5')
    base.get_by_role('checkbox', name='Concluída · Revisar pesquisa').check()
    record(base, 'Preparar mapa')
    number(base, 'Preparar mapa', '—', '2')
    expect(base.get_by_role('rowheader', name='Revisar pesquisa')).to_be_visible()
    name = base.get_by_role('button', name='Preparar mapa', exact=True)
    name.click()
    editor = base.get_by_role('textbox', name='Nome do registro')
    editor.fill('Nome provisório')
    editor.press('Escape')
    expect(name).to_be_visible()

    status = property_form(base, 'Status', 'select')
    status.get_by_role('textbox', name='Nova opção').fill('Planejado')
    status.get_by_role('textbox', name='Nova opção').press('Enter')
    status.get_by_role('button', name='Mudar cor de Planejado').click()
    status.get_by_role('group', name='Cor de Planejado').get_by_role('button', name='Roxo').click()
    save(status)
    cell(base, 'Status', 'Preparar mapa', '—').click()
    picker = page.get_by_role('group', name='Status', exact=True)
    picker.get_by_role('textbox', name='Buscar ou criar opção').fill('Em andamento')
    picker.get_by_role('textbox', name='Buscar ou criar opção').press('Enter')
    expect(picker).to_be_hidden()
    active_status = cell(base, 'Status', 'Preparar mapa', 'Em andamento')
    expect(active_status).to_be_visible()
    active_status.click()
    assert picker.bounding_box()['width'] <= 248
    picker.get_by_role('button', name='Mudar cor de Em andamento').click()
    picker.get_by_role('group', name='Cor de Em andamento').get_by_role('button', name='Azul').click()
    expect(active_status.locator('.db-tag')).to_have_attribute('data-tone', 'blue')
    picker.get_by_role('button', name='Editar propriedade', exact=True).click()
    expect(picker).to_be_hidden()
    property_modal = page.get_by_role('dialog', name='Editar propriedade')
    expect(property_modal.get_by_role('textbox', name='Nome da propriedade')).to_have_value('Status')
    property_modal.get_by_role('button', name='Cancelar', exact=True).click()
    expect(property_modal).to_be_hidden()
    expect(active_status).to_be_focused()
    cell(base, 'Status', 'Revisar pesquisa', '—').click()
    picker.get_by_role('button', name='Planejado', exact=True).click()
    expect(cell(base, 'Status', 'Revisar pesquisa', 'Planejado').locator('.db-tag')).to_have_attribute('data-tone', 'purple')

    save(property_form(base, 'Etiquetas', 'multi'))
    cell(base, 'Etiquetas', 'Preparar mapa', '—').click()
    tags = page.get_by_role('group', name='Etiquetas', exact=True)
    search = tags.get_by_role('textbox', name='Buscar ou criar opção')
    search.fill('Pesquisa')
    search.press('Enter')
    expect(tags.get_by_role('button', name='Limpar Pesquisa')).to_be_visible()
    search.fill('Urgente')
    search.press('Enter')
    expect(tags.get_by_role('button', name='Limpar Urgente')).to_be_visible()
    expect(cell(base, 'Etiquetas', 'Preparar mapa', 'Pesquisa, Urgente').locator('.db-tag')).to_have_count(2)
    search.press('Escape')
    expect(tags).to_be_hidden()

    tab('projetos-db')
    place('Base de dados')
    rename(base, 'Projetos')
    dialog = property_form(base, 'Tarefas do projeto', 'relation')
    dialog.get_by_role('combobox', name='Base relacionada').select_option(label='Tarefas · tarefas-db')
    save(dialog)
    dialog = property_form(base, 'Horas totais', 'rollup')
    dialog.get_by_role('combobox', name='Propriedade de relação').select_option(label='Tarefas do projeto')
    dialog.get_by_role('combobox', name='Cálculo do resumo').select_option('sum')
    dialog.get_by_role('combobox', name='Propriedade a resumir').select_option(label='Horas')
    save(dialog)
    record(base, 'Atlas')
    cell(base, 'Tarefas do projeto', 'Atlas', '—').click()
    picker = page.get_by_role('group', name='Tarefas do projeto', exact=True)
    picker.get_by_role('button', name='Revisar pesquisa', exact=True).click()
    expect(picker.get_by_role('button', name='Revisar pesquisa', exact=True)).to_have_attribute('aria-pressed', 'true')
    picker.get_by_role('button', name='Preparar mapa', exact=True).click()
    expect(picker.get_by_role('button', name='Preparar mapa', exact=True)).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Escape')
    expect(base.get_by_role('cell', name='5,5')).to_be_visible()

    base.get_by_role('button', name='Adicionar propriedade').click()
    page.get_by_role('menuitem', name='Reutilizar propriedade…').click()
    dialog = page.get_by_role('dialog', name='Adicionar propriedade')
    dialog.get_by_role('combobox', name='Propriedade existente').select_option(label='Concluída · Caixa de seleção')
    save(dialog)
    base.get_by_role('checkbox', name='Concluída · Atlas').check()
    expect(base.get_by_role('checkbox', name='Concluída · Atlas')).to_be_checked()

    tab('tarefas-db')
    base.get_by_role('button', name='Abrir registro Revisar pesquisa', exact=True).click()
    dialog = page.get_by_role('dialog', name='Registro', exact=True)
    expect(dialog.get_by_role('button', name='Projetos · Atlas · Tarefas do projeto')).to_be_visible()
    dialog.get_by_role('button', name='Escrever novo tópico').click()
    topic = dialog.get_by_role('textbox', name='Editar tópico')
    topic.fill('Notas editadas dentro do card.')
    topic.press('Escape')
    dialog.get_by_role('button', name='Projetos · Atlas · Tarefas do projeto').click()
    expect(dialog.last.locator('output')).to_have_text('5,5')
    dialog.last.get_by_role('button', name='Fechar', exact=True).click()
    expect(dialog.locator('.outline-topic-preview')).to_contain_text('Notas editadas dentro do card.')
    save(dialog)
    tab('projetos-db')

    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['consultas-db']);
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")
    place('Consulta de dados')
    query = page.locator('.card[data-type=database-query]')
    query.get_by_role('button', name='Configurar origem').click()
    setup = query.get_by_role('region', name='Configurar consulta')
    setup.get_by_role('combobox', name='Base de dados de origem').select_option(label='Tarefas · tarefas-db')
    save(setup)
    number(query, 'Preparar mapa', '2', '4.5')
    tab('projetos-db')
    expect(base.get_by_role('cell', name='8')).to_be_visible()
    tab('consultas-db')

    query.get_by_role('button', name='Configurar visualização').click()
    settings = query.get_by_role('region', name='Configurar visualização')
    settings.get_by_role('combobox', name='Visualização', exact=True).select_option('board')
    settings.get_by_role('combobox', name='Agrupar quadro por').select_option(label='Concluída')
    save(settings)
    pending = query.get_by_role('region', name='Desmarcada', exact=True)
    checked = query.get_by_role('region', name='Marcada', exact=True)
    pending.get_by_role('button', name='Preparar mapa', exact=True).drag_to(checked)
    expect(checked.get_by_role('button', name='Preparar mapa', exact=True)).to_be_visible()
    assert query.evaluate("""async (el) => {
      const size = () => el.style.width + ' ' + el.style.height;
      await new Promise(requestAnimationFrame);
      const before = size();
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
      return size() === before;
    }""")

    query.get_by_role('button', name='Configurar origem').click()
    setup.get_by_role('combobox', name='Origem da consulta').select_option('property')
    setup.get_by_role('combobox', name='Propriedade em comum').select_option(label='Concluída · Caixa de seleção')
    setup.get_by_role('textbox', name='Nome da consulta').fill('Concluídas')
    save(setup)
    query.get_by_role('button', name='Configurar visualização').click()
    settings.get_by_role('combobox', name='Visualização', exact=True).select_option('table')
    settings.get_by_role('button', name='Adicionar filtro').click()
    settings.get_by_role('combobox', name='Propriedade do filtro').select_option(label='Concluída')
    settings.get_by_role('combobox', name='Valor do filtro').select_option('true')
    settings.get_by_role('button', name='Adicionar ordenação').click()
    settings.get_by_role('combobox', name='Ordem').select_option('desc')
    save(settings)
    expect(query.get_by_role('rowheader')).to_have_text(['Revisar pesquisa', 'Preparar mapa', 'Atlas'])
    completed = query.get_by_role('checkbox', name='Concluída · Revisar pesquisa')
    expect(completed).to_be_checked()
    completed.click()
    expect(query.get_by_role('rowheader')).to_have_text(['Preparar mapa', 'Atlas'])
    page.evaluate("async () => (await import('/js/core/workspace.js')).flushNavigation()")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(query.get_by_role('heading', name='Concluídas')).to_be_visible()
    expect(query.get_by_role('rowheader')).to_have_text(['Preparar mapa', 'Atlas'])
    tab('tarefas-db')
    expect(cell(base, 'Status', 'Preparar mapa', 'Em andamento').locator('.db-tag')).to_have_attribute('data-tone', 'blue')
    expect(cell(base, 'Etiquetas', 'Preparar mapa', 'Pesquisa, Urgente').locator('.db-tag')).to_have_count(2)
    expect(page.locator('.modal-back')).to_have_count(0)
    print('ok   - edição na tabela, etiquetas e cores persistentes, painéis no card, relações, resumo, quadro e consultas')
    check_database_layout(page)
    check_database_card_controls(page)


def check_database_layout(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['expansao-db']);
      await C.createCard('database', { x: 96, y: 48, w: 624, h: 336 });
      Object.assign(C.view, { x: 0, y: 0, zoom: 0.8 });
      C.applyView();
    }""")
    base = page.locator('.card[data-type=database]')
    toggle = base.get_by_role('button', name='Expansão automática', exact=True)
    expect(toggle).to_have_attribute('aria-pressed', 'true')
    add = base.get_by_role('button', name='Adicionar propriedade', exact=True)
    add.click()
    types = page.locator('.db-property-types')
    expect(types.get_by_role('menuitem').filter(has_not_text='Reutilizar propriedade')).to_have_count(9)
    assert types.locator('.mi').evaluate_all('marks => marks.every(mark => mark.textContent.trim() || mark.querySelector("svg"))')
    expect(types.get_by_role('menuitem', name='Texto', exact=True)).to_be_focused()
    expect(page.get_by_role('dialog', name='Adicionar propriedade')).to_have_count(0)
    menu_box, anchor_box = types.bounding_box(), add.bounding_box()
    assert abs(menu_box['x'] + menu_box['width'] - anchor_box['x'] - anchor_box['width']) <= 2
    page.keyboard.press('Escape')
    expect(add).to_be_focused()
    add.press('Enter')
    page.keyboard.press('ArrowDown')
    expect(types.get_by_role('menuitem', name='Número', exact=True)).to_be_focused()
    page.keyboard.press('Enter')
    panel = page.locator('.modal-anchored').get_by_role('dialog', name='Adicionar propriedade')
    expect(panel.get_by_role('textbox', name='Nome da propriedade')).to_be_focused()
    expect(panel.get_by_text('Número', exact=False)).to_be_visible()
    panel.get_by_role('textbox', name='Nome da propriedade').fill('Valor')
    panel.get_by_role('button', name='Salvar', exact=True).click()
    expect(panel).to_be_hidden()

    grip = base.get_by_role('separator', name='Redimensionar coluna Valor')
    other = base.get_by_role('separator', name='Redimensionar coluna Nome')
    expect(grip).to_have_attribute('aria-valuenow', '122')
    box = grip.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 80, y, steps=8)
    page.mouse.up()
    expect(grip).to_have_attribute('aria-valuenow', '222')
    expect(other).to_have_attribute('aria-valuenow', '168')
    page.wait_for_function("""() => {
      const [name, value] = document.querySelectorAll('.db-table .db-column-grip');
      return Math.abs(name?.parentElement.offsetWidth - 168) <= 1
        && Math.abs(value?.parentElement.offsetWidth - 222) <= 1;
    }""")

    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const D = await import('/js/core/databases.js');
      const db = W.ws.board.cards[0];
      W.addCard({ id: 'collision', type: 'note', x: db.x + 700, y: db.y, w: 130, h: 96, body: 'Obstáculo' });
      W.commit('preparar teste de colisão');
      await D.editDatabase(db.id, data => {
        for (let i = 0; i < 4; i++) data.properties.push({ id: 'p_fit' + i, name: 'Coluna ' + i, type: 'text' });
      }, 'adicionar colunas para teste');
    }""")
    warning = base.get_by_role('status')
    expect(warning).to_have_text('Erro: expansão automática em conflito com objetos.')
    expect(warning).to_be_visible()
    expect(base).to_have_class('card selected db-expansion-conflict')
    assert base.evaluate("el => parseFloat(getComputedStyle(el, '::after').borderTopWidth)") >= 5
    label, card = warning.bounding_box(), base.bounding_box()
    assert label['y'] < card['y'] < label['y'] + label['height']
    assert card['x'] < label['x'] < card['x'] + card['width'] / 4
    assert base.evaluate("el => el.style.width") == '700px'
    assert page.locator('[data-id=collision]').evaluate("el => el.style.left") == '796px'
    toggle.click()
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    expect(warning).to_be_hidden()
    page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    expect(grip).to_have_attribute('aria-valuenow', '222')
    base.locator('.db-header').hover()
    toggle.click()
    expect(warning).to_be_visible()
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      W.findCard('collision').x += 1500;
      W.commit('liberar expansão');
    }""")
    expect(warning).to_be_hidden()
    assert base.locator('.db-scroll').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const D = await import('/js/core/databases.js');
      const db = W.ws.board.cards[0];
      W.addCard({ id: 'collision-bottom', type: 'note', x: db.x + 24, y: db.y + 370,
        w: 180, h: 100, body: 'Obstáculo inferior' });
      W.commit('preparar teste vertical');
      await D.editDatabase(db.id, data => {
        for (let i = 0; i < 14; i++) data.records.push({ id: 'r_fit' + i, name: 'Registro ' + i, values: {} });
      }, 'adicionar linhas para teste');
    }""")
    expect(warning).to_be_visible()
    assert base.evaluate("el => el.style.height") == '370px'
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      W.findCard('collision-bottom').y += 720;
      W.commit('liberar expansão vertical');
    }""")
    expect(warning).to_be_hidden()
    assert base.evaluate("el => el.offsetHeight") > 500
    print('ok   - tipo visível no botão +, largura por arraste com zoom, colisão e expansão retomada')

def check_database_card_controls(page):
    page.evaluate("""() => { void (async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      const { databaseBody, newDatabase } = await import('/js/core/database-model.js');
      await W.openBoard(['controles-db']);
      const data = newDatabase();
      data.name = 'Leituras de pesquisa';
      data.properties = [{ id: 'p_note', name: 'Observações da pesquisa', type: 'text' }];
      data.view.columnWidths = { p_note: 650 };
      data.records = Array.from({ length: 52 }, (_, i) => ({
        id: 'r_page' + i, name: 'Registro ' + (i + 1), values: { p_note: 'Observação extensa' }
      }));
      W.addCard({ id: 'dense-db', type: 'database', x: 96, y: 108, w: 540, h: 345,
        props: { databaseAutoExpand: 'false' }, body: databaseBody(data) });
      W.commit();
      Object.assign(C.view, { x: 0, y: 0, zoom: 1 });
      C.applyView();
      C.select();
    })(); }""")
    base = page.locator('[data-id=dense-db]')
    header_actions = base.locator('.db-header-actions')
    top = base.get_by_role('button', name='Selecionar bloco de base de dados')
    left = base.locator('.card-grip-left')
    size = base.get_by_role('button', name='Tamanho do bloco')
    scroll = base.locator('.db-scroll')
    rail = base.get_by_role('group', name='Posição dos registros')
    first = rail.get_by_role('button', name='Início dos registros')
    last = rail.get_by_role('button', name='Fim dos registros')
    expect(base.get_by_role('heading', name='Leituras de pesquisa')).to_be_visible()
    page.mouse.move(1010, 550)
    expect(header_actions).to_have_css('opacity', '0')
    neutral = left.evaluate('el => getComputedStyle(el).color')
    top.hover()
    expect(header_actions).to_have_css('opacity', '1')
    assert left.evaluate('el => getComputedStyle(el).color') != neutral
    top.press('Enter')
    expect(base).to_have_class('card selected')
    page.mouse.move(1010, 550)
    expect(header_actions).to_have_css('opacity', '1')

    size.click()
    page.get_by_role('menuitem', name='Médio', exact=False).click()
    expect(base.get_by_role('button', name='Expansão automática')).to_have_attribute('aria-pressed', 'false')
    assert base.evaluate('el => el.offsetWidth') != 540
    expect(first).to_have_attribute('aria-current', 'true')
    scroll.hover(position={'x': 80, 'y': 60})
    page.mouse.wheel(120, 0)
    page.wait_for_function("() => document.querySelector('.db-scroll').scrollLeft > 0")
    last.click()
    expect(last).to_have_attribute('aria-current', 'true')
    result = page.evaluate("""async () => {
      const C = await import('/js/canvas.js');
      const scroll = document.querySelector('.db-scroll');
      const rail = document.querySelector('.db-scroll-rail');
      const before = C.view.y;
      const wheel = () => scroll.dispatchEvent(new WheelEvent('wheel',
        { deltaY: 60, bubbles: true, cancelable: true }));
      wheel();
      const cue = rail.dataset.edge === 'end' && C.view.y === before;
      wheel();
      return { cue, continued: C.view.y === before - 60 };
    }""")
    assert all(result.values()), result

    base.get_by_role('button', name='Próxima página').click()
    expect(first).to_have_attribute('aria-current', 'true')
    expect(base.get_by_role('button', name='Abrir registro Registro 41')).to_be_visible()
    expect(base.get_by_text('41–52 de 52 registros')).to_be_visible()
    print('ok   - seleção, controles contextuais, tamanho, rolagem em dois eixos, pontos e paginação')

