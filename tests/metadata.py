from playwright.sync_api import expect

def check_metadata(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['livros']);
      Object.assign(C.view, {x: 36, y: 28, zoom: 1});
      C.applyView();
      W.addCard({id:'livro',type:'text',x:340,y:110,w:260,h:66,body:'Desobediência Civil'});
      W.commit('preparar livro');
    }""")
    toolbar = page.locator('#toolbar')
    button = toolbar.get_by_role('button', name='Tags e estrelas', exact=True)
    expect(button).to_have_count(1)
    expect(toolbar.get_by_role('button', name='Estrelas', exact=True)).to_have_count(0)
    def choose_marking(name):
        button.click()
        page.get_by_role('menuitem', name=name, exact=True).click()
        expect(button).to_have_class('tool on')
    choose_marking('Estrelas')
    page.mouse.click(340,420)
    rating = page.locator('.card[data-type="rating"]')
    expect(rating).to_be_visible()
    rating.get_by_role('button', name='4 estrelas').click()
    expect(rating.locator('.rating-reset')).to_have_text('4/5')
    rating.get_by_role('button', name='Zerar avaliação').click()
    expect(rating.locator('.rating-reset')).to_have_text('0/5')
    rating.get_by_role('button', name='4 estrelas').press('Enter')
    expect(rating.locator('.rating-reset')).to_have_text('4/5')
    choose_marking('Tag ou menção')
    page.mouse.click(340,300)
    mention = page.locator('.card[data-type="tag"]').first
    editor = mention.get_by_role('combobox')
    expect(editor).to_be_visible()
    editor.fill('@Henry David Thoreau')
    expect(mention.get_by_role('button', name='Menção', exact=True)).to_have_attribute('aria-pressed','true')
    editor.press('Enter')
    expect(mention.locator('.tag-pill')).to_have_text('@Henry David Thoreau')

    def connect(source,target):
        toolbar.locator('[data-tool="arrow"]').click()
        page.get_by_role('menuitem', name='Ligação de contexto').click()
        first=source.bounding_box()
        last=target.bounding_box()
        page.mouse.move(first['x']+first['width']/2,first['y']+first['height']/2)
        page.mouse.down()
        page.mouse.move(last['x']+last['width']/2,last['y']+last['height']/2,steps=7)
        page.mouse.up()

    text = page.locator('.card[data-id="livro"]')
    connect(mention, text)
    connect(text, rating)
    expect(page.locator('.context-link')).to_have_count(2)
    choose_marking('Tag ou menção')
    # Crie a segunda marcação fora do texto e das ligações já desenhadas.
    page.mouse.click(825,480)
    expect(page.locator('.card[data-type="tag"]')).to_have_count(2)
    tag = page.locator('.card[data-type="tag"]').last
    expect(tag.get_by_role('combobox')).to_be_visible()
    tag.get_by_role('combobox').fill('#livros')
    tag.get_by_role('combobox').press('Enter')
    expect(tag.locator('.tag-pill')).to_have_text('#livros')

    page.get_by_role('button',name='Buscar (Ctrl+K)',exact=True).click()
    dialog = page.get_by_role('dialog',name='Buscar')
    search = dialog.get_by_role('searchbox')
    for query,title,related in [('@henry david thoreau','@Henry David Thoreau','Desobediência Civil'),
            ('henry david thoreau','@Henry David Thoreau','Desobediência Civil'),
            ('★4','★ 4/5','@Henry David Thoreau')]:
        search.fill(query)
        expect(dialog.locator('.result .r-text').first).to_have_text(title)
        expect(dialog.locator('.result .r-context').first).to_contain_text(related)
    search.fill('#livros')
    expect(dialog.locator('.result .r-text')).to_have_text('#livros')
    search.press('Escape')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['outro-space']);
      Object.assign(C.view, {x: 36, y: 28, zoom: 1});
      C.applyView();
    }""")
    choose_marking('Tag ou menção')
    page.mouse.click(340,300)
    block = page.locator('.card[data-type="tag"]')
    editor = block.get_by_role('combobox')
    expect(editor).to_be_visible()
    editor.fill('@Hen')
    expect(block.get_by_role('button', name='Menção', exact=True)).to_have_attribute('aria-pressed','true')
    expect(block.get_by_role('option', name='@Henry David Thoreau')).to_be_visible()
    editor.press('ArrowDown')
    editor.press('Enter')
    expect(block.locator('.tag-pill')).to_have_text('@Henry David Thoreau')
    print('OK: blocos, 0–5, ligações, busca por tags, menções, estrelas e texto e autocompletar entre Spaces.')

def check_contact_blocks(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['blocos-conectados']);
      Object.assign(C.view, {x:36,y:28,zoom:1});
      C.applyView();
      for (const [id,body,x,y] of [['autor','Clarice Lispector',240,120],['livro','A hora da estrela',240,184],
        ['comentario','Clássico brasileiro',240,248],['separado','Obra analisada',590,300],
        ['grupo-a','Virginia Woolf',590,100],['grupo-b','Um teto todo seu',590,212]]) {
        W.addCard({id,type:'text',x,y,w:240,h:64,body,props:id.startsWith('grupo') ? {groupId:'grupo_teste'} : {}});
      }
      W.commit('fixture');
    }""")
    def select(ids):
        page.evaluate("async ids => (await import('/js/canvas.js')).select(ids)",ids)

    def actions(ids):
        select(ids)
        page.locator('#sel-bar').get_by_role('button',name='Mais ações').click()

    actions(['autor','separado'])
    expect(page.get_by_role('menuitem', name='Conectar blocos')).to_be_disabled()
    page.keyboard.press('Escape')
    actions(['autor','livro','comentario'])
    page.get_by_role('menuitem', name='Conectar blocos').click()
    expect(page.locator('.card[data-connected]')).to_have_count(3)
    author=page.locator('[data-id="autor"].card')
    color=author.evaluate("el=>getComputedStyle(el,'::after').backgroundColor")
    assert color == author.evaluate('el=>getComputedStyle(el).color')
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      W.findCard('autor').props.color='red';
      W.commit('mudar cor');
    }""")
    expect(author).to_have_attribute('data-color','red')
    assert author.evaluate("el=>getComputedStyle(el,'::after').backgroundColor") == color

    def search_context(query, expected):
        page.get_by_role('button',name='Buscar (Ctrl+K)',exact=True).click()
        dialog=page.get_by_role('dialog',name='Buscar')
        field=dialog.get_by_role('searchbox')
        field.fill(query)
        result=dialog.locator('.result').first
        expect(result).to_be_visible()
        for content in expected:
            expect(result.locator('.r-context')).to_contain_text(content)
        if not expected:
            expect(result.locator('.r-context')).to_have_count(0)
        field.press('Escape')
        expect(dialog).to_have_count(0)

    search_context('Clarice Lispector',['A hora da estrela','Clássico brasileiro'])
    search_context('Virginia Woolf',['Um teto todo seu'])
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      W.findCard('comentario').y += 20;
      W.commit('afastar bloco');
      await W.flush();
    }""")
    expect(page.locator('.card[data-connected]')).to_have_count(2)
    search_context('Clássico brasileiro',[])
    actions(['autor','livro'])
    page.get_by_role('menuitem', name='Desconectar blocos').click()
    expect(page.locator('.card[data-connected]')).to_have_count(0)
    search_context('Clarice Lispector',[])
    print('OK: seleção contínua, faixa temática, grupos na busca e desconexão.')
