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
    panel.get_by_role('button', name='Renomear modelo').first.click()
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
    item = panel.get_by_role('button', name='Inserir ' + label)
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
