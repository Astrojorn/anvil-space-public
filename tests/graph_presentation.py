from base64 import b64encode
from playwright.sync_api import expect


def pin_graph(panel):
    handle = panel.get_by_role('button', name='Painel do grafo', exact=True)
    handle.hover()
    pin = panel.get_by_role('button', name='Fixar painel do grafo')
    pin.click()
    expect(pin).to_have_attribute('aria-pressed', 'true')
    return handle, pin


def check_point_graph(page):
    page.emulate_media(reduced_motion='reduce')
    page.add_init_script("localStorage.setItem('tela:graph-view', 'orbital')")
    page.reload()
    page.locator('#app.ready').wait_for()
    page.evaluate("""async () => {
      const api = (await import('/js/core/api.js')).api;
      const W = await import('/js/core/workspace.js');
      await W.createBoardTab('Destino dos pontos', {x: 80, y: 80});
      const path = [...W.ws.path];
      const node = (label, path, x, y, cluster) => ({kind:'folder', label, path, x, y, radius:4, cluster});
      const nodes = [node('Destino dos pontos', path, 0, 0, 0),
        node('Leste', ['leste'], 68, 0, 1), node('Norte', ['norte'], 0, -68, 2),
        node('Oeste', ['oeste'], -68, 0, 3), node('Sul', ['sul'], 0, 68, 4)];
      window.pointGraphPath = path;
      window.pointGraphRequest = null;
      api.graph = async (_, options) => {
        window.pointGraphRequest = options;
        return {nodes: options.local ? nodes.slice(0, 2) : nodes,
          edges:[{source:0, target:1, kind:'folder'}],
          spatialPositions: options.spatial ? nodes.map(n => [n.x, n.y, n.x * .5]) : undefined};
      };
    }""")
    toggle = page.get_by_role('button', name='Grafo do workspace', exact=True)
    panel = page.locator('#workspace-graph')
    toggle.click()
    handle = panel.get_by_role('button', name='Painel do grafo', exact=True)
    stage = panel.locator('.graph-stage')
    drawer = panel.locator('#graph-drawer')
    expect(handle).to_have_attribute('aria-expanded', 'false')
    stage_before = stage.bounding_box()
    handle.hover()
    expect(drawer).to_be_visible()
    expect(handle).to_have_attribute('aria-expanded', 'true')
    assert stage.bounding_box()['width'] == stage_before['width']
    stage.hover()
    expect(handle).to_have_attribute('aria-expanded', 'false')
    handle, pin = pin_graph(panel)
    stage.hover()
    expect(handle).to_have_attribute('aria-expanded', 'true')
    assert stage.bounding_box()['width'] < stage_before['width']
    pin.click()
    expect(pin).to_have_attribute('aria-pressed', 'false')
    stage.hover()
    expect(handle).to_have_attribute('aria-expanded', 'false')
    handle.focus()
    handle.press('Enter')
    expect(handle).to_have_attribute('aria-expanded', 'true')
    handle.press('Escape')
    expect(handle).to_have_attribute('aria-expanded', 'false')
    pin_graph(panel)
    expect(panel).to_have_attribute('data-graph-view', 'points')
    expect(panel.locator('.graph-legend')).to_contain_text('5 páginas')
    assert page.evaluate("""async () => {
      const {graphPoints} = await import('/js/graph-points.js');
      const canvas = document.createElement('canvas');
      const view = graphPoints(canvas, document.querySelector('#workspace-graph'));
      const nodes = [[25,25],[145,145],[25,145],[145,25]].map(([x,y],index) =>
        ({x,y,cluster:index,radius:5,label:'Space ' + index}));
      const edges = [{source:0,target:1,kind:'folder'},{source:2,target:3,kind:'reference'}];
      view.setData({nodes,edges,overviewEdges:[0]}, [[0],[0],[1],[1]]);
      const sample = (hover) => {
        view.update({x:0,y:0,scale:1}, {width:200,height:180}, 0, hover, -1, null, false,
          {cluster:100,repulsion:100}, null);
        const image = view.snapshot();
        const ctx = image.getContext('2d');
        const ratio = image.width / 200;
        const pixel = (x,y) => [...ctx.getImageData(Math.round(x*ratio),Math.round(y*ratio),1,1).data].join(',');
        return [pixel(180,165),pixel(63,63),pixel(63,107)];
      };
      const [bg,folder,reference] = sample(-1);
      const [,fadedFolder,revealedReference] = sample(2);
      view.clear();
      return folder !== bg && reference === bg && fadedFolder === bg && revealedReference !== bg;
    }""")
    assert page.evaluate('window.pointGraphRequest.pagesOnly')
    assert panel.locator('.graph-node, .graph-horizon').count() == 0
    assert panel.locator('.graph-points').is_visible()
    save = panel.get_by_role('button', name='Salvar grafo como PNG')
    for mode, name in [('points', 'grafo-pontos.png'), ('spatial', 'grafo-universo-3d.png')]:
        if mode == 'spatial':
            panel.get_by_role('button', name='Universo 3D', exact=True).click()
            expect(panel.locator('.graph-spatial')).to_be_visible()
        with page.expect_download() as capture:
            save.click()
        image = capture.value
        assert image.suggested_filename == name
        encoded = b64encode(image.path().read_bytes()).decode('ascii')
        assert page.evaluate("""async encoded => {
          const bitmap = await createImageBitmap(new Blob(
            [Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], {type:'image/png'}));
          if (bitmap.width <= 500 || bitmap.height <= 250) return false;
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let foreground = 0;
          for (let i = 4; i < pixels.length; i += 4) {
            if (pixels[i] !== pixels[0] || pixels[i+1] !== pixels[1] || pixels[i+2] !== pixels[2]) foreground++;
            if (foreground > 400) return true;
          }
          return false;
        }""", encoded)
    panel.get_by_role('button', name='Pontos', exact=True).click()
    expect(panel).to_have_attribute('data-graph-view', 'points')
    panel.get_by_role('button', name='Página atual').click()
    expect(panel.locator('.graph-legend')).to_contain_text('2 páginas')
    query = panel.get_by_role('searchbox', name='Buscar no grafo')
    query.fill('Destino dos pontos')
    query.press('Enter')
    expect(stage).to_be_focused()
    expect(stage).to_have_attribute('aria-label', 'Mapa de páginas · Destino dos pontos')
    # Find the visible pixels of the single search result before double-clicking.
    point = page.wait_for_function("""() => {
      const canvas = document.querySelector('.graph-points');
      const color = getComputedStyle(canvas).getPropertyValue('--graph-violet').trim();
      if (!/^#[a-f0-9]{6}$/i.test(color) || canvas.width < 2) return;
      const rgb = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
      const {width, height} = canvas;
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      let count = 0, sumX = 0, sumY = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] !== rgb[0] || pixels[i+1] !== rgb[1] || pixels[i+2] !== rgb[2]) continue;
        count++;
        sumX += (i / 4) % width;
        sumY += Math.floor(i / 4 / width);
      }
      if (!count) return;
      const bounds = canvas.getBoundingClientRect();
      return [bounds.x + (sumX / count + .5) / width * bounds.width,
        bounds.y + (sumY / count + .5) / height * bounds.height];
    }""").json_value()
    page.mouse.dblclick(*point)
    expect(panel).to_be_hidden()
    assert page.evaluate("""async () => {
      const {ws} = await import('/js/core/workspace.js');
      return ws.path.join('/') === window.pointGraphPath.join('/');
    }""")
    toggle.click()
    expect(handle).to_have_attribute('aria-expanded', 'true')
    expect(pin).to_have_attribute('aria-pressed', 'true')
    page.set_viewport_size({'width': 400, 'height': 550})
    page.reload()
    page.locator('#app.ready').wait_for()
    toggle.click()
    expect(pin).to_have_attribute('aria-pressed', 'true')
    expect(handle).to_have_attribute('aria-expanded', 'true')
    expect(drawer).to_be_visible()
    assert drawer.bounding_box()['width'] < stage.bounding_box()['width']
    expect(drawer.get_by_role('searchbox', name='Buscar no grafo')).to_be_visible()
    expect(drawer.locator('.graph-settings > summary')).to_be_visible()
    print('OK: painel lateral por hover e teclado, fixação persistente, janela estreita, Pontos e PNG.')



def check_graph_presentation(page):
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("""async () => {
      const { api } = await import('/js/core/api.js');
      const nodes = [
        {kind:'folder', label:'Atlas', path:[], radius:13, cluster:0, created:'2026-01-01'},
        {kind:'folder', label:'Destino', path:['destino'], radius:10, cluster:1, created:'2026-02-01'},
        {kind:'object', label:'Nota dentro do destino', path:['destino'], orbitParent:1, radius:6, cluster:1, created:'2026-03-01'},
      ];
      api.graph = async (_, options) => options.spatial
        ? {nodes, edges:[{source:0, target:1, kind:'folder'}], spatialPositions:[[0,0,0],[70,24,35],[105,8,20]]}
        : {nodes:[{...nodes[0],x:0,y:0},{...nodes[1],x:100,y:0}], edges:[{source:0,target:1,kind:'folder'}]};
    }""")
    panel = page.locator('#workspace-graph')
    page.get_by_role('button', name='Grafo do workspace', exact=True).click()
    pin_graph(panel)
    panel.get_by_role('button', name='Universo 3D', exact=True).click()
    expect(panel.locator('.graph-legend')).to_contain_text('1 objeto')
    stage = panel.locator('.graph-stage')
    zoom = panel.get_by_role('button', name='Ajustar grafo à tela')
    overview = zoom.inner_text()
    search = panel.get_by_role('searchbox', name='Buscar no grafo')
    search.fill('Nota dentro')
    search.press('Enter')
    expect(stage).to_be_focused()
    expect(stage).to_have_attribute('aria-label', 'Mapa Universo 3D · Nota dentro do destino')
    expect(zoom).not_to_have_text(overview)
    panel.locator('.graph-settings > summary').click()
    motion = panel.get_by_role('combobox', name='Animação')
    motion.select_option('system')
    expect(panel).to_have_attribute('data-motion', 'false')
    motion.select_option('on')
    expect(panel).to_have_attribute('data-motion', 'true')
    panel.locator('.graph-settings > summary').click()
    timeline = panel.get_by_role('button', name='Animar criação')
    timeline.click()
    expect(timeline).to_have_attribute('aria-pressed', 'true')
    timeline.click()
    expect(timeline).to_have_attribute('aria-pressed', 'false')
    panel.locator('.graph-settings > summary').click()
    panel.get_by_role('button', name='Restaurar padrão').click()
    expect(panel).to_have_attribute('data-graph-view', 'points')
    print('OK: Universo 3D, foco pela busca, movimento e restauração.')


def check_dense_graph(page):
    page.evaluate("""async () => {
      const {api} = await import('/js/core/api.js');
      const nodes = Array.from({length: 2600}, (_, i) => {
        const radius = 40 * Math.sqrt(i), angle = i * 2.39996;
        return {kind:'folder', label:'Space ' + i, path:['space-' + i], cluster:i % 6,
          radius:6 + i % 8, x:1.38 * radius * Math.cos(angle), y:radius * Math.sin(angle)};
      });
      const edges = nodes.flatMap((_, source) => [1, 4, 12].filter(offset => source + offset < nodes.length)
        .map(offset => ({source, target:source + offset, kind:'reference'})));
      api.graph = async (_, options) => ({nodes, edges, spatialPositions:
        options.spatial ? nodes.map(({x,y}, i) => [x, Math.sin(i) * 150, y]) : undefined});
    }""")
    panel = page.locator('#workspace-graph')
    page.get_by_role('button', name='Grafo do workspace', exact=True).click()
    pin_graph(panel)
    expect(panel.locator('.graph-legend')).to_contain_text('2600 páginas')
    expect(panel.locator('.graph-points')).to_be_visible()
    zoom = panel.get_by_role('button', name='Ajustar grafo à tela')
    overview = zoom.inner_text()
    panel.get_by_role('button', name='Ampliar grafo').click()
    expect(zoom).not_to_have_text(overview)
    panel.get_by_role('button', name='Universo 3D', exact=True).click()
    expect(panel.locator('.graph-spatial')).to_be_visible()
    assert panel.locator('.graph-stage > *').count() == 0
    print('OK: 2600 Spaces e 7783 conexões nos dois modos.')

def check_graph_transitions(page):
    page.evaluate("""async () => {
      const W=await import('/js/core/workspace.js');
      const { api }=await import('/js/core/api.js');
      const points=[[-230,5],[-108,30],[620,310],[320,-330]];
      const nodes=points.map(([x,y],i)=>({kind:'folder',path:i===0 ? W.ws.path : ['space-'+i],
        label:i===0?'Space atual':'Space '+i,x,y,radius:9,cluster:i}));
      window.graphReads = 0;
      api.graph=async (_, options)=>{
        graphReads++;
        return {nodes, edges:[{source:0,target:1,kind:'folder'},{source:1,target:2,kind:'folder'}],
          spatialPositions:options.spatial ? points.map(([x,y],i)=>[x,12*i,y]) : undefined};
      };
    }""")
    panel=page.locator('#workspace-graph')
    page.get_by_role('button',name='Grafo do workspace',exact=True).click()
    pin_graph(panel)
    zoom=panel.get_by_role('button',name='Ajustar grafo à tela')
    local=panel.get_by_role('button',name='Página atual')
    for mode in ['Pontos', 'Universo 3D']:
        panel.get_by_role('button',name=mode,exact=True).click()
        expect(panel.locator('.graph-legend')).to_contain_text('4 páginas')
        expect(panel).to_have_attribute('aria-busy','false')
        wide=zoom.inner_text()
        reads=page.evaluate('graphReads')
        page.evaluate("""() => {
          window.zoomSteps = new Set();
          const zoom=document.querySelector('.graph-zoom-fit');
          new MutationObserver(()=>zoomSteps.add(zoom.textContent)).observe(zoom,{childList:true});
        }""")
        local.click()
        expect(panel.locator('.graph-legend')).to_contain_text('2 páginas')
        page.wait_for_function('() => zoomSteps.size >= 4')
        page.wait_for_timeout(640)
        expect(zoom).not_to_have_text(wide)
        page.evaluate('zoomSteps.clear()')
        local.click()
        expect(panel.locator('.graph-legend')).to_contain_text('4 páginas')
        page.wait_for_function('() => zoomSteps.size >= 4')
        expect(zoom).to_have_text(wide)
        assert page.evaluate('graphReads') == reads
        if mode == 'Pontos':
            box=panel.locator('.graph-stage').bounding_box()
            scale=min((box['width']-60)/884,(box['height']-60)/674)
            page.evaluate('zoomSteps.clear()')
            page.mouse.click(box['x'] + box['width']/2 - 425*scale,
                             box['y'] + box['height']/2 + 15*scale)
            page.wait_for_function('() => zoomSteps.size >= 4')
            stage = panel.locator('.graph-stage')
            expect(stage).to_have_attribute('aria-label','Mapa de páginas · Space atual')
            page.wait_for_timeout(640)
            focused = zoom.inner_text()
            assert focused != wide

            x, y = box['x'] + 22, box['y'] + 24
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + 62, y + 44, steps=5)
            page.mouse.up()
            expect(zoom).to_have_text(focused)
            expect(stage).to_have_attribute('aria-label', 'Mapa de páginas · Space atual')

            page.evaluate('zoomSteps.clear()')
            page.mouse.click(x, y)
            page.wait_for_function('() => zoomSteps.size >= 4')
            expect(zoom).to_have_text(wide)
            expect(stage).to_have_attribute('aria-label', 'Mapa de páginas')
            assert page.evaluate('graphReads') == reads
    print('OK: filtro, clique nos nós, arrasto e retorno animado à visão geral.')
