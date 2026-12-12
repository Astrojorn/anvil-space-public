export function assetPoster(element, anchor, getPoster, onReady) {
  let url;
  let revision = 0;
  function clear() {
    revision++;
    element.onload = null;
    element.onerror = null;
    element.hidden = true;
    element.removeAttribute('src');
    element.remove();
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  return {
    clear,
    async load(src) {
      const turn = ++revision;
      const blob = await getPoster(src);
      if (turn !== revision || !blob) return;
      url = URL.createObjectURL(blob);
      element.onload = () => {
        if (turn !== revision) return;
        element.hidden = false;
        anchor.before(element);
        onReady?.();
      };
      element.onerror = clear;
      element.src = url;
    },
  };
}
