// bus.js — eventos globais minúsculos (pub/sub).
const handlers = new Map();

export const bus = {
  on(ev, fn) {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev).add(fn);
    return () => handlers.get(ev)?.delete(fn);
  },
  emit(ev, data) {
    for (const fn of [...(handlers.get(ev) || [])]) {
      try { fn(data); } catch (e) { console.error(`[tela] erro no handler de "${ev}"`, e); }
    }
  },
};
