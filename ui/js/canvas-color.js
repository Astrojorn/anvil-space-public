import { h } from './core/util.js';

export function mountCanvasColor(viewport, readColor, onPick) {
  const swatch = h('span', { class: 'canvas-color-swatch' });
  const code = h('span');
  const preview = h('div', { class: 'canvas-color-preview', hidden: true, 'aria-hidden': 'true' }, swatch, code);
  viewport.append(preview);
  let enabled = false, pending = false, picking = false, cursor, timer, revision = 0;

  function hide() {
    cursor = null;
    preview.hidden = true;
    clearTimeout(timer);
    timer = undefined;
  }

  async function sample() {
    try { return await readColor(); } catch { return null; }
  }

  viewport.addEventListener('pointermove', (event) => {
    if (!enabled) return;
    if (picking || event.buttons) { hide(); return; }
    cursor = { x: event.clientX, y: event.clientY };
    if (pending || timer !== undefined) return;
    timer = setTimeout(async () => {
      timer = undefined;
      pending = true;
      const turn = revision;
      const color = await sample();
      pending = false;
      if (!enabled || picking || turn !== revision || !cursor || !color) {
        preview.hidden = true;
        return;
      }
      const { x, y } = cursor;
      preview.style.left = `${x > innerWidth - 124 ? x - 118 : x + 18}px`;
      preview.style.top = `${y + (y > innerHeight - 48 ? -42 : 18)}px`;
      swatch.style.backgroundColor = color;
      code.textContent = color;
      preview.hidden = false;
    }, 40);
  });
  viewport.addEventListener('pointerleave', hide);
  window.addEventListener('blur', hide);

  return {
    setActive(active) {
      if (enabled === active) return;
      enabled = active;
      revision++;
      if (!enabled) hide();
    },
    async pick() {
      if (!enabled || picking) return;
      const turn = revision;
      picking = true;
      hide();
      const color = await sample();
      picking = false;
      if (enabled && turn === revision && color) onPick(color);
    },
  };
}
