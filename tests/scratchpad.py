"""Salva, renomeia e reutiliza uma seleção sem perder formatos ou conexões."""

from uuid import uuid4
from playwright.sync_api import expect


def check_scratchpad(page):
    label = 'Modelo QA ' + uuid4().hex[:5]
    destination = 'destino-modelo-' + uuid4().hex[:5]
    page.evaluate("""async origin => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard([origin]);
      const left = W.addCard({type:'rectangle',x:160,y:70,w:130,h:90,body:'',props:{color:'#234567',borderColor:'#ffcc88',groupId:'model-group'}});
      const right = W.addCard({type:'note',x:340,y:96,w:180,h:122,body:'Conteúdo do modelo',props:{color:'pink',groupId:'model-group'}});
      W.addCard({type:'arrow',x:0,y:0,w:0,h:0,body:'',props:{from:left.id,to:right.id}});
      W.commit();
      C.select([left.id,right.id]);
    }""", 'origem-' + destination)
    tool = page.get_by_role('button', name='Salvar formato', exact=True)
    tool.click()
    panel = page.get_by_role('dialog', name='Modelos salvos')
    panel.get_by_role('button', name='Salvar seleção').click()
    expect(panel.get_by_role('button', name='Inserir 2 blocos')).to_be_visible()
    panel.get_by_role('button', name='Inserir 2 blocos').locator('..').get_by_role('button', name='Renomear modelo').click()
    name = panel.get_by_role('textbox', name='Nome do modelo')
    name.fill(label)
    name.press('Enter')
    expect(panel.get_by_role('button', name='Inserir ' + label)).to_be_visible()
    page.keyboard.press('Escape')
    expect(panel).to_have_count(0)

    page.evaluate("""async path => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard([path]);
    }""", destination)
    page.reload()
    page.locator('#app.ready').wait_for()
    tool.click()
    item = panel.get_by_role('button', name='Inserir ' + label).first
    item.click()
    expect(page.locator('#cards-layer .card[data-type=note]')).to_have_count(1)
    saved = page.evaluate("""async () => (await import('/js/core/workspace.js')).ws.board.cards""")
    left, right, arrow = saved
    assert (left['w'], left['h'], right['w'], right['h']) == (130, 90, 180, 122)
    assert right['x'] - left['x'] == 180 and right['y'] - left['y'] == 26
    assert left['props']['color'] == '#234567' and left['props']['borderColor'] == '#ffcc88'
    assert right['props']['color'] == 'pink' and right['body'] == 'Conteúdo do modelo'
    assert left['props']['groupId'] == right['props']['groupId'] != 'model-group'
    assert arrow['props']['from'] == left['id'] and arrow['props']['to'] == right['id']

    item.drag_to(page.locator('#viewport'), target_position={'x':650,'y':300})
    expect(page.locator('#cards-layer .card[data-type=note]')).to_have_count(2)
    item.locator('..').get_by_role('button', name='Mover modelo para a lixeira').click()
    expect(item).to_have_count(0)
    print('OK: modelo persistente, cor, medidas, conteúdo, conexões, clique, arraste e lixeira.')

def check_presets(page):
    page.wait_for_selector('#app.ready')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js'), C = await import('/js/canvas.js');
      W.addCard({id:'source',type:'note',x:80,y:260,w:312,h:208,body:'Exemplo',props:{color:'pink',borderColor:'#234567',align:'right'}});
      W.addCard({id:'target',type:'note',x:480,y:270,w:250,h:160,body:'Preservado',props:{color:'blue'}});
      W.commit(); C.select(['source']);
    }""")
    tool = page.get_by_role('button', name='Salvar formato', exact=True)
    tool.click()
    panel = page.get_by_role('dialog', name='Modelos salvos')
    panel.get_by_text('Salvar tamanho', exact=True).click()
    expect(panel.locator('.model-size')).to_have_count(1)
    panel.get_by_text('Salvar estilo', exact=True).click()
    expect(panel.get_by_text('Estilo · Exemplo')).to_be_visible()
    panel.get_by_text('Ver todos e gerenciar').click()
    manager = page.get_by_role('dialog', name='Gerenciar modelos')
    pins = manager.locator('.model-pins')
    all_items = manager.get_by_role('region', name='Todos os modelos')
    all_items.get_by_text('Estilo · Exemplo').drag_to(pins)
    expect(pins.get_by_text('Estilo · Exemplo')).to_be_visible()
    all_items.get_by_role('button', name='Fixar modelo',exact=True).first.click()
    expect(pins.locator('.scratchpad-row')).to_have_count(2)
    page.keyboard.press('Escape')
    page.evaluate("async () => (await import('/js/canvas.js')).select(['target'])")
    tool.click()
    pinned = panel.locator('.model-pins')
    pinned.get_by_role('button', name='Fixados').click()
    expect(pinned.locator('.model-grid')).not_to_be_visible()
    pinned.get_by_role('button', name='Fixados').click()
    pinned.get_by_text('312 × 208 px').click()
    def card():
        return page.evaluate("async () => (await import('/js/core/workspace.js')).findCard('target')")
    target = card()
    assert (target['w'],target['h'],target['props']['color'])==(312,208,'blue'),target
    expect(panel.get_by_role('region',name='Usados por último').locator('.scratchpad-row')).to_have_count(1)
    pinned.get_by_text('Estilo · Exemplo').click()
    expect(panel.get_by_role('region',name='Mais usados').locator('.scratchpad-row')).to_have_count(2)
    target=card()
    assert target['props']['color']=='pink' and target['props']['borderColor']=='#234567'
    assert target['body']=='Preservado' and (target['w'],target['h'])==(312,208)
    page.reload()
    page.wait_for_selector('#app.ready')
    tool.click()
    expect(pinned.locator('.scratchpad-row')).to_have_count(2)
    page.keyboard.press('Escape')
    print('OK tamanho, estilo, arraste, fixação, uso e persistência')
