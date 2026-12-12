"""Checks for the shared dot rail and the wheel handoff."""

from playwright.sync_api import expect


def check_scroll_dots(page):
    page.evaluate("""() => { void (async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['rolagem-por-pontos']);
      const ref = await W.createDoc('Documento extenso');
      await W.writeDoc(W.docFullPath(ref), {title: 'Documento extenso',
        text: Array.from({length: 100}, (_, i) => '- Tópico ' + i).join('\\n')});
      W.addCard({id:'long-code',type:'code',x:115,y:65,w:335,h:235,
        body: Array.from({length: 140}, (_, i) => 'linha ' + i + ' ' + 'x'.repeat(65)).join('\\n')});
      W.addCard({id:'short-code',type:'code',x:115,y:335,w:335,h:155,body:'uma linha'});
      W.addCard({id:'long-doc',type:'doc',x:490,y:65,w:430,h:258,body:'Documento extenso',props:{ref}});
      W.commit();
      Object.assign(C.view, { x: 0, y: 0, zoom: 1 });
      C.applyView();
    })(); }""")
    long_code = page.locator('[data-id=long-code]')
    preview = long_code.locator('pre')
    code_rail = long_code.locator('.code-scroll-rail')
    expect(code_rail).to_be_visible()
    expect(page.locator('[data-id=short-code] .code-scroll-rail')).to_be_hidden()
    expect(code_rail.get_by_role('button', name='Início do código')).to_have_attribute('aria-current', 'true')

    preview.hover(position={'x': 60, 'y': 45})
    page.mouse.wheel(0, 160)
    page.wait_for_function("() => document.querySelector('[data-id=long-code] pre').scrollTop > 0")
    preview.click(position={'x': 60, 'y': 45})
    editor = long_code.get_by_role('textbox', name='Editar código')
    expect(editor).to_be_focused()
    code_rail.get_by_role('button', name='Fim do código').click()
    expect(editor).to_be_focused()
    expect(code_rail.get_by_role('button', name='Fim do código')).to_have_attribute('aria-current', 'true')
    editor.press('Escape')
    expect(preview).to_be_visible()
    expect(code_rail.get_by_role('button', name='Fim do código')).to_have_attribute('aria-current', 'true')

    def handoff(selector, direction):
        result = page.evaluate("""async ({ selector, direction }) => {
          const C = await import('/js/canvas.js');
          const scroller = document.querySelector(selector);
          const rail = scroller.parentElement.querySelector('.scroll-dots');
          const before = C.view.y;
          scroller.scrollTop = direction > 0 ? scroller.scrollHeight : 0;
          const fire = (sign, magnitude = 30) => scroller.dispatchEvent(new WheelEvent('wheel',
            { bubbles: true, cancelable: true, deltaY: sign * magnitude }));
          const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
          const same = () => C.view.y === before;
          const reset = () => { C.view.y = before; C.applyView(); fire(-direction); };
          fire(direction);
          const entered = rail.dataset.edge === (direction > 0 ? 'end' : 'start') && same();
          await delay(65);
          fire(direction);
          const nextWheelStep = C.view.y === before - direction * 30;
          reset();
          const reversed = same() && !rail.dataset.edge;
          fire(direction, 2);
          await delay(35);
          fire(direction, 2);
          const showsFeedback = same() && !!rail.dataset.edge;
          await delay(90);
          fire(direction, 2);
          const quickTrackpad = C.view.y === before - direction * 2;
          reset();
          fire(direction);
          await delay(600);
          const cleared = !rail.dataset.edge && same();
          fire(direction);
          const startsFresh = same() && !!rail.dataset.edge;
          fire(-direction);
          return {entered, nextWheelStep, reversed, showsFeedback, quickTrackpad, cleared, startsFresh};
        }""", {'selector': selector, 'direction': direction})
        assert all(result.values()), result

    handoff('[data-id=long-code] pre', 1)
    document = page.locator('[data-id=long-doc]')
    dots = document.locator('.outline-doc-rail')
    expect(dots).to_be_visible()
    handoff('[data-id=long-doc] .outline-doc-scroll', -1)
    expect(dots.get_by_role('button', name='Início dos tópicos')).to_have_attribute('aria-current', 'true')

