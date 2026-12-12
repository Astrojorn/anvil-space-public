"""End-to-end checks for linked, numbered, and highlighted topics."""

import re

from playwright.sync_api import expect


def check_topic_styles(page):
    page.evaluate("""() => { void (async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['hierarquia-topicos']);
      const ref = await W.createDoc('Hierarquia');
      await W.writeDoc(W.docFullPath(ref), { title:'Hierarquia',
        text:['- Primeiro','  - Filho A','    - Neto','  3. Filho B','- Segundo','- Terceiro'].join('\\n') });
      W.addCard({id:'outline-styles',type:'doc',x:100,y:65,w:515,h:360,body:'Hierarquia',props:{ref}});
      W.commit();
      Object.assign(C.view,{x:0,y:0,zoom:1});
      C.applyView();
    })(); }""")
    doc = page.locator('[data-id=outline-styles]')
    menu = page.locator('.outline-topic-menu')

    def row(label):
        return doc.locator('.outline-topic').filter(has=page.get_by_text(label, exact=True))

    def marker(label):
        return row(label).get_by_role('button', name='Ações do tópico')

    def choose(label, action):
        marker(label).click()
        menu.get_by_role('menuitem', name=re.compile(re.escape(action) + r'$')).click()

    threads = doc.locator('.outline-threads')
    guides = threads.locator('path').first
    active = doc.locator('.outline-thread-active')
    expect(threads).to_be_hidden()
    row('Neto').hover()
    expect(threads).to_be_hidden()
    doc.locator('.outline-card-grip').click()
    expect(threads).to_be_visible()
    page.mouse.click(900, 160)
    expect(threads).to_be_hidden()
    row('Neto').get_by_text('Neto', exact=True).click()
    editor = doc.get_by_role('textbox', name='Editar tópico')
    expect(editor).to_be_focused()
    expect(threads).to_be_visible()
    editor.press('Escape')
    expect(threads).to_be_hidden()
    doc.locator('.outline-card-grip').click()
    expect(threads).to_be_visible()
    assert row('Filho A').evaluate('''el => {
      const button = el.querySelector('.outline-topic-fold').getBoundingClientRect();
      const marker = el.querySelector('.outline-topic-marker').getBoundingClientRect();
      return button.left >= marker.right && button.width > 0;
    }''')
    expect(guides).to_have_attribute('d', re.compile(r'^(?:[^Q]*Q){3}[^Q]*$'))
    row('Neto').hover()
    expect(active).to_have_attribute('d', re.compile(r'^(?:[^Q]*Q){2}[^Q]*$'))

    fold = row('Primeiro').locator('.outline-topic-fold')
    fold.click()
    expect(row('Neto')).to_have_count(0)
    expect(guides).to_have_attribute('d', re.compile(r'^\s*$'))
    fold.click()
    expect(row('Neto')).to_be_visible()
    expect(guides).to_have_attribute('d', re.compile(r'Q'))

    expect(marker('Filho B')).to_have_text('1.')
    choose('Primeiro', 'Usar número')
    choose('Segundo', 'Usar número')
    choose('Filho A', 'Usar número')
    expect(marker('Primeiro')).to_have_text('1.')
    expect(marker('Segundo')).to_have_text('2.')
    expect(marker('Filho A')).to_have_text('1.')
    expect(marker('Filho B')).to_have_text('2.')
    choose('Neto', 'Destacar tópico')
    expect(row('Neto')).to_have_attribute('data-topic-highlight', '')
    assert row('Neto').evaluate("el => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'")
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      await W.flushBoardTasks();
      await W.flush();
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(marker('Segundo')).to_have_text('2.')
    expect(marker('Filho B')).to_have_text('2.')
    expect(row('Neto')).to_have_attribute('data-topic-highlight', '')
    choose('Primeiro', 'Usar marcador')
    expect(marker('Primeiro')).to_have_text('')
    expect(marker('Segundo')).to_have_text('1.')
    choose('Neto', 'Remover destaque')
    expect(row('Neto')).not_to_have_attribute('data-topic-highlight', '')
    choose('Neto', 'Destacar tópico')
    doc.locator('.outline-card-grip').click()
    row('Neto').hover()

