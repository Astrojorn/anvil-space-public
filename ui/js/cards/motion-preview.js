export function motionPreview(image, onReady) {
  const still = document.createElement('img');
  still.className = 'img motion-preview';
  still.alt = '';
  still.draggable = false;
  image.classList.add('motion-source');
  let revision = 0;

  return {
    element: still,
    clear() {
      revision++;
      image.parentElement?.classList.remove('has-motion-preview');
      still.removeAttribute('src');
      still.remove();
    },
    async load(asset) {
      const turn = ++revision;
      const url = await asset.motionFrame(image);
      if (!url || turn !== revision) return;
      still.src = url;
      try { await still.decode(); }
      catch { return; }
      if (turn !== revision || !image.parentElement) return;
      image.after(still);
      onReady?.();
      image.parentElement.classList.add('has-motion-preview');
    },
  };
}
