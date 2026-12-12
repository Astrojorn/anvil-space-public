"""Importação, descrição e prévias de áudio e imagem no acervo."""

import io
import wave

from playwright.sync_api import expect


def check_workspace_audio(page, record=False):
    wav = io.BytesIO()
    with wave.open(wav, 'wb') as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(8000)
        audio.writeframes(b'\0' * 8000)

    def open_audio(x, y):
        page.get_by_role('button', name='Mais', exact=True).click()
        page.get_by_role('menuitem', name='Adicionar áudio', exact=True).click()
        page.mouse.click(x, y)
        dialog = page.get_by_role('dialog', name='Adicionar áudio')
        expect(dialog).to_be_visible()
        return dialog

    dialog = open_audio(250, 200)
    dialog.locator('input[type=file]').set_input_files({
        'name': 'amostra.wav', 'mimeType': 'audio/wav', 'buffer': wav.getvalue(),
    })
    imported = page.locator('.card[data-type=audio]').filter(has_text='amostra.wav')
    expect(imported).to_be_visible()
    expect(imported.locator('.audio-size')).to_contain_text('KiB')
    imported.get_by_role('button', name='Renomear áudio', exact=True).click()
    rename = page.get_by_role('dialog', name='Renomear áudio')
    rename.get_by_role('textbox').fill('Áudio renomeado')
    rename.get_by_role('button', name='Salvar', exact=True).click()
    imported = page.locator('.card[data-type=audio]').filter(has_text='Áudio renomeado')
    expect(imported.locator('.audio-title')).to_have_text('Áudio renomeado')
    imported.get_by_role('button', name='Editar descrição do áudio').click()
    field = imported.get_by_role('textbox', name='Descrição do áudio')
    field.fill('Entrevista de teste')
    field.press('Control+Enter')
    expect(imported.get_by_text('Entrevista de teste')).to_be_visible()
    imported.get_by_role('button', name='Reproduzir', exact=True).click()
    expect(imported.locator('audio')).to_be_visible()
    page.wait_for_function("() => document.querySelector('.card[data-type=audio] audio')?.readyState >= 2")
    assert page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.flush();
      const { props } = W.ws.board.cards.find(({ type }) => type === 'audio');
      return W.ws.diskSource.includes('Entrevista de teste')
        && props.assetName === 'amostra.wav' && props.audioTitle === 'Áudio renomeado';
    }""")

    if record:
        dialog = open_audio(440, 455)
        dialog.get_by_role('tab', name='Gravar', exact=True).click()
        dialog.get_by_role('button', name='Identificar microfones').click()
        microphones = dialog.get_by_role('combobox', name='Microfone')
        expect(microphones.locator('option').nth(1)).to_be_attached(timeout=8000)
        microphones.select_option(index=1)
        dialog.get_by_role('button', name='Iniciar gravação').click()
        stop = dialog.get_by_role('button', name='Parar gravação')
        expect(stop).to_be_enabled(timeout=8000)
        page.wait_for_timeout(280)
        stop.click()
        expect(page.locator('.card[data-type=audio]')).to_have_count(2)
        recorded = page.locator('.card[data-type=audio]').filter(has_text='Gravação')
        recorded.get_by_role('button', name='Reproduzir', exact=True).click()
        expect(recorded.locator('audio')).to_be_visible()
        recorded.locator('audio').evaluate("""async (audio) => {
          if (audio.readyState >= 2) return;
          await new Promise((resolve, reject) => {
            audio.addEventListener('canplay', resolve, {once:true});
            audio.addEventListener('error', reject, {once:true});
          });
        }""", timeout=8000)

    page.evaluate("""async () => {
      const {api} = await import('/js/core/api.js');
      const W = await import('/js/core/workspace.js');
      const bytes = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), x => x.charCodeAt(0));
      const src = await api.putMedia(new Blob([bytes], {type:'image/gif'}), 'gif');
      W.addCard({id:'workspace-audio-image',type:'image',x:680,y:110,w:120,h:120,body:'',props:{src,assetName:'imagem-qa.gif'}});
      W.commit();
    }""")
    page.locator('#topbar .ws-btn').click()
    page.get_by_role('menuitem', name='Objetos do workspace', exact=True).click()
    manager = page.get_by_role('dialog', name='Objetos do workspace')
    manager.get_by_role('button', name='Áudios', exact=True).click()
    expect(manager.get_by_role('heading', name='Áudios')).to_be_visible()
    expect(manager.get_by_role('button', name='Reproduzir · Áudio renomeado', exact=True).first).to_be_visible()
    expect(manager.get_by_role('heading', name='Imagens')).to_have_count(0)
    manager.get_by_role('button', name='Imagens', exact=True).click()
    thumb = manager.get_by_role('button', name='Visualizar imagem · imagem-qa.gif', exact=True).first
    expect(thumb.locator('img')).to_be_visible()
    thumb.click()
    preview = page.get_by_role('dialog', name='imagem-qa.gif')
    expect(preview.locator('img')).to_be_visible()
    expect(preview.locator('.workspace-media-info')).to_contain_text('1 × 1 px')
    expect(preview.locator('.workspace-media-info')).to_contain_text('GIF')
    expect(preview.locator('.workspace-media-info')).to_contain_text('42 B')
    page.keyboard.press('Escape')
    expect(thumb).to_be_focused()
    page.keyboard.press('Escape')

    await_trash = '''async () => {
      const { api } = await import('/js/core/api.js');
      const W = await import('/js/core/workspace.js');
      const O = await import('/js/core/objects.js');
      const image = W.findCard('workspace-audio-image');
      const path = W.ws.path;
      await api.writeB64(W.join(path, 'assets/arquivada.gif'), 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
      const legacy = W.addCard({ type:'image', id:'trash-local-img', props:{src:'assets/arquivada.gif',assetName:'arquivada.gif'} });
      W.addCard({ ...image, type:'banner', id:'workspace-qa-banner', y:-90, props:{ ...image.props, assetName:'topo-qa.gif' } });
      W.commit();
      await O.trashObjects(path, [image.id, legacy.id]);
    }'''
    page.evaluate(await_trash)
    page.locator('#topbar .ws-btn').click()
    page.get_by_role('menuitem', name='Lixeira', exact=True).click()
    manager.get_by_role('button', name='Imagens', exact=True).click()
    expect(manager.get_by_role('heading', name='Imagens')).to_be_visible()
    for name in ('imagem-qa.gif', 'arquivada.gif'):
        thumb = manager.get_by_role('button', name=f'Visualizar imagem · {name}', exact=True)
        expect(thumb.locator('img')).to_be_visible()
        thumb.click()
        expect(page.get_by_role('dialog', name=name).locator('.workspace-media-info')).to_contain_text('1 × 1 px')
        page.keyboard.press('Escape')

    manager.get_by_role('tab', name='Ativos', exact=True).click()
    manager.locator('.object-result').filter(has_text='topo-qa.gif').click()
    page.wait_for_function('''async () => {
      const [{ view }, W, { BANNER_TOP_INSET }] = await Promise.all([
        import('/js/canvas.js'), import('/js/core/workspace.js'), import('/js/core/opening-view.js'),
      ]);
      return Math.abs(W.findCard('workspace-qa-banner').y * view.zoom + view.y - BANNER_TOP_INSET) < 0.01;
    }''')
    print('OK: importação, descrição, reprodução e prévias.', 'Gravação verificada.' if record else '')
