import { clamp, h } from './util.js';
import { t } from '../i18n.js';

const EDGE_FEEDBACK = 100;
const EDGE_PAUSE = 540;
const WHEEL_STEP = 30;
const TRACKPAD_STEP = 4;
const tolerance = 1;
const atEdge = (scroll, range, direction) => direction < 0
  ? scroll.scrollTop <= tolerance : scroll.scrollTop >= range - tolerance;

function wheelPixels(event, scroll) {
  const factor = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? scroll.clientHeight || 1 : 1;
  return { x: event.deltaX * factor, y: event.deltaY * factor };
}

/** Dots and wheel handoff for an internal scroll area. */
export function createScrollDots(area, scrollers, { current = () => scrollers[0], label, railClass, dotClass }) {
  const rail = h('div', { class: 'scroll-dots ' + railClass, role: 'group',
    'aria-label': t('Posição {label}', { label }), hidden: true, 'data-no-drag': true });
  let active = -1;
  let frame = 0;
  let edge;
  let motion;
  let idle;

  function clearEdge() {
    motion = undefined;
    if (!edge) return;
    clearTimeout(idle);
    edge = undefined;
    delete rail.dataset.edge;
  }

  function refreshExpiry() {
    clearTimeout(idle);
    idle = setTimeout(clearEdge, EDGE_PAUSE);
  }

  function markEdge(scroll, direction, now) {
    edge = { scroll, direction, started: now, last: now, distance: 0 };
    rail.dataset.edge = direction < 0 ? 'start' : 'end';
    refreshExpiry();
  }

  function onWheel(event) {
    if (event.ctrlKey || event.metaKey) { clearEdge(); return; }
    const scroll = current();
    const onRail = rail.contains(event.target);
    if (!onRail && !scroll.contains(event.target)) return;
    const { x, y } = wheelPixels(event, scroll);
    const horizontal = event.shiftKey || Math.abs(x) > Math.abs(y);
    if (horizontal || !y) {
      clearEdge();
      if (scroll.scrollWidth <= scroll.clientWidth + tolerance) return;
      event.stopPropagation();
      if (onRail || event.shiftKey) {
        event.preventDefault();
        scroll.scrollLeft += x || y;
      }
      return;
    }

    const range = scroll.scrollHeight - scroll.clientHeight;
    if (range <= 2) { clearEdge(); return; }
    const direction = Math.sign(y);
    if (!atEdge(scroll, range, direction)) {
      clearEdge();
      motion = { scroll, direction, at: performance.now() };
      event.stopPropagation();
      if (onRail || event.shiftKey) {
        event.preventDefault();
        scroll.scrollTop += y;
      }
      return;
    }
    if (area.closest('#viewport')) {
      const now = performance.now();
      if (!edge || edge.scroll !== scroll || edge.direction !== direction || now - edge.last >= EDGE_PAUSE) {
        markEdge(scroll, direction, now);
      } else {
        edge.last = now;
        edge.distance += Math.abs(y);
        refreshExpiry();
        // One deliberate wheel step can continue immediately. Small trackpad
        // deltas need a brief cue at the edge and a little follow-through.
        if (edge.distance >= WHEEL_STEP
            || (now - edge.started >= EDGE_FEEDBACK && edge.distance >= TRACKPAD_STEP)) return;
      }
    }
    event.stopPropagation();
    event.preventDefault();
  }

  function render() {
    frame = 0;
    const scroll = current();
    const height = scroll.clientHeight;
    const range = scroll.scrollHeight - height;
    if (edge && (edge.scroll !== scroll || !atEdge(scroll, range, edge.direction))) clearEdge();
    if (!edge && range > 2 && motion?.scroll === scroll && atEdge(scroll, range, motion.direction)
        && performance.now() - motion.at < EDGE_PAUSE && area.closest('#viewport')) {
      markEdge(scroll, motion.direction, performance.now());
      motion = undefined;
    }
    const count = height && range > 2
      ? Math.min(24, Math.max(2, Math.floor(height / 19)), Math.max(2, Math.ceil(range / (height * .7)) + 1)) : 0;
    rail.hidden = !count;
    if (rail.children.length !== count) {
      rail.replaceChildren(...Array.from({ length: count }, (_, i) => {
        const ratio = i / (count - 1);
        const title = i === 0 ? t('Início {label}', { label }) : i === count - 1 ? t('Fim {label}', { label }) : Math.round(ratio * 100) + '% ' + label;
        return h('button', { class: 'scroll-dot ' + dotClass, type: 'button', 'aria-label': title, title,
          tabindex: -1, 'data-no-drag': true,
          onPointerdown(event) {
            const target = current();
            if (target.tagName === 'TEXTAREA' && document.activeElement === target) event.preventDefault();
          },
          onClick: () => {
            clearEdge();
            const target = current();
            target.scrollTo({ top: ratio * (target.scrollHeight - target.clientHeight),
              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          },
          onKeydown(event) {
            if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); return; }
            const next = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: count - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            const button = rail.children[clamp(next, 0, count - 1)];
            button.focus({ preventScroll: true });
            button.click();
          },
        });
      }));
      active = -1;
    }
    if (!count) return;
    const next = scroll.scrollTop <= tolerance ? 0 : scroll.scrollTop >= range - tolerance ? count - 1
      : clamp(Math.round(scroll.scrollTop / range * (count - 1)), count > 2 ? 1 : 0, count > 2 ? count - 2 : 1);
    if (next === active) return;
    const previous = rail.children[active];
    if (previous) {
      previous.removeAttribute('aria-current');
      previous.tabIndex = -1;
    }
    const dot = rail.children[next];
    dot.setAttribute('aria-current', 'true');
    dot.tabIndex = 0;
    active = next;
  }

  function refresh() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  area.append(rail);
  area.addEventListener('wheel', onWheel, { passive: false });
  area.addEventListener('pointerleave', clearEdge);
  for (const scroller of scrollers) scroller.addEventListener('scroll', refresh, { passive: true });
  refresh();
  return {
    refresh,
    destroy() {
      cancelAnimationFrame(frame);
      clearEdge();
      area.removeEventListener('wheel', onWheel);
      area.removeEventListener('pointerleave', clearEdge);
      for (const scroller of scrollers) scroller.removeEventListener('scroll', refresh);
    },
  };
}

