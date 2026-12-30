from playwright.sync_api import expect


def check_bookmark_offline(page):
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        const { api } = await import('/js/core/api.js');
        await W.openBoard(['bookmark-offline']);
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
        window.previewRequests = 0;
        api.fetchBookmark = () => {
            window.previewRequests++;
            return new Promise((resolve) => { window.resolvePreview = resolve; });
        };
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'https://example.com/book?a=4#capitulo');
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }''')
    card = page.locator('.card[data-type="bookmark"]')
    url = 'https://example.com/book?a=4#capitulo'
    expect(card.get_by_role('link')).to_have_attribute('href', url)
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard([]);
        await W.openBoard(['bookmark-offline'], { existingOnly: true });
    }''')
    expect(card.get_by_role('link')).to_have_attribute('href', url)
    page.evaluate('''async () => {
        const { api } = await import('/js/core/api.js');
        window.copiedUrls = [];
        window.openedUrls = [];
        api.openUrl = url => window.openedUrls.push(url);
        Object.defineProperty(navigator, 'clipboard', { configurable: true,
            value: { writeText: async text => window.copiedUrls.push(text) } });
    }''')
    card.hover()
    copy = card.get_by_role('button', name='Copiar link', exact=True)
    copy.click()
    expect(page.locator('#toasts')).to_contain_text('Link copiado.')
    card.get_by_role('link').click(button='right')
    expect(page.get_by_role('menuitem', name='Copiar Ctrl+C', exact=True)).to_be_visible()
    page.get_by_role('menuitem', name='Copiar link', exact=True).click()
    assert page.evaluate('window.copiedUrls') == [url, url]
    assert page.evaluate('window.openedUrls') == []
    assert page.evaluate('window.previewRequests') == 0

    page.evaluate('''() => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
        window.dispatchEvent(new Event('online'));
    }''')
    page.wait_for_function('window.previewRequests === 1')
    card.hover()
    card.get_by_role('button', name='Editar link e título').click()
    card.get_by_role('textbox', name='Título do bookmark').fill('Capítulo para ler')
    card.get_by_role('button', name='Salvar', exact=True).click()
    expect(card.locator('.bookmark-title')).to_have_text('Capítulo para ler')
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard([]);
        window.resolvePreview({ title: 'Título remoto', description: 'Descrição em cache', site: 'Example' });
        const { api } = await import('/js/core/api.js');
        window.bookmarkSaved = async () => (await api.readText(W.boardFile(['bookmark-offline']))).includes('preview=media:');
    }''')
    page.wait_for_function('window.bookmarkSaved()')
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['bookmark-offline'], { existingOnly: true });
    }''')
    expect(card.locator('.bookmark-title')).to_have_text('Capítulo para ler')
    expect(card.locator('.bookmark-description')).to_have_text('Descrição em cache')
    expect(card.get_by_role('link')).to_have_attribute('href', url)

    card.hover()
    copy.press('Enter')
    assert page.evaluate('window.copiedUrls') == [url, url, url]
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(card.locator('.bookmark-title')).to_have_text('Capítulo para ler')
    expect(card.locator('.bookmark-description')).to_have_text('Descrição em cache')
    expect(card.get_by_role('link')).to_have_attribute('href', url)

    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const {api} = await import('/js/core/api.js');
        await W.openBoard(['bookmark-parcial']);
        api.fetchBookmark = async () => ({
          title: 'Uma discussão sobre Rust', description: '', site: 'r/rust · Reddit', limited: true,
        });
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'https://www.reddit.com/r/rust/comments/abc123/uma_discussao_sobre_rust/');
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }""")
    expect(card.locator('.bookmark-title')).to_have_text('Uma discussão sobre Rust')
    expect(card.locator('.bookmark-limited')).to_be_visible()
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(card.locator('.bookmark-title')).to_have_text('Uma discussão sobre Rust')
