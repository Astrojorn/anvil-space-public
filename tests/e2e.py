"""Teste ponta a ponta do Tela no Chromium (modo navegador, disco virtual)."""

import base64
import gzip
import json
import re
import sys
import time
from io import BytesIO

from PIL import Image
from playwright.sync_api import expect

from browser import hover_visible_tab, APP_URL, ROOT, SCREENSHOTS, open_page
from quote_block import check_quote_block
from databases import check_databases
from item_menus import check_item_menus
from metadata import check_contact_blocks, check_metadata
from save_revision import check_rename_revision, check_save_revision
from trash_management import check_trash_management, check_trash_retention
from bookmark_offline import check_bookmark_offline
from note_lists import check_note_list_layout, check_text_and_note_lists
from tables import check_tables
from scroll_dots import check_scroll_dots
from topic_styles import check_topic_styles
from appearance import check_appearance
from graph_presentation import check_dense_graph, check_graph_presentation, check_graph_transitions, check_point_graph
from settings_navigation import check_settings_navigation
from tab_context import check_tall_stack, check_stack_dividers, check_stacked_tab_context, check_tab_dragging, check_tab_and_frame_colors
from workspace_audio import check_workspace_audio
from scratchpad import check_scratchpad, check_presets
from framed_image import check_framed_image
from spell_browser import check_spell_browser
from plugin_trust import check_plugin_trust

fails, passed = [], 0

def check(name, cond, extra=''):
    global passed
    if cond: passed += 1; print('ok   -', name)
    else: fails.append(name); print('FAIL -', name, extra)

def vfs(page):
    return page.evaluate("JSON.parse(localStorage.getItem('tela:vfs:v1')||'{}')")

def board_cards(page, path='board.md'):
    time.sleep(0.6)
    f = vfs(page).get(path)
    return f['c'] if f else ''

def check_backlinks_and_search_filters(page):
    await_seed = """async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {serializeBoard, newBoard} = await import('/js/core/format.js');
      const note = (id, body) => ({id, x: 80, y: 80, w: 260, h: 120, type: 'note', props: {}, body});
      async function board(path, title, cards = [], meta = {}) {
        const data = newBoard(title);
        await api.writeText(W.boardFile(path), serializeBoard({...data, cards, meta}));
        return data.id;
      }
      const origin = await board(['trilha'], 'Trilha', [
        note('origem-link', 'termopiloto primeira linha [[Plano Ágil]]'),
        note('segunda-linha', 'termopiloto segunda linha'),
        note('exemplo-codigo', '`[[Plano Ágil]]`\\n\\n```\\n[[Plano Ágil]]\\n```'),
      ]);
      await board(['trilha', 'alvo'], 'Plano Ágil');
      await board(['fora'], 'Fora', [note('outro-destino', '[[Plano Ágil]]')]);
      await board(['fora', 'alvo'], 'Plano Ágil');
      await board(['distante'], 'Distante', [note('ambiguo', '[[Plano Ágil]]')]);
      await board(['.sync_trilha01'], 'Grupo de teste', [note('origem-sync', 'Grupo cita [[Plano Ágil]]')], {syncSourceId: origin});
      await W.writeDoc('trilha/docs/guia.md', { title: 'Guia de teste', text: 'Antes [[/fora/alvo]].\\n\\ntermopiloto no guia [[/trilha/alvo]].' });
      await W.writeDoc('trilha/alvo/docs/rotina.md', { title: 'Rotina', text: 'termopiloto na rotina' });
      await api.writeText('.trash/entrada/board.md', 'termopiloto [[/trilha/alvo]]');
      await W.openBoard(['trilha', 'alvo']);
    }"""
    page.evaluate(await_seed)
    trigger = page.get_by_role('button', name='Backlinks', exact=True)
    trigger.focus()
    page.keyboard.press('Enter')
    panel = page.get_by_role('dialog', name='Backlinks')
    panel.get_by_role('status').get_by_text('3 origens', exact=True).wait_for()
    rows = panel.locator('.result')
    check('backlinks resolvem páginas duplicadas pelo caminho e pelo contexto, sem incluir código ou lixeira',
          rows.count() == 3 and all(rows.filter(has_text=text).count() == 1 for text in
                                  ('primeira linha', 'Guia de teste', 'Grupo cita')))
    rows.filter(has_text='Guia de teste').click()
    link = page.locator('.doc-preview .reference-target')
    link.wait_for()
    check('clicar em um backlink de documento abre e foca o link certo',
          link.inner_text() == '/trilha/alvo' and link.evaluate('(el) => document.activeElement === el'))
    page.keyboard.press('Escape')
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['trilha', 'alvo'])")
    trigger.click()
    rows.filter(has_text='primeira linha').click()
    page.locator('[data-id="origem-link"].selected').wait_for(state='attached')
    check('clicar em backlink de card abre a página de origem e seleciona o card',
          page.locator('[data-id="origem-link"].selected').count() == 1)

    page.keyboard.press('Control+k')
    search = page.get_by_role('dialog', name='Buscar')
    search.get_by_role('searchbox').fill('termopiloto')
    search.get_by_label('Tipo', exact=True).select_option('document')
    search.get_by_role('radio', name='Página atual', exact=True).click()
    search.get_by_role('status').get_by_text('1 resultado', exact=True).wait_for()
    check('filtros de tipo e página exibem apenas os documentos da página atual',
          search.locator('.result').count() == 1 and 'no guia' in search.locator('.result').inner_text())
    search.get_by_role('radio', name='Página e subpáginas', exact=True).click()
    search.get_by_role('status').get_by_text('2 resultados', exact=True).wait_for()
    check('o escopo de subpáginas inclui documentos descendentes',
          search.locator('.result').filter(has_text='na rotina').count() == 1)
    search.get_by_label('Tipo', exact=True).select_option('page')
    search.get_by_role('radio', name='Todo o workspace', exact=True).click()
    search.locator('.result').filter(has_text='segunda linha').click()
    page.locator('[data-id="segunda-linha"].selected').wait_for(state='attached')
    check('resultados repetidos abrem o card da linha selecionada',
          page.locator('[data-id="segunda-linha"].selected').count() == 1)


def check_bookmarks(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['bookmarks']);
    }""")
    page.get_by_role('button', name='Bookmark', exact=True).click()
    page.mouse.click(320, 280)
    card = page.locator('.card[data-type="bookmark"]')
    address = card.get_by_role('textbox', name='Endereço do bookmark')
    address.fill('example.com/arquivo')
    fetch_count = lambda: page.evaluate('window.bookmarkRequests || 0')

    def set_response(response):
        page.evaluate("""async (response) => {
            const { api } = await import('/js/core/api.js');
            api.fetchBookmark = async (url, options) => {
                window.bookmarkRequests = (window.bookmarkRequests || 0) + 1;
                window.bookmarkIconOnly = options?.iconOnly || false;
                if (url !== 'https://example.com/arquivo') throw new Error('Endereço inesperado');
                if (response.error) throw new Error(response.error);
                return response;
            };
        }""", response)

    def files():
        return {name: json.loads(base64.b64decode(entry['c'])) for name, entry in vfs(page).items()
                if name.startswith('.tela/media/') and name.endswith('.json')}

    jpeg = BytesIO()
    Image.new('RGB', (12, 8), '#ad744c').save(jpeg, format='JPEG')
    image = 'data:image/jpeg;base64,' + base64.b64encode(jpeg.getvalue()).decode()
    png = BytesIO()
    Image.new('RGBA', (12, 12), '#5574ad').save(png, format='PNG')
    favicon = 'data:image/png;base64,' + base64.b64encode(png.getvalue()).decode()
    original = {'title': 'Arquivo salvo', 'description': 'Contexto da primeira versão', 'image': image, 'icon': favicon}
    set_response(original)
    check('um bookmark novo aguarda o clique em Salvar', fetch_count() == 0
          and card.get_by_role('button', name='Salvar', exact=True).is_visible())
    card.get_by_role('button', name='Salvar', exact=True).click()
    card.get_by_text(original['title'], exact=True).wait_for()
    page.wait_for_function("document.querySelector('.bookmark-thumbnail')?.naturalWidth > 0")
    text = board_cards(page, 'bookmarks/board.md')
    saved = files()
    image_ref = list(saved.values())[0]['image']
    file_name = image_ref.removeprefix('media:')
    image_file = f'.tela/media/{file_name[:2]}/{file_name}'
    check('Salvar busca título, descrição e miniatura local fora do Markdown', fetch_count() == 1
          and len(saved) == 1 and 'type=bookmark' in text and image not in text
          and vfs(page)[image_file]['c'] == image.split(',', 1)[1])

    page.reload()
    page.wait_for_selector('#app.ready')
    card.get_by_text(original['title'], exact=True).wait_for()
    check('recarregar o app monta a prévia salva sem consultar o site',
          card.get_by_text(original['description'], exact=True).is_visible()
          and card.locator('.bookmark-thumbnail').get_attribute('src').startswith('blob:') and fetch_count() == 0)

    actions = card.locator('.bookmark-actions')
    page.evaluate("async () => (await import('/js/canvas.js')).select()")
    page.mouse.move(1000, 605)
    expect(actions).to_have_css('opacity', '0')
    card.hover()
    expect(actions).to_have_css('opacity', '1')
    card.click(position={'x': 26, 'y': 16})
    page.mouse.move(1000, 605)
    expect(actions).to_have_css('opacity', '1')

    set_response({'limited': True, 'title': 'Endereço apenas', 'description': '', 'image': None})
    card.hover()
    card.get_by_role('button', name='Atualizar', exact=True).click()
    card.get_by_text('A prévia salva foi mantida.', exact=False).wait_for()
    check('atualizar com acesso limitado mantém a prévia completa', files() == saved
          and card.get_by_text(original['title'], exact=True).is_visible())

    set_response({'imageUnavailable': True, 'title': 'Site', 'description': '', 'image': None})
    card.hover()
    card.get_by_role('button', name='Atualizar', exact=True).click()
    card.get_by_text('A prévia salva foi mantida.', exact=False).wait_for()
    check('falha ao buscar a miniatura preserva a versão anterior', files() == saved
          and card.get_by_text(original['title'], exact=True).is_visible())

    set_response({'title': 'Nova edição', 'description': '', 'image': None})
    card.hover()
    card.get_by_role('button', name='Atualizar', exact=True).click()
    card.get_by_text('Nova edição', exact=True).wait_for()
    page.wait_for_function("""file => !(file in JSON.parse(localStorage.getItem('tela:vfs:v1') || '{}'))""", arg=image_file)
    board_cards(page, 'bookmarks/board.md')
    updated = files()
    check('Atualizar troca a referência e remove o arquivo e a imagem anteriores sem uso',
          len(updated) == 1 and not set(updated).intersection(saved) and image_file not in vfs(page)
          and list(updated.values())[0]['image'] is None
          and card.locator('.bookmark-thumbnail.bookmark-icon-preview').is_visible()
          and original['description'] not in json.dumps(updated))

    card.click(position={'x': 28, 'y': 18})
    page.keyboard.press('Control+d')
    card.nth(1).get_by_text('Nova edição', exact=True).wait_for()
    set_response({'title': 'Atualização independente', 'description': '', 'image': image})
    card.last.hover()
    card.last.get_by_role('button', name='Atualizar', exact=True).click()
    card.last.get_by_text('Atualização independente', exact=True).wait_for()
    board_cards(page, 'bookmarks/board.md')
    check('atualizar um bookmark duplicado mantém a versão da outra cópia',
          card.first.get_by_text('Nova edição', exact=True).is_visible() and len(files()) == 2
          and card.last.locator('.bookmark-thumbnail').get_attribute('src').startswith('blob:'))
    page.keyboard.press('Control+z')
    check('desfazer a duplicação mantém o original coerente após atualizar a cópia',
          card.count() == 1 and card.first.get_by_text('Nova edição', exact=True).is_visible())

    size_before = card.evaluate("el => [el.style.width, el.style.height]")
    card.click(button='right', position={'x': 10, 'y': 10})
    page.get_by_role('menuitem', name='Converter em…', exact=True).click()
    page.get_by_role('menuitem', name='Button-mark', exact=True).click()
    compact = page.locator('.card[data-type="button-mark"]')
    link = compact.get_by_role('link', name='Nova edição', exact=True)
    expect(link).to_be_visible()
    assert compact.evaluate("el => parseFloat(el.style.height)") == 44
    page.wait_for_function("document.querySelector('.button-mark-icon')?.naturalWidth === 12")
    expect(compact.locator('.bookmark-toolbar, .bookmark-thumbnail, .bookmark-description')).to_have_count(0)
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        await W.flush();
        await W.flushTabSession();
    }""")
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(link).to_be_visible()
    page.wait_for_function("document.querySelector('.button-mark-icon')?.naturalWidth === 12")
    await_link = """async () => {
        const { api } = await import('/js/core/api.js');
        api.openUrl = async (url) => { window.openedButtonMark = url; };
    }"""
    page.evaluate(await_link)
    link.click()
    assert page.evaluate('window.openedButtonMark') == 'https://example.com/arquivo'
    page.evaluate('window.openedButtonMark = null')
    link.focus()
    page.keyboard.press('Enter')
    assert page.evaluate('window.openedButtonMark') == 'https://example.com/arquivo'
    page.evaluate('window.openedButtonMark = null')
    before_drag = compact.evaluate('el => el.style.left')
    point = compact.locator('.button-mark-title').bounding_box()
    x, y = point['x'] + 12, point['y'] + point['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 72, y + 36, steps=8)
    page.mouse.up()
    assert compact.evaluate('el => el.style.left') != before_drag
    assert page.evaluate('window.openedButtonMark') is None
    compact.click(button='right', position={'x': 5, 'y': 5})
    page.get_by_role('menuitem', name='Converter em…', exact=True).click()
    page.get_by_role('menuitem', name='Bookmark', exact=True).click()
    expect(card.get_by_text('Nova edição', exact=True)).to_be_visible()
    assert card.evaluate("el => [el.style.width, el.style.height]") == size_before
    check('Button-mark preserva o favicon local, o link e a conversão de volta para Bookmark', True)

    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      delete W.ws.board.cards.find(({ type }) => type === 'bookmark').props.siteIcon;
      W.commit('simular bookmark antigo');
    }""")
    set_response({'title': 'O título remoto mudou', 'icon': favicon})
    card.click(button='right', position={'x': 10, 'y': 10})
    page.get_by_role('menuitem', name='Converter em…', exact=True).click()
    page.get_by_role('menuitem', name='Button-mark', exact=True).click()
    page.wait_for_function("document.querySelector('.button-mark-icon')?.naturalWidth === 12")
    expect(link).to_be_visible()
    assert page.evaluate('window.bookmarkIconOnly')
    check('a conversão de um bookmark antigo obtém o ícone e mantém o título salvo', True)

    svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"><rect width="32" height="16" fill="#7777bb"/></svg>'
    set_response({'icon': 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode()).decode()})
    compact.click(button='right', position={'x': 5, 'y': 5})
    page.get_by_role('menuitem', name='Atualizar ícone do site', exact=True).click()
    page.wait_for_function("document.querySelector('.button-mark-icon')?.naturalWidth === 64")
    assert 'siteIcon=media:' in board_cards(page, 'bookmarks/board.md')
    check('Button-mark arrasta pelo título e atualiza favicons SVG como PNG local', True)


def check_gallery_and_title_centering(page):
    async_open = """async (name) => (await import('/js/core/workspace.js')).openBoard([name])"""
    page.evaluate(async_open, 'origem-galeria')
    page.get_by_role('button', name='Imagem (I)', exact=True).click()
    gallery = page.get_by_role('dialog', name='Adicionar imagem', exact=True)
    expect(gallery).to_be_visible()
    png = BytesIO()
    Image.new('RGBA', (86, 52), '#c75872').save(png, format='PNG')
    with page.expect_file_chooser() as chooser:
        gallery.get_by_role('button', name='Enviar imagem').click()
    chooser.value.set_files({'name': 'Mapa da galeria.png', 'mimeType': 'image/png', 'buffer': png.getvalue()})
    expect(gallery).to_be_hidden()
    expect(page.locator('[data-type=image]')).to_have_count(1)
    page.wait_for_function("document.querySelector('.card[data-type=image] img')?.naturalWidth === 86")
    page.evaluate("""async (data) => {
      const W = await import('/js/core/workspace.js');
      const { api } = await import('/js/core/api.js');
      await api.writeB64('origem-galeria/assets/Arquivo antigo.png', data);
      W.addCard({ type: 'image', props: { src: 'assets/Arquivo antigo.png' } });
      W.commit('preparar mídia legada para a galeria');
    }""", base64.b64encode(png.getvalue()).decode())
    page.evaluate(async_open, 'destino-galeria')
    list_media = """async () => (await (await import('/js/core/api.js')).api.listMedia()).sort()"""
    before = page.evaluate(list_media)
    page.keyboard.press('i')
    gallery.get_by_role('searchbox', name='Buscar imagens').fill('Mapa da galeria')
    item = gallery.get_by_role('button', name='Mapa da galeria.png', exact=False)
    expect(item.locator('img')).to_have_attribute('data-ready', '')
    item.click()
    expect(page.locator('[data-type=image]')).to_have_count(1)
    page.get_by_role('button', name='Imagem (I)', exact=True).click()
    gallery.get_by_role('searchbox', name='Buscar imagens').fill('Arquivo antigo')
    gallery.get_by_role('button', name='Arquivo antigo.png', exact=False).click()
    expect(page.locator('[data-type=image]')).to_have_count(2)
    assert page.evaluate(list_media) == before
    assert page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      return W.ws.board.cards.every(card => card.props.src.startsWith('media:'));
    }""")

    page.evaluate(async_open, 'titulos-centralizados')
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        for (const [index, level] of ['h1', 'h2', 'h3'].entries()) {
          W.addCard({ id: 'test-' + level, type: 'title', x: 100 + index * 260, y: 85, w: 240, h: 144,
            props: { level, align: 'center' }, body: 'Título ' + level.toUpperCase() });
        }
        W.commit('preparar títulos');
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")
    center_gap = """el => {
      const a = el.getBoundingClientRect(), b = el.closest('.card').getBoundingClientRect();
      return Math.abs((a.top + a.bottom - b.top - b.bottom) / 2);
    }"""
    titles = page.locator('.card[data-type=title]')
    for element in titles.locator('.title-text').all():
        assert element.evaluate(center_gap) <= 1
    small = titles.locator('h3.title-text')
    small.click()
    editor = titles.locator('.card-editor')
    expect(editor).to_be_focused()
    assert editor.evaluate(center_gap) <= 1
    editor.press('Escape')
    check('Imagem abre a galeria, importa e reutiliza arquivos e títulos ficam centrados na leitura e edição', True)


def check_frame_title(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['titulo-quadro']);
        await C.createCard('frame', { x: 120, y: 130, w: 480, h: 336 }, { body: 'Quadro de ideias', edit: false });
        Object.assign(C.view, { x: 0, y: 0, zoom: 1 });
        C.applyView();
    }""")
    frame = page.locator('.card[data-type=frame]')
    title = frame.locator('.frame-title')
    bar = page.locator('#sel-bar')
    expect(title).to_have_css('font-size', '14px')
    expect(title).to_have_css('text-align', 'left')
    bar.locator('button[title="Texto maior"]').click()
    expect(title).to_have_css('font-size', '20px')
    bar.get_by_role('button', name='Alinhar à direita', exact=True).click()
    expect(title).to_have_css('text-align', 'right')
    bar.get_by_role('button', name='Centralizar', exact=True).click()
    expect(title).to_have_css('text-align', 'center')
    bar.get_by_role('button', name='Alinhar à esquerda', exact=True).click()
    expect(title).to_have_css('text-align', 'left')
    bar.get_by_role('button', name='Alinhar à direita', exact=True).click()
    page.keyboard.press('F2')
    editor = frame.locator('.frame-edit')
    expect(editor).to_have_css('text-align', 'right')
    expect(editor).to_have_css('font-size', '20px')
    editor.fill('Mapa de ideias')
    editor.press('Enter')
    assert frame.evaluate("el => el.style.height") == '336px'
    page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(title).to_have_text('Mapa de ideias')
    expect(title).to_have_css('text-align', 'right')
    expect(title).to_have_css('font-size', '20px')
    check('tamanho e alinhamento do título do quadro persistem e aparecem no editor', True)


def check_page_suggestions(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['referencias']);
    }""")
    page.get_by_role('button', name='Space (B)', exact=True).click()
    page.get_by_role('menuitem', name='Novo Space', exact=False).click()
    page.mouse.click(320, 250)
    editor = page.locator('.ref-edit')
    editor.wait_for()
    page.keyboard.type('Pesquisa Agil')
    check('a primeira letra substitui o nome provisório da nova página', editor.input_value() == 'Pesquisa Agil')
    editor.press('Enter')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.flushBoardTasks();
      await C.createCard('note', {x: 380, y: 250});
    }""")
    note = page.locator('.note-editor textarea')
    note.wait_for()
    page.keyboard.type('[[')
    results = page.get_by_role('listbox', name='Páginas para vincular')
    results.get_by_role('option').first.wait_for()
    page.keyboard.type('pesquisa agil')
    check('digitar filtra páginas por nome e ignora diferenças de caixa',
          results.get_by_role('option').count() == 1 and 'Pesquisa Agil' in results.inner_text())
    page.keyboard.press('Enter')
    check('Enter insere e fecha o link sem sair da edição',
          note.input_value() == '[[Pesquisa Agil]]' and note.evaluate('el => el === document.activeElement'))
    note.press('Escape')
    page.get_by_role('link', name='Pesquisa Agil', exact=True).click()
    page.get_by_role('tab', name='Pesquisa Agil', exact=True).wait_for()


def check_media_and_recovery(page):
    # This tests asset storage, not canvas encoding. Supply a deterministic PNG
    # without an asynchronous toBlob callback on a detached canvas.
    png = BytesIO()
    Image.new('RGB', (2, 2), 'navy').save(png, format='PNG')
    result = page.evaluate("""async bytes => {
      const W = await import('/js/core/workspace.js');
      const O = await import('/js/core/objects.js');
      const { api } = await import('/js/core/api.js');
      const { mediaPath } = await import('/js/core/media.js');
      const { pagePackageEntries } = await import('/js/export-page.js');
      const origin = ['armazenamento'];
      const target = ['armazenamento-destino'];
      await W.openBoard(origin);
      const blob = new Blob([new Uint8Array(bytes)], {type:'image/png'});
      const src = await W.saveAsset(new File([blob], 'original.png', {type:'image/png'}));
      W.addCard({id:'c_acervo', type:'image', props:{src}});
      W.commit();
      await W.openBoard(target);
      const twice = await W.saveAsset(new File([blob], 'outra.png', {type:'image/png'}));
      const ids = await O.transferObjects(origin, ['c_acervo'], target, {copy:true});
      const entries = await pagePackageEntries(target);
      const reused = src === twice && W.findCard(ids[0]).props.src === src;
      const packaged = entries.some(entry => entry.source === mediaPath(src));
      await O.trashObjects(target, ids);
      const trashed = (await O.listObjects()).trash.find(entry => entry.cards?.some(({id}) => id === ids[0]));
      await O.purgeObjects(trashed);
      const kept = Boolean(await api.stat(mediaPath(src)));
      const source = W.boardFile(target);
      const backup = '.tela/transactions/tx_teste001-0.backup';
      const journal = '.tela/transactions/tx_teste001.json';
      const original = await api.readText(source);
      await api.copyFile(source, backup);
      await api.writeText(journal, JSON.stringify({version:1, committed:false, steps:[{op:'restore',index:0,path:source}]}));
      await api.writeText(source, 'conteúdo incompleto');
      return { reused, packaged, kept, original, source, journal };
    }""", list(png.getvalue()))
    check('cópia entre páginas reaproveita o original no acervo', result['reused'])
    check('o pacote de página inclui os bytes da mídia referenciada', result['packaged'])
    check('excluir uma cópia da lixeira preserva a imagem usada por outra página', result['kept'])
    page.reload()
    page.wait_for_selector('#app.ready')
    recovered = page.evaluate("""async ({source, journal, original}) => {
      const { api } = await import('/js/core/api.js');
      return await api.readText(source) === original && !await api.stat(journal);
    }""", result)
    check('recarregar recupera a gravação interrompida e remove o diário concluído', recovered)


def check_right_pan_with_clipboard(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['menu-colar']);
      W.addCard({id:'clipboard-test', type:'note', x:100, y:120, body:'Texto para colar'});
      W.commit();
      Object.assign(C.view, {x:0, y:0, zoom:1});
      C.applyView();
      C.select(['clipboard-test']);
    }""")
    page.keyboard.press('Control+c')
    stage = page.locator('#viewport').bounding_box()
    x, y = stage['x'] + stage['width'] * .72, stage['y'] + stage['height'] * .45
    view = page.locator('#world')
    before = view.evaluate('el => el.style.transform')
    paste = page.get_by_role('menuitem', name='Colar aqui')
    page.mouse.move(x, y)
    page.mouse.down(button='right')
    hidden_on_down = not paste.is_visible()
    page.mouse.move(x + 88, y + 26, steps=8)
    page.mouse.up(button='right')
    check('arraste com o botão direito move a vista sem exibir Colar aqui',
          hidden_on_down and not paste.is_visible() and view.evaluate('el => el.style.transform') != before)
    page.mouse.click(x, y, button='right')
    paste.wait_for()
    check('clique direito curto continua abrindo Colar aqui com um card copiado', paste.is_visible())
    page.keyboard.press('Escape')


def check_pan_frame_batching(page):
    result = page.evaluate("""async () => {
      const C = await import('/js/canvas.js');
      const W = await import('/js/core/workspace.js');
      const { bus } = await import('/js/core/bus.js');
      await W.openBoard(['arraste-por-quadro']);
      Object.assign(C.view, {x:0, y:0, zoom:1});
      C.applyView();
      const vp = document.querySelector('#viewport');
      const world = document.querySelector('#world');
      const before = world.style.transform;
      let updates = 0;
      const unsubscribe = bus.on('view:changed', () => updates++);
      const send = (type, x, y) => vp.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 27, button: type === 'pointermove' ? -1 : 2,
        buttons: type === 'pointerup' ? 0 : 2, clientX: x, clientY: y,
      }));
      send('pointerdown', 600, 260);
      for (let i = 1; i <= 40; i++) send('pointermove', 600 + i, 260 + i);
      const bunched = updates === 0 && world.style.transform === before;
      await new Promise(requestAnimationFrame);
      const painted = updates === 1 && world.style.transform === 'translate(40px, 40px)';
      send('pointerup', 651, 313);
      const finished = updates === 2 && world.style.transform === 'translate(51px, 53px)' && !vp.classList.contains('panning');
      unsubscribe();
      return { bunched, painted, finished };
    }""")
    check('arraste agrupa eventos por quadro e aplica a posição final ao soltar', all(result.values()), result)


def check_snapping(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['encaixe']);
        for (const card of [
            {id: 'c_a', type: 'todo', x: 96, y: 96, w: 144, h: 72, body: 'Primeira'},
            {id: 'c_b', type: 'todo', x: 96, y: 168, w: 144, h: 48, body: 'Segunda'},
            {id: 'c_c', type: 'todo', x: 96, y: 216, w: 144, h: 72, body: 'Terceira'},
            {id: 'c_d', type: 'todo', x: 312, y: 168, w: 120, h: 72, body: 'Outra coluna'},
            {id: 'c_target', type: 'note', x: 485, y: 72, w: 156, h: 82, body: 'Alvo'},
            {id: 'c_moving', type: 'note', x: 750, y: 300, w: 140, h: 50, body: 'Arraste'},
            {id: 'c_left', type: 'note', x: 480, y: 408, w: 120, h: 60, body: 'Esquerda'},
            {id: 'c_middle', type: 'note', x: 600, y: 408, w: 120, h: 60, body: 'Centro'},
            {id: 'c_right', type: 'note', x: 720, y: 408, w: 120, h: 60, body: 'Direita'},
        ]) W.addCard(card);
        W.commit('preparar teste de encaixe');
        await W.flush();
    }""")

    def card(card_id):
        return page.locator(f'.card[data-id="{card_id}"]')

    def position(locator):
        return locator.evaluate('el => [parseFloat(el.style.left), parseFloat(el.style.top)]')

    def drag_card(card_id, dx, dy):
        anchor = card(card_id)
        anchor.click(position={'x': 80, 'y': 20}, trial=True)
        bounds = anchor.bounding_box()
        x, y = bounds['x'] + 80, bounds['y'] + 20
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=8)
        page.mouse.up()

    card('c_a').click(position={'x': 90, 'y': 45})
    page.keyboard.press('Control+d')
    copy = page.locator('.card.selected[data-type="todo"]')
    check('Ctrl+D insere a tarefa logo abaixo e desloca a sequência',
          position(copy) == [96, 168] and position(card('c_b')) == [96, 240] and position(card('c_c')) == [96, 288])
    check('duplicar tarefa mantém colunas vizinhas no lugar', position(card('c_d')) == [312, 168])
    page.keyboard.press('Control+z')
    check('um desfazer remove a cópia e devolve as tarefas às posições originais',
          page.locator('.card[data-type="todo"]').count() == 4 and position(card('c_b')) == [96, 168]
          and position(card('c_c')) == [96, 216])
    card('c_a').click(position={'x': 90, 'y': 45})
    page.locator('#sel-bar button[title="Duplicar (Ctrl+D)"]').click()
    check('o botão Duplicar usa o mesmo encaixe', position(copy) == [96, 168])
    page.keyboard.press('Control+z')

    original = card('c_a')
    tasks = page.locator('.card[data-type="todo"]')
    bounds = original.bounding_box()
    x, y = bounds['x'] + 80, bounds['y'] + 20
    page.keyboard.down('Control')
    original.click(position={'x': 80, 'y': 20})
    check('apenas clicar com Ctrl não cria cópia', tasks.count() == 4)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 288, y + 216, steps=8)
    check('Ctrl ao arrastar mostra uma prévia e mantém o original até soltar',
          page.locator('.marquee.create').count() == 1 and tasks.count() == 4 and position(original) == [96, 96])
    page.mouse.up()
    page.keyboard.up('Control')
    check('soltar cria uma cópia do card na posição indicada e mantém a sequência original',
          tasks.count() == 5 and position(copy) == [384, 312] and copy.get_attribute('data-id') != 'c_a'
          and 'Primeira' in copy.inner_text() and position(original) == [96, 96]
          and position(card('c_b')) == [96, 168] and position(card('c_c')) == [96, 216]
          and page.locator('.marquee.create').count() == 0)
    check('a cópia solta é salva no Markdown', board_cards(page, 'encaixe/board.md').count('Primeira') == 2)
    page.keyboard.press('Control+z')
    check('um desfazer remove a cópia criada ao soltar', tasks.count() == 4 and position(original) == [96, 96])
    page.keyboard.down('Control')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 48, y + 96, steps=8)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.up()
    page.keyboard.up('Control')
    check('cancelar o arraste descarta a prévia sem criar cópia',
          tasks.count() == 4 and position(original) == [96, 96] and page.locator('.marquee.create').count() == 0)

    target = card('c_target').bounding_box()
    moving = card('c_moving')
    start = moving.bounding_box()
    end_x = target['x'] + 4 + 30
    end_y = target['y'] + target['height'] + 6 + 18
    page.mouse.move(start['x'] + 30, start['y'] + 18)
    page.mouse.down()
    page.mouse.move(end_x, end_y, steps=8)
    check('guias aparecem ao encaixar a borda em outro card', page.locator('.snap-guides line').count() == 2)
    page.mouse.up()
    check('arrastar encaixa as bordas fora da grade', position(moving) == [485, 154]
          and page.locator('.snap-guides line').count() == 0)
    page.keyboard.press('Control+z')
    page.keyboard.down('Alt')
    page.mouse.move(start['x'] + 30, start['y'] + 18)
    page.mouse.down()
    page.mouse.move(end_x, end_y, steps=8)
    page.mouse.up()
    page.keyboard.up('Alt')
    check('Alt permite arrastar sem encaixe ou grade', position(moving) == [489, 160])

    drag_card('c_a', 48, 72)
    check('arrastar a tarefa superior leva a sequência abaixo',
          position(card('c_a')) == [144, 168] and position(card('c_b')) == [144, 240]
          and position(card('c_c')) == [144, 288] and position(card('c_d')) == [312, 168])
    page.keyboard.press('Control+z')
    check('um desfazer devolve toda a sequência ao lugar',
          position(card('c_a')) == [96, 96] and position(card('c_b')) == [96, 168]
          and position(card('c_c')) == [96, 216])

    drag_card('c_left', 24, 48)
    row_positions = [position(card(card_id)) for card_id in ('c_left', 'c_middle', 'c_right')]
    check('arrastar um card da esquerda leva os cards da direita',
          row_positions == [[504, 456], [624, 456], [744, 456]], row_positions)
    page.keyboard.press('Control+z')

    page.keyboard.down('Alt')
    drag_card('c_a', -24, -24)
    page.keyboard.up('Alt')
    check('Alt antes de arrastar deixa os descendentes no lugar',
          position(card('c_a')) == [72, 72] and position(card('c_b')) == [96, 168]
          and position(card('c_c')) == [96, 216])
    page.keyboard.press('Control+z')

    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        W.findCard('c_c').y += 1;
        W.findCard('c_right').x += 1;
        W.commit('separar cards por um pixel');
    }""")
    drag_card('c_a', -48, -24)
    check('um espaço vertical deixa os cards seguintes no lugar',
          position(card('c_a')) == [48, 72] and position(card('c_b')) == [48, 144]
          and position(card('c_c')) == [96, 217])
    drag_card('c_left', -24, 48)
    check('um espaço horizontal deixa os cards seguintes no lugar',
          position(card('c_left')) == [456, 456] and position(card('c_middle')) == [576, 456]
          and position(card('c_right')) == [721, 408])

def check_vertical_insertion(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['insercao']);
        for (const card of [
            {id: 'upper', type: 'note', x: 336, y: 96, w: 180, h: 72, body: 'Acima'},
            {id: 'lower', type: 'todo', x: 336, y: 192, w: 180, h: 60, body: 'Abaixo'},
            {id: 'next', type: 'todo', x: 336, y: 252, w: 180, h: 72, body: 'Seguinte'},
            {id: 'neighbor', type: 'note', x: 600, y: 96, w: 180, h: 72, body: 'Vizinho'},
            {id: 'inserting', type: 'note', x: 680, y: 240, w: 180, h: 72, body: 'Entre os dois'},
        ]) W.addCard(card);
        W.commit('preparar teste de inserção');
        await W.flush();
    }""")

    def card(card_id):
        return page.locator(f'.card[data-id="{card_id}"]')

    def top(card_id):
        return card(card_id).evaluate('el => parseFloat(el.style.top)')

    start = card('inserting').bounding_box()
    upper = card('upper').bounding_box()
    page.mouse.move(start['x'] + 60, start['y'] + 30)
    page.mouse.down()
    page.mouse.move(upper['x'] + 60, upper['y'] + upper['height'] + 10, steps=8)
    check('a guia existente indica a inserção entre os dois cards',
          top('inserting') == 168 and page.locator('.snap-guides line').count() >= 1)
    page.mouse.up()
    check('soltar no meio abre espaço e desce a sequência abaixo',
          [top(card_id) for card_id in ('upper', 'inserting', 'lower', 'next', 'neighbor')] == [96, 168, 240, 300, 96])
    page.keyboard.press('Control+z')
    check('desfazer restaura a posição dos cards da inserção',
          [top(card_id) for card_id in ('inserting', 'lower', 'next')] == [240, 192, 252])

    page.keyboard.down('Control')
    page.mouse.move(start['x'] + 60, start['y'] + 30)
    page.mouse.down()
    page.mouse.move(upper['x'] + 60, upper['y'] + upper['height'] + 10, steps=8)
    page.mouse.up()
    page.keyboard.up('Control')
    copied = page.locator('.card.selected[data-type="note"]')
    check('a cópia solta na guia entre dois cards se encaixa e desloca a sequência de baixo',
          copied.evaluate('el => parseFloat(el.style.top)') == 168
          and [top(card_id) for card_id in ('inserting', 'lower', 'next')] == [240, 240, 300])
    page.keyboard.press('Control+z')


def check_tab_actions(page):
    add = page.get_by_role('button', name='Abrir ou criar aba')
    add.focus()
    page.keyboard.press('Enter')
    picker = page.get_by_role('dialog', name='Abrir uma aba')
    picker.wait_for()
    check('o botão mais abre o seletor pelo teclado', picker.is_visible())
    picker.get_by_role('button', name='Novo Space').click()
    page.get_by_placeholder('Nome do Space').fill('Agenda da equipe')
    page.get_by_role('button', name='Criar', exact=True).click()
    tab = page.get_by_role('tab', name='Agenda da equipe', exact=True)
    board_path = 'insercao/agenda-da-equipe/board.md'
    page.wait_for_function("document.querySelector('.board-tab.active [role=tab]').textContent === 'Agenda da equipe'")
    check('o botão mais cria uma aba ativa e um board filho real',
          tab.count() == 1 and bool(board_cards(page, board_path)))
    style = tab.evaluate("el => { const s = getComputedStyle(el.parentElement); return [s.borderRadius, s.backgroundColor] }")
    check('a aba ativa tem superfície arredondada própria',
          style[0] == '999px' and style[1] != page.locator('#topbar').evaluate('el => getComputedStyle(el).backgroundColor'))

    icon_button = page.get_by_role('button', name='Alterar ícone de Agenda da equipe', exact=True)
    icon_button.click()
    emoji_dialog = page.get_by_role('dialog', name='Ícone do Space')
    emoji_dialog.get_by_role('button', name='Bandeiras', exact=True).click()
    emoji_dialog.get_by_role('button', name='bandeira: Brasil', exact=True).wait_for()
    check('catálogo exibe categorias Unicode com nomes em português',
          emoji_dialog.get_by_role('heading', name='Bandeiras', exact=True).count() == 1)
    emoji_dialog.get_by_label('Buscar emojis').fill('foguete')
    emoji_dialog.get_by_label('Buscar emojis').press('Enter')
    page.get_by_role('dialog', name='Ícone do Space').wait_for(state='hidden')
    check('Enter prioriza o nome exato e salva o emoji da aba no Markdown',
          icon_button.inner_text() == '🚀' and 'iconEmoji: 🚀' in board_cards(page, board_path))
    page.reload(); page.wait_for_selector('#app.ready')
    check('o emoji da aba é recuperado ao recarregar', icon_button.inner_text() == '🚀')

    parent_tab = page.get_by_role('tab', name='insercao', exact=True)
    parent_tab.click()
    folder_icon = page.get_by_role('button', name='Alterar ícone da página Agenda da equipe', exact=True)
    folder_icon.wait_for()
    check('criar pela aba + sorteia uma cor da paleta e usa borda contínua',
          folder_icon.evaluate("""async el => {
            const { PAGE_BORDER_COLORS } = await import('/js/core/page-border.js');
            const W = await import('/js/core/workspace.js');
            const card = el.closest('.card');
            return getComputedStyle(card).borderTopStyle === 'solid'
              && PAGE_BORDER_COLORS.some(({ value }) => value === W.findCard(card.dataset.id).props.borderColor);
          }"""))
    page.wait_for_function("document.querySelector('.board-card-icon[aria-label=\"Alterar ícone da página Agenda da equipe\"]').textContent === '🚀'")
    check('o emoji da aba aparece no card de pasta', folder_icon.inner_text() == '🚀')
    folder_icon.click()
    emoji_dialog.get_by_role('button', name='Recentes', exact=True).click()
    check('o emoji escolhido aparece nos recentes do seletor aberto pela pasta',
          emoji_dialog.get_by_role('button', name='foguete', exact=True).count() == 1)
    emoji_dialog.get_by_role('button', name='Animais e natureza', exact=True).click()
    emoji_dialog.get_by_role('button', name='rosto de cachorro', exact=True).click()
    emoji_dialog.wait_for(state='hidden')
    check('alterar pela pasta sincroniza o ícone da aba sem abrir o board',
          folder_icon.inner_text() == '🐶' and icon_button.inner_text() == '🐶'
          and parent_tab.get_attribute('aria-selected') == 'true')

    folder_icon.click()
    emoji_dialog.get_by_role('tab', name='Imagem').click()
    page.get_by_label('Arquivo de ícone').set_input_files(ROOT / 'docs' / 'screenshot.png')
    page.get_by_role('dialog', name='Ícone do Space').wait_for(state='hidden')
    icon_button.locator('img').wait_for()
    check('o upload vira uma miniatura PNG armazenada no board',
          re.search(r'iconImage: "?media:[a-f0-9]{64}\.png', board_cards(page, board_path))
          and any(name.startswith('.tela/media/') and name.endswith('.png') for name in vfs(page))
          and folder_icon.locator('img').count() == 1)

    page.get_by_role('button', name='Fechar aba Agenda da equipe').click()
    tab.wait_for(state='hidden')
    add.click()
    picker.get_by_label('Buscar Spaces').fill('agenda da equipe')
    picker.get_by_role('button', name=re.compile('Agenda da equipe')).click()
    tab.wait_for()
    icon_button.locator('img').wait_for()
    check('o botão mais reabre um board existente com seu ícone', tab.get_attribute('aria-selected') == 'true')

    page.get_by_role('tab', name='insercao', exact=True).click()
    page.wait_for_function("document.querySelector('.board-tab.active [role=tab]').textContent === 'insercao'")
    icon_button.click()
    page.get_by_role('button', name='Remover ícone').click()
    page.get_by_role('dialog', name='Ícone do Space').wait_for(state='hidden')
    check('remover o ícone de uma aba inativa restaura o padrão',
          icon_button.locator('svg').count() == 1 and folder_icon.locator('svg').count() == 1
          and 'iconImage:' not in board_cards(page, board_path))


def check_tab_stacks(page):
    previous, root_title = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const previous = W.ws.path;
      for (const name of ['Pilha A', 'Pilha B', 'Pilha C', 'Pilha D']) await W.openBoard([name]);
      await W.stackBoardTabs(['Pilha B'], ['Pilha A']);
      await W.stackBoardTabs(['Pilha D'], ['Pilha C']);
      await W.openBoard([]);
      return [previous, W.ws.board.title];
    }""")
    stack_b = page.get_by_role('tab', name='Pilha B, 2 abas na pilha')
    stack_d = page.get_by_role('tab', name='Pilha D, 2 abas na pilha')
    hover = page.locator('.tab-stack-hover')
    tabs = page.locator('#board-tabs')

    hover_visible_tab(page, stack_b)
    expect(hover.get_by_role('menuitem', name=re.compile('Pilha A'))).to_be_visible()
    expect(tabs.locator('[aria-selected=true]')).to_have_text(root_title)
    check('passar sobre uma pilha inativa abre a lista sem ativar a guia', stack_d.count() == 1)
    stack_b.click()
    expect(stack_b).to_have_attribute('aria-selected', 'true')
    expect(hover).to_have_count(0)
    hover_visible_tab(page, stack_b)
    other = hover.get_by_role('menuitem', name=re.compile('Pilha A'))
    expect(other).to_be_visible()
    other_box = other.bounding_box()
    page.mouse.move(other_box['x'] + other_box['width'] / 3, other_box['y'] + other_box['height'] / 2, steps=10)
    other.click()
    stack_a = page.get_by_role('tab', name='Pilha A, 2 abas na pilha')
    expect(stack_a).to_have_attribute('aria-selected', 'true')
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['Pilha D'])")
    expect(stack_a).to_have_attribute('aria-selected', 'false')
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(stack_d).to_have_attribute('aria-selected', 'true')
    expect(stack_a).to_have_attribute('aria-selected', 'false')
    stack_a.click()
    expect(stack_a).to_have_attribute('aria-selected', 'true')
    hover_visible_tab(page, stack_a)
    expect(hover).to_be_visible()
    page.mouse.move(page.viewport_size['width'] - 12, page.viewport_size['height'] - 12)
    expect(hover).to_have_count(0)
    stack_a.press('ArrowDown')
    menu = page.get_by_role('menu')
    expect(menu).to_be_visible()
    expect(menu.get_by_role('menuitem', name=re.compile('Pilha A'))).to_be_focused()
    page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter')
    expect(stack_b).to_have_attribute('aria-selected', 'true')
    check('a pilha recupera a última guia de cada grupo e pode ser navegada pelo teclado', True)
    page.evaluate("""async (previous) => {
      const W = await import('/js/core/workspace.js');
      for (const name of ['Pilha A', 'Pilha B', 'Pilha C', 'Pilha D']) await W.closeBoardTab([name]);
      await W.openBoard(previous, {existingOnly: true});
    }""", previous)


def check_header_layout(page):
    crumbs = page.locator('#board-path .crumbs')

    def center_offset():
        return crumbs.evaluate('el => Math.abs(el.getBoundingClientRect().left + el.offsetWidth / 2 - innerWidth / 2)')

    check('abas ficam entre os controles e o caminho', page.evaluate('''() => {
        const [bar, tabs, path, canvas] = ['#topbar', '#tab-strip', '#board-path', '#viewport']
            .map(s => document.querySelector(s).getBoundingClientRect());
        return bar.bottom === tabs.top && tabs.bottom === path.top && path.bottom === canvas.top
            && !!document.querySelector('#tab-strip > #board-tabs + .board-tab-add');
    }'''))
    check('breadcrumb curto fica no centro da janela', center_offset() < 1)
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        let path = [];
        for (const [folder, title] of [
            ['planejamento', 'Planejamento de projetos para o próximo semestre'],
            ['referencias', 'Referências e anotações de pesquisa para a equipe'],
            ['materiais', 'Materiais de consulta e documentação de desenvolvimento'],
        ]) {
            path = [...path, folder];
            await W.openBoard(path);
            await W.renameBoardTitle(title);
        }
    }""")
    check('breadcrumb continua centralizado ao crescer', center_offset() < 1)
    original_size = page.viewport_size
    original_workspace = page.locator('.ws-btn').bounding_box()
    page.set_viewport_size({'width': 640, 'height': original_size['height']})
    page.wait_for_function("""() => {
        const path = document.querySelector('.crumbs');
        return path.scrollWidth > path.clientWidth && path.scrollLeft + path.clientWidth >= path.scrollWidth - 1;
    }""")
    compact_workspace = page.locator('.ws-btn').bounding_box()
    check('na janela estreita o caminho fica centralizado com o último item visível', center_offset() < 1)
    active_tab_visible = page.wait_for_function("""() => {
        const tabs = document.querySelector('#board-tabs');
        const active = tabs.querySelector('.board-tab.active').getBoundingClientRect();
        const strip = tabs.getBoundingClientRect();
        return active.left >= strip.left - 1 && active.right <= strip.right + 1;
    }""").json_value()
    check('a aba ativa continua visível na janela estreita', active_tab_visible)
    check('Workspace mantém a posição ao redimensionar',
          [compact_workspace['x'], compact_workspace['y']] == [original_workspace['x'], original_workspace['y']])
    page.set_viewport_size({'width': 1440, 'height': original_size['height']})
    check('breadcrumb permanece centralizado ao ampliar a janela', center_offset() < 1)
    page.set_viewport_size(original_size)


def check_workspace_menu(page):
    path = r'\\?\D:\Projetos\\' + 'pasta-muito-longa-' * 12 + r'\Sound Atlas'
    label = 'Biblioteca de projetos ' * 10
    page.evaluate("""([path, name]) => {
      localStorage.setItem('anvil.workspaceName:' + path, name);
      localStorage.setItem('tela:config', '---\\ntela: 1\\n---\\n' +
        Array.from({length: 14}, (_, i) => '- ' + path + (i || '')).join('\\n'));
    }""", [path, label])
    page.locator('.ws-btn').click()
    menu = page.locator('.workspace-menu')
    row = menu.locator('.workspace-recent').first
    expect(row.locator('.ml')).to_have_text(label.strip())
    expect(row.locator('.mh')).to_have_text(path[4:])
    assert path[4:] in row.get_attribute('title')
    for width, height in [(1112, 681), (640, 420), (360, 400)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_function("""() => {
          const menu = document.querySelector('.workspace-menu'), r = menu.getBoundingClientRect();
          return r.right <= innerWidth && r.bottom <= innerHeight && menu.scrollWidth <= menu.clientWidth;
        }""")
        assert menu.evaluate('el => el.scrollHeight > el.clientHeight')
        assert row.locator('.ml').bounding_box()['width'] > 170
    page.set_viewport_size({'width': 1112, 'height': 681})
    menu.locator('.workspace-current').click()
    field = page.locator('.modal-box input')
    field.fill('  Meu projeto  ')
    field.press('Enter')
    expect(page.locator('.ws-name')).to_have_text('Meu projeto')
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(page.locator('.ws-name')).to_have_text('Meu projeto')


def check_workspace_rename(page):
    check_workspace_menu(page)
    page.get_by_role('button', name='Configurações', exact=True).click()
    page.locator('.workspace-rename button').click()
    field = page.locator('.modal-box').last.locator('input')
    field.fill('  Campo de teste  ')
    field.press('Enter')
    expect(page.locator('.workspace-rename span')).to_have_text('Campo de teste')
    expect(page.locator('.ws-name')).to_have_text('Campo de teste')
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(page.locator('.ws-name')).to_have_text('Campo de teste')
    page.evaluate('''async () => {
        const {api} = await import('/js/core/api.js');
        const W = await import('/js/core/workspace.js');
        const source = await api.readText('workspace.md');
        await api.writeText('workspace.md', source.replaceAll('Campo de teste', 'Novo nome externo'));
        await W.checkExternalChange(true);
        await W.saveSettings({showGrid: false});
    }''')
    expect(page.locator('.ws-name')).to_have_text('Novo nome externo')
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(page.locator('.ws-name')).to_have_text('Novo nome externo')


def check_visit_navigation(page):
    back, forward = [page.locator('.visit-nav button').nth(i) for i in range(2)]
    check('histórico começa vazio', back.is_disabled() and forward.is_disabled())
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['first']);
        await W.openBoard(['second']);
    }''')
    for button, target in [(back, 'first'), (forward, 'second'), (back, 'first')]:
        button.click()
        page.wait_for_function('''async name =>
            (await import('/js/core/workspace.js')).ws.path[0] === name''', arg=target)
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['third']);
    }''')
    check('nova visita descarta o próximo Space', forward.is_disabled() and back.is_enabled())


def check_space_copy(page):
    page.evaluate('''async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['copy-test']);
        const ref = await W.createChildBoard('Origem');
        await W.setBoardIcon([...W.ws.path, ref], {emoji:'🪐'});
        W.addCard({id:'source', type:'board', x:96, y:96, w:240, h:96, body:'Origem', props:{ref}});
        W.commit('preparar cópia');
        await W.flush();
    }''')
    source = page.locator('.card[data-id="source"]')
    source.click(position={'x': 100, 'y': 62})
    page.keyboard.press('Control+c')
    message = page.locator('#toasts .toast').last.inner_text()
    page.mouse.move(670, 350)
    page.keyboard.press('Control+v')
    alias = page.locator('.card[data-type="board"]:not([data-id="source"])')
    alias.wait_for()
    assert message == 'Space copiado como referência.'
    assert source.locator('.ref-shortcut-mark').count() == 0
    for reopen in (False, True):
        if reopen:
            page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
            page.reload()
            page.wait_for_selector('#app.ready')
        alias.locator('.ref-shortcut-mark').wait_for()
        assert alias.locator('.ref-shortcut-mark').inner_text() == '↗'
        alias.locator('.board-card-icon').filter(has_text='🪐').wait_for()
        assert page.evaluate('''async () => {
            const W = await import('/js/core/workspace.js');
            const owner = W.findCard('source');
            const copy = W.ws.board.cards.find(c => c.type === 'board' && c.id !== owner.id);
            const target = await W.resolveBoardReference(owner, W.ws.path);
            return !!target.id && copy.props.targetId === target.id && !copy.props.ref;
        }''')
    alias.dblclick(position={'x':100, 'y':62})
    page.wait_for_function("async () => (await import('/js/core/workspace.js')).boardDir() === 'copy-test/origem'")


def check_objects(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const { api } = await import('/js/core/api.js');
        await W.openBoard(['organizador']);
        await W.createChildBoard('Origem');
        await W.createChildBoard('Destino');
        const doc = await W.createDoc('Roteiro');
        await W.writeDoc(W.docFullPath(doc), { title: 'Roteiro', text: 'Texto do arquivo' });
        for (const card of [
            {id: 'owner', type: 'board', x: 96, y: 96, w: 192, h: 96, body: 'Origem', props: {ref: 'origem'}},
            {id: 'destination', type: 'board', x: 480, y: 96, w: 192, h: 96, body: 'Destino', props: {ref: 'destino'}},
            {id: 'wiki', type: 'note', x: 96, y: 228, w: 192, h: 96, body: '> Consulte [[Origem]]'},
            {id: 'web', type: 'link', x: 480, y: 240, w: 192, h: 96, body: 'Página de exemplo', props: {url: 'https://example.com/'}},
            {id: 'doc', type: 'doc', x: 96, y: 384, w: 192, h: 96, body: 'Roteiro', props: {ref: doc}},
            {id: 'drag', type: 'note', x: 480, y: 384, w: 192, h: 96, body: 'Card para arrastar'},
        ]) W.addCard(card);
        W.commit('preparar organizador');
        await W.openBoard(['organizador', 'origem']);
        const child = await W.createChildBoard('Subpasta');
        W.addCard({id: 'child-folder', type: 'board', body: 'Subpasta', props: {ref: child}});
        W.commit('preparar subpasta');
        await W.openBoard(['organizador', 'origem', 'subpasta']);
        W.addCard({id: 'inner-note', type: 'note', body: 'Objeto aninhado'});
        W.commit('preparar item aninhado');
        await W.openBoard(['organizador']);
    }""")

    def card(card_id):
        return page.locator(f'.card[data-id="{card_id}"]')

    def tab(name):
        return page.get_by_role('tab', name=name, exact=True)

    def path_code():
        return page.evaluate("async () => (await import('/js/core/workspace.js')).boardDir()")

    def wait_path(path):
        page.wait_for_function("async (path) => (await import('/js/core/workspace.js')).boardDir() === path", arg=path)

    def action(card_id, label):
        card(card_id).click(button='right', position={'x': 100, 'y': 18})
        page.get_by_role('menuitem', name=label).click()

    def objects(mode):
        page.locator('.ws-btn').click()
        page.get_by_role('menuitem', name=mode, exact=True).click()
        dialog = page.get_by_role('dialog', name='Objetos do workspace')
        dialog.get_by_role('searchbox', name='Buscar objetos').wait_for()
        return dialog

    page.locator('blockquote a[data-wiki]').click()
    wait_path('organizador/origem')
    check('[[Nome da pasta]] em citação navega ao board', tab('Origem').get_attribute('aria-selected') == 'true')
    tab('organizador').click()
    wait_path('organizador')
    card('owner').click(position={'x': 100, 'y': 62})
    page.keyboard.press('Control+d')
    alias = page.locator('.card[data-type="board"]').filter(has_text='Atalho para Space')
    alias.wait_for()
    check('duplicar um ícone de pasta cria um atalho e mantém a pasta original', alias.count() == 1 and card('owner').count() == 1)

    action('owner', 'Mover para página…')
    picker = page.get_by_role('dialog', name='Mover para página')
    picker.get_by_role('button', name=re.compile(r'^Destino ')).wait_for()
    check('o menu exclui a pasta que está sendo movida e suas subpastas',
          picker.get_by_role('button', name=re.compile(r'^(Origem|Subpasta) ')).count() == 0)
    picker.get_by_role('button', name=re.compile(r'^Destino ')).click()
    card('owner').wait_for(state='hidden')
    check('mover a pasta preserva a árvore e as abas abertas',
          'Objeto aninhado' in board_cards(page, 'organizador/destino/origem/subpasta/board.md')
          and 'organizador/origem/board.md' not in vfs(page) and tab('Subpasta').count() == 1)
    alias.dblclick(position={'x': 105, 'y': 62})
    wait_path('organizador/destino/origem')
    check('o atalho navega pelo ID após mover a pasta', path_code() == 'organizador/destino/origem')
    tab('organizador').click()
    wait_path('organizador')

    card('web').click(position={'x': 100, 'y': 72})
    page.keyboard.press('Control+c')
    card('destination').dblclick(position={'x': 100, 'y': 62})
    wait_path('organizador/destino')
    page.keyboard.press('Control+v')
    page.locator('.card[data-type="link"]').wait_for()
    check('Ctrl+C e Ctrl+V copiam um card de link entre pastas',
          'https://example.com/' in board_cards(page, 'organizador/destino/board.md')
          and 'https://example.com/' in board_cards(page, 'organizador/board.md'))

    tab('organizador').click()
    wait_path('organizador')
    card('doc').locator('.card-grip-top').click()
    page.keyboard.press('Control+x')
    page.locator('.card-cut[data-id="doc"]').wait_for()
    card('destination').dblclick(position={'x': 100, 'y': 62})
    wait_path('organizador/destino')
    page.keyboard.press('Control+v')
    card('doc').wait_for()
    check('Ctrl+X e Ctrl+V movem o objeto e seu arquivo de documento',
          'Texto do arquivo' in board_cards(page, 'organizador/destino/docs/roteiro.md')
          and 'organizador/docs/roteiro.md' not in vfs(page))

    tab('organizador').click()
    wait_path('organizador')
    source = card('drag').bounding_box()
    target = card('destination').bounding_box()
    page.mouse.move(source['x'] + 120, source['y'] + 55)
    page.mouse.down()
    page.mouse.move(target['x'] + 110, target['y'] + 60, steps=8)
    check('arrastar destaca a pasta de destino', page.locator('.drop-folder[data-id="destination"]').count() == 1)
    page.mouse.up()
    card('drag').wait_for(state='hidden')
    check('soltar sobre a pasta move o objeto', 'Card para arrastar' in board_cards(page, 'organizador/destino/board.md'))

    listed = objects('Objetos do workspace')
    listed.get_by_role('searchbox').fill('Roteiro')
    listed.get_by_role('button', name=re.compile(r'^Roteiro ')).click()
    card('doc').wait_for()
    check('a tela de objetos localiza o card no board de destino', 'selected' in card('doc').get_attribute('class'))
    page.keyboard.press('Delete')
    card('doc').wait_for(state='hidden')
    page.reload()
    page.wait_for_selector('#app.ready')
    listed = objects('Lixeira')
    listed.get_by_role('button', name='Restaurar Roteiro').wait_for()
    check('lixeira persiste após recarregar e o arquivo sai da pasta ativa',
          'organizador/destino/docs/roteiro.md' not in vfs(page))
    listed.get_by_role('button', name='Restaurar Roteiro').click()
    listed.get_by_text('A lixeira está vazia.').wait_for()
    check('restaurar recupera o documento e seu conteúdo',
          'Texto do arquivo' in board_cards(page, 'organizador/destino/docs/roteiro.md'))
    page.keyboard.press('Escape')

    action('owner', 'Mover para a lixeira')
    card('owner').wait_for(state='hidden')
    listed = objects('Lixeira')
    listed.get_by_role('searchbox').fill('Objeto aninhado')
    listed.get_by_text('Ver itens').click()
    check('a lixeira permite encontrar objetos de uma árvore arquivada', listed.locator('.object-trash-detail').get_by_text('Objeto aninhado', exact=True).is_visible())
    listed.get_by_role('button', name='Excluir definitivamente Origem').click()
    confirmation = page.get_by_role('dialog', name='Excluir definitivamente')
    confirmation.get_by_role('button', name='Cancelar').click()
    check('exclusão definitiva exige confirmação', listed.get_by_role('button', name='Restaurar Origem').count() == 1)
    listed.get_by_role('button', name='Excluir definitivamente Origem').click()
    confirmation.get_by_role('button', name='Excluir definitivamente').click()
    listed.get_by_role('button', name='Restaurar Origem').wait_for(state='hidden')
    check('exclusão definitiva remove apenas a entrada e mantém os outros objetos ativos',
          'Texto do arquivo' in board_cards(page, 'organizador/destino/docs/roteiro.md')
          and not any(k.startswith('.trash/objetos_') for k in vfs(page)))
    page.keyboard.press('Escape')


def check_workspace_screens_and_trash_policy(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['politica-da-lixeira']);
      const doc = await W.createDoc('Arquivo recuperável');
      W.addCard({id:'local-note', type:'note', x:168, y:144, w:240, h:100, body:'Rascunho descartável'});
      W.addCard({id:'local-doc', type:'doc', x:460, y:144, w:240, h:100, body:'Arquivo recuperável', props:{ref:doc}});
      for (let i = 0; i < 32; i++) {
        W.addCard({type:'text', x:1500, y:i * 110, w:240, h:96, body:`Item de teste ${i + 1}`});
      }
      W.commit('preparar política da lixeira');
      Object.assign(C.view, {x:0, y:0, zoom:1});
      C.applyView();
    }""")
    note = page.locator('[data-id="local-note"]')
    doc = page.locator('[data-id="local-doc"]')
    undo = page.get_by_title('Desfazer (Ctrl+Z)', exact=True)
    note.click(position={'x': 80, 'y': 36})
    page.keyboard.press('Delete')
    note.wait_for(state='hidden')
    page.keyboard.press('Control+z')
    check('Ctrl+Z recupera uma nota apagada diretamente', note.is_visible())
    page.keyboard.press('Control+Shift+z')
    note.wait_for(state='hidden')
    undo.click()
    check('o botão Desfazer também recupera uma nota apagada', note.is_visible())
    page.evaluate("async () => (await import('/js/canvas.js')).select(['local-note', 'local-doc'])")
    page.keyboard.press('Delete')
    doc.wait_for(state='hidden')
    undo.click()
    check('desfazer uma seleção mista recupera a nota e mantém o arquivo arquivado',
          note.is_visible() and doc.is_hidden())

    def fullscreen(dialog):
        box = dialog.bounding_box()
        width, height = page.evaluate('[window.innerWidth, window.innerHeight]')
        return box == {'x': 0, 'y': 0, 'width': width, 'height': height}

    page.locator('.ws-btn').click()
    page.get_by_role('menuitem', name='Objetos do workspace', exact=True).click()
    objects = page.get_by_role('dialog', name='Objetos do workspace')
    active = objects.get_by_role('tab', name='Ativos')
    trash = objects.get_by_role('tab', name='Lixeira')
    objects.get_by_role('button', name=re.compile(r'^Rascunho descartável ')).wait_for()
    check('Objetos do workspace ocupa toda a janela e só a lista longa rola',
          fullscreen(objects) and active.get_attribute('aria-selected') == 'true'
          and objects.get_by_role('tabpanel', name='Ativos').evaluate('el => el.scrollHeight > el.clientHeight'),
          [objects.bounding_box(), active.get_attribute('aria-selected')])
    active.focus()
    page.keyboard.press('ArrowRight')
    search = objects.get_by_role('searchbox')
    search.fill('Rascunho descartável')
    objects.get_by_text('Nenhum objeto encontrado.', exact=True).wait_for()
    check('a nota não cria entradas na Lixeira', trash.get_attribute('aria-selected') == 'true' and fullscreen(objects))
    search.fill('Arquivo recuperável')
    objects.get_by_role('button', name='Restaurar Arquivo recuperável').click()
    objects.get_by_role('button', name='Restaurar Arquivo recuperável').wait_for(state='hidden')
    objects.get_by_role('button', name='Fechar', exact=True).click()
    check('restaurar na tela cheia devolve o documento ao canvas', doc.is_visible())

    gear = page.get_by_role('button', name='Configurações', exact=True)
    gear.click()
    settings = page.get_by_role('dialog', name='Configurações')
    categories = settings.get_by_role('navigation', name='Categorias das configurações')
    canvas = categories.get_by_role('button', name='Canvas')
    canvas.click()
    check('Configurações ocupa toda a janela com as categorias à esquerda',
          fullscreen(settings) and categories.bounding_box()['x'] < settings.get_by_role('region', name='Canvas', exact=True).bounding_box()['x']
          and canvas.get_attribute('aria-current') == 'location'
          and gear.locator('svg path').count() == 1)
    page.keyboard.press('ArrowDown')
    appearance = categories.get_by_role('button', name='Aparência')
    check('é possível navegar pelas categorias de Configurações pelo teclado',
          appearance.get_attribute('aria-current') == 'location'
          and settings.get_by_role('button', name='Escuro', exact=True).is_visible()
          and not settings.get_by_role('switch', name='Mostrar grade').count())
    page.keyboard.press('Escape')
    check('fechar Configurações retorna o foco à engrenagem', gear.evaluate('el => document.activeElement === el'))


def check_inline_emoji(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['emoji-inline']);
        Object.assign(C.view, {x: 40, y: 60, zoom: 1});
        C.applyView();
    }""")
    page.mouse.dblclick(411, 300)
    editor = page.locator('.note-editor .card-editor')
    editor.wait_for()
    options = page.locator('.inline-emojis [role=option]')
    editor.fill('Antes  depois')
    editor.evaluate('el => el.setSelectionRange(6, 6)')
    page.keyboard.type('::')
    expect(options.first).to_be_visible()
    editor.press('ArrowRight')
    expect(options.nth(1)).to_have_attribute('aria-selected', 'true')
    page.keyboard.type('foguete')
    expect(options.first).to_have_text('🚀')
    editor.press('Enter')
    expect(editor).to_have_value('Antes 🚀 depois')
    editor.press('End')
    page.keyboard.type(' ::coracao')
    expect(options.first).to_have_text('❤️')
    options.first.click()
    expect(editor).to_be_focused()
    expect(editor).to_have_value('Antes 🚀 depois ❤️')
    page.keyboard.type(' ::')
    expect(options.first).to_have_text('❤️')
    editor.press('Escape')
    expect(options).to_have_count(0)
    expect(editor).to_be_focused()
    expect(editor).to_have_value('Antes 🚀 depois ❤️ ::')
    page.keyboard.type(' `std::')
    expect(options).to_have_count(0)
    page.keyboard.type('` ::rocket')
    expect(options.first).to_have_text('🚀')
    editor.press('Tab')
    expect(editor).to_have_value('Antes 🚀 depois ❤️ :: `std::` 🚀')
    page.keyboard.type(' [[')
    expect(page.locator('.page-suggestion').first).to_be_visible()
    editor.press('Escape')
    editor.press('Escape')
    expect(page.locator('.card[data-type=note]').first).to_contain_text('Antes 🚀 depois ❤️')


def check_large_note_layout(page):
    result = page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const cards = W.ws.board.cards = Array.from({length: 500}, (_, i) => ({
            id: 'c_' + String(i).padStart(8, '0'), type: i % 2 ? 'note' : 'text',
            props: {}, x: i * 320, y: 40, w: 240, h: 120, body: 'Nota ' + i
        }));
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.renderBoard();
        C.applyView();
        const el = i => document.querySelector('.card[data-id="' + cards[i].id + '"]');
        const visible = i => el(i).getBoundingClientRect().width > 0;
        const before = visible(0) && !visible(499);
        C.view.x = -cards[499].x;
        C.applyView();
        const after = !visible(0) && visible(499);
        const count = document.querySelectorAll('#cards-layer > .card:not(.outside-canvas)').length;
        W.ws.board.cards = cards.slice(0, 2);
        C.renderBoard();
        return [before, after, count, visible(0), visible(1)];
    }""")
    assert result[0] and result[1] and 0 < result[2] < 20 and all(result[3:]), result


def check_ctrl_wheel_zoom(page):
    result = page.evaluate("""async () => {
        const {ws} = await import('/js/core/workspace.js');
        const {view} = await import('/js/canvas.js');
        const viewport = document.querySelector('#viewport');
        const wheel = (deltaY, ctrlKey = true, deltaMode = 0) => {
            viewport.dispatchEvent(new WheelEvent('wheel', {
                bubbles: true, cancelable: true, clientX: 400, clientY: 300, deltaY, ctrlKey, deltaMode
            }));
            return view.zoom;
        };
        view.zoom = 1;
        ws.settings.scrollZoom = false;
        const steps = [wheel(-100), wheel(100), wheel(-120), wheel(3, true, 1), wheel(-50), wheel(-50)];
        ws.settings.scrollZoom = true;
        return [...steps, wheel(100), wheel(-100, false)];
    }""")
    import math
    expected = [1.05, 1, 1.05, 1, math.sqrt(1.05), 1.05, 1.05, 1.05 * math.exp(0.16)]
    check('Ctrl+scroll usa passos reversíveis de 5% e preserva a rolagem invertida',
          all(math.isclose(a, b) for a, b in zip(result, expected, strict=True)))


def check_note_shortcuts_and_zoom(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['listas-da-nota']);
        Object.assign(C.view, {x: 40, y: 60, zoom: 1});
        C.applyView();
    }""")
    page.mouse.dblclick(411, 300)
    editor = page.locator('.note-editor .card-editor')
    editor.wait_for()
    checked_color = 'rgb(160, 230, 178)' if page.locator('html').get_attribute('data-theme') == 'dark' else 'rgb(39, 107, 66)'
    page.keyboard.type('4. Quarto item')
    check('número com ponto e espaço cria item numerado durante a edição',
          page.locator('.note-marker[data-marker="ordered"]').is_visible())
    editor.press('Enter')
    check('Enter insere o próximo número', editor.input_value().endswith('\n5. '))
    page.keyboard.type('Quinto item')
    editor.press('Enter')
    editor.press('Enter')
    check('Enter num item numerado vazio encerra a lista', editor.input_value().endswith('\n5. Quinto item\n'))
    page.keyboard.type('- Primeiro marcador')
    check('hífen e espaço mostram um marcador durante a edição',
          page.locator('.note-marker[data-marker="bullet"]').is_visible())
    editor.press('Enter')
    check('Enter continua a lista com marcadores', editor.input_value().endswith('\n- '))
    page.keyboard.type('Segundo marcador')
    editor.press('Enter')
    editor.press('Enter')
    page.keyboard.type('[]')
    checkbox = page.locator('.note-editor .note-marker input[type=checkbox]')
    check('colchetes vazios viram um checkbox desmarcado na edição',
          checkbox.is_visible() and not checkbox.is_checked() and editor.input_value().endswith('- [ ] '))
    page.keyboard.type('Revisar a nota')
    checkbox.click()
    check('checkbox pode ser marcado durante a edição sem perder o foco',
          checkbox.is_checked() and editor.evaluate('el => el === document.activeElement'))
    check('tarefa marcada fica verde durante a edição',
          page.locator('.note-task-done').evaluate('el => getComputedStyle(el).color') == checked_color)
    editor.press('Enter')
    check('continuar uma tarefa concluída cria um checkbox vazio',
          checkbox.count() == 2 and not checkbox.nth(1).is_checked() and editor.input_value().endswith('- [ ] '))
    page.keyboard.insert_text('\n\n```lista-exemplo\n')
    page.keyboard.type('[]')
    editor.press('Enter')
    page.keyboard.type('- literal')
    editor.press('Enter')
    page.keyboard.type('```')
    check('atalhos deixam a sintaxe literal dentro de blocos de código',
          checkbox.count() == 2 and editor.input_value().endswith('```lista-exemplo\n[]\n- literal\n```'))
    editor.press('Escape')
    card = page.locator('.card[data-type="note"]')
    check('a nota renderiza listas sem misturar a numeração e os marcadores',
          card.locator('ol[start="4"] > li').count() == 2 and card.locator('ul > li').count() == 4
          and card.locator('.md input:checked').count() == 1)
    check('tarefa fica verde também fora da edição',
          card.locator('.task.done > span').evaluate('el => getComputedStyle(el).color') == checked_color)
    saved_note = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      await W.flush();
      return api.readText(W.boardFile(W.ws.path));
    }""")
    check('os atalhos persistem como Markdown e preservam a marcação da tarefa',
          '4. Quarto item\n5. Quinto item\n- Primeiro marcador\n- Segundo marcador\n- [x] Revisar a nota'
          in saved_note)
    measurements = card.evaluate("""async el => {
        const C = await import('/js/canvas.js');
        const base = el.getBoundingClientRect();
        const viewport = document.querySelector('#viewport').getBoundingClientRect();
        const anchorX = base.x - viewport.x, anchorY = base.y - viewport.y;
        return [0.75, 1.6, 2.25].map(scale => {
            C.zoomAt(scale / C.view.zoom, anchorX, anchorY);
            const actual = el.getBoundingClientRect();
            return { scale, width: actual.width / base.width, anchorError: Math.hypot(actual.x - base.x, actual.y - base.y),
                layout: Number(getComputedStyle(document.querySelector('#world-scale')).zoom),
                layer: getComputedStyle(document.querySelector('#world')).willChange };
        });
    }""")
    check('o zoom redimensiona o layout do texto e preserva a posição sob o cursor',
          all(abs(m['scale'] - m['width']) < .005 and abs(m['scale'] - m['layout']) < .005
              and m['anchorError'] < .1 and m['layer'] == 'auto' for m in measurements), measurements)


def check_text_format_and_shapes(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['formatacao-e-formas']);
        W.ws.board.cards = [
            {id:'formatted', type:'note', x:96, y:48, w:312, h:120, body:'Antes escolha depois', props:{}},
            {id:'formatted-task', type:'todo', x:472, y:48, w:264, h:96, body:'Uma tarefa', props:{}},
        ];
        W.commit('preparar formatação');
        Object.assign(C.view, {x:0, y:0, zoom:1});
        C.applyView();
    }""")
    note = page.locator('[data-id="formatted"]')
    note.locator('.md p').dblclick()
    editor = note.locator('textarea')
    editor.evaluate("el => el.setSelectionRange(6, 13)")
    bar = page.get_by_role('group', name='Formatação do texto')
    bar.wait_for()
    check('a formatação aparece na própria barra de seleção',
          bar.evaluate('el => !!el.closest("#sel-bar.format-expanded")') and page.get_by_role('dialog').count() == 0)
    foreground = bar.get_by_role('group', name='Cor da fonte')
    background = bar.get_by_role('group', name='Cor de fundo')
    font_blue = foreground.get_by_role('button', name='Azul')
    highlight_green = background.get_by_role('button', name='Verde')
    font_blue.click()
    highlight_green.click()
    check('presets de fonte e fundo são visíveis e aplicados ao clicar',
          foreground.locator('.text-format-swatch').count() == background.locator('.text-format-swatch').count() == 9
          and font_blue.get_attribute('aria-pressed') == highlight_green.get_attribute('aria-pressed') == 'true')
    bar.get_by_role('button', name='Negrito').click()
    bar.get_by_role('button', name='Itálico').click()
    foreground.get_by_role('button', name='Cor personalizada · Fonte').click()
    picker = foreground.get_by_role('group', name='Cor personalizada · Fonte')
    check('a cor personalizada abre por padrão em HEX', picker.get_by_role('button', name='HEX').get_attribute('aria-pressed') == 'true')
    picker.get_by_role('textbox', name='HEX').fill('#123456')
    picker.get_by_role('button', name='RGB').click()
    check('os modos convertem a mesma cor sem perder o valor',
          [picker.get_by_role('spinbutton', name=channel, exact=True).input_value() for channel in ['R', 'G', 'B']] == ['18', '52', '86'])
    picker.get_by_role('button', name='HSL').click()
    check('HSL também pode ser selecionado', picker.get_by_role('spinbutton', name='L', exact=True).is_visible())
    picker.get_by_role('button', name='Aplicar cor').click()
    background.get_by_role('button', name='Cor personalizada · Fundo').click()
    picker = background.get_by_role('group', name='Cor personalizada · Fundo')
    picker.get_by_role('button', name='RGB').click()
    for channel, value in [('R', '254'), ('G', '220'), ('B', '186')]:
        picker.get_by_role('spinbutton', name=channel, exact=True).fill(value)
    picker.get_by_role('button', name='Aplicar cor').click()
    paste = """(el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      return !el.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true}));
    }"""
    check('colar endereço cria link sobre a seleção sem substituir o texto',
          editor.evaluate(paste, 'https://example.com/antigo')
          and editor.evaluate("el => document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd) === 'escolha'")
          and note.locator('.visual-editor-mirror .editor-link').inner_text() == 'escolha')
    editor.evaluate("""el => {
      const start = el.value.indexOf('escolha');
      el.setSelectionRange(start, start + 'escolha'.length);
    }""")
    check('colar sobre o rótulo substitui um link existente e preserva os estilos',
          editor.evaluate(paste, 'https://example.com/?a=1&b=2')
          and editor.input_value() == 'Antes escolha depois')
    address = bar.get_by_role('textbox', name='Endereço do link')
    editor.press('Control+k')
    check('Ctrl+K abre o campo na barra e recupera o link colado', address.evaluate('el => document.activeElement === el')
          and address.input_value() == 'https://example.com/?a=1&b=2'
          and bar.get_by_role('button', name='Negrito').get_attribute('aria-pressed') == 'true')
    address.fill('javascript:alert(1)')
    bar.get_by_role('button', name='Salvar link').click()
    check('o campo rejeita protocolo não permitido', address.is_visible() and not address.evaluate('el => el.validity.valid'))
    page.keyboard.press('Escape')
    check('Escape fecha o campo de link e volta à edição', address.is_hidden() and editor.evaluate('el => document.activeElement === el'))
    check('colar texto comum continua sendo nativo', not editor.evaluate(paste, 'texto comum'))
    editor.press('Escape')
    anchor = note.get_by_role('link', name='escolha')
    check('nota renderiza só o trecho com estilo e link', note.locator('.md').inner_text() == 'Antes escolha depois'
          and anchor.get_attribute('href') == 'https://example.com/?a=1&b=2'
          and anchor.evaluate("""el => {
            const s = getComputedStyle(el), p = getComputedStyle(el.parentElement);
            return s.fontWeight === '700' && s.fontStyle === 'italic'
              && s.color === 'rgb(18, 52, 86)' && p.backgroundColor === 'rgb(254, 220, 186)';
          }"""))
    if page.evaluate("async () => (await import('/js/core/api.js')).api.kind === 'browser'"):
        page.evaluate("() => { window.open = url => { window.__formatLinkOpened = url; }; }")
        anchor.press('Enter')
        check('Enter abre o link integrado ao card', page.evaluate('window.__formatLinkOpened') == 'https://example.com/?a=1&b=2')

    todo = page.locator('[data-id="formatted-task"]')
    todo.locator('.todo-text').dblclick()
    todo.locator('textarea').press('Control+a')
    todo.locator('textarea').press('Alt+F10')
    check('Alt+F10 dá acesso à barra pelo teclado', bar.get_by_role('button', name='Negrito').evaluate('el => document.activeElement === el'))
    page.keyboard.press('Enter')
    todo.locator('textarea').press('Escape')
    check('a tarefa usa a mesma barra', todo.locator('.todo-text span').evaluate("el => getComputedStyle(el).fontWeight === '700'"))

    more = page.get_by_role('button', name='Mais', exact=True)
    stage = page.locator('#viewport')
    more.click()
    check('menu Mais traz formas e retira a criação do Link', page.get_by_role('menuitem', name='Divisor').count() == 1
          and page.get_by_role('menuitem', name='Link…').count() == 0)
    page.get_by_role('menuitem', name='Retângulo').click()
    viewport = stage.bounding_box()
    def drag_edge(shape, edge, dx, dy, cursor):
        grip = shape.locator(f'.shape-resize[data-edge="{edge}"]')
        bounds = grip.bounding_box()
        sx, sy = bounds['x'] + bounds['width'] / 2, bounds['y'] + bounds['height'] / 2
        page.mouse.move(sx, sy)
        assert grip.evaluate("el => el.matches(':hover') && getComputedStyle(el).cursor") == cursor
        page.mouse.down()
        page.mouse.move(sx + dx, sy + dy, steps=4)
        page.mouse.up()
        return shape.bounding_box()

    x, y = viewport['x'] + 144, viewport['y'] + 204
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 192, y + 96, steps=4)
    page.mouse.up()
    rectangle = page.locator('.card[data-type=rectangle]')
    initial = rectangle.bounding_box()
    resized = drag_edge(rectangle, 'nw', -24, -24, 'nwse-resize')
    check('o canto superior esquerdo redimensiona com o canto oposto fixo',
          rectangle.locator('.shape-resize').count() == 8 and rectangle.locator('.resize').count() == 0
          and resized['width'] == initial['width'] + 24
          and resized['height'] == initial['height'] + 24 and resized['x'] == initial['x'] - 24
          and resized['y'] == initial['y'] - 24)
    for edge, dx, dy, cursor, changes in [
        ('e', 48, 12, 'ew-resize', {'width': 48}),
        ('s', 12, 24, 'ns-resize', {'height': 24}),
        ('w', -24, 12, 'ew-resize', {'x': -24, 'width': 24}),
        ('n', 12, -24, 'ns-resize', {'y': -24, 'height': 24}),
    ]:
        next_bounds = drag_edge(rectangle, edge, dx, dy, cursor)
        check(f'a borda {edge} do retângulo redimensiona apenas o seu eixo',
              all(next_bounds[key] == value + changes.get(key, 0) for key, value in resized.items()))
        resized = next_bounds

    selection = page.get_by_role('group', name='Barra de seleção')
    transparency = selection.get_by_role('combobox', name='Preenchimento do retângulo')
    selection.locator('.sb-dot[data-c=blue]').click()
    surface = rectangle.locator('.card-body')
    fill = surface.evaluate('el => getComputedStyle(el).backgroundColor')
    opacity = """el => {
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.fillStyle = getComputedStyle(el).backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            return ctx.getImageData(0, 0, 1, 1).data[3];
          }"""
    border = 'el => parseFloat(getComputedStyle(el).borderTopWidth)'
    check('o retângulo colorido é opaco por padrão', transparency.input_value() == 'opaque' and surface.evaluate(opacity) == 255)
    opaque_border = rectangle.evaluate(border)
    transparency.select_option('translucent')
    check('o preenchimento semitransparente conserva a espessura da borda',
          0 < surface.evaluate(opacity) < 255 and rectangle.evaluate(border) == opaque_border)
    transparency.select_option('transparent')
    check('o preenchimento transparente deixa a borda mais grossa', transparency.input_value() == 'transparent'
          and surface.evaluate("el => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'")
          and rectangle.evaluate(border) > opaque_border)
    transparency.select_option('opaque')
    check('desativar a transparência restaura a mesma cor opaca', surface.evaluate('el => getComputedStyle(el).backgroundColor') == fill)
    drag_edge(rectangle, 'e', 2 - resized['width'], 0, 'ew-resize')
    small = drag_edge(rectangle, 's', 0, 2 - resized['height'], 'ns-resize')
    interior = surface.bounding_box()
    check('o preenchimento cabe em um retângulo reduzido ao tamanho mínimo',
          small['width'] == small['height'] == 16 and interior['width'] < 16 and interior['height'] < 16)
    page.keyboard.press('Control+z')
    page.keyboard.press('Control+z')
    transparency.select_option('transparent')

    more.click()
    page.get_by_role('menuitem', name='Divisor').click()
    stage.click(position={'x': 144, 'y': 372})
    divider = page.locator('.card[data-type=divider]')
    toggle = divider.get_by_role('button', name='Largura infinita')
    extension = page.locator('#banners-layer .divider-extension')
    check('divisor fino nasce ocupando a largura da vista', toggle.get_attribute('aria-pressed') == 'true'
          and extension.bounding_box()['width'] >= viewport['width'] - 1
          and extension.bounding_box()['height'] == 2
          and divider.locator('.shape-resize:visible').count() == 0)
    pan_x, pan_y = viewport['x'] + 88, viewport['y'] + 175
    divider_before_pan = extension.bounding_box()
    page.mouse.move(pan_x, pan_y)
    page.mouse.down(button='right')
    page.mouse.move(pan_x + 45, pan_y + 20, steps=3)
    page.mouse.up(button='right')
    page.wait_for_timeout(100)
    after_pan = extension.bounding_box()
    check('a extensão acompanha a largura da vista enquanto o canvas se move',
          abs(after_pan['x'] - divider_before_pan['x']) < 1 and abs(after_pan['y'] - divider_before_pan['y'] - 20) < 1)
    toggle.click()
    check('botão recolhe a extensão para a largura do bloco', toggle.get_attribute('aria-pressed') == 'false'
          and extension.is_hidden() and divider.locator('.divider-track').is_visible())
    finite = divider.bounding_box()
    shorter = drag_edge(divider, 'w', 48, -8, 'ew-resize')
    longer = drag_edge(divider, 'e', 72, 8, 'ew-resize')
    check('as duas pontas do divisor alteram só a largura sem exibir alças',
          divider.locator('.resize').count() == 0
          and shorter == {**finite, 'x': finite['x'] + 48, 'width': finite['width'] - 48}
          and longer == {**shorter, 'width': shorter['width'] + 72})
    page.wait_for_timeout(650)
    data = page.evaluate("""async () => {
        const {api} = await import('/js/core/api.js');
        const W = await import('/js/core/workspace.js');
        return api.readText(W.boardFile(W.ws.path));
    }""")
    check('formatação, dimensões do retângulo e modo do divisor são persistidos',
          '<span style="color:#123456;background-color:#fedcba;font-weight:700;font-style:italic">' in data
          and 'type=rectangle' in data and 'fill=transparent' in data and 'type=divider' in data and 'infinite=false' in data)
    page.reload()
    page.locator('#app.ready').wait_for()
    toggle.wait_for()
    check('os estilos e o modo do divisor voltam ao reabrir', anchor.get_attribute('href') == 'https://example.com/?a=1&b=2'
          and toggle.get_attribute('aria-pressed') == 'false' and extension.is_hidden()
          and surface.evaluate("el => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'"))


def check_line_tools(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['linhas-e-curvas']);
      W.addCard({id: 'line-origin', type: 'text', x: 120, y: 72, w: 144, h: 48, body: 'Origem'});
      W.addCard({id: 'line-destination', type: 'text', x: 576, y: 72, w: 144, h: 48, body: 'Destino'});
      W.addCard({id: 'legacy-arrow', type: 'arrow', props: {from: 'line-origin', to: 'line-destination'}});
      W.addCard({id: 'legacy-rectangle', type: 'rectangle', x: 840, y: 96, w: 120, h: 96, props: {transparent:'true'}});
      W.commit('preparar setas e linhas');
      Object.assign(C.view, {x: 0, y: 0, zoom: 1}); C.applyView();
    }""")
    stage = page.locator('#viewport').bounding_box()

    def point(x, y):
        return stage['x'] + x, stage['y'] + y

    button = page.locator('#toolbar [data-tool=arrow]')
    button.click()
    option = page.get_by_role('menuitem', name='Linha reta', exact=True)
    option.wait_for()
    bounds = button.bounding_box()
    check('o botão Seta abre as três opções ao lado',
          option.bounding_box()['x'] > bounds['x'] + bounds['width']
          and page.get_by_role('menuitem', name='Seta reta', exact=True).count() == 1
          and page.get_by_role('menuitem', name='Linha moldável', exact=True).count() == 1)
    option.click()
    page.mouse.move(*point(144, 216))
    page.mouse.down()
    page.mouse.move(*point(432, 216), steps=5)
    page.mouse.up()
    free = page.locator('.card[data-type=line].selected')
    free.wait_for()
    straight = free.locator('.line')
    initial = straight.get_attribute('d')
    check('a linha reta solta é criada sem apontador', initial == 'M0 0 L288 0' and straight.get_attribute('marker-end') is None)
    head = page.get_by_role('button', name='Ponta de seta', exact=True)
    smooth = page.get_by_role('button', name='Suavizar curvas', exact=True)
    check('a suavização aparece apenas ao editar linhas moldáveis', smooth.is_hidden())
    head.click()
    check('o apontador pode ser ativado numa reta existente', straight.get_attribute('marker-end') == 'url(#arrowhead)')
    page.mouse.dblclick(*point(288, 216))
    handle = page.locator('#line-controls [data-line-point="1"][data-endpoint="false"]')
    handle.wait_for(state='attached')
    page.mouse.move(*point(288, 216))
    page.mouse.down()
    page.mouse.move(*point(288, 288), steps=5)
    page.mouse.up()
    check('duplo clique insere um ponto que pode ser arrastado',
          ' C' in straight.get_attribute('d') and handle.get_attribute('cy') == '288')
    handle.focus()
    page.keyboard.press('Delete')
    check('Delete remove somente o ponto que tem foco', handle.count() == 0 and straight.get_attribute('d') == initial)
    page.keyboard.press('Control+z')
    check('desfazer restaura o ponto de curva', handle.get_attribute('cy') == '288')

    button.click()
    page.get_by_role('menuitem', name='Linha moldável', exact=True).click()
    for x, y in [(480, 288), (576, 360), (672, 264), (768, 384)]:
        page.mouse.click(*point(x, y))
    page.keyboard.press('Enter')
    multi = page.locator('.card[data-type=line].selected .line')
    check('a ferramenta moldável cria uma curva que passa por vários pontos',
          multi.get_attribute('d').count(' C') == 3
          and page.locator('#line-controls [data-endpoint="false"]').count() == 2)
    multi_id = page.locator('.card[data-type=line].selected').get_attribute('data-id')
    smooth_path = multi.get_attribute('d')
    check('a linha nasce com suavização ativada', smooth.get_attribute('aria-pressed') == 'true')
    smooth.click()
    check('desativar a suavização liga os mesmos pontos com segmentos retos',
          smooth.get_attribute('aria-pressed') == 'false' and multi.get_attribute('d') == 'M0 24 L96 96 L192 0 L288 120'
          and page.locator('#line-controls [data-endpoint="false"]').count() == 2)
    smooth.click()
    check('reativar a suavização recupera a mesma curva', multi.get_attribute('d') == smooth_path)
    smooth.click()
    page.mouse.dblclick(*point(528, 324))
    inserted = page.locator('#line-controls [data-line-point="1"]')
    check('duplo clique insere um ponto no segmento correto da linha com quinas',
          multi.get_attribute('d').count(' L') == 4 and multi.get_attribute('d').endswith(' L96 96 L192 0 L288 120')
          and abs(float(inserted.get_attribute('cx')) - 528) < 1 and abs(float(inserted.get_attribute('cy')) - 324) < 1
          and page.locator('#line-controls [data-endpoint="false"]').count() == 3)
    page.mouse.move(*point(528, 324))
    page.mouse.down()
    page.mouse.move(*point(528, 312))
    preview = page.locator('#line-draft .arrow-draft')
    check('o arraste de ponto mantém as quinas na prévia',
          ' C' not in preview.get_attribute('d') and preview.get_attribute('d').count(' L') == 4)
    page.mouse.up()
    saved_path = multi.get_attribute('d')

    connected = page.locator('#arrows [data-arrow="legacy-arrow"] .line')
    check('setas antigas mantêm o apontador', connected.get_attribute('marker-end') == 'url(#arrowhead)')
    page.mouse.click(*point(420, 96))
    head.click()
    check('tirar a ponta mantém a linha conectada aos cards', connected.get_attribute('marker-end') is None)
    page.mouse.dblclick(*point(420, 96))
    handle.wait_for(state='attached')
    page.mouse.move(*point(420, 96))
    page.mouse.down()
    page.mouse.move(*point(432, 168), steps=5)
    page.mouse.up()
    before_moving = float(handle.get_attribute('cx'))
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      W.findCard('line-origin').x += 24;
      W.commit('mover origem da linha conectada');
    }""")
    check('a linha conectada conserva a curva ao mover o card de origem',
          ' C' in connected.get_attribute('d') and float(handle.get_attribute('cx')) == before_moving + 24)
    smooth.click()
    check('uma linha conectada também mantém seus pontos ao desativar a suavização',
          connected.get_attribute('d').count(' L') == 2 and ' C' not in connected.get_attribute('d')
          and float(handle.get_attribute('cx')) == before_moving + 24)
    legacy = page.locator('[data-id="legacy-rectangle"]').evaluate("""el => {
      const style = getComputedStyle(el);
      return { fill: el.querySelector('.card-body').dataset.fill,
        width: parseFloat(style.borderTopWidth), authored: style.getPropertyValue('--shape-border').trim() };
    }""")
    check('retângulo transparente de arquivo antigo mantém o modo e ganha borda grossa',
          legacy['fill'] == 'transparent' and legacy['authored'] == '3px' and legacy['width'] > 1.5, legacy)

    page.evaluate("""async () => { const W = await import('/js/core/workspace.js'); await W.flush(); await W.flushTabSession(); }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    restored = page.locator(f'[data-id="{multi_id}"] .line')
    restored.wait_for(state='attached')
    check('os pontos, a suavização e a ponta persistem ao reabrir',
          restored.get_attribute('d') == saved_path and connected.get_attribute('marker-end') is None
          and connected.get_attribute('d').count(' L') == 2 and ' C' not in connected.get_attribute('d'))


def check_direct_text_editing(page):
    page.evaluate(r"""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['edicao-direta']);
      W.addCard({id:'direct-text', type:'text', x:340, y:300, w:260, h:103,
        body:'Planejamento semanal com uma linha comprida\nSegunda linha para selecionar', props:{size:'xl', align:'left'}});
      W.commit('preparar edição direta');
      Object.assign(C.view, {x:0, y:0, zoom:1});
      C.applyView();
    }""")
    card = page.locator('[data-id="direct-text"]')
    view = card.locator('.txt')
    point = view.evaluate("""el => {
      const range = document.createRange();
      range.setStart(el.firstChild, 3); range.setEnd(el.firstChild, 4);
      const rect = range.getBoundingClientRect();
      return [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2];
    }""")
    old_style = view.evaluate("""el => {
      const s = getComputedStyle(el);
      return [s.fontSize, s.lineHeight, s.textAlign, el.clientWidth];
    }""")
    page.mouse.click(*point)
    editor = card.locator('textarea')
    editor.wait_for()
    check('um clique no texto abre o editor e posiciona o cursor no ponto clicado',
          editor.evaluate('el => el === document.activeElement && el.selectionStart >= 2 && el.selectionStart <= 5'))
    metrics = editor.evaluate("""el => {
      const s = getComputedStyle(el), body = el.closest('.card-body');
      return {style:[s.fontSize, s.lineHeight, s.textAlign, el.clientWidth],
        clipped:el.clientHeight < el.scrollHeight, available:body.scrollHeight > body.clientHeight};
    }""")
    check('o editor preserva a tipografia e a quebra com espaço para rolar',
          metrics['style'] == old_style and not metrics['clipped'] and metrics['available'], metrics)
    page.mouse.move(point[0] - 12, point[1])
    page.mouse.down()
    page.mouse.move(point[0] + 35, point[1], steps=4)
    page.mouse.up()
    check('arrastar passa a selecionar texto assim que o editor abre',
          editor.evaluate('el => el.selectionEnd > el.selectionStart'))
    body = card.locator('.card-body')
    body.hover()
    page.mouse.wheel(0, 90)
    page.wait_for_timeout(160)
    check('a roda revela o restante do texto longo durante a edição', body.evaluate('el => el.scrollTop') > 0)
    editor.press('Escape')


def check_selection_toolbar_alignment(page):
    page.evaluate(r"""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['alinhamento-de-paragrafos']);
        W.addCard({id:'align-paragraphs', type:'text', x:320, y:320, w:390, h:120,
            body:'Primeira linha\nLinha selecionada\nÚltima linha'});
        W.commit('preparar alinhamento');
        Object.assign(C.view, {x:0, y:0, zoom:1});
        C.applyView();
    }""")
    card = page.locator('[data-id="align-paragraphs"]')
    card.locator('.txt').dblclick()
    editor = card.locator('textarea')
    selection = page.get_by_role('group', name='Barra de seleção')
    drawer = selection.locator('.sb-format-drawer')
    editor.press('ArrowRight')
    expect(drawer).to_have_css('height', '0px')
    compact = selection.bounding_box()
    editor.evaluate("""el => {
        const start = el.value.indexOf('selecionada');
        el.setSelectionRange(start, start + 'selecionada'.length);
    }""")
    bar = selection.get_by_role('group', name='Formatação do texto')
    paragraph = bar.get_by_role('group', name='Alinhamento da seleção')
    right = paragraph.get_by_role('button', name='Alinhar à direita')
    right.wait_for()
    page.wait_for_function("""() => {
        const bar = document.querySelector('#sel-bar.format-expanded');
        const drawer = bar?.querySelector('.sb-format-drawer');
        return drawer?.offsetHeight > 0 && drawer.getAnimations().length === 0;
    }""")
    expanded = selection.bounding_box()
    check('a barra sobe e revela a formatação na expansão',
          expanded['y'] < compact['y'] and expanded['height'] > compact['height']
          and abs(expanded['y'] + expanded['height'] - compact['y'] - compact['height']) < 3
          and bar.evaluate('el => el.closest("#sel-bar").querySelector(".sb-format-drawer").getAnimations().length === 0'))
    for label in ('Centralizar', 'Alinhar à esquerda', 'Alinhar à direita'):
        button = paragraph.get_by_role('button', name=label)
        button.click()
        check(f'{label} é aplicado ao parágrafo selecionado', button.get_attribute('aria-pressed') == 'true')
    bar.get_by_role('button', name='Negrito').click()
    editor.press('Escape')
    line = card.locator('.text-aligned-line')
    check('o alinhamento preserva as outras linhas e a formatação inline',
          line.count() == 1 and line.inner_text() == 'Linha selecionada'
          and line.evaluate('el => getComputedStyle(el).textAlign') == 'right'
          and line.locator('span[style="font-weight:700"]').inner_text() == 'selecionada'
          and card.locator('.txt').inner_text().splitlines() == ['Primeira linha', 'Linha selecionada', 'Última linha'])
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.flush();
      await W.flushTabSession();
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    line.wait_for()
    check('o alinhamento da seleção volta ao reabrir', line.get_attribute('data-text-align') == 'right')


def check_visual_editor_source(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['edicao-visual']);
        W.ws.board.cards = [{
          id:'visual-editor-text', type:'text', x:168, y:144, w:380, h:112,
          body:'<span style="color:#008040">Runescape</span> #FF4411 #0f0 #12345', props:{},
        }];
        W.commit('preparar edição visual');
        Object.assign(C.view, {x:0, y:0, zoom:1});
        C.applyView();
    }""")
    card = page.locator('[data-id="visual-editor-text"]')
    editor = card.locator('textarea')
    view_hex = card.locator('.txt .hex-color')
    check('hexadecimais completos usam a própria cor na visualização',
          view_hex.all_text_contents() == ['#FF4411', '#0f0']
          and view_hex.first.evaluate('el => getComputedStyle(el).color') == 'rgb(255, 68, 17)')
    card.locator('.txt').dblclick()
    mirror = card.locator('.visual-editor-mirror')
    check('um bloco antigo abre com texto formatado e sem código no campo',
          editor.input_value() == 'Runescape #FF4411 #0f0 #12345'
          and mirror.locator('span[style="color:#008040"]').evaluate('el => getComputedStyle(el).color') == 'rgb(0, 128, 64)'
          and mirror.locator('.hex-color').last.evaluate('el => getComputedStyle(el).color') == 'rgb(0, 255, 0)')
    editor.evaluate('el => el.setSelectionRange(3, 3)')
    page.keyboard.type('e')
    editor.press('Control+z')
    check('desfazer continua disponível na edição visual', editor.input_value().startswith('Runescape '))
    editor.press('Control+Shift+z')
    check('refazer mantém a cor do trecho que recebeu a digitação',
          editor.input_value().startswith('Runeescape ')
          and mirror.locator('span[style="color:#008040"]').inner_text() == 'Runeescape')
    editor.evaluate('el => el.setSelectionRange(0, 10)')
    bar = page.get_by_role('group', name='Formatação do texto')
    bold = bar.get_by_role('button', name='Negrito')
    bold.click()
    editor.press('Control+z')
    check('desfazer também restaura uma formatação que não alterou o texto',
          bold.get_attribute('aria-pressed') == 'false' and editor.input_value().startswith('Runeescape '))
    editor.press('Escape')

    page.keyboard.press('Control+,')
    page.get_by_role('button', name='Editor', exact=True).click()
    toggle = page.get_by_role('switch', name='Mostrar fonte Markdown')
    check('o modo fonte começa desativado', toggle.get_attribute('aria-checked') == 'false')
    toggle.click()
    page.get_by_role('switch', name='Mostrar fonte Markdown', checked=True).wait_for()
    page.keyboard.press('Escape')
    card.locator('.txt').dblclick()
    check('o modo fonte exibe o Markdown original e preserva a edição',
          editor.input_value() == '<span style="color:#008040">Runeescape</span> #FF4411 #0f0 #12345')
    editor.press('Escape')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.flush();
      await W.flushTabSession();
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    card.locator('.txt').dblclick()
    check('a opção de mostrar a fonte persiste ao reabrir', editor.input_value().startswith('<span style='))
    editor.press('Escape')
    page.keyboard.press('Control+,')
    page.get_by_role('button', name='Editor', exact=True).click()
    toggle.click()
    page.get_by_role('switch', name='Mostrar fonte Markdown', checked=False).wait_for()
    page.keyboard.press('Escape')


def check_card_conversion(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['titulos-e-banners']);
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")
    stage = page.locator('#viewport')
    bounds = stage.bounding_box()
    title_tool = page.locator('#toolbar [data-tool="title"]')
    check('ferramenta Título fica logo abaixo de Texto e banner fica no menu do card',
          title_tool.evaluate('el => el.previousElementSibling.dataset.tool') == 'text'
          and not page.locator('#toolbar [data-tool="banner"]').count())
    title_tool.click()
    stage.click(position={'x': 168, 'y': 48})
    title = page.locator('.card[data-type="title"]')
    editor = title.locator('textarea')
    editor.fill('Planejamento do projeto')
    bar = page.get_by_role('group', name='Barra de seleção')
    level = bar.get_by_role('combobox', name='Nível do título')
    right = bar.get_by_role('button', name='Alinhar à direita')
    center = bar.get_by_role('button', name='Centralizar')
    left = bar.get_by_role('button', name='Alinhar à esquerda')
    check('o nível do título fica junto das cores e ações na barra de seleção',
          level.input_value() == 'h2' and not title.get_by_role('combobox').count()
          and bar.get_by_role('button', name='Converter').is_visible()
          and bar.get_by_role('button', name='Apagar (Del)').is_visible())
    right.click()
    check('Título abre em H2 com uma caixa para digitar',
          title.locator('h2').inner_text() == 'Planejamento do projeto')
    check('clicar no alinhamento durante a edição salva o título e o alinha à direita',
          title.locator('h2').evaluate('el => getComputedStyle(el).textAlign') == 'right'
          and right.get_attribute('aria-pressed') == 'true')
    center.press('Enter')
    check('Enter no botão centraliza o título e marca o botão ativo',
          title.locator('h2').evaluate('el => getComputedStyle(el).textAlign') == 'center'
          and center.get_attribute('aria-pressed') == 'true')
    left.click()
    check('o botão esquerdo alinha o título à esquerda',
          title.locator('h2').evaluate('el => getComputedStyle(el).textAlign') == 'left'
          and left.get_attribute('aria-pressed') == 'true')
    right.click()
    level.select_option('h3')
    check('controle de nível aplica H3', title.locator('h3').count() == 1)
    level.select_option('h1')
    check('H1 longo cabe no card padrão',
          title.locator('.card-body').evaluate('el => el.scrollHeight === el.clientHeight'))
    card = page.locator(f'.card[data-id="{title.get_attribute("data-id")}"]')
    original = card.bounding_box()

    def convert(label):
        page.get_by_role('button', name='Converter', exact=True).click()
        page.get_by_role('menuitem', name=label, exact=True).click()

    convert('Texto')
    check('converter título em texto mantém a posição e o conteúdo do card',
          card.get_attribute('data-type') == 'text' and card.locator('.txt').inner_text() == 'Planejamento do projeto'
          and card.bounding_box() == original)
    card.dblclick()
    text_editor = card.locator('textarea')
    check('Texto mantém o alinhamento na prévia e no editor após converter',
          text_editor.evaluate('el => getComputedStyle(el).textAlign') == 'right')
    text_editor.press('Escape')
    page.keyboard.press('Control+z')
    check('desfazer restaura o título e o nível', card.locator('h1').inner_text() == 'Planejamento do projeto')
    page.keyboard.press('Control+Shift+z')
    card.click(button='right')
    page.get_by_role('menuitem', name='Converter em…').click()
    page.get_by_role('menuitem', name='Título', exact=True).click()
    check('texto volta a título pelo menu de contexto com o nível anterior', card.locator('h1').count() == 1)

    # Quatro cores conhecidas para verificar a extração dos dois degradês.
    artwork = Image.new('RGB', (224, 448))
    for rectangle, color in [((0, 0, 112, 224), '#c83632'), ((0, 224, 112, 448), '#eaa44e'),
                             ((112, 0, 224, 224), '#294d9c'), ((112, 224, 224, 448), '#42ad98')]:
        artwork.paste(color, rectangle)
    image_file = BytesIO()
    artwork.save(image_file, format='PNG')
    page.locator('#toolbar [data-tool="image"]').click()
    with page.expect_file_chooser() as upload:
        page.get_by_role('dialog', name='Adicionar imagem').get_by_role('button', name='Enviar imagem').click()
    upload.value.set_files({'name': 'quatro-cores.png', 'mimeType': 'image/png', 'buffer': image_file.getvalue()})
    image = page.locator('.card[data-type="image"]')
    image.locator('img').wait_for()
    original = image.bounding_box()
    media = page.locator(f'.card[data-id="{image.get_attribute("data-id")}"]')
    convert('Banner')
    band = page.locator('.banner-band')
    page.wait_for_function("""() => document.querySelector('.banner-band')
        ?.style.getPropertyValue('--banner-right').includes('linear-gradient')""")
    check('converter imagem em banner preserva o lugar e limita a altura a 320',
          media.get_attribute('data-type') == 'banner' and media.bounding_box()['height'] == 320
          and all(media.bounding_box()[axis] == original[axis] for axis in ['x', 'y', 'width']))
    left_gradient, right_gradient = band.evaluate("""el => [...el.querySelectorAll('.banner-wing')]
        .map(side => getComputedStyle(side, '::before').backgroundImage)""")
    check('cada lateral usa as cores da sua borda da imagem',
          all(color in left_gradient for color in ['200, 54, 50', '234, 164, 78'])
          and all(color in right_gradient for color in ['41, 77, 156', '66, 173, 152']))
    page.mouse.move(bounds['width'] - 22, bounds['y'] + 52)
    page.mouse.down(button='right')
    page.mouse.move(110, bounds['y'] + 52, steps=8)
    page.mouse.up(button='right')

    def fills_view():
        extent = band.bounding_box()
        return extent['x'] <= bounds['x'] and extent['x'] + extent['width'] >= bounds['x'] + bounds['width']

    check('degradê cobre a vista mesmo quando a imagem sai da tela com o arraste',
          media.bounding_box()['x'] + media.bounding_box()['width'] < bounds['x'] and fills_view())
    page.evaluate("async () => (await import('/js/canvas.js')).zoomAt(1.6, 130, 80)")
    check('zoom mantém a faixa ocupando a largura da vista', fills_view())
    page.evaluate("""async () => {
        const C = await import('/js/canvas.js');
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")
    handle = media.locator('.resize').bounding_box()
    page.mouse.move(handle['x'] + 10, handle['y'] + 10)
    page.keyboard.down('Alt')
    page.mouse.down()
    page.mouse.move(handle['x'] + 10, handle['y'] + 88, steps=4)
    page.mouse.up()
    page.keyboard.up('Alt')
    check('arrastar a alça respeita o limite de altura do banner', media.bounding_box()['height'] == 320)

    frame = media.locator('.banner-image')
    reframe = media.get_by_role('button', name='Reposicionar imagem do banner', exact=True)
    image_transform = lambda: frame.evaluate('el => el.style.transform')
    centered = image_transform()
    original_box = media.bounding_box()
    handle_box = reframe.bounding_box()
    x, y = handle_box['x'] + 15, handle_box['y'] + 15
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + 96, steps=8)
    live = image_transform()
    page.mouse.up()
    check('arrastar a alça de quatro setas reenquadra a imagem sem mover o card',
          centered != live == image_transform() and media.bounding_box() == original_box)
    page.keyboard.press('Control+z')
    check('desfazer restaura o enquadramento anterior', image_transform() == centered)

    reframe.click()
    point = media.bounding_box()
    page.mouse.move(point['x'] + point['width'] / 2, point['y'] + 150)
    page.mouse.down()
    page.mouse.move(point['x'] + point['width'] / 2, point['y'] + 210, steps=8)
    page.mouse.up()
    page.keyboard.press('Escape')
    positioned = image_transform()
    check('clicar na alça permite arrastar sobre o banner e Escape encerra o ajuste',
          positioned != centered and reframe.get_attribute('aria-pressed') == 'false'
          and media.bounding_box() == original_box)
    convert('Imagem')
    media.locator('img').wait_for()
    restored = media.bounding_box()
    check('voltar para imagem recupera o tamanho e o arquivo original',
          not band.count() and restored == original
          and media.locator('img').evaluate('el => el.src.startsWith("blob:")'), (original, restored))
    convert('Banner')
    saved = board_cards(page, 'titulos-e-banners/board.md')
    check('Título e Banner persistem em Markdown com nível e imagem',
          'type=title' in saved and 'level=h1' in saved and 'align=right' in saved
          and 'type=banner' in saved and 'src=media:' in saved and 'bannerPosition=' in saved)
    page.reload()
    page.wait_for_selector('#app.ready')
    media.locator('img').wait_for()
    check('reabrir o app restaura o título e os degradês do banner',
          card.locator('h1').count() == 1 and media.get_attribute('data-type') == 'banner'
          and fills_view() and image_transform() == positioned)
    check('reabrir o app restaura o alinhamento do título',
          card.locator('h1').evaluate('el => getComputedStyle(el).textAlign') == 'right')

def check_space_icon_packs(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['packs']);
      await W.setBoardIcon(['packs'], {emoji:'🌙'});
      await W.openBoard(['packs','child']);
      await W.setBoardIcon(['packs','child'], {emoji:'🚀'});
      W.addCard({id:'banner-icons', type:'banner', x:120, y:0, w:620, h:180, props:{}});
      W.commit();
    }""")
    badge = page.locator('.banner-space-icon')
    expect(page.locator('.crumb .tab-icon')).to_have_text(['🌙', '🚀'])
    expect(badge).to_have_text('🚀')
    box = page.locator('.card[data-type=banner]').bounding_box()
    seal = badge.bounding_box()
    assert abs(seal['x'] + seal['width']/2 - box['x'] - box['width']/2) < 1
    assert seal['y'] < box['y'] + box['height'] < seal['y'] + seal['height']
    page.locator('.board-tab.active .board-tab-icon').click()
    page.locator('#board-icon-pack-tab').click()
    page.locator('#board-icon-packs input[type=file]').first.set_input_files([
        {'name':'sol.svg', 'mimeType':'image/svg+xml',
         'buffer':b'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="gold"/></svg>'},
        {'name':'lua.svg','mimeType':'image/svg+xml',
         'buffer':b'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="lime" d="M0 0h32v32H0z"/></svg>'}])
    expect(page.locator('.pack-grid button')).to_have_count(2)
    page.locator('.pack-library input').fill('sol')
    expect(page.locator('.pack-grid button')).to_have_count(1)
    page.locator('.pack-grid button').click()
    expect(badge.locator('img')).to_be_visible()
    img = badge.locator('img').bounding_box()
    for axis, dimension in [('x', 'width'), ('y', 'height')]:
        assert abs(img[axis] + img[dimension]/2 - seal[axis] - seal[dimension]/2) < 1
    expect(page.locator('.crumb.current img')).to_be_visible()
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(badge.locator('img')).to_be_visible()
    page.locator('.board-tab.active .board-tab-icon').click()
    page.locator('#board-icon-pack-tab').click()
    expect(page.locator('.pack-grid button')).to_have_count(2)
    page.locator('.pack-library .btn').click()
    page.keyboard.press('Escape')
    expect(page.locator('.pack-grid button')).to_have_count(2)
    page.locator('.pack-library .btn').click()
    page.locator('.pack-confirm .btn.primary').click()
    expect(page.locator('.pack-grid button')).to_have_count(0)
    expect(page.locator('.pack-library')).to_be_hidden()
    page.keyboard.press('Escape')
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(page.locator('.crumb.current img')).to_be_visible()
    expect(badge.locator('img')).to_be_visible()
    page.evaluate("async () => (await import('/js/core/workspace.js')).saveSettings({showBannerIcon:false})")
    expect(badge).to_have_count(0)
    expect(page.locator('.crumb.current img')).to_be_visible()


def check_banner_menu(page):
    artwork = Image.new('RGB', (1200, 800), '#355c66')
    artwork.paste('#d8996c', (0, 0, 500, 800))
    image = BytesIO()
    artwork.save(image, 'PNG')
    page.evaluate("""async data => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      const {api} = await import('/js/core/api.js');
      await W.openBoard(['banner-menu']);
      await W.setBoardIcon(W.ws.path, {emoji:'🌙'});
      await api.writeB64('banner-menu/assets/color.png', data);
      W.addCard({id:'testbanner',type:'banner',x:80,y:0,w:600,h:150,
        props:{src:'assets/color.png',crop:'0.1,0.1,0.9,0.9',bannerPosition:'0.5,0.25'}});
      W.commit();
      Object.assign(C.view,{x:0,y:0,zoom:1});
      C.applyView();
    }""", base64.b64encode(image.getvalue()).decode())
    banner = page.locator('.card[data-type=banner]')
    badge = banner.locator('.banner-space-icon')
    expect(badge).to_be_visible()
    def option(name):
        banner.dblclick(position={'x': 110, 'y': 60})
        page.get_by_role('menuitem', name=name, exact=True).click()
    hint = banner.locator('.banner-edit-hint')
    page.mouse.move(10, 10)
    expect(hint).to_be_hidden()
    banner.hover(position={'x': 120, 'y': 50})
    expect(hint).to_be_visible()
    handle = banner.locator('.banner-reframe')
    assert hint.bounding_box()['x'] + hint.bounding_box()['width'] < handle.bounding_box()['x']
    page.locator('.crumb.current').click()
    page.get_by_role('menuitem', name='Alterar ícone da página…', exact=True).click()
    page.get_by_label('Buscar emojis').fill('foguete')
    page.locator('.board-emoji-option').first.click()
    expect(badge).to_have_text('🚀')
    option('Ocultar ícone neste banner')
    expect(badge).to_have_count(0)
    expect(page.locator('.crumb.current .tab-icon')).to_have_text('🚀')
    option('Mostrar ícone neste banner')
    expect(badge).to_be_visible()
    option('Alterar emoji ou ícone')
    emoji = page.get_by_label('Buscar emojis')
    emoji.fill('foguete')
    page.locator('.board-emoji-option').first.click()
    expect(badge).to_have_text('🚀')
    for element in [badge, badge.locator('.tab-icon')]:
        r, b = element.bounding_box(), banner.bounding_box()
        assert abs(r['x'] + r['width']/2 - b['x'] - b['width']/2) < 1
    option('Recortar banner')
    stage = page.locator('.crop-stage')
    size = page.locator('.crop-dimensions')
    expect(size).to_have_text('960 × 240 px')
    shade = stage.locator('.crop-shade')
    assert abs((shade.bounding_box()['y'] - stage.bounding_box()['y']) / stage.bounding_box()['height'] - .225) < .005
    stage.locator('.crop-handle').first.press('ArrowRight')
    expect(size).to_have_text('948 × 237 px')
    before = shade.bounding_box()
    page.mouse.move(before['x']+40, before['y']+20)
    page.mouse.down()
    page.mouse.move(before['x']+40, before['y']+55, steps=5)
    page.mouse.up()
    assert shade.bounding_box()['y'] > before['y'] + 30
    top = shade.evaluate("el => parseFloat(el.style.top)")
    page.get_by_role('button', name='Aplicar recorte').click()
    page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
    page.reload()
    page.wait_for_selector('#app.ready')
    option('Recortar banner')
    expect(size).to_have_text('948 × 237 px')
    assert abs(shade.evaluate("el => parseFloat(el.style.top)") - top) < .01
    page.get_by_role('button', name='Restaurar original').click()
    expect(size).to_have_text('1200 × 300 px')
    page.get_by_role('button', name='Cancelar').click()
    option('Recortar banner')
    expect(size).to_have_text('948 × 237 px')
    page.keyboard.press('Escape')
    new = BytesIO()
    Image.new('RGB', (900, 600), '#55bbaa').save(new, 'PNG')
    file = {'name': 'nova.png', 'mimeType': 'image/png', 'buffer': new.getvalue()}
    upload = page.locator('.image-gallery input[type=file]')
    option('Recortar banner')
    page.locator('.crop-change').click()
    upload.set_input_files(file)
    expect(size).to_have_text('900 × 225 px')
    page.get_by_role('button', name='Cancelar', exact=True).click()
    option('Recortar banner')
    expect(size).to_have_text('948 × 237 px')
    page.keyboard.press('Escape')
    option('Trocar imagem do banner')
    upload.set_input_files(file)
    expect(size).to_have_text('900 × 225 px')
    page.get_by_role('button', name='Aplicar banner', exact=True).click()
    expect(size).to_have_count(0)
    page.evaluate("async () => (await import('/js/core/workspace.js')).flush()")
    page.reload()
    page.wait_for_selector('#app.ready')
    expect(badge).to_have_text('🚀')
    option('Recortar banner')
    expect(size).to_have_text('900 × 225 px')
    page.keyboard.press('Escape')


def check_banner_colors(page):
    artwork = Image.new('RGB', (240, 128), '#262626')
    artwork.paste('#dc573e', (27, 0, 120, 128))
    artwork.paste('#277bd0', (120, 0, 213, 128))
    image = BytesIO()
    artwork.save(image, 'PNG')
    page.evaluate("""async (data) => {
      const W = await import('/js/core/workspace.js');
      const { api } = await import('/js/core/api.js');
      await W.openBoard(['cores-do-banner']);
      await api.writeB64('cores-do-banner/assets/faixas.png', data);
      W.addCard({id:'banner-cores', type:'banner', x:500, y:0, w:240, h:128, props:{src:'assets/faixas.png'}});
      W.commit();
    }""", base64.b64encode(image.getvalue()).decode())
    band = page.locator('.banner-band.banner-colored')
    band.wait_for()
    x = 520

    def color_at(side, distance, zoom=1):
        anchor = 500 if side == 'left' else 740
        position = (anchor - distance if side == 'left' else anchor + distance) * zoom
        page.evaluate("""async ({ x, zoom }) => {
          const C = await import('/js/canvas.js');
          Object.assign(C.view, { x, y: 16, zoom });
          C.applyView();
        }""", {'x': x - position, 'zoom': zoom})
        rect = band.bounding_box()
        pixel = page.screenshot(clip={'x': x, 'y': int(rect['y'] + rect['height'] / 2), 'width': 2, 'height': 2})
        return Image.open(BytesIO(pixel)).convert('RGB').getpixel((0, 0))

    left = [color_at('left', distance) for distance in (2, 110, 220, 330, 480, 2000)]
    right = [color_at('right', distance) for distance in (110, 220, 330, 480)]
    check('a faixa mantém a borda e realça os tons próprios de cada lado',
          max(left[0]) - min(left[0]) < 35 and left[1][0] > left[1][2] + 85
          and right[0][2] > right[0][0] + 85, (left, right))
    check('as duas laterais escurecem até preto e continuam pretas ao afastar a vista',
          left[1][0] > left[2][0] > left[3][0] > 0
          and right[0][2] > right[1][2] > right[2][2] > 0
          and left[-2:] == [(0, 0, 0)] * 2 and right[-1] == (0, 0, 0), (left, right))
    zoomed = color_at('left', 220, zoom=1.5)
    check('o escurecimento acompanha a distância da imagem ao dar zoom',
          all(abs(a - b) <= 4 for a, b in zip(left[2], zoomed)), (left[2], zoomed))


def check_animated_banners(page):
    files = {}
    for kind in ('GIF', 'WEBP'):
        data = BytesIO()
        red, blue = [Image.new('RGB', (256, 192), color) for color in ('#cf291f', '#2352cb')]
        red.save(data, format=kind, save_all=True, append_images=[blue], duration=280, loop=0)
        files[kind.lower()] = base64.b64encode(data.getvalue()).decode()
    page.evaluate("""async (files) => {
      const W = await import('/js/core/workspace.js');
      const { api } = await import('/js/core/api.js');
      const original = api.readImage;
      window.bannerReads = 0;
      api.readImage = (...args) => { window.bannerReads++; return original(...args); };
      await W.openBoard(['banners-animados']);
      let y = 40;
      for (const [kind, data] of Object.entries(files)) {
        const src = `assets/animado.${kind}`;
        await api.writeB64(`banners-animados/${src}`, data);
        W.addCard({id: `media-${kind}`, type: 'banner', x: 260, y, w: 320, h: 128, props: {src}});
        y += 168;
      }
      W.addCard({id: 'media-repeat', type: 'banner', x: 600, y: 40, w: 240, h: 120, props: {src: 'assets/animado.gif'}});
      W.commit('banners animados');
      await W.flush();
    }""", files)
    images = page.locator('#cards-layer .banner-image')
    for img in images.all():
        img.wait_for()
    first_sources = [img.get_attribute('src') for img in images.all()]
    check('banners em GIF e WebP carregam URLs binárias e reutilizam o mesmo arquivo simultâneo',
          all(src.startswith('blob:') for src in first_sources)
          and first_sources[0] == first_sources[2] and page.evaluate('window.bannerReads') == 2)

    for kind in files:
        card = page.locator(f'[data-id="media-{kind}"]')
        colors = set()
        for _ in range(12):
            frame = Image.open(BytesIO(card.screenshot())).convert('RGB')
            colors.add(frame.getpixel((frame.width // 2, frame.height // 2)))
            if len(colors) > 1:
                break
            page.wait_for_timeout(120)
        check(f'banner em {kind.upper()} continua animado após carregar', len(colors) > 1, colors)

    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard([]);
      await W.openBoard(['banners-animados']);
    }""")
    for img in images.all():
        img.wait_for()
    check('voltar ao board reaproveita os binários e exibe as imagens sem nova leitura',
          page.evaluate('window.bannerReads') == 2 and [img.get_attribute('src') for img in images.all()] == first_sources)
    page.reload()
    page.wait_for_selector('#app.ready')


def check_media_during_navigation(page):
    original, still = BytesIO(), BytesIO()
    first = Image.new('RGB', (1152, 768), '#285dbd')
    second = Image.new('RGB', first.size, '#bc5b39')
    first.save(original, 'WEBP', save_all=True, append_images=[second], duration=120, loop=0)
    first.save(still, 'WEBP')
    board = '''---
tela: 1
kind: board
id: b_root
title: Mídia em movimento
---

# Mídia em movimento

::: card id=heavy-banner type=banner x=200 y=40 w=520 h=144 src=assets/animado.webp bannerPosition=.2,.7
:::

::: card id=heavy-image type=image x=200 y=300 w=280 h=200 src=assets/animado.webp crop=0.1,0.2,0.8,0.9
:::

::: card id=static-image type=image x=600 y=300 w=280 h=200 src=assets/estatico.webp
:::
'''
    seed = {'board.md': {'t': 'file', 'c': board},
            'assets': {'t': 'dir'},
            'assets/animado.webp': {'t': 'file', 'b': True, 'c': base64.b64encode(original.getvalue()).decode()},
            'assets/estatico.webp': {'t': 'file', 'b': True, 'c': base64.b64encode(still.getvalue()).decode()}}
    page.add_init_script(f'''(() => {{
      const key = 'tela:vfs:v1';
      const fs = JSON.parse(localStorage.getItem(key));
      const entries = {json.dumps(seed)};
      for (const [path, entry] of Object.entries(entries)) fs[path] = {{ ...entry, m: Date.now() }};
      localStorage.setItem(key, JSON.stringify(fs));
    }})()''')
    page.reload(wait_until='load')
    page.locator('#app.ready').wait_for()
    page.locator('[data-id="heavy-banner"] .has-motion-preview').wait_for()
    page.locator('[data-id="heavy-image"] .has-motion-preview').wait_for()
    page.locator('[data-id="static-image"] .motion-source:not([hidden])').wait_for()
    result = page.evaluate("""async () => {
      const {bus} = await import('/js/core/bus.js');
      const vp = document.querySelector('#viewport');
      const cards = ['heavy-banner', 'heavy-image', 'static-image'].map(id => vp.querySelector(`[data-id=${id}]`));
      const originals = cards.map(el => el.querySelector('.motion-source'));
      const previews = cards.slice(0, 2).map(el => el.querySelector('.motion-preview'));
      const displayed = el => getComputedStyle(el).display !== 'none';
      const placement = el => {
        const box = el.getBoundingClientRect(), windowBox = el.closest('.image-window').getBoundingClientRect();
        return [box.left - windowBox.left, box.top - windowBox.top, box.width, box.height];
      };
      const originalPlacement = originals.map(placement);
      const atRest = originals.every(displayed) && previews.every(el => !displayed(el));
      const send = (type, x) => vp.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 26, button: type === 'pointermove' ? -1 : 2,
        buttons: type === 'pointerup' ? 0 : 2, clientX: x, clientY: 550,
      }));
      send('pointerdown', 70);
      const beforeDrag = originals.every(displayed);
      send('pointermove', 160);
      await new Promise(requestAnimationFrame);
      const moving = () => originals.slice(0, 2).every(el => !displayed(el)) && displayed(originals[2]) && previews.every(displayed);
      const dragging = moving();
      const aligned = previews.every((el, i) => el.src === previews[0].src
        && placement(el).every((value, axis) => Math.abs(value - originalPlacement[i][axis]) < 1));
      send('pointerup', 160);
      const released = originals.every(displayed);
      let updates = 0;
      const off = bus.on('view:changed', () => updates++);
      for (let i = 0; i < 10; i++) vp.dispatchEvent(new WheelEvent('wheel', {bubbles: true, cancelable: true, deltaY: 5}));
      const batched = updates === 0;
      // Check the preview during the gesture. A busy runner can fire the idle
      // timer before painting the next frame.
      const wheelPreview = moving();
      await new Promise(requestAnimationFrame);
      const wheel = wheelPreview && updates === 1;
      off();
      await new Promise(resolve => setTimeout(resolve, 180));
      const idle = originals.every(displayed);
      return {atRest, beforeDrag, dragging, aligned, released, batched, wheel, idle};
    }""")
    check('mídia animada pesada preserva o recorte durante o arraste e a roda e retoma ao parar', all(result.values()), result)


def check_lock_and_crop(page):
    path = 'titulos-e-banners/board.md'
    page.evaluate("""async () => {
        const C = await import('/js/canvas.js');
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
    }""")
    media = page.locator('.card[data-type="banner"]')
    media.click(position={'x': 50, 'y': 40})
    page.get_by_role('button', name='Converter', exact=True).click()
    page.get_by_role('menuitem', name='Imagem', exact=True).click()
    media = page.locator('.card[data-type="image"]')
    media.locator('img').wait_for()
    original = media.bounding_box()
    source = media.locator('img').get_attribute('src')

    def context_item(name):
        media.click(button='right', position={'x': 50, 'y': 45})
        return page.get_by_role('menuitem', name=name, exact=True)

    def drag_media():
        page.mouse.move(original['x'] + 50, original['y'] + 45)
        page.mouse.down()
        page.mouse.move(original['x'] + 108, original['y'] + 21, steps=5)
        page.mouse.up()

    context_item('Travar').click()
    check('travar mostra um cadeado e esconde a alça de redimensionamento',
          media.get_by_role('img', name='Objeto travado').is_visible() and not media.locator('.resize').is_visible())
    check('card travado fica indisponível para mover para outra pasta',
          context_item('Mover para página…').is_disabled())
    page.keyboard.press('Escape')
    drag_media()
    page.keyboard.press('ArrowRight')
    check('o cadeado bloqueia arraste e movimento pelas setas', media.bounding_box() == original)

    title = page.locator('.card[data-type="title"]')
    old_title = title.bounding_box()
    title.click(position={'x': 24, 'y': 26}, modifiers=['Shift'])
    page.mouse.move(old_title['x'] + 24, old_title['y'] + 26)
    page.mouse.down()
    page.mouse.move(old_title['x'] + 70, old_title['y'] + 43, steps=5)
    page.mouse.up()
    check('arrastar uma seleção move apenas os cards destravados',
          title.bounding_box() != old_title and media.bounding_box() == original)

    page.mouse.click(original['x'] - 20, original['y'] - 44)
    media.click(position={'x': 50, 'y': 45})
    page.get_by_role('button', name='Recortar imagem…', exact=True).click()
    dialog = page.get_by_role('dialog', name='Recortar imagem')
    stage = dialog.locator('.crop-stage')
    stage.wait_for()
    rect = stage.bounding_box()
    page.mouse.move(rect['x'] + rect['width'] * .56, rect['y'] + rect['height'] * .56)
    page.mouse.down()
    page.mouse.move(rect['x'] + rect['width'] * .96, rect['y'] + rect['height'] * .96, steps=6)
    page.mouse.up()
    corner = dialog.get_by_role('button', name='Ajustar canto inferior direito')
    old_corner = corner.bounding_box()
    corner.press('ArrowLeft')
    check('as setas ajustam o canto do recorte', corner.bounding_box()['x'] < old_corner['x'])
    dialog.get_by_role('button', name='Aplicar recorte').click()
    clip = media.locator('.image-clip.is-cropped').bounding_box()
    center = {'x': clip['x'] + clip['width'] / 2 - 2, 'y': clip['y'] + clip['height'] / 2 - 2, 'width': 4, 'height': 4}
    with Image.open(BytesIO(page.screenshot(clip=center))) as shot:
        pixel = shot.getpixel((shot.width // 2, shot.height // 2))[:3]
    cropped = media.bounding_box()
    check('recorte mostra os pixels escolhidos, ajusta a caixa e preserva o arquivo e a posição',
          all(abs(a - b) <= 2 for a, b in zip(pixel, (66, 173, 152))) and media.locator('img').get_attribute('src') == source
          and (cropped['x'], cropped['y']) == (original['x'], original['y'])
          and cropped['width'] < original['width'] and cropped['height'] < original['height'], pixel)
    check('cadeado e coordenadas do recorte são gravados no board',
          re.search(r'type=image[^\n]*locked=true[^\n]*crop=[0-9.,]+', board_cards(page, path)))
    page.reload()
    page.wait_for_selector('#app.ready')
    media.locator('img').wait_for()
    check('recarregar conserva o cadeado e o recorte',
          media.locator('.image-clip.is-cropped').count() == 1 and media.locator('.card-lock').count() == 1)
    media.dblclick(position={'x': 50, 'y': 45})
    dialog.get_by_role('button', name='Restaurar original').click()
    dialog.get_by_role('button', name='Cancelar').click()
    check('cancelar a restauração mantém o recorte salvo', media.locator('.image-clip.is-cropped').count() == 1)
    context_item('Recortar imagem…').click()
    dialog.get_by_role('button', name='Restaurar original').click()
    dialog.get_by_role('button', name='Aplicar recorte').click()
    check('Restaurar original volta a mostrar a imagem inteira', media.locator('.image-clip.is-cropped').count() == 0)
    context_item('Destravar').click()
    drag_media()
    check('destravar remove o cadeado e libera o movimento',
          media.locator('.card-lock').count() == 0 and media.bounding_box() != original)


def check_document_outline(page):
    page.evaluate(r"""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['documento-outliner']);
      const ref = await W.createDoc('Roteiro');
      await W.writeDoc(W.docFullPath(ref), {
        title: 'Roteiro', meta: {keep: 'meta'},
        text: '# Introdução\n\n- Primeiro\n    - Filho\n- Segundo\n\n' +
          Array.from({length: 28}, (_, i) => '- Ponto ' + i).join('\n')
          + '\n\n~~~md\n- código preservado\n~~~',
      });
      W.addCard({id:'roteiro',type:'doc',x:130,y:42,w:360,h:168,body:'Roteiro',props:{ref}});
      W.addCard({id:'vizinho',type:'note',x:140,y:300,w:336,h:80,body:'Vizinho'});
      W.commit();
      Object.assign(C.view,{x:0,y:0,zoom:1}); C.applyView();
    }""")
    doc = page.locator('[data-id=roteiro]')
    topic = lambda text: doc.locator('.outline-topic-preview').filter(has_text=re.compile('^' + re.escape(text) + '$'))
    expect(doc.get_by_role('heading', name='Introdução')).to_be_visible()
    expect(doc.locator('pre code')).to_have_text('- código preservado')
    fold = doc.get_by_role('button', name='Recolher subtópicos', exact=True).first
    fold.click()
    expect(topic('Filho')).to_have_count(0)
    doc.get_by_role('button', name='Expandir subtópicos', exact=True).first.click()
    expect(topic('Filho')).to_be_visible()
    page.wait_for_function("() => document.querySelector('[data-id=roteiro]').style.height === '258px'")
    expect(page.locator('[data-id=vizinho]')).to_have_css('top', '300px')

    scroll = doc.locator('.outline-doc-scroll')
    dots = doc.locator('.outline-scroll-dot')
    assert dots.count() > 2
    world = page.locator('#world')
    before = world.evaluate('el => el.style.transform')
    scroll.hover()
    page.mouse.wheel(0, 105)
    page.wait_for_function("() => document.querySelector('.outline-doc-scroll').scrollTop > 20")
    assert world.evaluate('el => el.style.transform') == before
    dots.last.click()
    expect(dots.last).to_have_attribute('aria-current', 'true')
    page.wait_for_function("""() => { const e = document.querySelector('.outline-doc-scroll');
      return e.scrollHeight - e.scrollTop - e.clientHeight < 2; }""")
    dots.first.click()
    page.wait_for_function("() => document.querySelector('.outline-doc-scroll').scrollTop === 0")
    expect(dots.first).to_have_attribute('aria-current', 'true')

    topic('Segundo').click()
    editor = doc.get_by_role('textbox', name='Editar tópico')
    editor.press('End')
    editor.press('Enter')
    editor.fill('Terceiro')
    editor.press('Tab')
    expect(editor).to_have_value('Terceiro')
    editor.press('Escape')
    expect(topic('Terceiro').locator('..')).to_have_css('margin-inline-start','16px')
    topic('Terceiro').click()
    editor.press('Shift+Tab')
    editor.press('Escape')
    expect(topic('Terceiro').locator('..')).to_have_css('margin-inline-start','0px')

    doc.get_by_role('button', name='Expandir para leitura').click()
    reader = page.get_by_role('dialog', name='Roteiro')
    expect(reader.get_by_role('region', name='Conteúdo do bloco Tópicos')).to_be_visible()
    reader.get_by_role('button', name='Fechar').click()
    expect(reader).to_have_count(0)
    expect(doc.locator('.outline-doc-scroll')).to_be_visible()
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const O = await import('/js/core/objects.js');
      await W.flushBoardTasks(); await W.flush();
      const file = await W.readDoc(W.docFullPath(W.findCard('roteiro').props.ref));
      if (!file.text.includes('- Terceiro') || file.meta.keep !== 'meta') throw Error('Markdown não foi salvo');
      W.removeCards(['vizinho']); W.commit('tirar obstáculo'); await W.flush();
    }""")
    page.wait_for_function("() => parseFloat(document.querySelector('[data-id=roteiro]').style.height) > 258")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(topic('Terceiro')).to_be_visible()
    check('documento edita em tópicos, rola por pontos e preserva vizinhos e Markdown', True)



def check_document_format(page):
    card = page.locator('[data-id=roteiro]')
    title = card.get_by_role('textbox', name='Título do bloco Tópicos')
    expect(title).to_have_css('font-size','18px')
    topic = card.locator('.outline-topic-preview', has_text=re.compile('^Terceiro$'))
    expect(topic).to_have_css('font-size','16px')
    topic.click()
    editor = card.get_by_role('textbox', name='Editar tópico')
    editor.press('Control+a')
    bar = page.get_by_role('group', name='Formatação do texto')
    bar.get_by_role('button', name='Negrito').click()
    bar.get_by_role('button', name='Itálico').click()
    bar.get_by_role('group',name='Cor da fonte').get_by_role('button',name='Verde',exact=True).click()
    bar.get_by_role('group',name='Cor de fundo').get_by_role('button',name='Amarelo',exact=True).click()
    bar.get_by_role('button', name='Link', exact=True).click()
    bar.get_by_role('textbox',name='Endereço do link').fill('https://example.com')
    bar.get_by_role('button',name='Salvar link').click()
    bar.get_by_role('button',name='Título H3').click()
    expect(editor).to_have_value('Terceiro')
    editor.press('Escape')
    heading = card.get_by_role('heading',name='Terceiro',level=3)
    expect(heading.get_by_role('link')).to_have_attribute('href','https://example.com/')
    styles = heading.locator('span[style*="background-color"]')
    expect(styles).to_have_text('Terceiro')
    expect(styles).to_have_css('font-weight','700')
    expect(styles).to_have_css('font-style','italic')
    expect(styles).to_have_attribute('style', re.compile(r'^color:#[0-9a-f]{6};background-color:#[0-9a-f]{6}'))

    # Formatting also stays inside the enlarged reader's focus trap.
    card.get_by_role('button', name='Expandir para leitura').click()
    reader = page.get_by_role('dialog', name='Roteiro')
    reader.get_by_text('Segundo', exact=True).click()
    statement = reader.get_by_role('textbox', name='Editar tópico')
    statement.press('Control+a')
    reader.get_by_role('group',name='Formatação do texto').get_by_role('button',name='Itálico').click()
    statement.press('Escape')
    expect(reader.locator('.outline-topic-preview span[style*="font-style"]',has_text='Segundo')).to_have_css('font-style','italic')
    reader.get_by_role('button',name='Fechar').click()

    preset = card.get_by_role('button',name='Tamanho do bloco Tópicos')
    sizes = page.evaluate("""async () => {
      const { documentPreset } = await import('/js/core/outliner.js');
      const viewport = document.querySelector('#viewport');
      return ['compact','standard','wide'].map((size,index) => {
        const {w,h} = documentPreset(size, {width:viewport.clientWidth,height:viewport.clientHeight});
        return [['Pequeno','Médio','Grande'][index],w,h];
      });
    }""")
    for label, width, height in sizes:
        preset.click()
        page.get_by_role('menuitem',name=re.compile(label)).click()
        expect(card).to_have_css('width',str(width)+'px')
        expect(card).to_have_css('height',str(height)+'px')
    expect(card.locator('.outline-doc-rail')).to_be_visible()
    page.evaluate("async () => { const W=await import('/js/core/workspace.js'); await W.flushBoardTasks(); await W.flush(); }")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(card).to_have_css('width',str(sizes[-1][1])+'px')
    expect(card).to_have_css('height',str(sizes[-1][2])+'px')
    original = page.viewport_size
    page.set_viewport_size({'width': 880, 'height': 560})
    page.wait_for_function("""() => parseFloat(document.querySelector('[data-id=roteiro]').style.height)
      <= document.querySelector('#viewport').clientHeight - 32""")
    page.set_viewport_size(original)
    expect(heading).to_be_visible()
    check('formatação visual, H3 e presets persistem após reabrir o Documento', True)


def check_document_blocks(page):
    page.evaluate(r"""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      const {api} = await import('/js/core/api.js');
      await W.openBoard(['documento-blocos']);
      const ref = await W.createDoc('Blocos internos');
      await W.writeDoc(W.docFullPath(ref), {title: 'Blocos internos', text:'- Alfa\n  - Filho A\n- Beta\n- Gama'});
      W.addCard({id:'blocos-doc',type:'doc',x:110,y:24,w:520,h:400,body:'Blocos internos',props:{ref}});
      W.commit();
      Object.assign(C.view, {x:0,y:0,zoom:1}); C.applyView();
      api.fetchBookmark = async () => ({title:'Referência do site',description:'Resumo salvo'});
    }""")
    doc = page.locator('[data-id=blocos-doc]')
    doc.click(position={'x':4,'y':4})
    expect(doc).to_have_class(re.compile(r'\bselected\b'))
    page.evaluate("async () => (await import('/js/canvas.js')).select()")
    def handle(text):
        return doc.locator('.outline-topic',has=page.get_by_text(text,exact=True)).get_by_role('button',name='Ações do tópico')
    handle('Alfa').click()
    expect(doc).not_to_have_class(re.compile(r'\bselected\b'))
    page.get_by_role('menuitem',name='Mover para baixo').click()
    expect(doc.locator('.outline-topic-preview')).to_have_text(['Beta','Alfa','Filho A','Gama'])
    handle('Gama').drag_to(doc.locator('.outline-topic').first,target_position={'x':28,'y':3})
    expect(doc.locator('.outline-topic-preview')).to_have_text(['Gama','Beta','Alfa','Filho A'])
    handle('Alfa').click()
    page.get_by_role('menuitem',name='Excluir tópico').click()
    expect(doc.get_by_text('Filho A',exact=True)).to_have_count(0)
    page.keyboard.press('Control+z')
    expect(doc.get_by_text('Filho A',exact=True)).to_be_visible()

    editor = doc.get_by_role('textbox',name='Editar tópico')
    def command(query, name):
        if editor.count():
            editor.press('Escape')
        doc.get_by_role('button',name='Escrever novo tópico',exact=True).click()
        editor.fill('/'+query)
        commands = page.get_by_role('listbox',name='Inserir no documento')
        commands.get_by_role('option',name=name,exact=True).click()
    def address(title):
        dialog = page.get_by_role('dialog',name=title)
        dialog.get_by_placeholder('https://…').fill('https://example.com/tutorial')
        dialog.get_by_role('button',name='Inserir',exact=True).click()
    command('cod','Bloco de código')
    editor.fill('let exemplo = 1;\n- código preservado')
    editor.press('Escape')
    expect(doc.locator('pre code')).to_have_text('let exemplo = 1;\n- código preservado')
    nested_language = doc.get_by_role('combobox',name='Linguagem do código')
    nested_language.select_option('javascript')
    expect(doc.locator('pre code')).to_have_attribute('data-language','javascript')
    expect(doc.locator('pre code .token.keyword')).to_have_text('let')
    command('link','Link')
    address('Adicionar link')
    expect(doc.get_by_role('link',name='example.com')).to_be_visible()
    command('book','Bookmark')
    address('Adicionar bookmark')
    expect(doc.locator('.outline-bookmark')).to_contain_text('Resumo salvo')
    command('ima','Imagem')
    page.get_by_role('dialog',name='Adicionar imagem').locator('input[type=file]').set_input_files({
      'name':'imagem-topico.png','mimeType':'image/png',
      'buffer':base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII='),
    })
    image = doc.get_by_role('img',name='imagem-topico.png')
    expect(image).to_be_visible()
    page.wait_for_function("() => document.querySelector('[data-id=blocos-doc] .outline-embed-image')?.naturalWidth > 0")
    grip = doc.locator('.outline-topic', has=page.get_by_role('img', name='imagem-topico.png')).get_by_role('button', name='Ações do tópico')
    grip.click()
    menu = page.locator('.outline-topic-menu')
    layout = menu.get_by_role('menuitem', name='Posição e tamanho')
    expect(layout).to_have_attribute('aria-expanded', 'false')
    layout.click()
    expect(layout).to_have_attribute('aria-expanded', 'true')
    expect(page.get_by_role('dialog', name='Posição e tamanho')).to_have_count(0)
    image.evaluate('el => { window.__layoutImage = el; }')
    right = menu.get_by_role('menuitemradio', name='Direita')
    right.click()
    expect(right).to_have_attribute('aria-checked', 'true')
    expect(image.locator('..')).to_have_attribute('data-align', 'right')
    menu.get_by_role('menuitemradio', name='50%', exact=True).click()
    assert image.evaluate("el => el.style.width === '50%' && el === window.__layoutImage")
    expect(menu).to_be_visible()
    page.keyboard.press('Escape')
    expect(menu).to_have_count(0)
    expect(grip).to_be_focused()
    export = page.evaluate("""async () => (await import('/js/export-page.js')).pagePackageEntries(['documento-blocos'])""")
    assert any(item['name'].startswith('.tela/media/') and item['name'].endswith('.png') for item in export)

    page.evaluate("async () => { const W=await import('/js/core/workspace.js'); await W.flushBoardTasks(); await W.flush(); }")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(doc.locator('pre code')).to_have_text('let exemplo = 1;\n- código preservado')
    expect(nested_language).to_have_value('javascript')
    expect(doc.locator('.outline-bookmark')).to_contain_text('Referência do site')
    expect(image).to_be_visible()
    expect(image.locator('..')).to_have_attribute('data-align','right')
    expect(image).to_have_attribute('style', re.compile(r'width: 50%'))
    check('alça, faixa de seleção e comandos de inserção funcionam no Documento', True)


def check_document_polish(page):
    page.evaluate(r"""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['documento-fluxo']);
      const ref = await W.createDoc('Fluxo dos tópicos');
      await W.writeDoc(W.docFullPath(ref), {title:'Fluxo dos tópicos',
        text:'Trecho legado\n\n- Alfa\n- Beta\n  - Filho da Beta\n- Gama'});
      W.addCard({id:'fluxo-doc',type:'doc',x:115,y:25,w:510,h:395,body:'Fluxo dos tópicos',props:{ref}});
      W.commit();
      Object.assign(C.view,{x:0,y:0,zoom:1}); C.applyView();
    }""")
    doc = page.locator('[data-id=fluxo-doc]')
    def row(text):
        return doc.locator('.outline-topic',has=page.get_by_text(text,exact=True))
    def handle(text):
        return row(text).get_by_role('button',name='Ações do tópico')
    handle('Beta').drag_to(row('Alfa'),target_position={'x':96,'y':14})
    expect(row('Beta')).to_have_css('margin-inline-start','16px')
    expect(row('Filho da Beta')).to_have_css('margin-inline-start','32px')
    scroll = doc.get_by_role('region',name='Conteúdo do bloco Tópicos')
    scroll_box, beta_box = scroll.bounding_box(), row('Beta').bounding_box()
    handle('Beta').drag_to(scroll,target_position={'x':13,'y':beta_box['y']+14-scroll_box['y']})
    expect(row('Beta')).to_have_css('margin-inline-start','0px')
    expect(row('Filho da Beta')).to_have_css('margin-inline-start','16px')

    row('Trecho legado').get_by_text('Trecho legado',exact=True).click()
    doc.get_by_role('textbox',name='Editar Markdown').press('Space')
    editor = doc.get_by_role('textbox',name='Editar tópico')
    expect(editor).to_have_value('Trecho legado')
    editor.press('Escape')
    expect(handle('Trecho legado')).to_be_visible()

    tail = doc.get_by_role('button',name='Escrever novo tópico')
    tail.click(position={'x':75,'y':12})
    editor.evaluate("""(el, text) => {
      const data = new DataTransfer(); data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    }""", "Primeiro parágrafo\n\nSegundo parágrafo\n\nTerceiro parágrafo\n")
    expect(editor).to_have_value('Terceiro parágrafo')
    editor.press('End')
    editor.press('Enter')
    editor.fill('Último tópico')
    editor.press('Escape')
    for text in ['Primeiro parágrafo','Segundo parágrafo','Terceiro parágrafo','Último tópico']:
        expect(handle(text)).to_be_attached()
    count = doc.locator('.outline-topic').count()
    tail.click(position={'x':75,'y':12})
    editor.press('Escape')
    expect(doc.locator('.outline-topic')).to_have_count(count)

    doc.get_by_role('button',name='Selecionar bloco Tópicos').click()
    expect(doc).to_have_class(re.compile(r'\bselected\b'))
    page.evaluate("async () => (await import('/js/canvas.js')).select()")
    doc.locator('.outline-card-edge').click()
    expect(doc).to_have_class(re.compile(r'\bselected\b'))
    page.evaluate("async () => { const W=await import('/js/core/workspace.js'); await W.flushBoardTasks(); await W.flush(); }")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(handle('Terceiro parágrafo')).to_be_attached()
    expect(row('Filho da Beta')).to_have_css('margin-inline-start','16px')
    check('arraste hierárquico, colagem, Espaço e faixa de seleção persistem', True)


def check_code_block(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['qa-codigo']);
      W.addCard({id:'qa-topicos',type:'doc',x:86,y:86,w:300,h:156,props:{color:'red'},body:'Tópicos existentes'});
      W.commit();
      Object.assign(C.view,{x:0,y:0,zoom:1}); C.applyView();
    }""")
    expect(page.get_by_role('button',name='Tópicos (D)',exact=True)).to_be_visible()
    topics = page.locator('[data-id=qa-topicos]')
    grip = topics.get_by_role('button',name='Selecionar bloco Tópicos')
    edge = topics.locator('.outline-card-edge')
    def tones():
        return topics.evaluate("""card => {
          const [top,left] = ['.outline-card-grip','.outline-card-edge'].map(sel => getComputedStyle(card.querySelector(sel)).color);
          return [top,left,getComputedStyle(card).borderTopColor];
        }""")
    page.mouse.move(890,250)
    rest = tones()
    grip.hover()
    over_top = tones()
    edge.hover()
    over_left = tones()
    check('as duas alças compartilham destaque e o contorno em repouso é cinza',
          rest[0] == rest[1] and over_top[0] == over_top[1] and over_top == over_left
          and over_top[0] != rest[0] and over_top[2] == rest[2])
    edge.click()
    page.mouse.move(890,250)
    assert tones() == [over_left[0]] * 3
    expect(topics).to_have_class(re.compile(r'\bselected\b'))

    page.get_by_role('button',name='Mais',exact=True).click()
    page.get_by_role('menuitem',name='Bloco de código',exact=True).click()
    page.mouse.click(500,300)
    card = page.locator('#cards-layer > .card[data-type=code]')
    editor = card.get_by_role('textbox',name='Editar código')
    expect(editor).to_be_focused()
    editor.fill('fn main() {\n    println!("<b>texto</b>");\n}')
    editor.press('Control+Enter')
    language = card.get_by_role('button', name='Linguagem do código')
    def choose_language(query, name):
        language.click()
        search = page.get_by_role('combobox', name='Buscar linguagem')
        expect(search).to_be_focused()
        search.fill(query)
        expect(page.get_by_role('option', name=name, exact=True)).to_be_visible()
        search.press('Enter')
        expect(language).to_have_text(name)
    choose_language('rs', 'Rust')
    source = card.locator('pre code')
    expect(source).to_contain_text('<b>texto</b>')
    expect(source.locator('b')).to_have_count(0)
    expect(source).to_have_attribute('data-language','rust')
    expect(source.locator('.token.keyword').first).to_have_text('fn')
    expect(source.locator('.token.string')).to_contain_text('<b>texto</b>')
    choose_language('py', 'Python')
    expect(source.locator('.token.keyword')).to_have_count(0)
    choose_language('rust', 'Rust')
    expect(source.locator('.token.keyword').first).to_have_text('fn')
    page.evaluate("async () => { const W=await import('/js/core/workspace.js'); await W.flush(); }")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(language).to_have_text('Rust')
    expect(source).to_contain_text('fn main()')
    check('bloco de código preserva o texto literal e a linguagem ao reabrir', True)


def check_code_sizes_case_and_image_clipboard(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['controles-de-codigo']);
      W.addCard({id:'codigo-tamanho',type:'code',x:180,y:125,w:400,h:220,body:'fn main() {}',props:{language:'rust'}});
      W.commit();
      C.centerOn('codigo-tamanho');
    }""")
    card = page.locator('[data-id=codigo-tamanho]')
    size = card.get_by_role('button',name='Tamanho do bloco de código')
    size.focus()
    page.keyboard.press('Enter')
    page.get_by_role('menuitem',name=re.compile('Grande')).click()
    expect(size).to_be_focused()
    bumped = page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('codigo-tamanho').w""")
    assert bumped > 400
    size.click()
    page.get_by_role('menuitem',name=re.compile('Pequeno')).click()
    assert page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('codigo-tamanho').w""") < bumped
    expect(card.get_by_role('button', name='Linguagem do código')).to_have_text('Rust')

    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['capitalizacao']);
      W.addCard({id:'caso',type:'note',x:280,y:135,w:370,h:140,
        body:'[ação](https://example.com/Pasta) **straße** e ß | Fora'});
      W.commit();
      C.select(['caso']);
      C.editCard('caso');
    }""")
    edit = page.locator('[data-id=caso] textarea')
    edit.evaluate("""el => {
      el.focus();
      el.setSelectionRange(0,el.value.indexOf(' |'));
      el.dispatchEvent(new Event('select'));
    }""")
    actions = page.locator('.text-format-actions')
    assert actions.locator('button').all_text_contents()[:4] == ['B','I','Aa','Link']
    toggle = actions.get_by_role('button',name='Alternar maiúsculas e minúsculas')
    toggle.click()
    expect(edit).to_have_value('AÇÃO STRASSE E SS | Fora')
    assert edit.evaluate('el=>el.value.slice(el.selectionStart,el.selectionEnd)') == 'AÇÃO STRASSE E SS'
    edit.press('Control+z')
    expect(edit).to_have_value('ação straße e ß | Fora')
    toggle.click()
    toggle.click()
    expect(edit).to_have_value('ação strasse e ss | Fora')
    edit.evaluate("""el => {
      el.setSelectionRange(el.value.indexOf('e ss'),el.value.length);
      el.dispatchEvent(new Event('select'));
    }""")
    toggle.click()
    expect(edit).to_have_value('ação strasse e ss | fora')
    edit.press('Escape')
    model = page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('caso').body""")
    assert '[ação](https://example.com/Pasta) **strasse**' in model

    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['copiar-imagem']);
      const art=document.createElement('canvas'); art.width=64; art.height=32;
      const pen=art.getContext('2d');
      pen.fillStyle='#4d2f90'; pen.fillRect(0,0,32,32);
      pen.fillStyle='#12ab34'; pen.fillRect(32,0,32,32);
      const jpeg=await new Promise((resolve)=>art.toBlob(resolve,'image/jpeg',1));
      const src=await W.saveAsset(new File([jpeg],'amostra.jpeg',{type:'image/jpeg'}));
      W.addCard({id:'imagem-copiavel',type:'image',x:220,y:150,w:220,h:120,props:{src,crop:'0.5,0,1,1'}});
      W.commit();
      C.select(['imagem-copiavel']);
      if (!window.ClipboardItem) window.ClipboardItem=class {
        constructor(formats) { this.formats=formats; }
        getType(type) { return this.formats[type]; }
      };
      const capture=async ([item]) => {
        const png=await item.getType('image/png');
        const image=await createImageBitmap(png);
        const preview=new OffscreenCanvas(image.width,image.height);
        const ctx=preview.getContext('2d');
        ctx.drawImage(image,0,0);
        window.clipboardImage={type:png.type,width:image.width,height:image.height,
          pixel:[...ctx.getImageData(12,12,1,1).data]};
        image.close();
      };
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:capture}});
      const {api}=await import('/js/core/api.js');
      if (api.copyImage) api.copyImage = (png) => capture([new ClipboardItem({'image/png':png})]);
    }""")
    assert page.get_by_role('button',name='Copiar imagem',exact=True).is_visible()
    page.keyboard.press('Control+c')
    page.wait_for_function("() => window.clipboardImage?.type==='image/png'")
    copied = page.evaluate("window.clipboardImage")
    assert copied['width'] == copied['height'] == 32
    assert all(abs(a-b) <= 2 for a,b in zip(copied['pixel'],[18,171,52,255])), copied
    expect(page.locator('#toasts')).to_contain_text('Imagem copiada.')
    page.get_by_role('button',name='Mais ações').click()
    expect(page.get_by_role('menuitem',name='Copiar card',exact=True)).to_be_visible()
    page.keyboard.press('Escape')
    check('presets, capitalização com estilos e copia binária de imagem com recorte', True)


def check_synced_spaces(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const O = await import('/js/core/objects.js');
      const {api} = await import('/js/core/api.js');
      await W.createChildBoard('Destino');
      await W.createChildBoard('Origem');
      await W.createChildBoard('Copia');
      await W.openBoard(['origem']);
      const note = W.addCard({x:120,y:120,body:'Grupo'});
      W.commit();
      await O.createSyncedGroup(W.ws.path, [note.id]);
      const id = W.ws.board.cards.find(c => c.type === 'synced').props.syncId;
      await W.openBoard(['copia']);
      await O.pasteSyncedGroup(W.ws.path, id, {x:120,y:120});
      window.qa = {W,api,id};
    }""")
    group = page.locator('#cards-layer > .card[data-type=synced]')
    bar = page.locator('.synced-editor-bar')
    tool = page.locator('#toolbar [data-tool=board]')

    def edit_group():
        group.locator('.synced-header').hover()
        group.get_by_role('button', name='Editar blocos').click()
        expect(bar).to_be_visible()

    def add_space(name):
        tool.click()
        page.get_by_role('menuitem', name='Novo Space').click()
        page.mouse.click(500, 410)
        field = page.locator('.ref-edit')
        field.fill(name)
        field.press('Enter')
        expect(field).to_have_count(0)

    edit_group()
    add_space('Descartar')
    bar.get_by_role('button', name='Cancelar').click()
    expect(bar).to_have_count(0)
    assert not page.evaluate("async () => (await qa.W.listBoards()).some(b => b.title === 'Descartar')")
    edit_group()
    tool.click()
    page.get_by_role('menuitem', name='Space de referência').click()
    page.mouse.click(500, 240)
    query = page.locator('.board-picker input')
    query.fill('Destino')
    expect(page.locator('.board-picker-item')).to_have_count(1)
    query.press('Enter')
    expect(page.locator('#cards-layer > .card[data-type=board]')).to_have_count(1)
    add_space('Filho')
    assert not page.evaluate("async () => (await qa.W.listBoards()).some(b => b.title === 'Filho')")
    bar.get_by_role('button', name='Aplicar').click()
    expect(bar).to_have_count(0)
    expect(group.locator('.ref-title')).to_have_text(['Destino', 'Filho'])
    assert page.evaluate("""async () => {
      const {W, id} = qa;
      const {readSyncedBoard} = await import('/js/core/synced-blocks.js');
      const cards = (await readSyncedBoard(id)).cards.filter(c => c.type === 'board');
      const targets = await Promise.all(cards.map(c => W.resolveBoardReference(c)));
      return targets.map((b,i) => [b.path.join('/'), b.id === cards[i].props.targetId]);
    }""") == [['destino', True], ['origem/filho', True]]
    page.evaluate("() => qa.W.openBoard(['origem'])")
    expect(group.locator('.ref-title')).to_have_text(['Destino', 'Filho'])
    group.locator('.ref-title').last.dblclick()
    expect(page.locator('.crumb.current .crumb-title')).to_have_text('Filho')
    page.evaluate("() => qa.W.openBoard(['copia'])")
    # An external edit just before the final write must survive rollback.
    edit_group()
    add_space('Falha')
    page.evaluate("""async () => {
      const {api, id} = qa;
      const file = '.' + id + '/board.md';
      const write = api.writeText;
      const original = await api.readText(file);
      api.writeText = async (path, text, previous) => {
        if (path !== file) return write(path, text, previous);
        api.writeText = write;
        if (previous !== original) throw Error('Missing revision');
        qa.external = original.replace('Grupo sincronizado', 'Alterado fora') + '\\n';
        await write(file, qa.external);
        throw Error('Conflito de teste');
      };
    }""")
    bar.get_by_role('button', name='Aplicar').click()
    expect(page.locator('#toasts')).to_contain_text('Conflito de teste')
    assert page.evaluate("""async () => {
      const {api, id, external, W} = qa;
      return (await api.readText('.' + id + '/board.md')) === external &&
        !(await W.listBoards()).some(b => b.title === 'Falha');
    }""")
    bar.get_by_role('button', name='Cancelar').click()
    expect(bar).to_have_count(0)
    edit_group()
    add_space('Filho')
    page.evaluate("""async () => {
      const {api} = qa;
      await api.rename('origem', 'movido');
      qa.parent = await api.readText('movido/board.md');
      await api.removeFile('movido/board.md');
    }""")
    bar.get_by_role('button', name='Aplicar').click()
    expect(page.locator('#toasts')).to_contain_text('Não foi possível identificar o Space de origem')
    expect(bar).to_be_visible()
    page.evaluate("() => qa.api.writeText('movido/board.md', qa.parent)")
    bar.get_by_role('button', name='Aplicar').click()
    expect(bar).to_have_count(0)
    assert page.evaluate("""async () => {
      const {W} = qa;
      return (await W.listBoards()).filter(b => b.title === 'Filho').map(b => b.path.join('/')).sort();
    }""") == ['movido/filho', 'movido/filho-2']


def check_copy_title(page):
    page.evaluate('''async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['titulo-de-teste']);
      W.renameBoardTitle('Deadlock é o futuro — edição 2');
      window.copies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { writeText: async text => { window.copies.push(text); } } });
    }''')
    current = page.locator('.crumb.current')
    parent = page.locator('.crumb').first
    expect(current.locator('.crumb-title')).to_have_text('Deadlock é o futuro — edição 2')
    action = page.get_by_role('menuitem', name='Copiar título', exact=True)
    current.click()
    action.click()
    expect(page.locator('#toasts')).to_contain_text('Título copiado.')
    parent.click(button='right')
    action.click()
    assert page.evaluate('window.copies') == ['Deadlock é o futuro — edição 2', parent.locator('.crumb-title').inner_text()]
    expect(current.locator('.crumb-title')).to_have_text('Deadlock é o futuro — edição 2')


def check_copy_markdown(page):
    ids = page.evaluate(r"""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard(['copy-markdown']);
      window.copies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { writeText: async text => { window.copies.push(text); } } });
      const topicId = await W.createTopic('Projeto', '- **Item**\n  <!-- tela:highlight -->\n  - Filho\n    <!-- tela:layout align=center width=50 -->');
      const cards = [
        W.addCard({type:'note',x:120,y:96,body:'**Nota**\n\n- [x] tarefa'}),
        W.addCard({type:'text',x:120,y:320,body:'1. [Link](https://example.org)',props:{locked:true}}),
        W.addCard({type:'doc',x:440,y:96,w:420,h:300,body:'Título antigo',props:{topicId}}),
        W.addCard({type:'frame',x:440,y:420,w:240,h:96,body:'Quadro'}),
      ];
      W.commit();
      return cards.map(card => card.id);
    }""")
    item = page.get_by_role('menuitem', name='Copiar conteúdo em Markdown', exact=True)
    expected = ['**Nota**\n\n- [x] tarefa', '1. [Link](https://example.org)', '# Projeto\n\n- **Item**\n  - Filho']
    for index, card_id in enumerate(ids):
        card = page.locator(f'.card[data-id="{card_id}"]')
        target = card.locator('.outline-card-grip') if index == 2 else card
        target.click(button='right', timeout=4000)
        expect(page.get_by_role('menuitem', name='Copiar Ctrl+C', exact=True)).to_be_visible()
        if index == 3:
            expect(item).to_have_count(0)
            page.keyboard.press('Escape')
        else:
            item.click(timeout=3000)
            assert page.evaluate('window.copies') == expected[:index+1], page.evaluate('window.copies')
    note = page.locator(f'.card[data-id="{ids[0]}"]')
    page.evaluate("""() => {
      navigator.clipboard.writeText = async () => { throw new Error('denied'); };
      document.execCommand = () => false;
    }""")
    note.click(button='right')
    item.click()
    expect(page.locator('#toasts')).to_contain_text('Não foi possível copiar.')
    assert page.evaluate('window.copies') == expected
    page.evaluate("""async id => {
      const W = await import('/js/core/workspace.js');
      W.findCard(id).body = '';
      W.commit();
    }""", ids[0])
    note.click(button='right')
    expect(item).to_be_disabled()
    page.keyboard.press('Escape')
    check('menu de cópia em Markdown para nota, texto travado e tópicos', True)


def check_sidebar_motion(page):
    panel = page.locator('#activity-panel')
    handle = page.get_by_role('button',name='Painel do workspace')
    page.mouse.move(600,300)
    expect(handle).to_have_attribute('aria-expanded','false')

    def sample(expand):
        page.evaluate("""expand => {
          const panel=document.querySelector('#activity-panel');
          const handle=document.querySelector('#activity-dock .activity-handle');
          const drawer=panel.parentElement.getBoundingClientRect();
          window.drawerProgress = new Promise(resolve => {
            const start=performance.now(), widths=[];
            function sample(time) {
              const rect=panel.getBoundingClientRect();
              const visible=Math.max(0,Math.min(rect.right,drawer.right)-Math.max(rect.left,drawer.left));
              const reached=handle.getAttribute('aria-expanded')===String(expand);
              if (reached) widths.push(visible);
              if ((reached && (expand ? visible >= drawer.width-.5 : visible <= .5)) || time-start>1800) {
                resolve({ widths, width:drawer.width });
              } else requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          });
        }""",expand)
        if expand: handle.hover()
        else: page.mouse.move(600,300)
        result=page.evaluate('() => window.drawerProgress')
        widths, full=result['widths'],result['width']
        steps=[width for width in widths if 2 < width < full-2]
        assert len(steps) >= 2 and abs(steps[0]-steps[-1]) > 8,result
        assert abs(widths[-1]-(full if expand else 0)) < 1,result
        return len(steps)

    expanded=sample(True)
    assert abs(panel.bounding_box()['y'] - page.locator('#board-path').bounding_box()['y']) < 1
    collapsed=sample(False)
    print(f'OK: painel deslizou com {expanded} posições intermediárias ao abrir e {collapsed} ao fechar.')


def check_mcp_notice(page):
    from browser import UI
    source = (UI / 'js/core/api.js').read_text(encoding='utf-8')
    mock = """
    window.signals = [];
    window.feed = [{id:'old', tool:'search', status:'done', ended:Date.now()-5000}];
    api.mcpActivity = async () => {
      window.polls = (window.polls || 0) + 1;
      return {cursor:String(window.polls), events:structuredClone(window.feed)};
    };
    api.signalActivity = async (audible, mcp) => {
      window.signals.push([audible, mcp, !document.querySelector('.mcp-status').hidden]);
      return true;
    };
    """
    page.route('**/js/core/api.js', lambda route: route.fulfill(content_type='text/javascript', body=source + mock))
    page.reload()
    page.wait_for_selector('#app.ready')
    page.wait_for_function('window.polls >= 1')
    notice = page.locator('.mcp-status')
    expect(notice).to_be_hidden()
    assert page.evaluate('window.signals') == []
    page.evaluate("feed.push({id:'read', tool:'read_space', status:'running', started:Date.now()})")
    expect(notice).to_have_text('MCP em atividade')
    expect(notice).to_be_visible()
    assert page.evaluate('window.signals') == [[True, True, True]]
    scale = notice.evaluate("""el => {
      const rect = el.getBoundingClientRect();
      return [rect.width / el.offsetWidth, rect.height / el.offsetHeight];
    }""")
    assert all(abs(x - 1.2) < .03 for x in scale), scale
    color = notice.evaluate('el => getComputedStyle(el).backgroundColor')
    notice.evaluate("el => el.style.setProperty('--accent', '#00bb77')")
    assert color != notice.evaluate('el => getComputedStyle(el).backgroundColor')
    page.evaluate("Object.assign(feed.at(-1), {status:'done', ended:Date.now()})")
    expect(notice).to_have_text('Operação MCP concluída')
    assert page.evaluate('window.signals.length') == 1
    page.evaluate("feed.push({id:'fast', tool:'count_spaces', status:'done', ended:Date.now()})")
    page.wait_for_function('window.signals.length === 2')
    page.evaluate("feed.push({id:'edit', tool:'update_card', write:true, status:'running', started:Date.now()})")
    expect(notice).to_have_text('MCP em atividade')
    page.evaluate("Object.assign(feed.at(-1), {status:'error', ended:Date.now()})")
    expect(notice).to_have_text('Operação MCP falhou')
    expect(notice).to_be_hidden()
    assert page.evaluate('window.signals') == [[True, True, True]] * 3

    def sound_control():
        page.get_by_role('button', name='Configurações', exact=True).click()
        settings = page.get_by_role('dialog', name='Configurações')
        settings.get_by_role('navigation').get_by_role('button', name='Integração MCP').click()
        return settings.get_by_role('switch', name='Som de atividade do MCP')

    sound = sound_control()
    expect(sound).to_have_attribute('aria-checked', 'true')
    sound.click()
    expect(sound).to_have_attribute('aria-checked', 'false')
    page.reload()
    page.wait_for_selector('#app.ready')
    page.wait_for_function('window.polls >= 1')
    page.evaluate("feed.push({id:'quiet', tool:'search', status:'running', started:Date.now()})")
    expect(notice).to_be_visible()
    assert page.evaluate('window.signals') == []
    sound = sound_control()
    expect(sound).to_have_attribute('aria-checked', 'false')
    sound.click()
    expect(sound).to_have_attribute('aria-checked', 'true')
    page.keyboard.press('Escape')
    page.evaluate("""async () => {
        const {api} = await import('/js/core/api.js');
        api.signalActivity = async () => false;
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = async function () {
            await play.call(this);
            window.clip = this.currentSrc;
        };
        try {
            await (await import('/js/core/activity.js')).signalMcp();
        } finally {
            HTMLMediaElement.prototype.play = play;
        }
    }""")
    page.wait_for_function("window.clip?.endsWith('/data/sfxmint-feedback-success-68.wav')")


def check_workspace_activity(page):
    page.evaluate("""async () => {
       const W = await import('/js/core/workspace.js');
       await W.openBoard(['planejamento']);
       await W.renameBoardTitle('Planejamento');
    }""")
    handle = page.get_by_role('button', name='Painel do workspace')
    panel = page.locator('#activity-panel')
    toolbar = page.get_by_role('navigation', name='Ferramentas')
    expect(handle).to_have_attribute('aria-expanded','false')
    toolbar_left = toolbar.bounding_box()['x']
    handle.hover()
    expect(handle).to_have_attribute('aria-expanded','true')
    expect(panel.get_by_role('heading',name='Favoritas')).to_be_visible()
    bounds = panel.bounding_box()
    breadcrumb = page.locator('#board-path').bounding_box()
    rail = handle.bounding_box()
    assert abs(bounds['y'] - breadcrumb['y']) < 1
    assert rail['y'] > bounds['y'] and rail['y'] + rail['height'] < bounds['y'] + bounds['height']
    assert abs(bounds['y'] + bounds['height'] - page.viewport_size['height']) < 1
    assert panel.locator('.activity-section').count() == 5
    page.wait_for_function("""() => document.querySelector('#toolbar').getBoundingClientRect().left
      > document.querySelector('#activity-panel').getBoundingClientRect().right""")
    assert toolbar.bounding_box()['x'] > toolbar_left
    panel.get_by_role('button',name='Favoritar página atual').click()
    expect(panel.get_by_role('button',name='Desfavoritar página atual')).to_be_visible()
    expect(panel.locator('.activity-page-list')).to_contain_text('Planejamento')
    assert panel.locator('.activity-week .activity-heat-cell').count() == 21
    assert panel.locator('.activity-trend-slot').count() == 21
    expect(panel.locator('.activity-trend-slot[aria-current=date] .activity-trend-point')).to_be_visible()
    expect(panel.locator('.activity-week [aria-current=date]')).not_to_have_attribute('data-level','0')
    panel.get_by_role('button',name='Ver heatmap').click()
    heat = page.get_by_role('dialog',name='Histórico de atividade')
    expect(heat).to_be_visible()
    expect(heat.get_by_role('combobox', name='Ano')).to_be_visible()
    assert heat.locator('.activity-calendar .activity-heat-cell').count() >= 7
    page.keyboard.press('Escape')
    expect(handle).to_be_focused()
    page.keyboard.press('Enter')
    expect(handle).to_have_attribute('aria-expanded','true')
    page.keyboard.press('Escape')
    expect(handle).to_have_attribute('aria-expanded','false')
    page.mouse.move(220,210)
    handle.hover()
    expect(handle).to_have_attribute('aria-expanded','true')
    page.mouse.move(600,300)
    expect(handle).to_have_attribute('aria-expanded','false')

    # The tab action can target an inactive page. Breadcrumb actions target their own page.
    root_tab = page.get_by_role('tab',name='Meu canvas',exact=True)
    root_tab.click(button='right')
    page.get_by_role('menuitem',name='Favoritar página').click()
    current = page.locator('.crumb.current')
    current.click()
    expect(page.get_by_role('menuitem',name='Remover dos favoritos')).to_be_visible()
    page.keyboard.press('Escape')
    root = page.get_by_role('navigation',name='Caminho').get_by_role('button',name='Meu canvas')
    root.click(button='right')
    page.get_by_role('menuitem',name='Remover dos favoritos').click()
    page.evaluate("""async () => {
      const {activityState} = await import('/js/core/activity.js');
      if (activityState().favorites.length !== 1) throw Error('Página errada nos favoritos.');
    }""")
    root_tab.focus()
    page.keyboard.press('Shift+F10')
    expect(page.get_by_role('menuitem',name='Favoritar página')).to_be_visible()
    page.keyboard.press('Escape')
    current.dblclick()
    expect(page.get_by_role('dialog',name='Renomear página')).to_be_visible()
    page.keyboard.press('Escape')

    toolbar.get_by_role('button',name='Mais',exact=True).click()
    page.get_by_role('menuitem',name='Alarme ou lembrete').click()
    page.locator('#viewport').click(position={'x':470,'y':230})
    alarm_dialog = page.get_by_role('dialog',name='Alarme ou lembrete')
    expect(alarm_dialog).to_be_visible()
    alarm_dialog.get_by_role('textbox',name='Título').fill('Refazer o planejamento')
    moment = page.evaluate("""async () => {
       const {nowParts} = await import('/js/core/util.js');
       const local = nowParts(new Date(Date.now()+65000));
       return local.date + 'T' + local.time.slice(0,5);
    }""")
    day, hour = moment.split('T')
    alarm_dialog.get_by_label('Data', exact=True).fill(day)
    alarm_dialog.get_by_label('Hora', exact=True).fill(hour)
    alarm_dialog.get_by_role('combobox',name='Tipo').select_option('reminder')
    alarm_dialog.get_by_role('button',name='Salvar').click()
    expect(page.locator('.card[data-type=alarm]')).to_contain_text('Lembrete')
    expect(page.locator('.card[data-type=alarm]')).to_contain_text('Refazer o planejamento')

    page.evaluate("""async () => {
       const W = await import('/js/core/workspace.js');
       await W.flush();
       await W.openBoard(['outra-pagina']);
       await W.renameBoardTitle('Outra página');
    }""")
    handle.hover()
    expect(panel.get_by_role('heading',name='Próximos alarmes')).to_be_visible()
    expect(panel.get_by_role('button',name=re.compile('Refazer o planejamento'))).to_be_visible()
    page.clock.fast_forward(68000)
    expect(page.locator('#toasts')).to_contain_text('Lembrete · Refazer o planejamento')
    expect(page.locator('#activity-dock')).to_have_attribute('data-unread','true')
    panel.get_by_role('button',name='Ver todas (1)').click()
    notifications = page.get_by_role('dialog',name='Notificações')
    expect(notifications.get_by_role('button',name=re.compile('Refazer o planejamento'))).to_be_visible()
    notifications.get_by_role('button',name=re.compile('Refazer o planejamento')).click()
    expect(notifications).to_have_count(0)
    expect(page.locator('.card[data-type=alarm].selected')).to_contain_text('Refazer o planejamento')
    expect(page.locator('#activity-dock')).to_have_attribute('data-unread','false')
    page.evaluate("""async () => {
       const {flushActivity} = await import('/js/core/activity.js');
       const W = await import('/js/core/workspace.js');
       await flushActivity();
       await W.flush();
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    page.mouse.move(600,300)
    handle.hover()
    expect(panel.locator('.activity-page-list')).to_contain_text('Planejamento')
    expect(panel.get_by_role('button',name=re.compile('Refazer o planejamento'))).to_have_count(1)
    expect(page.locator('#activity-dock')).to_have_attribute('data-unread','false')
    check('painel flutuante, favoritos, heatmap, aviso de outra página e histórico persistem', True)


def check_favorite_order(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const A = await import('/js/core/activity.js');
      for (const title of ['Calendário','Referências','Planejamento semanal']) {
        const board = await W.openBoard([title === 'Calendário' ? 'agenda'
          : title === 'Referências' ? 'referencias' : 'planejamento-semanal']);
        await W.renameBoardTitle(title);
        A.toggleFavorite(board.id);
      }
    }""")
    handle = page.get_by_role('button',name='Painel do workspace')
    panel = page.locator('#activity-panel')
    page.mouse.move(600,300)
    handle.hover()
    recents = panel.locator('.activity-recent-list .activity-page-name')
    favorites = panel.locator('.activity-page-list .activity-page-name')
    newest = ['Planejamento semanal', 'Referências', 'Calendário']
    expect(recents.first).to_have_text(newest[0])
    assert recents.all_text_contents()[:3] == newest
    assert favorites.all_text_contents()[:3] == newest

    panel.locator('.activity-recent-list').get_by_role('button',name='Calendário',exact=True).click()
    page.mouse.move(600,300)
    handle.hover()
    expect(recents.first).to_have_text('Calendário')
    assert recents.all_text_contents()[:3] == ['Calendário', 'Planejamento semanal', 'Referências']
    assert favorites.all_text_contents()[:3] == newest

    source = panel.get_by_role('button',name='Mover Planejamento semanal')
    target = panel.locator('.activity-page-list .activity-page-row').filter(
        has=page.get_by_role('button',name='Calendário',exact=True))
    source.drag_to(target,target_position={'x':50,'y':27})
    expect(favorites.first).to_have_text('Referências')
    assert favorites.all_text_contents()[:3] == ['Referências', 'Calendário', 'Planejamento semanal']

    source.focus()
    page.keyboard.press('ArrowUp')
    expect(favorites.nth(1)).to_have_text('Planejamento semanal')
    expect(source).to_be_focused()
    page.evaluate("""async () => {
      const A=await import('/js/core/activity.js');
      await A.flushActivity();
    }""")
    page.reload()
    page.locator('#app.ready').wait_for()
    page.mouse.move(600,300)
    handle.hover()
    expect(recents.first).to_have_text('Calendário')
    expect(favorites.first).to_have_text('Referências')
    assert favorites.all_text_contents()[:3] == ['Referências', 'Planejamento semanal', 'Calendário']
    check('recentes em ordem de abertura e favoritos reordenados persistem', True)


def check_optional_alarm_parts(page):
    page.mouse.move(650,320)
    expect(page.get_by_role('button',name='Painel do workspace')).to_have_attribute('aria-expanded','false')
    page.evaluate("""async () => {
       const W=await import('/js/core/workspace.js');
       await W.openBoard(['agenda-sem-hora']);
       W.addCard({id:'agenda-variavel', type:'alarm', x:120, y:120, w:310, h:116, body:'Entrega',
         props:{alarmAt:'2030-09-18T18:35:21.111Z',alarmMode:'reminder'}});
       W.commit();
    }""")
    card = page.locator('[data-id=agenda-variavel]')
    button = card.locator('.alarm-time')
    dialog = page.get_by_role('dialog',name='Alarme ou lembrete')

    def props():
        return page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('agenda-variavel').props""")

    def save():
        dialog.get_by_role('button',name='Salvar').click()
        expect(dialog).to_have_count(0)

    button.click()
    use_day = dialog.get_by_role('checkbox',name='Usar data')
    use_hour = dialog.get_by_role('checkbox',name='Usar hora')
    day = dialog.get_by_label('Data',exact=True)
    hour = dialog.get_by_label('Hora',exact=True)
    expect(use_day).to_be_checked()
    expect(use_hour).to_be_checked()
    save()
    assert props()['alarmAt'] == '2030-09-18T18:35:21.111Z'

    button.click()
    use_hour.uncheck()
    expect(hour).to_be_disabled()
    day.fill('2030-09-23')
    save()
    assert props()['alarmDay'] == '2030-09-23' and 'alarmClock' not in props()
    assert page.evaluate('at => new Date(at).getHours()', props()['alarmAt']) == 0
    expect(button).to_have_text('23/09/2030')

    button.click()
    use_day.uncheck()
    use_hour.check()
    expect(day).to_be_disabled()
    hour.fill('17:25')
    save()
    date = props()
    assert date['alarmClock'] == '17:25' and 'alarmDay' not in date
    assert page.evaluate("at => Date.parse(at) > Date.now() && Date.parse(at)-Date.now() <= 25*60*60*1000", date['alarmAt'])
    expect(button).to_have_text('17:25')

    button.click()
    expect(use_day).not_to_be_checked()
    expect(use_hour).to_be_checked()
    use_hour.uncheck()
    expect(dialog.get_by_text('Sem agendamento.')).to_be_visible()
    save()
    assert props()['alarmSchedule']=='none' and 'alarmAt' not in props()
    button.click()
    expect(use_day).not_to_be_checked()
    expect(use_hour).not_to_be_checked()
    page.keyboard.press('Escape')
    check('modo anterior, só data, só hora e sem agendamento funcionam', True)


def check_alarm_icons_and_click(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['alarme-personalizado']);
      W.addCard({id:'alarme-icone',type:'alarm',x:420,y:150,w:310,h:116,body:'Aviso com ícone'});
      W.commit();
      C.centerOn('alarme-icone');
    }""")
    handle = page.get_by_role('button',name='Painel do workspace')
    page.mouse.move(600,350)
    expect(handle).to_have_attribute('aria-expanded','false')
    handle.hover(position={'x':5,'y':4})
    expect(handle).to_have_attribute('aria-expanded','true')
    page.wait_for_function("""() => {
      const breadcrumb = document.querySelector('#board-path').getBoundingClientRect();
      return document.elementFromPoint(120, breadcrumb.bottom + 20)?.closest('#activity-panel')
        && document.elementFromPoint(120, breadcrumb.top + 10)?.closest('#activity-panel')
        && document.elementFromPoint(breadcrumb.width / 2, breadcrumb.top + 10)?.closest('#board-path');
    }""")
    page.mouse.move(600,300)
    expect(handle).to_have_attribute('aria-expanded','false')

    card = page.locator('[data-id=alarme-icone]')
    edit = page.get_by_role('dialog',name='Alarme ou lembrete')
    card.get_by_text('Aviso com ícone').click()
    expect(edit).to_be_visible()
    page.keyboard.press('Escape')
    title = card.locator('.alarm-title').bounding_box()
    before = page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('alarme-icone').x""")
    page.mouse.move(title['x']+55,title['y']+8)
    page.mouse.down()
    page.mouse.move(title['x']+105,title['y']+8,steps=6)
    page.mouse.up()
    expect(edit).to_have_count(0)
    assert page.evaluate("""async () => (await import('/js/core/workspace.js')).findCard('alarme-icone').x""") != before

    picker = page.get_by_role('dialog',name='Ícone do alarme')
    card.get_by_role('button',name='Adicionar ícone ao alarme').click()
    expect(picker).to_be_visible()
    option = picker.locator('.board-emoji-option').first
    expect(option).to_be_visible()
    emoji = option.inner_text().strip()
    option.click()
    expect(card.locator('.alarm-icon .tab-icon')).to_have_text(emoji)
    card.get_by_role('button',name='Alterar ícone do alarme').click()
    picker.get_by_role('tab',name='Imagem').click()
    fixture = page.evaluate("""() => {
      const canvas=document.createElement('canvas'); canvas.width=canvas.height=24;
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#8ab4ff'; ctx.fillRect(0,0,24,24);
      return canvas.toDataURL('image/png').split(',')[1];
    }""")
    picker.get_by_label('Arquivo de ícone', exact=True).set_input_files({
      'name':'alarme.png','mimeType':'image/png',
      'buffer': base64.b64decode(fixture),
    })
    expect(picker).to_have_count(0)
    expect(card.locator('.alarm-icon img')).to_be_visible()
    package = page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      await W.flush();
      const {pagePackageEntries}=await import('/js/export-page.js');
      return (await pagePackageEntries(W.ws.path)).some((item)=>item.name.startsWith('.tela/media/') && item.name.endsWith('.png'));
    }""")
    assert package
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(card.locator('.alarm-icon img')).to_be_visible()
    card.get_by_role('button',name='Alterar ícone do alarme').click()
    picker.get_by_role('button',name='Remover ícone').click()
    expect(card.get_by_role('button',name='Adicionar ícone ao alarme')).to_be_visible()
    check('painel abre pelo topo, card edita por clique, arrasta e preserva seu ícone', True)


def check_large_page_transfer(page):
    page.evaluate("""async () => {
      const {api}=await import('/js/core/api.js');
      const {newBoard,serializeBoard,serializeDoc}=await import('/js/core/format.js');
      const W=await import('/js/core/workspace.js');
      const board=newBoard('Transferência densa');
      board.cards=[{id:'documento',type:'doc',x:120,y:90,w:300,h:160,props:{ref:'docs/dados.md'},body:'Dados'}];
      await api.writeText('transferencia/board.md',serializeBoard(board));
      for (let i=0;i<48;i++) {
        await api.writeText('transferencia/pagina-'+i+'/board.md',serializeBoard(newBoard('Página '+i)));
        await api.writeText('fora-'+i+'/board.md',serializeBoard(newBoard('Fora '+i)));
      }
      const bytes=new Uint8Array(416*1024);
      for(let i=0;i<bytes.length;i+=65536) crypto.getRandomValues(bytes.subarray(i,i+65536));
      let data='';
      for(let i=0;i<bytes.length;i+=8192) data+=String.fromCharCode(...bytes.subarray(i,i+8192));
      await api.writeText('transferencia/docs/dados.md',serializeDoc({title:'Dados',text:btoa(data)}));
      await W.openBoard(['transferencia']);
      const reads=[],lists=[],journal=[];
      const read=api.readText,list=api.list,write=api.writeText;
      api.readText=async path=>{ reads.push(path); return read(path); };
      api.list=async path=>{ lists.push(path); return list(path); };
      api.writeText=async (path,text)=>{
        if (path.startsWith('.tela/transactions/') && path.endsWith('.json')) {
          const state = JSON.parse(text);
          journal.push([state.committed, ...state.steps.map(step => step.op)]);
        }
        return write(path,text);
      };
      window.transferTrace={reads,lists,journal};
    }""")
    export = page.get_by_role('button',name='Exportar',exact=True)
    export.click()
    page.get_by_role('menuitem',name='Compartilhar página por código').click()
    share = page.get_by_role('dialog',name='Compartilhar página por código')
    field = share.get_by_role('textbox',name='Código da página')
    start = time.perf_counter()
    expect(share.get_by_role('status')).to_contain_text('Código pronto',timeout=15000)
    elapsed_export = time.perf_counter() - start
    expect(field).to_be_hidden()
    collected = page.evaluate("""() => ({
      lists:new Set(window.transferTrace.lists.filter(path=>path.startsWith('transferencia'))).size,
      foreign:window.transferTrace.reads.filter(path=>path.startsWith('fora-')).length,
      doc:window.transferTrace.reads.filter(path=>path==='transferencia/docs/dados.md').length,
    })""")
    assert collected['foreign'] == 0 and collected['lists'] == 50 and collected['doc'] == 1, collected
    with page.expect_download() as event:
        share.get_by_role('button',name='Baixar código').click()
    code = event.value.path().read_bytes()
    assert len(code) > 256 * 1024 and code.startswith(b'tela:pagina:1:')
    share.get_by_role('button',name='Fechar').click()
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard([])")
    export.click()
    page.get_by_role('menuitem',name='Importar página por código').click()
    dialog = page.get_by_role('dialog',name='Importar página por código')
    dialog.get_by_label('Arquivo do código').set_input_files({
        'name':'transferencia.tela.txt','mimeType':'text/plain','buffer':code,
    })
    expect(dialog.get_by_role('textbox',name='Código da página')).to_be_hidden()
    expect(dialog.get_by_role('status')).to_contain_text('Arquivo selecionado')
    start = time.perf_counter()
    dialog.get_by_role('button',name='Importar página',exact=True).click()
    expect(dialog).to_have_count(0,timeout=15000)
    elapsed_import = time.perf_counter() - start
    expect(page.locator('#board-tabs [aria-selected=true]')).to_have_text('Transferência densa')
    result = page.evaluate("""async () => {
      const {api}=await import('/js/core/api.js');
      const W=await import('/js/core/workspace.js');
      const children=await api.list(W.boardDir());
      return {children:children.filter(e=>e.name.startsWith('pagina-')).length,journal:window.transferTrace.journal};
    }""")
    assert result == {'children': 48, 'journal': [
        [False], [False, 'removeBatch'], [False, 'removeBatch', 'restore'], [True, 'removeBatch', 'restore'],
    ]}, result
    print(f'Pacote de {len(code):,} bytes, {result["children"]} subpáginas, {len(result["journal"])} escritas no diário, exportação {elapsed_export:.3f}s, importação {elapsed_import:.3f}s')
    check('transferência densa fica fora do editor de texto, evita leitura de páginas externas e agrupa o diário', True)
    legacy={"origin":["origem"],"files":[{"name":"pages/board.md","value":"---\ntela: 1\nkind: board\nid: b_antigo\ntitle: Código antigo\n---\n"}]}
    code="tela:pagina:1:"+base64.b64encode(gzip.compress(json.dumps(legacy).encode())).decode()
    result=page.evaluate("""async code => {
      const {api}=await import('/js/core/api.js');
      const {importPageCode}=await import('/js/page-sharing.js');
      const {storageTransaction}=await import('/js/core/storage-journal.js');
      let aborted=false;
      const controller=new AbortController();
      const validation=importPageCode(code,[],{x:300,y:400},{signal:controller.signal});
      controller.abort();
      try { await validation; } catch (error) { aborted=error.name==='AbortError'; }
      const before=await api.stat('codigo-antigo/board.md');
      const dest=await importPageCode(code,[],{x:300,y:400});
      const persisted=await api.readText(dest.join('/')+'/board.md');
      const write=api.writeText;
      api.writeText=async(path,text)=>{
        if (path==='lote-reversao/b.md') throw new Error('Falha de gravação simulada');
        if (path==='lote-reversao/a.md') await new Promise(resolve=>setTimeout(resolve,60));
        return write(path,text);
      };
      let rolledBack=false;
      try {
        await storageTransaction(tx=>tx.createAll([
          {path:'lote-reversao/a.md',text:'termina depois da falha'},
          {path:'lote-reversao/b.md',text:'erro'},
          {path:'lote-reversao/c.md',text:'grava normalmente'},
        ]));
      } catch (error) {
        rolledBack=error.message==='Falha de gravação simulada';
      } finally { api.writeText=write; }
      const missing=await Promise.all(['a','b','c'].map(k=>api.stat('lote-reversao/'+k+'.md')));
      const clean=(await api.list('.tela/transactions')).length===0;
      return [aborted, before===null, persisted.includes('Código antigo'), rolledBack, missing.every(x=>x===null),clean];
    }""",code)
    assert all(result), result
    print('OK: formato v1 anterior, cancelamento sem escrita e reversão de lote com uma escrita atrasada.')


def check_png_export(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      await W.openBoard(['png-exportacao']);
      await W.renameBoardTitle('PNG exportação');
      await W.saveSettings({showGrid:false});
      const tile=document.createElement('canvas');
      tile.width=32; tile.height=24;
      const pen=tile.getContext('2d');
      pen.fillStyle='#c73658';
      pen.fillRect(0,0,32,24);
      const src=await W.saveAsset(new File([await new Promise(resolve=>tile.toBlob(resolve))],
        'banner.png',{type:'image/png'}));
      W.addCard({id:'faixa-png',type:'banner',x:-80,y:-20,w:360,h:120,props:{src}});
      W.addCard({id:'nota-png',type:'note',x:520,y:210,w:230,h:90,body:'Outro lado da página'});
      W.commit();
    }""")
    page.wait_for_function("() => document.querySelector('[data-id=faixa-png] img')?.naturalWidth > 0")
    menu = page.get_by_role('button',name='Exportar',exact=True)

    def options():
        menu.click()
        page.get_by_role('menuitem',name='Exportar página como PNG').click()
        return page.get_by_role('dialog',name='Exportar página como PNG')

    dialog = options()
    expect(dialog.get_by_role('combobox',name='Fundo')).to_have_value('grid')
    dialog.get_by_role('button',name='Cancelar').click()
    expect(dialog).to_have_count(0)
    expect(menu).to_be_focused()

    def export(background):
        dialog = options()
        dialog.get_by_role('combobox',name='Fundo').select_option(background)
        with page.expect_download() as event:
            dialog.get_by_role('button',name='Baixar PNG').click()
        download = event.value
        assert download.suggested_filename == 'png-exportacao.png'
        data = base64.b64encode(download.path().read_bytes()).decode()
        return page.evaluate("""async (png) => {
          const image=await createImageBitmap(await (await fetch('data:image/png;base64,'+png)).blob());
          const canvas=document.createElement('canvas');
          canvas.width=image.width; canvas.height=image.height;
          const pen=canvas.getContext('2d');
          pen.drawImage(image,0,0);
          const pixel=(x,y)=>[...pen.getImageData(x,y,1,1).data];
          const corner=pixel(0,0);
          const hasDots=pen.getImageData(0,0,60,60).data.some((value,i)=>value!==corner[i%4]);
          return {size:[image.width,image.height],corner,hasDots,banner:pixel(280,190),wing:pixel(1770,190)};
        }""",data)

    grid = export('grid')
    page.evaluate("""async () => {
      const C=await import('/js/canvas.js');
      Object.assign(C.view,{x:880,y:-600,zoom:.35}); C.applyView();
    }""")
    clear = export('transparent')
    check('PNG mantém limites dos cards e recorta o banner mesmo com pan e zoom',
          grid['size'] == clear['size'] == [1804,784]
          and grid['banner'] == clear['banner'] == [199,54,88,255]
          and grid['wing'] == clear['wing'] and clear['wing'][3] == 255, (grid,clear))
    check('PNG exporta a grade escolhida ou mantém a transparência fora dos cards',
          grid['corner'][3] == 255 and grid['hasDots'] and clear['corner'][3] == 0
          and not clear['hasDots'], (grid,clear))


def check_page_sharing(page):
    page.evaluate(r"""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      await W.openBoard(['compartilhar','filha']);
      W.addCard({type:'text',body:'Conteúdo da filha'});
      W.commit();
      await W.openBoard(['compartilhar']);
      await W.renameBoardTitle('Compartilhar');
      const ref=await W.createDoc('Guia portátil');
      await W.writeDoc(W.docFullPath(ref),{title:'Guia portátil',text:'- Consulte [[/compartilhar/filha]]'});
      const art=document.createElement('canvas'); art.width=24; art.height=24;
      const pen=art.getContext('2d'); pen.fillStyle='#d2443a';pen.fillRect(0,0,24,24);
      const src=await W.saveAsset(new File([await new Promise(resolve=>art.toBlob(resolve))],'amostra.png',{type:'image/png'}));
      for (const card of [
        {id:'cor-nota',type:'note',x:-300,y:10,w:240,h:100,body:'Nota [[/compartilhar/filha]]'},
        {id:'cor-quadro',type:'frame',x:-318,y:-10,w:290,h:164,body:'Quadro'},
        {id:'midia-exportada',type:'image',x:850,y:520,w:128,h:128,props:{src}},
        {id:'guia-exportado',type:'doc',x:440,y:440,w:300,h:120,props:{ref},body:'Guia portátil'},
        {id:'filha-exportada',type:'board',x:90,y:210,w:240,h:96,props:{ref:'filha'},body:'Filha'},
        {id:'alias-exportado',type:'board',x:90,y:330,w:240,h:96,props:{target:'compartilhar/filha'},body:'Atalho da filha'},
      ]) W.addCard(card);
      W.commit();
      Object.assign(C.view,{x:405,y:40,zoom:1});C.applyView();
      C.select(['cor-nota','cor-quadro']);
    }""")
    page.get_by_role('button',name='Mais ações').click()
    page.get_by_role('menuitem',name='Cor personalizada…',exact=True).click()
    palette = page.get_by_role('dialog',name='Cor personalizada')
    palette.get_by_role('textbox',name='HEX').fill('#03a17f')
    palette.get_by_role('button',name='Aplicar cor').click()
    for card_id in ['cor-nota','cor-quadro']:
        expect(page.locator('[data-id='+card_id+']')).to_have_attribute('data-color','#03a17f')
    page.wait_for_function("() => document.querySelector('[data-id=midia-exportada] img')?.naturalWidth > 0")

    png = page.evaluate("""async () => {
      const {pageImage}=await import('/js/export-png.js');
      const {ws}=await import('/js/core/workspace.js');
      const blob=await pageImage(ws.board,document.querySelector('#world-scale'),ws.settings);
      const image=await createImageBitmap(blob);
      const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      const data=ctx.getImageData(0,0,1,1).data;
      const redPixel=ctx.getImageData((850+354+36)*2,(520+46+36)*2,1,1).data;
      return {type:blob.type,width:image.width,height:image.height,alpha:data[3],red:[...redPixel]};
    }""")
    check('PNG inclui a área inteira, fundo e imagem distante',
          png['type'] == 'image/png' and png['width'] > 2600 and png['height'] > 1400 and png['alpha'] == 255
          and png['red'] == [210,68,58,255], png)
    export = page.get_by_role('button',name='Exportar',exact=True)
    export.click()
    page.get_by_role('menuitem',name='Compartilhar página por código').click()
    share = page.get_by_role('dialog',name='Compartilhar página por código')
    field = share.get_by_role('textbox',name='Código da página')
    expect(field).to_be_visible()
    code = field.input_value()
    assert code.startswith('tela:pagina:1:')
    share.get_by_role('button',name='Fechar').click()
    page.evaluate("async ()=> (await import('/js/core/workspace.js')).openBoard([])")
    export.click()
    page.get_by_role('menuitem',name='Importar página por código').click()
    dialog = page.get_by_role('dialog',name='Importar página por código')
    input_code=dialog.get_by_role('textbox',name='Código da página')
    apply = dialog.get_by_role('button',name='Importar página',exact=True)
    input_code.fill('tela:pagina:1:invalido')
    apply.click()
    expect(dialog.get_by_role('status')).to_contain_text('inválido')
    input_code.fill(code)
    apply.click()
    expect(dialog).to_have_count(0)
    page.wait_for_function("async () => (await import('/js/core/workspace.js')).ws.path[0] === 'compartilhar-2'")
    state = page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const {api}=await import('/js/core/api.js');
      const cards=W.ws.board.cards;
      const note=cards.find(c=>c.type==='note');
      const doc=cards.find(c=>c.type==='doc');
      const image=cards.find(c=>c.type==='image');
      const alias=cards.find(c=>c.type==='board' && c.props.target);
      return {
        note:note.body,color:note.props.color,newId:note.id,doc:(await W.readDoc(W.docFullPath(doc.props.ref))).text,
        media:!!(await W.acquireBannerAsset(image.props.src)).url,
        child:(await W.resolveBoardReference(alias)).path,
        original: (await api.readText('compartilhar/board.md')).includes('[[/compartilhar/filha]]'),
      };
    }""")
    check('importação duplica a página e remapeia links, subpágina, cor e documentos',
          state['newId'] != 'cor-nota' and state['color'] == '#03a17f' and state['original'] and state['media']
          and '[[/compartilhar-2/filha]]' in state['doc'] and '[[/compartilhar-2/filha]]' in state['note']
          and state['child'] == ['compartilhar-2','filha'], state)


def check_hex_and_synced_colors(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const C=await import('/js/canvas.js');
      const O=await import('/js/core/objects.js');
      await W.openBoard(['cores-de-grupo']);
      const one=W.addCard({type:'text',x:40,y:80,w:240,h:72,body:'Texto do grupo'});
      const two=W.addCard({type:'note',x:40,y:168,w:240,h:90,body:'Nota do grupo'});
      W.commit();
      const [id]=await O.createSyncedGroup(W.ws.path,[one.id,two.id]);
      Object.assign(C.view,{x:180,y:38,zoom:1}); C.applyView();
      C.select([id]);
    }""")
    group = page.locator('#cards-layer > .card[data-type=synced]')
    background = lambda: group.evaluate("""el => {
      const context=document.createElement('canvas').getContext('2d');
      context.fillStyle=getComputedStyle(el).backgroundColor;
      context.fillRect(0,0,1,1);
      return [...context.getImageData(0,0,1,1).data];
    }""")
    original = background()
    page.locator('#sel-bar button[title=red]').click()
    expect(group).to_have_attribute('data-color','red')
    red = background()
    check('paleta muda a cor do grupo e mantém o fundo translúcido', original != red and 125 < red[3] < 200, red)
    page.get_by_role('button',name='Mais ações').click()
    page.get_by_role('menuitem',name='Cor personalizada…').click()
    palette = page.get_by_role('dialog',name='Cor personalizada')
    palette.get_by_role('textbox',name='HEX').fill('#158ea3')
    palette.get_by_role('button',name='Aplicar cor').click()
    expect(group).to_have_attribute('data-color','#158ea3')
    assert background() != red and 125 < background()[3] < 200

    page.evaluate("""() => {
      const data=new DataTransfer(); data.setData('text/plain','09a7ef');
      document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    }""")
    block=page.locator('#cards-layer > .card[data-type=hex-color]')
    expect(block.locator('code')).to_have_text('#09A7EF')
    block.locator('code').click()
    editor=block.locator('textarea')
    editor.fill('123456')
    editor.press('Enter')
    expect(block.locator('code')).to_have_text('#123456')
    page.evaluate("async () => { const W=await import('/js/core/workspace.js'); await W.flush(); }")
    page.reload()
    page.locator('#app.ready').wait_for()
    expect(group).to_have_attribute('data-color','#158ea3')
    expect(block.locator('code')).to_have_text('#123456')
    check('HEX sem # ganha o prefixo ao colar ou editar', True)


def check_board_outline(page):
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        await W.openBoard(['sumario']);
        W.addCard({ type: 'text', body: 'Texto sem entrada no sumário' });
        W.commit();
    }""")
    trigger = page.locator('#board-outline button.outline-toggle')
    panel = page.locator('#board-outline-panel')
    check('o sumário só aparece quando o board tem título ou banner', not trigger.is_visible())
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        for (const [id, x, y, level, body] of [
          ['arquivo', 80, 1330, 'h1', 'Arquivo'],
          ['pesquisa', 610, 320, 'h3', 'Abrir [[Pesquisa]]'],
          ['pendentes', 340, 320, 'h2', 'Pendentes'],
          ['projetos', 115, 90, 'h1', 'Projetos'],
        ]) W.addCard({ id, type: 'title', x, y, w: 360, h: 112, body, props: {level} });
        W.addCard({ id: 'arquivo-nota', type: 'note', x: 165, y: 1460, w: 370, h: 315, body: 'Conteúdo do arquivo' });
        W.addCard({ id: 'fim-esquerda', type: 'text', x: 165, y: 2400, w: 240, h: 72, body: 'Penúltimo' });
        W.addCard({ id: 'fim', type: 'note', x: 480, y: 2400, w: 240, h: 108, body: 'Último bloco' });
        W.commit();
    }""")
    trigger.hover()
    entries = panel.locator('.outline-title')
    check('passar o mouse abre títulos em ordem de posição com recuo por nível',
          entries.all_text_contents() == ['Projetos', 'Pendentes', 'Abrir Pesquisa', 'Arquivo']
          and entries.evaluate_all("rows => rows.map(r => getComputedStyle(r).paddingLeft)") == ['10px', '24px', '38px', '10px'])
    title = panel.get_by_role('button', name='Arquivo', exact=True)
    point = title.bounding_box()
    page.mouse.move(point['x'] + point['width'] / 2, point['y'] + point['height'] / 2, steps=8)
    def record_transition():
        page.evaluate("""async () => {
          const {bus} = await import('/js/core/bus.js');
          window.outlineFrames = [];
          window.stopOutlineFrames = bus.on('view:changed', ({x,y}) => window.outlineFrames.push([x,y]));
        }""")

    def has_intermediate_frames():
        return page.evaluate("""() => {
          window.stopOutlineFrames();
          return new Set(window.outlineFrames.map(point => JSON.stringify(point))).size > 5;
        }""")

    record_transition()
    title.click()
    page.locator('[data-id="arquivo"].flash').wait_for()

    def near_top(card_id):
        viewport = page.locator('#viewport').bounding_box()
        block = page.locator(f'.card[data-id="{card_id}"]').bounding_box()
        top = block['y'] - viewport['y']
        return 22 <= top <= viewport['height'] * .25

    viewport = page.locator('#viewport').bounding_box()
    note = page.locator('[data-id="arquivo-nota"]').bounding_box()
    check('clicar no título o enquadra na parte superior com a nota inteira abaixo',
          near_top('arquivo') and note['y'] + note['height'] < viewport['y'] + viewport['height'] and panel.is_hidden())
    check('o salto para o título continua suave com movimento reduzido', has_intermediate_frames())
    trigger.press('Enter')
    record_transition()
    panel.get_by_role('button', name='Ir ao fim').press('Enter')
    end_block = page.locator('[data-id="fim"].flash')
    end_block.wait_for()
    block = end_block.bounding_box()
    check('Ir ao fim chega ao bloco da última linha mais à direita e anima até ele',
          abs(viewport['y'] + viewport['height'] - block['y'] - block['height'] - 40) < 2
          and panel.is_hidden() and has_intermediate_frames())
    trigger.press('Enter')
    trigger.press('Tab')
    check('o sumário abre pelo teclado e permite focar seus títulos',
          entries.first.evaluate("el => el === document.activeElement"))
    page.keyboard.press('Escape')
    check('Escape fecha o sumário e devolve o foco ao botão',
          panel.is_hidden() and trigger.evaluate("el => el === document.activeElement"))
    trigger.press('Enter')
    panel.get_by_role('button', name='Ir ao início').press('Enter')
    page.locator('[data-id="projetos"].flash').wait_for()
    check('Ir ao início abre o primeiro título se o board não tem banner', near_top('projetos'))

    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const art = document.createElement('canvas');
        const image = new File([await new Promise(resolve => art.toBlob(resolve))], 'inicio.png', {type: 'image/png'});
        const src = await W.saveAsset(image);
        for (const [id, y] of [['banner-baixo', 3400], ['banner-inicio', -900]])
          W.addCard({ id, type: 'banner', x: 160, y, props: {src} });
        W.findCard('arquivo').y = 40;
        W.commit();
    }""")
    trigger.hover()
    check('o sumário acompanha uma mudança de posição do título', entries.first.inner_text() == 'Arquivo')
    record_transition()
    panel.get_by_role('button', name='Ir ao início').click()
    banner = page.locator('[data-id="banner-inicio"].flash')
    banner.wait_for()
    stage = page.locator('#viewport').bounding_box()
    banner_rect = banner.bounding_box()
    check('Ir ao início enquadra o banner no topo e no centro horizontal',
          abs(banner_rect['y'] - stage['y'] - 8) < 1
          and abs(banner_rect['x'] + banner_rect['width'] / 2 - stage['x'] - stage['width'] / 2) < 1)
    check('Ir ao início também percorre quadros intermediários com movimento reduzido',
          has_intermediate_frames())
    page.mouse.move(stage['width'] / 2, stage['y'] + stage['height'] - 90)
    page.mouse.wheel(0, -500)
    page.wait_for_timeout(80)
    check('rolar para cima respeita o limite do banner', abs(banner.bounding_box()['y'] - banner_rect['y']) < 1)
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        W.addCard({ id: 'antes-banner', type: 'title', x: 115, y: -1400, body: 'Acima do banner' });
        W.commit();
    }""")
    trigger.hover()
    panel.get_by_role('button', name='Acima do banner').click()
    page.locator('[data-id="antes-banner"].flash').wait_for()
    check('o salto explícito alcança títulos posicionados acima do banner', near_top('antes-banner'))
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        W.removeCards(['arquivo', 'pesquisa', 'pendentes', 'projetos', 'antes-banner']);
        W.commit();
    }""")
    trigger.hover()
    panel.get_by_role('button', name='Ir ao início').click()
    page.wait_for_function("""() => {
      const vp = document.querySelector('#viewport');
      const b = document.querySelector('[data-id=banner-inicio]');
      return b && Math.abs(b.getBoundingClientRect().top - vp.getBoundingClientRect().top - 8) < 1
        && !vp.classList.contains('animating-view');
    }""")
    trigger.hover()
    check('um board só com banner continua oferecendo Ir ao início',
          entries.count() == 0 and panel.get_by_role('button', name='Ir ao início').is_visible())
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        W.removeCards(['banner-baixo']);
        W.findCard('banner-inicio').type = 'image';
        W.commit('voltar para imagem');
    }""")
    page.locator('#viewport').dispatch_event('wheel', {'deltaY': -500, 'cancelable': True})
    page.evaluate('() => new Promise(requestAnimationFrame)')
    check('converter o último banner em imagem libera a rolagem para cima',
          page.locator('[data-id="banner-inicio"]').bounding_box()['y'] > banner_rect['y'] + 300)
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['sem-sumario'])")
    check('trocar de board fecha o menu e atualiza a visibilidade', trigger.is_hidden() and panel.is_hidden())
    page.emulate_media(reduced_motion='no-preference')


def check_individual_card_drag(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['arrasto-individual']);
      Object.assign(C.view, {x:0, y:0, zoom:1});
      C.applyView();
      W.addCard({type:'note', id:'primeiro', x:220, y:200, w:192, h:96, props:{contactId:'qa'}});
      W.addCard({type:'note', id:'segundo', x:220, y:296, w:192, h:96, props:{contactId:'qa'}});
      W.commit();
    }""")
    first = page.locator('#cards-layer > [data-id=primeiro]')
    second = page.locator('#cards-layer > [data-id=segundo]')

    def drag():
        box = first.bounding_box()
        page.mouse.move(box['x'] + 20, box['y'] + 25)
        page.mouse.down()
        page.mouse.move(box['x'] + 164, box['y'] + 25, steps=8)
        page.mouse.up()

    initial_x = second.bounding_box()['x']
    drag()
    assert second.bounding_box()['x'] > initial_x
    multi_x = second.bounding_box()['x']
    first_x = first.bounding_box()['x']
    second.click(position={'x':20, 'y':25}, modifiers=['Shift'])
    expect(second).to_have_class(re.compile(r'\bselected\b'))
    page.keyboard.down('Shift')
    try:
        drag()
    finally:
        page.keyboard.up('Shift')
    assert first.bounding_box()['x'] > first_x and second.bounding_box()['x'] == multi_x
    expect(second).not_to_have_class(re.compile(r'\bselected\b'))


def check_block_groups(page):
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        await W.openBoard(['blocos-origem']);
        Object.assign(C.view, {x: 0, y: 0, zoom: 1});
        C.applyView();
        const canvas = document.createElement('canvas');
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const src = await W.saveAsset(new File([blob], 'compartilhada.png', {type: 'image/png'}));
        W.addCard({id: 'grupo-texto', type: 'text', x: 168, y: 96, w: 240, h: 84, body: 'Texto compartilhado'});
        W.addCard({id: 'grupo-tarefa', type: 'todo', x: 168, y: 240, w: 240, h: 84, body: 'Tarefa compartilhada'});
        W.addCard({id: 'grupo-imagem', type: 'image', x: 470, y: 96, w: 144, h: 96, props: {src}});
        W.addCard({id: 'grupo-seta', type: 'arrow', props: {from: 'grupo-texto', to: 'grupo-tarefa'}});
        W.commit();
    }""")
    text = page.locator('.card[data-id="grupo-texto"]')
    task = page.locator('.card[data-id="grupo-tarefa"]')
    media = page.locator('.card[data-id="grupo-imagem"]')
    text.click(position={'x': 120, 'y': 65})
    task.click(position={'x': 110, 'y': 36}, modifiers=['Shift'])
    media.click(modifiers=['Shift'])
    text.click(button='right')
    page.get_by_role('menuitem', name='Agrupar blocos', exact=True).click()
    check('Shift e Agrupar blocos criam um grupo visual persistente',
          page.locator('.canvas-group.selected').count() == 1
          and len(set(re.findall(r'groupId=(grupo_\w+)', board_cards(page, 'blocos-origem/board.md')))) == 1)
    page.mouse.click(785, 180)
    text.click(position={'x': 120, 'y': 65})
    check('um clique em um membro seleciona todo o grupo', page.locator('.card.selected').count() == 3)
    text_before, task_before = text.bounding_box(), task.bounding_box()
    page.keyboard.down('Alt')
    page.mouse.move(text_before['x'] + 120, text_before['y'] + 40)
    page.mouse.down()
    page.mouse.move(text_before['x'] + 172, text_before['y'] + 72, steps=6)
    page.mouse.up()
    page.keyboard.up('Alt')
    check('arrastar um grupo preserva a distância entre os blocos',
          abs(text.bounding_box()['x'] - text_before['x'] - 52) < 1
          and abs(task.bounding_box()['x'] - task_before['x'] - 52) < 1)
    page.keyboard.press('Control+d')
    check('duplicar um grupo cria uma segunda seleção independente',
          page.locator('.canvas-group').count() == 2 and page.locator('.card.selected').count() == 3)
    page.keyboard.press('Control+z')
    text.click(button='right')
    page.get_by_role('menuitem', name='Desagrupar blocos', exact=True).click()
    check('desagrupar mantém todos os blocos no canvas',
          page.locator('.canvas-group').count() == 0 and page.locator('#cards-layer > .card').count() == 3)
    page.keyboard.press('Control+c')
    text.click(button='right')
    page.get_by_role('menuitem', name='Criar grupo sincronizado', exact=True).click()
    group = page.locator('#cards-layer > .card[data-type="synced"]')
    group.locator('.synced-member .txt').wait_for()
    group.locator('.synced-member img').wait_for()
    check('grupo sincronizado mostra os blocos, a imagem e a seta do original',
          group.count() == 1 and group.locator('.synced-member').count() == 3
          and group.locator('.synced-lines .line').count() == 1)
    edit_bar = page.locator('.synced-editor-bar')
    tabs = page.locator('#board-tabs [role=tab]')
    count = tabs.count()

    def edit(instance):
        instance.locator('.synced-header').hover()
        instance.get_by_role('button', name='Editar blocos').click()
        edit_bar.wait_for()
        expect(tabs).to_have_count(count)
        expect(page.locator('#save-state')).to_have_attribute('title', 'Rascunho do grupo sincronizado')
        expect(page.locator('#board-tabs [aria-selected=true]')).to_have_text(re.compile('Blocos-|blocos-'))
        return page.locator('#cards-layer > .card[data-id="grupo-texto"]')

    page.mouse.click(780, 190)
    expect(group.locator('.synced-edit')).to_have_css('opacity', '0')
    group.locator('.synced-header').click(position={'x': 25, 'y': 15})
    page.mouse.move(780, 190)
    expect(group.locator('.synced-edit')).to_have_css('opacity', '1')
    draft_text = edit(group)
    draft_text.locator('.txt').dblclick()
    draft_text.locator('textarea').fill('Editado na origem')
    edit_bar.get_by_role('button', name='Aplicar').click()
    expect(group.locator('.synced-member .txt')).to_have_text('Editado na origem')
    group.locator('.synced-header').click(button='right', position={'x': 90, 'y': 16})
    page.get_by_role('menuitem', name='Copiar referência').click()
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['blocos-destino'])")
    count = tabs.count()
    page.keyboard.press('Control+v')
    expect(group.locator('.synced-member .txt')).to_have_text('Editado na origem')
    draft_text = edit(group)
    page.locator('#cards-layer > .card[data-id="grupo-tarefa"] .check').click()
    edit_bar.get_by_role('button', name='Aplicar').click()
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['blocos-origem'])")
    group.locator('.synced-member .check.on').wait_for()
    check('Aplicar propaga a tarefa marcada para a origem', group.locator('.synced-member .check.on').count() == 1)
    page.keyboard.press('Control+v')
    group.nth(1).locator('.synced-member .txt').wait_for()
    draft_text = edit(group.first)
    draft_text.locator('.txt').dblclick()
    draft_text.locator('textarea').fill('Rascunho descartado')
    draft_text.locator('textarea').press('Control+Enter')
    saved = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      await W.flush();
      return api.readText(W.boardFile());
    }""")
    check('o salvamento automático não grava o rascunho', 'Rascunho descartado' not in saved)
    edit_bar.get_by_role('button', name='Cancelar').click()
    expect(group.locator('.synced-member .txt')).to_have_text(['Editado na origem'] * 2)
    draft_text = edit(group.first)
    draft_text.locator('.txt').dblclick()
    draft_text.locator('textarea').fill('Ao vivo em dois grupos')
    draft_text.locator('textarea').press('Control+Enter')
    page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        W.addCard({type: 'title', x: 0, y: 276, body: 'Título inserido no grupo', props: {level: 'h3'}});
        W.commit();
    }""")
    edit_bar.get_by_role('button', name='Aplicar').press('Enter')
    expect(group.locator('.synced-member .txt')).to_have_text(['Ao vivo em dois grupos'] * 2)
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['blocos-destino'])")
    group.locator('.synced-member h3').wait_for()
    check('Editar blocos permite inserir conteúdo que aparece nas referências',
          group.locator('.synced-member h3').inner_text() == 'Título inserido no grupo')
    page.locator('#board-outline button.outline-toggle').hover()
    page.locator('#board-outline-panel').get_by_role('button', name='Título inserido no grupo').click()
    title = group.locator('.synced-member[data-type="title"]')
    group.locator('.synced-member.flash').wait_for()
    check('o sumário também navega para títulos de um grupo sincronizado', 'flash' in title.get_attribute('class'))
    page.reload()
    page.wait_for_selector('#app.ready')
    group.locator('.synced-member h3').wait_for()
    check('reabrir o app restaura a referência com conteúdo, imagem e edição mais recente',
          group.locator('.synced-member .txt').inner_text() == 'Ao vivo em dois grupos'
          and group.locator('.synced-member img').is_visible()
          and group.locator('.synced-member .check.on').count() == 1)
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['blocos-origem'])")
    page.keyboard.press('Control+a')
    page.keyboard.press('Delete')
    page.wait_for_function("() => !document.querySelector('#cards-layer > .card[data-type=synced]')")
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['blocos-destino'])")
    group.locator('.synced-member .txt').wait_for()
    check('remover as referências na origem mantém o grupo disponível na outra pasta',
          group.locator('.synced-member .txt').inner_text() == 'Ao vivo em dois grupos')
    group.locator('.synced-header').click(position={'x': 30, 'y': 14})
    page.keyboard.press('Control+d')
    group.nth(1).locator('.synced-member .txt').wait_for()
    group.nth(1).locator('.synced-header').click(button='right', position={'x': 30, 'y': 14})
    page.get_by_role('menuitem', name='Desfazer sincronização', exact=True).click()
    local_text = page.locator('#cards-layer > .card[data-type="text"] .txt')
    local_text.wait_for()
    page.locator('#cards-layer > .card[data-type="image"] img').wait_for()
    check('desfazer sincronização materializa os blocos, a imagem e a seta como cards locais',
          group.count() == 1 and local_text.inner_text() == 'Ao vivo em dois grupos'
          and page.locator('#cards-layer > .card[data-type="image"] img').is_visible()
          and page.locator('#arrows [data-arrow]').count() == 1)
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      W.findCard('grupo-texto').body = 'Somente na cópia local';
      W.commit();
    }""")
    check('editar um bloco desvinculado preserva o conteúdo da outra referência',
          local_text.inner_text() == 'Somente na cópia local'
          and group.locator('.synced-member .txt').inner_text() == 'Ao vivo em dois grupos')
    page.keyboard.press('Control+z')
    page.keyboard.press('Control+z')
    group.nth(1).locator('.synced-member .txt').wait_for()
    check('Ctrl+Z restaura a referência depois de desfazer a sincronização', group.count() == 2)


    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const C = await import('/js/canvas.js');
      await W.openBoard(['quadros']);
      Object.assign(C.view, {x: 0, y: 0, zoom: 1});
      C.applyView();
      W.addCard({id: 'quadro-sync', type: 'frame', x: 120, y: 90, w: 380, h: 245, body: 'Projeto'});
      W.addCard({id: 'interior', type: 'text', x: 150, y: 151, w: 240, h: 72, body: 'Dentro do quadro'});
      W.addCard({id: 'exterior', type: 'text', x: 560, y: 150, w: 220, h: 72, body: 'Fora do quadro'});
      W.commit();
    }""")
    page.locator('#cards-layer > [data-id="quadro-sync"]').click(button='right', position={'x': 25, 'y': 25})
    page.get_by_role('menuitem', name='Gerar referência sincronizada').click()
    expect(group.locator('.synced-member .txt')).to_have_text('Dentro do quadro')
    expect(group.locator('.synced-member .frame-title')).to_have_text('Projeto')
    expect(page.locator('#cards-layer > [data-id="exterior"]')).to_be_visible()
    page.evaluate("async () => (await import('/js/core/workspace.js')).openBoard(['destino-do-quadro'])")
    page.keyboard.press('Control+v')
    expect(group.locator('.synced-member .txt')).to_have_text('Dentro do quadro')
    expect(group.locator('.synced-member .frame-title')).to_have_text('Projeto')


def seed_startup_session(page):
    return page.evaluate("""async () => {
        const W = await import('/js/core/workspace.js');
        const C = await import('/js/canvas.js');
        const {api} = await import('/js/core/api.js');
        await W.openBoard(['central-inicial']);
        for (const [id, x, y] of [
          ['centro-a', 120, 120], ['centro-b', 300, 200], ['centro-c', 160, 320],
          ['distante-a', 5200, 3800], ['distante-b', -4900, -4200],
        ]) W.addCard({ id, type: 'text', x, y, w: 160, h: 80, body: id });
        W.commit();
        await W.openBoard(['aba-fechada-inicial']);
        await W.openBoard(['banner-inicial']);
        const canvas = document.createElement('canvas');
        const image = new File([await new Promise(resolve => canvas.toBlob(resolve))], 'banner-inicial.png', {type: 'image/png'});
        const src = await W.saveAsset(image);
        W.addCard({id: 'banner-novo', type: 'banner', x: -880, y: -530, w: 300, h: 180, props: {src}});
        W.addCard({id: 'banner-baixo', type: 'banner', x: 400, y: 1500, w: 300, h: 180, props: {src}});
        W.commit();
        await W.closeBoardTab(['aba-fechada-inicial']);
        Object.assign(C.view, {x: -1300, y: 870, zoom: .4});
        C.applyView();
        await W.flush();
        return { tabs: W.ws.tabs.map(t => t.title), saved: JSON.parse(await api.readText('.tela-session.json')) };
    }""")


def check_startup_banner(page, tabs):
    bar = page.get_by_role('tablist', name='Abas de páginas')
    check('a sessão restaura a ordem de abas e a última aba ativa',
          bar.get_by_role('tab').all_text_contents() == tabs
          and bar.get_by_role('tab', name='banner-inicial', exact=True).get_attribute('aria-selected') == 'true'
          and bar.get_by_role('tab', name='aba-fechada-inicial', exact=True).count() == 0)
    stage = page.locator('#viewport').bounding_box()
    banner = page.locator('[data-id="banner-novo"]').bounding_box()
    check('a abertura descarta o zoom anterior e mostra o banner mais alto no topo a 100%',
          banner['width'] == 300 and abs(banner['y'] - stage['y'] - 8) < 1
          and abs(banner['x'] + banner['width'] / 2 - stage['x'] - stage['width'] / 2) < 1)


def check_startup_cluster(page):
    stage = page.locator('#viewport').bounding_box()
    boxes = [page.locator(f'[data-id="centro-{letter}"]').bounding_box() for letter in 'abc']
    center_x = (min(b['x'] for b in boxes) + max(b['x'] + b['width'] for b in boxes)) / 2
    center_y = (min(b['y'] for b in boxes) + max(b['y'] + b['height'] for b in boxes)) / 2
    check('sem banner, a abertura centraliza o conjunto principal em 100%',
          all(b['width'] == 160 for b in boxes)
          and abs(center_x - stage['x'] - stage['width'] / 2) < 1
          and abs(center_y - stage['y'] - stage['height'] / 2) < 1
          and page.locator('[data-id="distante-a"]').bounding_box()['x'] > stage['width'])


def check_startup_session(page):
    state = seed_startup_session(page)
    check('abrir e fechar abas grava a sessão imediatamente no workspace',
          state['saved']['active'] == ['banner-inicial']
          and ['central-inicial'] in state['saved']['paths']
          and ['aba-fechada-inicial'] not in state['saved']['paths'])
    page.evaluate("""async () => {
        const {ws, boardDir} = await import('/js/core/workspace.js');
        localStorage.removeItem('tela:tabs:v1:' + ws.root);
        localStorage.setItem('tela:view:' + ws.root + '|' + boardDir(), '{"x":600,"y":400,"zoom":0.4}');
    }""")
    page.reload()
    page.wait_for_selector('#app.ready')
    check_startup_banner(page, state['tabs'])
    page.get_by_role('tab', name='central-inicial', exact=True).click()
    page.wait_for_function("""() => {
      const files = JSON.parse(localStorage.getItem('tela:vfs:v1') || '{}');
      return JSON.parse(files['.tela-session.json']?.c || '{}').active?.join('/') === 'central-inicial';
    }""")
    page.reload()
    page.wait_for_selector('#app.ready')
    check_startup_cluster(page)


def check_fast_tab_switches(page):
    result = page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const { bus } = await import('/js/core/bus.js');
      const { api } = await import('/js/core/api.js');
      const work = ['troca-rapida', 'projeto'];
      const other = ['troca-rapida', 'arquivo'];
      await W.openBoard(['troca-rapida']);
      await W.openBoard(work);
      const canvas = document.createElement('canvas');
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      const src = await W.saveAsset(new File([blob], 'previa.png', { type: 'image/png' }));
      W.addCard({ id: 'alternar-img', type: 'image', x: 90, y: 100, props: { src } });
      W.addCard({ id: 'alternar-nota', type: 'note', x: 390, y: 100, body: 'Nota antes da edição' });
      W.commit();
      const image = document.querySelector('[data-id=alternar-img] img');
      const note = document.querySelector('[data-id=alternar-nota]');
      await new Promise((resolve, reject) => {
        if (image.naturalWidth) resolve();
        else { image.addEventListener('load', resolve, { once: true }); image.addEventListener('error', reject, { once: true }); }
      });
      await image.decode();
      await new Promise(requestAnimationFrame);
      await W.openBoard(other);
      const tab = document.querySelector('#board-tabs [title="projeto · troca-rapida/projeto/"]');
      const oldFile = await api.readText(W.boardFile(work));
      await api.writeText(W.boardFile(work), oldFile.replace('Nota antes da edição', 'Nota alterada no disco'));
      const original = api.writeTabSession;
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      api.writeTabSession = async (...args) => { await gate; return original(...args); };
      const waitForOpen = (path) => new Promise(resolve => {
        const off = bus.on('board:opened', () => {
          if (W.boardDir() !== W.boardDir(path)) return;
          off();
          resolve();
        });
      });
      let timeout;
      try {
        const appeared = waitForOpen(work);
        const first = W.openBoard(work);
        await appeared;
        const stillMounted = document.querySelector('[data-id=alternar-img] img') === image && !image.hidden;
        const editVisible = document.querySelector('[data-id=alternar-nota]') === note
          && note.textContent.includes('Nota alterada no disco');
        const tabReused = tab === document.querySelector('#board-tabs [title="projeto · troca-rapida/projeto/"]');
        const nextView = waitForOpen(other);
        const second = W.openBoard(other);
        const noDiskWait = await Promise.race([nextView.then(() => true),
          new Promise(resolve => { timeout = setTimeout(() => resolve(false), 800); })]);
        release();
        await Promise.all([first, second]);
        const saved = JSON.parse(await api.readText('.tela-session.json'));
        await W.closeBoardTab(work);
        await W.openBoard(work);
        const released = document.querySelector('[data-id=alternar-img] img') !== image;
        return { stillMounted, editVisible, tabReused, noDiskWait, saved: saved.active.join('/') === other.join('/'), released };
      } finally {
        api.writeTabSession = original;
        clearTimeout(timeout);
        release();
      }
    }""")
    check('voltar a uma aba mantém a imagem carregada e o botão da aba', result['stillMounted'] and result['tabReused'], result)
    check('a aba reaproveitada incorpora alterações no board feitas fora dela', result['editVisible'])
    check('trocas rápidas exibem o próximo board antes de a sessão anterior terminar de gravar',
          result['noDiskWait'] and result['saved'])
    check('fechar a aba libera os cards previamente montados', result['released'])


def run():
    with open_page() as page:
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

        page.goto(APP_URL); page.wait_for_selector('#app.ready', timeout=8000)
        page.wait_for_function("() => 'workspace.md' in JSON.parse(localStorage.getItem('tela:vfs:v1') || '{}')")
        check('app inicia sem erros', not errors, errors)
        check('workspace.md criado', 'workspace.md' in vfs(page))
        check('boas-vindas semeadas (2 cards)', page.locator('.card').count() == 2)
        check('barra inclui Bookmark e Salvar formato',
              page.locator('#toolbar [data-tool="bookmark"]').count() == 1
              and page.locator('#toolbar [data-tool="scratchpad"]').count() == 1)
        check('breadcrumb mostra "Meu canvas"', 'Meu canvas' in page.locator('.crumbs').inner_text())
        tabs = page.get_by_role('tablist', name='Abas de páginas').get_by_role('tab')
        check('workspace novo começa com a aba do board raiz', tabs.all_text_contents() == ['Meu canvas'])
        check('status Salvo', page.locator('#save-state .dot').get_attribute('data-state') == 'saved')

        # --- botão direito move a vista; botão esquerdo seleciona
        welcome = page.locator('.card[data-type="text"]').first
        welcome.click()
        before = welcome.bounding_box()
        saved_board = vfs(page)['board.md']['c']
        page.mouse.move(900, 500); page.mouse.down(button='right')
        page.mouse.move(970, 540, steps=5); page.mouse.up(button='right')
        after = welcome.bounding_box()
        check('arrastar o fundo com o botão direito move a vista',
              after['x'] - before['x'] == 70 and after['y'] - before['y'] == 40)
        check('mover a vista preserva a seleção e o board.md',
              welcome.evaluate("el => el.classList.contains('selected')") and board_cards(page) == saved_board)
        page.mouse.down(button='right'); page.mouse.move(900, 500, steps=5); page.mouse.up(button='right')
        page.mouse.click(900, 500)
        check('clique no fundo limpa a seleção', page.locator('.card.selected').count() == 0)
        page.mouse.move(before['x'] - 15, before['y'] - 15); page.mouse.down()
        page.mouse.move(before['x'] + 30, before['y'] + 20, steps=5); page.mouse.up()
        check('arrastar o fundo com o botão esquerdo seleciona sem mover a vista',
              welcome.evaluate("el => el.classList.contains('selected')") and welcome.bounding_box() == before)
        page.mouse.click(900, 500)

        # --- duplo clique cria nota
        n0 = page.locator('.card').count()
        page.mouse.dblclick(700, 120); page.wait_for_selector('.card-editor')
        page.keyboard.type('ideia **rápida**'); page.keyboard.press('Escape')
        time.sleep(0.2)
        check('duplo clique cria nota', page.locator('.card').count() == n0 + 1)
        check('markdown renderizado (negrito)', page.locator('.card strong', has_text='rápida').count() == 1)
        txt = board_cards(page)
        check('nota salva no board.md', 'ideia **rápida**' in txt and '::: card' in txt)

        # --- ferramenta Texto por atalho + arrastar
        page.mouse.click(900, 500)  # foco no canvas vazio
        page.keyboard.press('t'); page.mouse.click(700, 300); page.wait_for_selector('.card-editor')
        page.keyboard.type('tasks'); page.keyboard.press('Escape'); time.sleep(.2)
        check('atalho T cria texto', page.locator('.card[data-type="text"]', has_text='tasks').count() == 1)
        check('ferramenta volta a selecionar', page.locator('.tool.on').get_attribute('data-tool') == 'select')

        # --- tarefas pela barra
        page.click('.tool[data-tool="todo"]'); page.mouse.click(700, 380); page.wait_for_selector('.card-editor')
        page.keyboard.type('criar meu app pkms // zettelkasten'); page.keyboard.press('Escape'); time.sleep(.2)
        check('tarefa criada', page.locator('.card[data-type="todo"]').count() == 1)
        page.locator('.card[data-type="todo"] .check').click(); time.sleep(.2)
        check('checkbox marca tarefa', 'checked=true' in board_cards(page))

        # --- arrastar com snap
        card = page.locator('.card[data-type="text"]').first
        bb = card.bounding_box()
        page.mouse.move(bb['x'] + 20, bb['y'] + 10); page.mouse.down(); page.mouse.move(bb['x'] + 130, bb['y'] + 75, steps=6); page.mouse.up(); time.sleep(.5)
        t = board_cards(page)
        m = re.search(r'type=text x=(-?\d+) y=(-?\d+)', t)
        check('arrastar move card e alinha à grade 24', bool(m) and int(m.group(1)) % 24 == 0 and int(m.group(2)) % 24 == 0, m.groups() if m else t[:200])

        # --- desfazer / refazer
        before = page.locator('.card').count()
        page.keyboard.press('Control+z'); time.sleep(.2)
        check('Ctrl+Z desfaz o movimento', re.search(r'type=text x=(-?\d+)', board_cards(page)).group(1) != m.group(1))
        page.keyboard.press('Control+Shift+z'); time.sleep(.2)
        check('Ctrl+Shift+Z refaz', re.search(r'type=text x=(-?\d+)', board_cards(page)).group(1) == m.group(1))

        # --- redimensionar
        todo = page.locator('.card[data-type="todo"]'); todo.click(position={'x': 120, 'y': 60})
        tb = todo.bounding_box(); h0 = tb['height']
        page.mouse.move(tb['x'] + tb['width'] - 6, tb['y'] + tb['height'] - 6); page.mouse.down()
        page.mouse.move(tb['x'] + tb['width'] + 40, tb['y'] + tb['height'] + 50, steps=5); page.mouse.up(); time.sleep(.4)
        check('redimensionar aumenta o card', todo.bounding_box()['height'] > h0)

        # --- cor pela barra flutuante
        todo.click(position={'x': 120, 'y': 60}); page.wait_for_selector('#sel-bar:not(.hidden)')
        page.click('#sel-bar .sb-dot[data-c="green"]'); time.sleep(.3)
        check('cor aplicada', 'color=green' in board_cards(page))

        # --- seta entre dois cards
        page.click('.tool[data-tool="arrow"]')
        a = page.locator('.card[data-type="text"]').first.bounding_box(); c = todo.bounding_box()
        page.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 2); page.mouse.down()
        page.mouse.move(c['x'] + c['width'] / 2, c['y'] + c['height'] / 2, steps=8); page.mouse.up(); time.sleep(.5)
        check('seta criada e desenhada', page.locator('#arrows .arrow').count() == 1 and 'type=arrow' in board_cards(page))

        # --- desenho livre
        page.locator('.tool[data-more-tools]').click()
        page.get_by_role('menuitem', name='Desenhar (P)').click()
        page.mouse.move(300, 560); page.mouse.down()
        for i in range(25): page.mouse.move(300 + i * 6, 560 + (i % 5) * 4)
        page.mouse.up(); time.sleep(.5)
        check('desenho livre vira card draw', page.locator('.card[data-type="draw"] path.ink').count() == 1 and 'type=draw' in board_cards(page))
        page.keyboard.press('Escape')

        # --- board filho: criar, abrir, voltar
        page.click('.tool[data-tool="board"]'); page.mouse.click(420, 420); page.wait_for_selector('.card-editor')
        page.keyboard.press('Control+a'); page.keyboard.type('tarefas'); page.keyboard.press('Escape'); time.sleep(.6)
        check('board filho criado como pasta com board.md', 'tarefas/board.md' in vfs(page))
        folder = page.locator('.card[data-type="board"]')
        check('criar pela ferramenta Página sorteia uma cor da paleta e usa borda contínua',
              folder.evaluate("""async el => {
                const { PAGE_BORDER_COLORS } = await import('/js/core/page-border.js');
                const W = await import('/js/core/workspace.js');
                return getComputedStyle(el).borderTopStyle === 'solid'
                  && PAGE_BORDER_COLORS.some(({ value }) => value === W.findCard(el.dataset.id).props.borderColor);
              }"""))
        folder.click()
        page.get_by_role('button', name='Borda', exact=True).click()
        color = page.get_by_role('group', name='Cor da borda')
        swatches = color.get_by_role('group', name='Cores predefinidas')
        swatches.get_by_role('button', name='Turquesa').click()
        check('o preset atualiza os campos do seletor de cor',
              swatches.get_by_role('button').count() == 12
              and swatches.get_by_role('button', name='Turquesa').get_attribute('aria-pressed') == 'true'
              and color.get_by_role('textbox', name='HEX').input_value() == '#3fb5aa')
        page.get_by_label('Estilo', exact=True).select_option('dashed')
        page.get_by_role('button', name='Aplicar', exact=True).click()
        page.locator('.modal-back').wait_for(state='hidden')
        check('salvar borda atualiza a cor e o estilo no Markdown',
              'borderColor=#3fb5aa' in board_cards(page) and 'borderStyle=dashed' in vfs(page)['board.md']['c'])
        folder.dblclick(); time.sleep(.7)
        check('abrir board mostra breadcrumb', 'tarefas' in page.locator('.crumbs .current').inner_text() and page.locator('.crumb-sep').count() == 1)
        check('board filho abre outra aba e mantém o board raiz',
              tabs.all_text_contents() == ['Meu canvas', 'tarefas'] and tabs.nth(1).get_attribute('aria-selected') == 'true')
        check('board filho começa vazio', page.locator('.card').count() == 0)
        page.mouse.dblclick(600, 300); page.wait_for_selector('.card-editor'); page.keyboard.type('dentro da pasta'); page.keyboard.press('Escape'); time.sleep(.6)
        check('conteúdo salvo em tarefas/board.md', 'dentro da pasta' in board_cards(page, 'tarefas/board.md'))
        page.reload(); page.wait_for_selector('#app.ready')
        check('recarregar restaura as abas na ordem e a aba ativa',
              tabs.all_text_contents() == ['Meu canvas', 'tarefas'] and tabs.nth(1).get_attribute('aria-selected') == 'true')
        page.locator('.crumb', has_text='Meu canvas').click(); time.sleep(.6)
        check('voltar pelo breadcrumb seleciona a aba existente', folder.count() == 1 and tabs.count() == 2)
        check('borda personalizada continua visível após recarregar',
              folder.evaluate("el => getComputedStyle(el).borderTopStyle + ' ' + getComputedStyle(el).borderTopColor") == 'dashed rgb(63, 181, 170)')
        folder.dblclick(); tabs.nth(1).wait_for()
        page.wait_for_function("document.querySelector('#board-tab-1').getAttribute('aria-selected') === 'true'")
        check('reabrir um board já visível reaproveita sua aba', tabs.count() == 2)
        page.get_by_role('button', name='Fechar aba Meu canvas').click()
        page.wait_for_function("document.querySelectorAll('#board-tabs [role=tab]').length === 1")
        page.get_by_role('button', name='Fechar aba tarefas').click()
        page.get_by_role('tab', name='Meu canvas', exact=True).wait_for()
        page.reload(); page.wait_for_selector('#app.ready')
        check('aba fechada permanece fechada após recarregar', tabs.all_text_contents() == ['Meu canvas'])

        # --- documento no canvas
        page.click('.tool[data-tool="doc"]')
        page.mouse.click(120, 520)
        page.get_by_role('button', name='Criar tópico novo').click()
        doc_card = page.locator('.card[data-type="doc"]')
        name = doc_card.get_by_role('textbox', name='Título do bloco Tópicos')
        expect(name).to_be_focused()
        name.fill('Ideias')
        name.press('Enter')
        doc_card.get_by_role('button', name='Escrever novo tópico').click()
        topic = doc_card.get_by_role('textbox', name='Editar tópico')
        topic.fill('Texto **forte**')
        topic.press('Escape')
        expect(doc_card.locator('.outline-topic-preview strong')).to_have_text('forte')
        page.evaluate("async () => { const W = await import('/js/core/workspace.js'); await W.flushBoardTasks(); await W.flush(); }")
        topic_file = doc_card.evaluate('''async (el) => {
          const W = await import('/js/core/workspace.js');
          return W.topicFile(W.findCard(el.dataset.id).props.topicId);
        }''')
        page.wait_for_function('''file => {
          const files = JSON.parse(localStorage.getItem('tela:vfs:v1') || '{}');
          return files[file]?.c.includes('- Texto **forte**');
        }''', arg=topic_file, timeout=8000)
        check('o documento em tópicos é salvo como Markdown',
              '- Texto **forte**' in vfs(page).get(topic_file, {}).get('c', ''),
              repr(vfs(page).get(topic_file, {}).get('c', '')))

        # --- busca
        page.keyboard.press('Control+k'); page.wait_for_selector('.search input'); page.fill('.search input', 'forte'); time.sleep(.6)
        check('busca acha texto em documento', page.locator('.result').count() >= 1)
        page.keyboard.press('Escape'); time.sleep(.2)

        # --- persistência após reload
        n_before = page.locator('.card').count()
        page.reload(); page.wait_for_selector('#app.ready'); time.sleep(.5)
        check('reload mantém os cards', page.locator('.card').count() == n_before, (n_before, page.locator('.card').count()))

        # --- log em .md
        time.sleep(.8)
        logs = [k for k in vfs(page) if k.startswith('logs/')]
        check('log do dia gravado em logs/*.md', len(logs) == 1 and 'kind: log' in vfs(page)[logs[0]]['c'] and 'board criado' in vfs(page)[logs[0]]['c'], logs)

        # --- tema claro
        page.keyboard.press('Control+,'); page.wait_for_selector('.settings')
        page.get_by_role('button', name='Aparência', exact=True).click()
        page.get_by_role('button', name='Claro', exact=True).click(); time.sleep(.3)
        check('tema claro aplicado', page.evaluate("document.documentElement.dataset.theme") == 'light')
        page.screenshot(path=SCREENSHOTS / 'light.png')
        page.get_by_role('button', name='Escuro', exact=True).click(); page.keyboard.press('Escape')

        check_snapping(page)
        check_vertical_insertion(page)
        check_tab_actions(page)
        check_tab_stacks(page)
        check('nenhum erro de console/JS durante todo o teste', not [e for e in errors if 'boom' not in e and 'plugin' not in e.lower()], errors)

    # Cada grupo recebe um workspace em memória próprio. Só os cenários que
    # validam a continuação do mesmo fluxo compartilham o canvas.
    for scenarios in (
        (check_stacked_tab_context,),
        (check_tab_dragging,),
        (check_tall_stack,),
        (check_stack_dividers,),
        (check_tab_and_frame_colors,),
        (check_header_layout,),
        (check_workspace_rename,),
        (check_visit_navigation,),
        (check_space_copy,),
        (check_objects,),
        (check_workspace_screens_and_trash_policy,),
        (check_inline_emoji,),
        (check_large_note_layout,),
        (check_ctrl_wheel_zoom,),
        (check_note_shortcuts_and_zoom,),
        (check_note_list_layout,),
        (check_text_and_note_lists,),
        (check_text_format_and_shapes,),
        (check_line_tools,),
        (check_direct_text_editing,),
        (check_selection_toolbar_alignment,),
        (check_visual_editor_source,),
        (check_card_conversion, check_lock_and_crop),
        (check_board_outline,),
        (check_document_outline, check_document_format),
        (check_document_blocks,),
        (check_document_polish,),
        (check_code_block,),
        (check_page_sharing,),
        (check_png_export,),
        (check_hex_and_synced_colors,),
        (check_block_groups,),
        (check_startup_session,),
        (check_fast_tab_switches,),
        (check_backlinks_and_search_filters,),
        (check_bookmarks,),
        (check_bookmark_offline,),
        (check_frame_title,),
        (check_animated_banners,),
        (check_media_during_navigation,),
        (check_space_icon_packs,),
        (check_banner_menu,),
        (check_banner_colors,),
        (check_page_suggestions,),
        (check_media_and_recovery,),
        (check_mcp_notice,),
        (check_right_pan_with_clipboard,),
        (check_pan_frame_batching,),
        (check_databases,),
        (check_item_menus,),
        (check_gallery_and_title_centering,),
        (check_quote_block,),
    ):
        with open_page() as page:
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(APP_URL)
            page.locator('#app.ready').wait_for()
            for scenario in scenarios:
                scenario(page)
            check('nenhum erro de JS em ' + scenarios[-1].__name__, not errors, errors)


if __name__ == '__main__':
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_plugin_trust(page)
    run()
    for scenario in (check_synced_spaces, check_copy_title, check_copy_markdown, check_metadata, check_contact_blocks, check_save_revision, check_rename_revision, check_trash_management, check_trash_retention, check_point_graph, check_graph_presentation, check_dense_graph, check_graph_transitions, check_settings_navigation, check_framed_image, check_spell_browser, check_workspace_audio, check_individual_card_drag, check_scratchpad, check_presets):
        with open_page() as page:
            page.goto(APP_URL)
            page.locator('#app.ready').wait_for()
            scenario(page)
    for scenario in (check_sidebar_motion, check_workspace_activity, check_optional_alarm_parts,
                     check_alarm_icons_and_click, check_favorite_order):
        with open_page() as page:
            if scenario is check_workspace_activity:
                page.clock.install()
            page.goto(APP_URL)
            page.locator('#app.ready').wait_for()
            scenario(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_large_page_transfer(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_code_sizes_case_and_image_clipboard(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_tables(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_scroll_dots(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_topic_styles(page)
    with open_page() as page:
        page.goto(APP_URL)
        page.locator('#app.ready').wait_for()
        check_appearance(page)
    print(f'\n{passed} ok, {len(fails)} falhas')
    if fails:
        print('Falhas:', fails)
        sys.exit(1)
