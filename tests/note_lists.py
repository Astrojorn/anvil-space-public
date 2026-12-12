"""Regressão do layout de listas numeradas nas notas."""

from playwright.sync_api import expect

def check_note_list_layout(page):
    phrase = 'Palavras compridas que precisam quebrar de linha sem mover o texto para outra posição.'
    page.evaluate("""(phrase) => { void (async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['layout-da-lista']);
      const lines = ['Introdução da nota', '', '9. ' + phrase, '  10. Item com recuo e dois algarismos',
        '12. Marcador escrito manualmente', ...Array.from({length: 18}, (_, i) => (13 + i) + '. Item da seção ' + i)];
      W.addCard({id:'layout-da-lista',type:'note',x:190,y:85,w:280,h:202,body:lines.join('\\n')});
      W.commit();
      Object.assign(C.view, {x:0,y:0,zoom:1});
      C.applyView();
    })(); }""", phrase)
    card = page.locator('[data-id=layout-da-lista]')
    body = card.locator('.card-body')
    read = card.locator('.note-ordered-list > li')
    expect(read).to_have_count(21)
    assert read.nth(2).locator('.note-list-number').inner_text().strip() == '12.'
    editor = card.get_by_role('textbox')
    compare = """([selector, phrase]) => {
      const root = document.querySelector(selector);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const at = node.data.indexOf(phrase);
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + phrase.length);
        return [...range.getClientRects()].map(({x,y,width}) => [x, y, width]);
      }
      throw new Error('Texto ausente: ' + phrase);
    }"""
    for zoom in (1, 1.25):
        page.evaluate("""async (zoom) => {
          const C = await import('/js/canvas.js');
          Object.assign(C.view, {x:0,y:0,zoom});
          C.applyView();
        }""", zoom)
        initial = page.evaluate(compare, ['.note-ordered-list', phrase])
        recuo = page.evaluate(compare, ['.note-ordered-list', 'Item com recuo e dois algarismos'])
        assert len(initial) >= 2
        x, y, _ = initial[0]
        page.mouse.click(x + 8, y + 5)
        expect(editor).to_be_focused()
        mirror = '.note-editor .visual-editor-mirror'
        final = page.evaluate(compare, [mirror, phrase])
        recuo_final = page.evaluate(compare, [mirror, 'Item com recuo e dois algarismos'])
        for before, after in ((initial, final), (recuo, recuo_final)):
            assert len(before) == len(after), (zoom, before, after)
            assert all(abs(a - b) <= 1.4 for line_a, line_b in zip(before, after)
                       for a, b in zip(line_a, line_b)), (zoom, before, after)
        assert editor.evaluate("(el, phrase) => Math.abs(el.selectionStart - el.value.indexOf(phrase)) < 4", phrase)
        editor.press('Escape')
        expect(editor).to_have_count(0)
    body.evaluate('el => el.scrollTop = 132')
    scroll = body.evaluate('el => el.scrollTop')
    text = read.filter(has_text='Item da seção 2')
    text.click(position={'x': 47, 'y': 5})
    expect(editor).to_be_focused()
    assert abs(body.evaluate('el => el.scrollTop') - scroll) <= 1
    editor.press('Escape')
    assert abs(body.evaluate('el => el.scrollTop') - scroll) <= 1
    print('OK: posição, quebra, alinhamento com zoom, cursor e rolagem da nota.')



def check_text_and_note_lists(page):
    """Os atalhos funcionam nos dois tipos e nos dois modos de edição."""
    for raw in (False, True):
        page.evaluate("""async (raw) => {
          const W = await import('/js/core/workspace.js');
          const C = await import('/js/canvas.js');
          await W.openBoard([raw ? 'listas-markdown' : 'listas-visuais']);
          W.ws.settings.showMarkdownSource = raw;
          W.addCard({id:'list-text',type:'text',x:160,y:70,w:290,h:245,body:'',props:{align:'left'}});
          W.addCard({id:'list-note',type:'note',x:480,y:70,w:290,h:245,body:''});
          W.commit();
          Object.assign(C.view, {x:0,y:0,zoom:1});
          C.applyView();
        }""", raw)
        for card_type in ('text', 'note'):
            card = page.locator(f'[data-id=list-{card_type}]')
            body = card.locator('.card-body')
            body.dblclick(position={'x': 220, 'y': 175})
            editor = card.get_by_role('textbox')
            expect(editor).to_be_focused()
            for text in ('1. Um', 'Dois', 'Três', '', '- Primeiro', 'Segundo', '', '[]Tarefa'):
                page.keyboard.type(text)
                if text != '[]Tarefa':
                    page.keyboard.press('Enter')
            expect(editor).to_have_value('1. Um\n2. Dois\n3. Três\n- Primeiro\n- Segundo\n- [ ] Tarefa')
            start = len('1. Um\n')
            editor.evaluate('(el, start) => el.setSelectionRange(start, start + 8)', start)
            page.keyboard.press('Backspace')
            expect(editor).to_have_value('1. Um\n2. Três\n- Primeiro\n- Segundo\n- [ ] Tarefa')
            if not raw:
                expect(card.locator('.visual-editor .note-marker[data-marker=bullet]')).to_have_count(2)
            page.keyboard.press('Escape')
            expect(card.locator('ol li')).to_have_count(2)
            expect(card.locator('ul li')).to_have_count(3)
            checkbox = card.get_by_role('checkbox')
            checkbox.click()
            expect(checkbox).to_be_checked()
            expect(card.locator('.task.done > span')).to_have_text('Tarefa')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      W.ws.settings.showMarkdownSource = false;
    }""")
