"""Exercise the desktop write precondition with the browser's in-memory workspace."""

from playwright.sync_api import expect


def check_save_revision(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const { api } = await import('/js/core/api.js');
      const { parseBoard, serializeBoard } = await import('/js/core/format.js');
      const { saveBookmarkPreview, createSyncedGroup } = await import('/js/core/objects.js');
      const write = api.writeText;
      api.writeText = async (file, content, previous) => {
        if (previous !== undefined && await api.readText(file) !== previous) {
          throw new Error('O conteúdo mudou em disco. Sua edição continua aberta.');
        }
        return write(file, content);
      };
      const expect = (value, message) => { if (!value) throw new Error(message); };
      const origin = ['revisao-origem'];
      const other = ['revisao-destino'];
      await W.openBoard(other);
      await W.openBoard(origin);
      const bookmark = W.addCard({type:'bookmark', x:160, y:160, w:200, h:100, props:{}});
      const note = W.addCard({type:'note', x:160, y:330, w:240, h:140, body:'Nota inicial'});
      const bookmarkId = bookmark.id, noteId = note.id;
      W.commit('preparar espaço');
      await W.flush();
      const file = W.boardFile();
      const refresh = (title) => saveBookmarkPreview({
        path: origin, id: bookmarkId, root: W.ws.root, boardId: W.ws.board.id,
        revision: W.findCard(bookmarkId).props.previewRevision
      }, 'https://example.com', {title, description:'Prévia'});
      for (const title of ['Prévia inicial', 'Prévia atualizada']) {
        await refresh(title);
        expect(W.ws.diskSource === await api.readText(file), 'A prévia deixou a revisão antiga em memória');
        W.findCard(noteId).body = 'Nota editada após ' + title;
        W.commit('editar nota após salvar prévia');
        await W.openBoard(other, {existingOnly:true});
        await W.openBoard(origin, {existingOnly:true});
        expect(W.findCard(noteId).body.endsWith(title), 'A nota editada não foi persistida');
      }
      const secondNote = W.addCard({type:'text', x:440, y:330, w:240, h:72, body:'Segundo bloco'});
      W.commit('preparar grupo');
      const [instance] = await createSyncedGroup(origin, [noteId, secondNote.id]);
      expect(W.ws.diskSource === await api.readText(file), 'O grupo deixou a revisão antiga em memória');
      W.findCard(instance).x += 48;
      W.commit('mover grupo sincronizado');
      await W.openBoard(other, {existingOnly:true});
      await W.openBoard(origin, {existingOnly:true});

      const stat = api.stat;
      api.stat = async (path) => {
        if (path === file) {
          api.stat = stat;
          throw new Error('Metadados temporariamente indisponíveis');
        }
        return stat(path);
      };
      W.findCard(instance).x += 48;
      W.commit('salvar sem metadados');
      await W.flush();
      expect(W.ws.saveState === 'saved' && !W.ws.dirty, 'Leitura dos metadados após a gravação gerou erro de salvamento');

      const external = parseBoard(await api.readText(file));
      external.title = 'Título gravado externamente';
      const persisted = serializeBoard(external);
      await write(file, persisted);
      const localX = W.findCard(instance).x + 48;
      W.findCard(instance).x = localX;
      W.commit('mover com edição externa pendente');
      const rejected = await W.openBoard(other, {existingOnly:true}).then(() => false, () => true);
      expect(rejected && W.ws.saveState === 'error', 'A navegação liberou um conflito real');
      expect(await api.readText(file) === persisted, 'O conflito sobrescreveu a edição externa');
      expect(W.findCard(instance).x === localX && W.ws.dirty, 'A edição local foi descartada');
    }""")

def check_rename_revision(page):
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      await W.openBoard([]);
      W.addCard({type: 'board', body: 'Renomear', props: {ref: 'renomear-concorrente'}});
      W.commit('adicionar referência');
      await W.openBoard(['renomear-concorrente']);
      await W.renameBoardTitle('Renomear');
      W.addCard({type: 'note', body: 'Original'});
      W.commit('adicionar nota');
      await W.flush();
    }""")
    crumb = page.locator('#board-path .crumb.current')

    def open_rename(new_title):
        crumb.dblclick()
        page.locator('.modal-box input.field').fill(new_title)

    open_rename('Renomeado com edição externa')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard, serializeBoard} = await import('/js/core/format.js');
      const file = W.boardFile();
      const child = parseBoard(await api.readText(file));
      child.cards[0].body = 'Nota gravada fora do editor';
      await api.writeText(file, serializeBoard(child));
      const root = parseBoard(await api.readText('board.md'));
      root.intro = 'Alteração externa na raiz';
      await api.writeText('board.md', serializeBoard(root));
      await W.checkExternalChange(true);
    }""")
    page.get_by_role('dialog').get_by_role('button', name='Renomear', exact=True).click()
    expect(crumb).to_have_text('Renomeado com edição externa')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard} = await import('/js/core/format.js');
      const saved = await api.readText(W.boardFile());
      const child = parseBoard(saved);
      const root = parseBoard(await api.readText('board.md'));
      if (child.title !== 'Renomeado com edição externa' ||
          child.cards[0].body !== 'Nota gravada fora do editor' ||
          W.ws.board.cards[0].body !== child.cards[0].body ||
          W.ws.diskSource !== saved ||
          root.intro !== 'Alteração externa na raiz' ||
          root.cards.find(card => card.props.ref === 'renomear-concorrente')?.body !== child.title) {
        throw new Error('A renomeação perdeu a edição externa ou a referência.');
      }
    }""")

    open_rename('Renomeado antes da atualização')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard, serializeBoard} = await import('/js/core/format.js');
      const file = W.boardFile();
      W.ws.mtime = Number.MAX_SAFE_INTEGER;
      const child = parseBoard(await api.readText(file));
      child.cards[0].body = 'Nota salva antes da atualização';
      await api.writeText(file, serializeBoard(child));
    }""")
    page.get_by_role('dialog').get_by_role('button', name='Renomear', exact=True).click()
    expect(crumb).to_have_text('Renomeado antes da atualização')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard} = await import('/js/core/format.js');
      const saved = await api.readText(W.boardFile());
      if (W.ws.diskSource !== saved ||
          W.ws.board.cards[0].body !== 'Nota salva antes da atualização' ||
          parseBoard(saved).cards[0].body !== W.ws.board.cards[0].body) {
        throw new Error('A renomeação usou a versão desatualizada da nota.');
      }
    }""")

    open_rename('Título em conflito')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard, serializeBoard} = await import('/js/core/format.js');
      const file = W.boardFile();
      const child = parseBoard(await api.readText(file));
      child.title = 'Título gravado fora do editor';
      await api.writeText(file, serializeBoard(child));
    }""")
    page.get_by_role('dialog').get_by_role('button', name='Renomear', exact=True).click()
    expect(page.locator('#toasts')).to_contain_text('O título do Space mudou em disco')
    page.evaluate("""async () => {
      const W = await import('/js/core/workspace.js');
      const {api} = await import('/js/core/api.js');
      const {parseBoard} = await import('/js/core/format.js');
      const child = parseBoard(await api.readText(W.boardFile()));
      const root = parseBoard(await api.readText('board.md'));
      if (child.title !== 'Título gravado fora do editor' ||
          root.cards.find(card => card.props.ref === 'renomear-concorrente')?.body !== 'Renomeado antes da atualização') {
        throw new Error('O conflito de título sobrescreveu o Space ou sua referência.');
      }
    }""")
