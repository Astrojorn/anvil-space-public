export const normalizePageName = (value) => String(value || '').normalize('NFD')
  .replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

export function createPageResolver(pages) {
  const key = (path) => path.join('/');
  const paths = new Map(pages.map((page) => [key(page.path), page]));
  const ids = new Map(pages.filter(({ id }) => id).map((page) => [page.id, page]));
  const names = new Map();
  const locations = new Map();
  const index = (map, values, page) => {
    for (const name of new Set(values.map(normalizePageName))) {
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(page);
    }
  };
  for (const page of pages) {
    const { path, title } = page;
    const display = path.map((part, i) => paths.get(key(path.slice(0, i + 1)))?.title || part).join('/');
    index(names, [title, path.at(-1)], page);
    index(locations, [key(path), display], page);
  }
  return (reference, source, sourceId) => {
    const term = normalizePageName(reference.trim());
    if (!term) return [];
    if (term.includes('/')) return locations.get(term.replace(/^\//, '')) || [];
    const matches = names.get(term) || [];
    const context = key(ids.get(sourceId)?.path || source);
    const direct = matches.filter(({ path }) => path.length && key(path.slice(0, -1)) === context);
    return direct.length ? direct : matches;
  };
}
