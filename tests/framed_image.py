from playwright.sync_api import expect


def check_framed_image(page, capture=None):
    source = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['teste-imagem-moldura']);
      const canvas = new OffscreenCanvas(640, 320);
      const drawing = canvas.getContext('2d');
      drawing.fillStyle = '#7c3aed';
      drawing.fillRect(0, 0, 320, 320);
      drawing.fillStyle = '#14b8a6';
      drawing.fillRect(320, 0, 320, 320);
      const src = await W.saveAsset(new File([await canvas.convertToBlob()], 'Duas cores.png', {type:'image/png'}));
      W.addCard({id:'imagem-recorte',type:'image',x:220,y:130,w:322,h:162,props:{src,assetName:'Duas cores.png'}});
      W.commit('imagem de teste');
      Object.assign(C.view, {x:0,y:0,zoom:1});
      C.applyView();
      return src;
    }""")
    card = page.locator('.card[data-id=imagem-recorte]')
    card.locator('img.motion-source').wait_for()
    original = card.bounding_box()

    def crop_dialog():
        card.dblclick(position={'x': 44, 'y': 45})
        dialog = page.get_by_role('dialog', name='Recortar imagem')
        dialog.locator('.crop-stage').wait_for()
        return dialog

    dialog = crop_dialog()
    bounds = dialog.locator('.crop-stage').bounding_box()
    page.mouse.move(bounds['x'] + bounds['width'] * .51, bounds['y'] + bounds['height'] * .07)
    page.mouse.down()
    page.mouse.move(bounds['x'] + bounds['width'] * .95, bounds['y'] + bounds['height'] * .94, steps=5)
    page.mouse.up()
    dialog.get_by_role('button', name='Aplicar recorte').click()
    clip = card.locator('.image-clip.is-cropped')
    expect(clip).to_be_visible()
    cropped = card.bounding_box()
    assert cropped['x'] == original['x'] and cropped['y'] == original['y']
    assert cropped['width'] < original['width'] and cropped['height'] < original['height']
    assert abs(cropped['width'] - cropped['height']) < 5
    assert abs(clip.bounding_box()['width'] - (cropped['width'] - 2)) <= 1.5
    page.keyboard.press('Control+z')
    expect(clip).to_have_count(0)
    assert card.bounding_box() == original
    page.keyboard.press('Control+Shift+z')
    expect(clip).to_be_visible()
    assert card.bounding_box() == cropped

    card.click(position={'x': 33, 'y': 42})
    page.get_by_role('button', name='Converter', exact=True).click()
    page.get_by_role('menuitem', name='Imagem com moldura', exact=True).click()
    expect(card).to_have_attribute('data-type', 'image-frame')
    expand = card.get_by_role('button', name='Ampliar imagem')
    page.mouse.move(850, 120)
    expect(expand).to_have_css('opacity', '0')
    expect(card.locator('.image-frame-head')).to_be_hidden()
    expect(card).to_have_css('border-top-width', '2px')
    card.hover()
    expect(expand).to_have_css('opacity', '1')
    page.mouse.move(850, 120)
    expand.evaluate('''el => {
      const previous = document.createElement('button');
      previous.dataset.qaTabStart = '';
      el.before(previous);
      previous.focus();
    }''')
    page.keyboard.press('Tab')
    expect(expand).to_be_focused()
    expect(expand).to_have_css('opacity', '1')
    page.locator('[data-qa-tab-start]').evaluate('el => el.remove()')
    expand.press('Enter')
    preview = page.get_by_role('dialog', name='Visualizar imagem')
    enlarged = preview.locator('.image-clip.is-cropped')
    expect(enlarged.get_by_role('img', name='Duas cores.png')).to_be_visible()
    assert enlarged.bounding_box()['width'] > clip.bounding_box()['width']
    assert enlarged.evaluate("el => el.style.getPropertyValue('--image-left')") == clip.evaluate("el => el.style.getPropertyValue('--image-left')")
    if capture:
        capture('ampliada')
    page.keyboard.press('Escape')
    expect(preview).to_have_count(0)
    expect(expand).to_be_focused()
    if capture:
        capture('moldura')

    def action(name):
        card.click(button='right', position={'x': 48, 'y': 51})
        page.get_by_role('menuitem', name=name, exact=True).click()

    def save_title(value):
        title_dialog = page.get_by_role('dialog', name='Título da moldura')
        title_dialog.get_by_role('textbox').fill(value)
        title_dialog.get_by_role('button', name='Salvar', exact=True).click()

    before = clip.bounding_box()
    action('Adicionar título à moldura…')
    save_title('Referência visual')
    title = card.locator('.image-frame-head')
    expect(title.get_by_role('button', name='Referência visual')).to_be_visible()
    assert clip.bounding_box()['y'] == before['y'] + 34
    assert clip.bounding_box()['width'] == before['width']
    assert clip.bounding_box()['height'] == before['height']

    title.get_by_role('button', name='Referência visual').press('Enter')
    save_title('Paleta de referência')
    expect(title.get_by_role('button', name='Paleta de referência')).to_be_visible()
    action('Borda…')
    border = page.get_by_role('dialog', name='Borda do bloco')
    border.get_by_role('textbox', name='HEX', exact=True).fill('#7c3aed')
    border.get_by_role('button', name='Aplicar cor').click()
    expect(card).to_have_css('border-top-color', 'rgb(124, 58, 237)')
    if capture:
        capture('titulo-borda')

    dialog = crop_dialog()
    dialog.get_by_role('button', name='Restaurar original').click()
    dialog.get_by_role('button', name='Aplicar recorte').click()
    expect(clip).to_have_count(0)
    restored = card.bounding_box()
    assert restored['width'] == original['width'] + 18 and restored['height'] == original['height'] + 18 + 34

    page.get_by_role('button', name='Mais', exact=True).click()
    page.get_by_role('menuitem', name='Imagem com moldura', exact=True).click()
    gallery = page.get_by_role('dialog', name='Adicionar imagem com moldura')
    gallery.get_by_role('button', name='Duas cores.png', exact=False).click()
    expect(page.locator('.card[data-type=image-frame]')).to_have_count(2)
    data = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.flush();
      return W.ws.board.cards.filter(c => c.type === 'image-frame').map(c => c.props.src);
    }""")
    assert data == [source, source]
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(page.locator('.card[data-type=image-frame]')).to_have_count(2)
    expect(title.get_by_role('button', name='Paleta de referência')).to_be_visible()
    expect(card).to_have_css('border-top-color', 'rgb(124, 58, 237)')
    bounds_before_removal = card.bounding_box()
    action('Remover título da moldura')
    expect(title).to_be_hidden()
    assert card.bounding_box()['height'] == bounds_before_removal['height'] - 34
    print('OK: recorte, hover da ampliação, título opcional, borda, galeria e reabertura.')
