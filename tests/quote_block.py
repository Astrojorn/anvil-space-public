"""Testa a conversão e as quatro formas de escolher o ícone do Quote Block."""

import base64

from playwright.sync_api import expect

from browser import APP_URL, open_page


def png(page, color):
    return page.evaluate("""color => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const context = canvas.getContext('2d');
        context.fillStyle = color;
        context.fillRect(0, 0, 24, 24);
        return canvas.toDataURL('image/png').split(',')[1];
    }""", color)


def check_quote_block(page):
    fixture = png(page, '#64b3a8')
    existing_media = page.evaluate("""async (png) => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['galeria-quote']);
        const bytes = Uint8Array.from(atob(png), (byte) => byte.charCodeAt(0));
        const src = await W.saveAsset(new File([bytes], 'Mapa da citação.png', {type: 'image/png'}));
        W.addCard({type: 'image', props: {src, assetName: 'Mapa da citação.png'}});
        W.commit('preparar galeria da citação');
        await W.openBoard(['quote-qa']);
        W.addCard({id: 'quote-source', type: 'note', x: 180, y: 145, w: 300, h: 80, body: '**Citação inicial**'});
        W.commit('preparar citação');
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
        return src;
    }""", fixture)

    card = page.locator('[data-id=quote-source]')
    card.click(button='right', position={'x': 5, 'y': 5})
    page.get_by_role('menuitem', name='Converter em…').click()
    page.get_by_role('menuitem', name='Quote Block', exact=True).click()
    expect(card).to_have_attribute('data-type', 'quote')
    expect(card.locator('blockquote strong')).to_have_text('Citação inicial')

    badge = card.locator('.quote-icon')
    dialog = page.get_by_role('dialog', name='Ícone do Quote Block', exact=True)
    badge.press('Enter')
    expect(dialog).to_be_visible()
    tabs = dialog.get_by_role('tab')
    expect(tabs).to_have_text(['Emojis', 'Biblioteca', 'Upload'])
    emojis = dialog.get_by_role('tab', name='Emojis', exact=True)
    library = dialog.get_by_role('tab', name='Biblioteca', exact=True)
    upload_tab = dialog.get_by_role('tab', name='Upload', exact=True)
    expect(emojis).to_have_attribute('aria-selected', 'true')
    expect(dialog.get_by_role('searchbox', name='Buscar emojis')).to_be_focused()
    emojis.press('ArrowRight')
    expect(library).to_be_focused()
    expect(library).to_have_attribute('aria-selected', 'true')
    expect(dialog.get_by_role('searchbox', name='Buscar imagens')).to_be_visible()
    expect(dialog.get_by_role('button', name='Escolher imagem')).to_be_hidden()
    dialog.get_by_role('button', name='Mapa da citação.png', exact=False).click()
    expect(card.locator('.quote-icon img')).to_be_visible()
    ref = """async (key) => (await import('/js/core/workspace.js')).findCard('quote-source').props[key]"""
    saved_gallery = page.evaluate(ref, 'quoteImage')
    assert saved_gallery.startswith('media:') and saved_gallery == existing_media

    badge.click()
    expect(emojis).to_have_attribute('aria-selected', 'true')
    emojis.press('End')
    expect(upload_tab).to_be_focused()
    expect(upload_tab).to_have_attribute('aria-selected', 'true')
    expect(dialog.get_by_role('searchbox', name='Buscar imagens')).to_be_hidden()
    zone = dialog.get_by_role('button', name='Escolher imagem', exact=True)
    upload = base64.b64decode(png(page, '#d28d54'))
    with page.expect_file_chooser() as chooser:
        zone.click()
    chooser.value.set_files({'name': 'Citação.png', 'mimeType': 'image/png', 'buffer': upload})
    expect(dialog).to_be_hidden()
    expect(card.locator('.quote-icon img')).to_be_visible()
    saved_upload = page.evaluate(ref, 'quoteImage')
    assert saved_upload.startswith('media:') and saved_upload != saved_gallery

    badge.click()
    upload_tab.click()
    zone.evaluate("""target => {
        const files = new DataTransfer();
        files.items.add(new File(['text'], 'text.txt', {type: 'text/plain'}));
        target.dispatchEvent(new DragEvent('drop', {dataTransfer: files, bubbles: true, cancelable: true}));
    }""")
    expect(dialog.get_by_role('status')).to_have_text('Arraste um arquivo de imagem.')
    zone.evaluate("""(target, data) => {
        const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
        const files = new DataTransfer();
        files.items.add(new File([bytes], 'arrastada.png', {type: 'image/png'}));
        target.dispatchEvent(new DragEvent('dragover', {dataTransfer: files, bubbles: true, cancelable: true}));
    }""", png(page, '#dde05f'))
    expect(zone).to_have_class('quote-upload-zone drag-over')
    zone.evaluate("""(target, data) => {
        const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
        const files = new DataTransfer();
        files.items.add(new File([bytes], 'arrastada.png', {type: 'image/png'}));
        target.dispatchEvent(new DragEvent('drop', {dataTransfer: files, bubbles: true, cancelable: true}));
    }""", png(page, '#dde05f'))
    expect(dialog).to_be_hidden()
    expect(card.locator('.quote-icon img')).to_be_visible()
    saved_drop = page.evaluate(ref, 'quoteImage')
    assert saved_drop.startswith('media:') and saved_drop not in (saved_upload, saved_gallery)

    badge.click()
    upload_tab.click()
    zone.focus()
    zone.evaluate("""(target, data) => {
        const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
        const items = new DataTransfer();
        items.items.add(new File([bytes], 'clipboard.png', {type: 'image/png'}));
        target.dispatchEvent(new ClipboardEvent('paste', {clipboardData: items, bubbles: true, cancelable: true}));
    }""", png(page, '#8b7fdb'))
    expect(dialog).to_be_hidden()
    expect(card.locator('.quote-icon img')).to_be_visible()
    saved_paste = page.evaluate(ref, 'quoteImage')
    assert saved_paste.startswith('media:') and saved_paste not in (saved_drop, saved_upload, saved_gallery)
    expect(page.locator('#cards-layer .card')).to_have_count(1)
    page.evaluate("""async () => (await import('/js/core/workspace.js')).flush()""")
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(card.locator('.quote-icon img')).to_be_visible()
    assert page.evaluate(ref, 'quoteImage') == saved_paste

    badge.click()
    expect(emojis).to_have_attribute('aria-selected', 'true')
    option = dialog.locator('.board-emoji-option').first
    expect(option).to_be_visible()
    emoji = option.inner_text()
    option.click()
    expect(badge).to_have_text(emoji)
    assert page.evaluate(ref, 'quoteImage') is None

    page.evaluate("""async () => (await import('/js/core/workspace.js')).flush()""")
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(badge).to_have_text(emoji)
    expect(card.locator('blockquote strong')).to_have_text('Citação inicial')
    badge.click()
    dialog.get_by_role('button', name='Remover ícone').click()
    expect(badge).to_have_attribute('aria-label', 'Adicionar imagem')

    card.click(button='right', position={'x': 5, 'y': 5})
    page.get_by_role('menuitem', name='Converter em…').click()
    page.get_by_role('menuitem', name='Texto', exact=True).click()
    expect(card).to_have_attribute('data-type', 'text')
    expect(card.locator('.txt strong')).to_have_text('Citação inicial')

    page.get_by_role('button', name='Mais', exact=True).click()
    page.get_by_role('menuitem', name='Quote Block', exact=True).click()
    page.mouse.click(725, 200)
    new_quote = page.locator('#cards-layer [data-type=quote]')
    expect(new_quote).to_have_count(1)
    editor = new_quote.locator('.card-editor')
    expect(editor).to_be_focused()
    editor.fill('Citação editada')
    editor.press('Escape')
    expect(new_quote.locator('blockquote')).to_have_text('Citação editada')
    print('ok   - Quote Block: criação, conversão, três guias, biblioteca, upload, arraste, colagem e emoji persistente')


if __name__ == '__main__':
    with open_page() as page:
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(APP_URL)
        page.wait_for_selector('#app.ready')
        check_quote_block(page)
        assert not errors, errors
