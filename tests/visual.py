"""Compara as cores do board de referência com a captura do README."""

import json
import time

from PIL import Image

from browser import APP_URL, ROOT, SCREENSHOTS, open_page

def card(i, t, x, y, w, h, body, props=''):
    return f"::: card id=c_{i} type={t} x={x} y={y} w={w} h={h}{(' ' + props) if props else ''}\n{body}\n:::\n\n"

root_board = ("---\ntela: 1\nkind: board\nid: b_root\ntitle: Meu canvas\ncreated: 2026-11-22T03:00:00-03:00\n---\n\n# Meu canvas\n\n"
              + card('t1', 'board', 48, 48, 240, 96, 'tarefas', 'ref=tarefas'))
tarefas = ("---\ntela: 1\nkind: board\nid: b_t\ntitle: tarefas\ncreated: 2026-11-22T03:00:00-03:00\n---\n\n# tarefas\n\n"
           + card('a', 'text', 240, 153, 267, 60, 'tasks')
           + card('b', 'todo', 240, 216, 267, 87, 'Review sample milestones')
           + card('c', 'todo', 240, 306, 267, 87, 'Draft project notes')
           + card('d', 'todo', 240, 396, 267, 87, 'Plan next steps'))
ws = "---\ntela: 1\nkind: workspace\nname: Meu espaço de trabalho\ngrid: 24\nsnap: true\nshowGrid: true\ntheme: dark\nscrollZoom: false\n---\n\n# Meu espaço de trabalho\n"
now = int(time.time() * 1000)
vfs = {k: {'t': 'file', 'c': v, 'm': now} for k, v in {'workspace.md': ws, 'board.md': root_board, 'tarefas/board.md': tarefas}.items()}
vfs['tarefas'] = {'t': 'dir', 'm': now}

capture = SCREENSHOTS / 'tarefas.png'
with open_page() as page:
    page.add_init_script(f"if(!localStorage.getItem('tela:vfs:v1')){{localStorage.setItem('tela:vfs:v1',{json.dumps(json.dumps(vfs))});localStorage.setItem('tela:view:Tela (navegador)|tarefas','{{\"x\":0,\"y\":0,\"zoom\":1}}');localStorage.setItem('tela:view:Tela (navegador)|','{{\"x\":0,\"y\":0,\"zoom\":1}}')}}")
    page.goto(APP_URL); page.wait_for_selector('#app.ready'); time.sleep(.5)
    page.locator('.card[data-type="board"]').dblclick(); time.sleep(.9)
    viewport_shift = round((page.locator('#viewport').bounding_box()['y'] - 44) * 2)
    active_tool = page.locator('#toolbar .tool.on').bounding_box()
    active_y = round((active_tool['y'] + active_tool['height'] / 2) * 2)
    page.mouse.move(900, 600); time.sleep(.2)
    page.screenshot(path=capture)
    page.mouse.click(700, 250); page.locator('.card[data-type="todo"]').nth(1).click(position={'x': 150, 'y': 40}); time.sleep(.4)
    page.screenshot(path=SCREENSHOTS / 'tarefas-selecionado.png')

with Image.open(capture) as screenshot, Image.open(ROOT / 'docs' / 'screenshot.png') as reference:
    actual = screenshot.convert('RGB')
    expected = reference.convert('RGB')
    if actual.size != expected.size:
        raise SystemExit(f'Dimensões divergentes: {actual.size}, esperado {expected.size}')

    points = {
        'fundo do canvas': ((1500, 300), viewport_shift),
        'painel de ferramentas': ((50, 700), viewport_shift // 2),
        'card de tarefa': ((900, 620), viewport_shift),
        'ferramenta ativa': ((55, 320), active_y - 320),
        'barra de zoom': ((2060, 1300), 0),
    }
    differences = []
    for label, (point, offset) in points.items():
        current_color = actual.getpixel((point[0], point[1] + offset))
        reference_color = (236, 236, 234) if label == 'ferramenta ativa' else expected.getpixel(point)
        print(f'{label:22s} atual #{bytes(current_color).hex()} · referência #{bytes(reference_color).hex()}')
        if current_color != reference_color:
            differences.append(label)

    header = actual.getpixel((900, 4))
    print(f'{"barra superior":22s} atual #{bytes(header).hex()} · esperado #18191f')
    if header != (24, 25, 31):
        differences.append('barra superior')

    if differences:
        raise SystemExit(f'Cores divergentes: {", ".join(differences)}. Captura em {capture}')
