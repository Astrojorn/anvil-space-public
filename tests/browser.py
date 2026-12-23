"""Ambiente compartilhado pelos testes do Tela em modo navegador."""

import os
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'ui'
ORIGIN = 'http://tela.test'
APP_URL = f'{ORIGIN}/index.html'
SCREENSHOTS = Path(os.environ.get('TELA_SHOTS', ROOT / 'tests' / 'screenshots'))


def serve_ui(route):
    relative_path = unquote(urlsplit(route.request.url).path).removeprefix('/')
    path = (UI / relative_path).resolve()
    if path.is_relative_to(UI) and path.is_file():
        content_type = 'text/javascript' if path.suffix == '.js' else None
        route.fulfill(path=path, content_type=content_type)
    else:
        route.fulfill(status=404)


def hover_visible_tab(page, tab):
    page.mouse.move(page.viewport_size['width'] - 12, page.viewport_size['height'] - 12)
    tab.evaluate("el => el.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'instant'})")
    expect(tab).to_be_in_viewport(ratio=0.9)
    tab.hover()


@contextmanager
def open_page():
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('TELA_CHROMIUM_EXECUTABLE'))
        try:
            page = browser.new_page(viewport={'width': 1112, 'height': 681}, device_scale_factor=2)
            page.route(f'{ORIGIN}/**', serve_ui)
            yield page
        finally:
            browser.close()
