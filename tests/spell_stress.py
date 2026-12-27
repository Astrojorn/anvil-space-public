"""Synthetic DOM and IPC regression tests. Run from the isolated app directory."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ui = Path("ui").resolve()
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    def serve(route):
        url = route.request.url
        if url == "http://localhost/":
            return route.fulfill(content_type="text/html", body='<div id="viewport" style="height:600px"><div class="card" data-type="note"><div class="md">init</div></div></div><div id="overlay-root"></div>')
        if url.startswith("http://localhost/js/"):
            path = (ui / url.removeprefix("http://localhost/")).resolve()
            if path.is_relative_to(ui) and path.is_file():
                return route.fulfill(path=path, content_type="application/javascript")
        route.abort()
    page.route("**/*", serve)
    page.goto("http://localhost/")
    page.evaluate("""async()=>{
      window.calls=[];
      window.__TAURI__={core:{invoke:async(cmd,args)=>{
        if(cmd==='spell_status')return {workspace:'test',active:['pt-BR'],loading:false}
        if(cmd!=='spell_check_words') throw Error(cmd)
        calls.push(args.words.length)
        if(args.words.includes('stale'))await new Promise(resolve=>window.release=resolve)
        return args.words.filter(w=>['stale','typo','errro'].includes(w))
      }}}
      window.root=document.querySelector('.md')
      window.hits=()=>[...CSS.highlights.get('erro-ortografico')||[]]
      window.spell=await import('/js/spell/checker.js')
      spell.initSpell()
    }""")
    page.wait_for_function("calls.length>0")
    page.evaluate("root.textContent='stale'")
    page.wait_for_function("!!window.release")
    page.evaluate("root.textContent='clean';release()")
    page.wait_for_timeout(600)
    assert not page.evaluate("hits().length")
    page.evaluate("""()=>{
      document.dispatchEvent(new CompositionEvent('compositionstart'))
      root.textContent='errro'
    }""")
    page.wait_for_timeout(450)
    assert not page.evaluate("hits().length")
    page.evaluate("document.dispatchEvent(new CompositionEvent('compositionend'))")
    page.wait_for_function("hits().length===1")
    page.evaluate("""()=>{
      window.frames=[]
      let last=performance.now()
      window.tick=()=>{const now=performance.now();frames.push(now-last);last=now;window.frame=requestAnimationFrame(tick)}
      tick()
      window.start=performance.now()
      root.textContent='ação '.repeat(30000)+Array.from({length:2500},(_,i)=>'word'+i).join(' ')+' typo'
    }""")
    page.wait_for_function("hits().length===1&&String(hits()[0])==='typo'")
    print(page.evaluate("""()=>{cancelAnimationFrame(frame);return {ms:performance.now()-start,frames:frames.length,worstMs:Math.max(...frames),batches:calls}}"""))
    assert page.evaluate("Math.max(...calls)===512")
    page.evaluate("root.textContent='errro '.repeat(9000)")
    page.wait_for_function("hits().length===4096")
    page.evaluate("root.textContent='clean'")
    page.wait_for_function("hits().length===0")
    assert not errors, errors
    print("OK stale responses, composition, dense card, 512 IPC limit, 4096 highlights, cleanup")
    page.evaluate("""()=>{
      window.before=calls.length
      spell.saveSpellingPreference(false)
      root.textContent='typo'
    }""")
    page.wait_for_timeout(500)
    assert page.evaluate("calls.length===before&&hits().length===0")
    page.evaluate("spell.saveSpellingPreference(true)")
    page.wait_for_function("hits().length===1")
    page.reload()
    page.evaluate("""async()=>{
      window.__TAURI__={core:{invoke:async()=>{throw Error('unexpected IPC')}}}
      Object.defineProperty(window,'Highlight',{value:undefined})
      const m=await import('/js/spell/checker.js')
      m.initSpell()
    }""")
    page.wait_for_selector('#toasts .warn')
    assert not errors, errors
    print("OK pause, resume and warning without Custom Highlight API")
    browser.close()
