"""Run with the local MCP executable and the browser test harness."""
from pathlib import Path
import json
import subprocess
import tempfile
from browser import APP_URL, open_page, expect
from scratchpad import check_presets


def check_models(binary):
    with open_page() as p, tempfile.TemporaryDirectory() as d:
        p.goto(APP_URL)
        check_presets(p)
        root=Path(d)
        (root/'workspace.md').write_text('---\ntela: 1\n---\n')
        (root/'board.md').write_text('---\ntela: 1\nkind: board\ntitle: QA\n---\n\n::: card id=q type=note x=10 y=24 w=300 h=200 color=blue\nOriginal\n:::\n')
        items=p.evaluate("""async () => {
          const { api }=await import('/js/core/api.js');
          const base='.tela/scratchpad/';
          const files={};
          for(const e of await api.list(base.slice(0,-1))){
            const file=base+e.name+(e.is_dir?'/board.md':'');
            files[file]=await api.readText(file);
          }
          return files;
        }""")
        for path,text in items.items():
            target=root/path
            target.parent.mkdir(parents=True,exist_ok=True)
            target.write_bytes(text.encode())
        with subprocess.Popen([binary,'--workspace',d,'--write'],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as server:
            def rpc(method,params):
                req=dict(jsonrpc='2.0',method=method,params=params,id=1)
                server.stdin.write(json.dumps(req).encode()+b'\n')
                server.stdin.flush()
                reply=json.loads(server.stdout.readline())
                assert 'result' in reply,reply
                return reply['result']
            def call(name,**args):
                response=rpc('tools/call',dict(name=name,arguments=args))
                assert not response.get('isError'),response
                return response['structuredContent']
            rpc('initialize',dict(protocolVersion='2025-11-25',clientInfo=dict(name='temp',version='1'),capabilities={}))
            server.stdin.write(b'{"method":"notifications/initialized","jsonrpc":"2.0"}\n')
            assert {'read_model','manage_model','list_models'} <= {t['name'] for t in rpc('tools/list',{})['tools']}
            pinned=call('list_models',category='pinned')['models']
            assert len(pinned)==2,pinned
            rev=call('read_space',space='',summary=True)['revision']
            for m in pinned:
                args=dict(id=m['id'],modelRevision=m['modelRevision'])
                rev=call('manage_model',action='apply',space='',ids='q',revision=rev,**args)['revision']
            sample=call('read_card',space='',id='q')
            assert sample['attributes']['color']=='pink' and sample['attributes']['w']=='312',sample
            assert sample['markdown']=='Original'
            saved=call('manage_model',action='save',kind='blocks',ids='q',space='',revision=rev,title='Modelo do MCP')
            call('manage_model',action='pin',position=0,id=saved['id'],modelRevision=saved['modelRevision'])
            assert call('read_model',id=saved['id'],full=True)['cards'][0]['markdown']=='Original'
            server.stdin.close()
        p.get_by_role('button',name='Salvar formato',exact=True).click()
        expect(p.locator('.model-pins .scratchpad-model')).to_have_count(2)
        files={str(f.relative_to(root).as_posix()):f.read_text(encoding='utf8') for f in (root/'.tela/scratchpad').rglob('*') if f.is_file()}
        p.evaluate("""async files=>{
            const {api}=await import('/js/core/api.js');
            for(const [path,text] of Object.entries(files)) await api.writeText(path,text);
        }""",files)
        p.evaluate("""async ()=>{
            const {bus}=await import('/js/core/bus.js');
            const {ws}=await import('/js/core/workspace.js');
            bus.emit('models:changed',ws.root);
        }""")
        expect(p.locator('.model-pins .scratchpad-model')).to_have_count(3)
        item=p.locator('.model-pins .scratchpad-model').first
        expect(item).to_contain_text('Modelo do MCP')
        item.click()
        expect(p.locator('#cards-layer .card').filter(has_text='Original')).to_have_count(1)
        print('OK UI -> MCP -> UI')


if __name__=='__main__':
    import sys
    check_models(Path(sys.argv[1]).resolve())
