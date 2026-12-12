import { parseBoard, parseFrontmatter } from './core/format.js';
import { isSyncedPath } from './core/groups.js';
import { mediaPath } from './core/media.js';

export const prefix = 'tela:pagina:1:';
const maxPacked = 32 * 1024 ** 2;
export const maxContent = 48 * 1024 ** 2;
export const maxFiles = 1500;
const base64 = /^[A-Za-z0-9+/]*={0,2}$/;
export const isSafe = (name) => typeof name === 'string' && name.length > 0 && name.length <= 120
  && !/^[ .]|[ .]$|[\x00-\x1f<>:"/\\|?*]|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
const boardName = 'board.md';

function encode(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  const parts = [];
  for (let i = 0; i < bytes.length; i += 32768) parts.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return btoa(parts.join(''));
}

function decode(value) {
  if (typeof value !== 'string' || !base64.test(value) || value.length % 4 !== 0) throw new Error('Arquivo inválido no código.');
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value);
  const source = atob(value), bytes = new Uint8Array(source.length);
  for (let i = 0; i < source.length; i++) bytes[i] = source.charCodeAt(i);
  return bytes;
}

async function readStream(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error('A página é grande demais para compartilhar por código.');
      chunks.push(value);
    }
    return new Blob(chunks);
  } finally { await reader.cancel().catch(() => {}); }
}

export function entryKind(name) {
  if (typeof name !== 'string' || name.length > 400) return null;
  const parts = name.split('/');
  const file = parts.at(-1);
  if (parts.length === 4 && parts[0] === '.tela' && parts[1] === 'media' && mediaPath('media:' + file) === name) {
    return { kind: 'media', ref: 'media:' + file };
  }
  if (parts.length === 2 && parts[0] === 'topics' && /^topic_[a-z0-9]{8}\.md$/.test(file)) {
    return { kind: 'topic', id: file.slice(0, -3) };
  }
  const sync = isSyncedPath(parts);
  if (!sync && parts[0] !== 'pages') return null;
  const root = parts[0];
  if (file === boardName && parts.length > 1 && parts.slice(1).every(isSafe) && (!sync || parts.length === 2)) {
    return { kind: 'board', root, directory: parts.slice(0, -1) };
  }
  const category = parts.at(-2);
  if (parts.length < 3 || !parts.slice(1).every(isSafe) || (sync && parts.length !== 3)) return null;
  const directory = parts.slice(0, -2);
  if (category === 'docs' && /\.md$/i.test(file)) return { kind: 'document', root, directory, leaf: [category, file] };
  if (category === 'assets' && /\.(?:png|jpe?g|webp|gif|avif|jxl|svg|bmp|ico|json)$/i.test(file)) {
    return { kind: 'asset', root, directory, leaf: [category, file] };
  }
  return null;
}

const maxCodeLength = Math.ceil(maxPacked / 3) * 4 + prefix.length;
export const maxInputLength = 45 * 1024 ** 2;

export async function encodeBundle(origin, files) {
  // An individual card or asset can contain many MiB. Stream escaped slices
  // so the serialized JSON never needs a second full-sized buffer.
  function* parts() {
    yield '{"origin":' + JSON.stringify(origin) + ',"files":[';
    for (const [index, { name, value }] of files.entries()) {
      yield (index ? ',' : '') + '{"name":' + JSON.stringify(name) + ',"value":"';
      for (let offset = 0; offset < value.length; offset += 64 * 1024) {
        yield JSON.stringify(value.slice(offset, offset + 64 * 1024)).slice(1, -1);
      }
      yield '"}';
    }
    yield ']}';
  }
  const chunks = parts(), encoder = new TextEncoder();
  let total = 0;
  const body = new ReadableStream({
    pull(controller) {
      const part = chunks.next();
      if (part.done) { controller.close(); return; }
      const bytes = encoder.encode(part.value);
      total += bytes.byteLength;
      if (total > maxContent) controller.error(new Error('O código é grande demais. Use a exportação em ZIP.'));
      else controller.enqueue(bytes);
    },
  });
  const compressed = await readStream(body.pipeThrough(new CompressionStream('gzip')), maxPacked);
  return new Blob([prefix, encode(new Uint8Array(await compressed.arrayBuffer()))], { type: 'text/plain;charset=utf-8' });
}

export async function readBundle(code) {
  if ((typeof code === 'string' ? code.length : code.size) > maxInputLength) {
    throw new Error('O arquivo de código é grande demais.');
  }
  const input = (typeof code === 'string' ? code : await code.text()).trim();
  if (!input.startsWith(prefix) || input.length > maxInputLength) {
    throw new Error('Cole um código de página válido do Anvil Space.');
  }
  let payload;
  try {
    const encoded = input.slice(prefix.length).replace(/\s/g, '');
    if (encoded.length + prefix.length > maxCodeLength) throw new Error('Pacote compactado excede o limite.');
    const packed = decode(encoded);
    if (packed.byteLength > maxPacked) throw new Error('Pacote compactado excede o limite.');
    const data = await readStream(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')), maxContent);
    payload = JSON.parse(await data.text());
  } catch { throw new Error('O código está incompleto ou inválido.'); }
  if (!Array.isArray(payload?.origin) || !payload.origin.every(isSafe) || !Array.isArray(payload.files)
      || payload.files.length < 1 || payload.files.length > maxFiles) throw new Error('Pacote de página inválido.');

  const files = new Map();
  const seen = new Set();
  for (const item of payload.files) {
    const info = entryKind(item?.name);
    if (!info || typeof item.value !== 'string') throw new Error('O código contém um arquivo inválido.');
    const key = item.name.toLowerCase();
    if (seen.has(key)) throw new Error('O código contém arquivos duplicados.');
    seen.add(key);
    const entry = { ...info, value: item.value };
    if (entry.kind === 'board') {
      const { meta } = parseFrontmatter(entry.value);
      if (String(meta.tela) !== '1' || meta.kind !== 'board') throw new Error('O código contém uma página incompatível.');
      entry.board = parseBoard(entry.value);
      delete entry.value;
      const ids = entry.board.cards.map(({ id }) => id);
      if (new Set(ids).size !== ids.length || entry.board.cards.some((c) =>
        [c.x,c.y,c.w,c.h].some((v) => !Number.isFinite(v) || Math.abs(v) > 10_000_000))) {
        throw new Error('O código contém um card inválido.');
      }
    } else if (entry.kind === 'topic') {
      const { meta } = parseFrontmatter(entry.value);
      if (String(meta.tela) !== '1' || meta.kind !== 'doc') throw new Error('O código contém um tópico incompatível.');
    } else if (entry.kind === 'media') {
      entry.bytes = decode(entry.value);
      delete entry.value;
    } else if (entry.kind === 'asset' && (!base64.test(entry.value) || entry.value.length % 4 !== 0)) {
      throw new Error('O código contém uma mídia inválida.');
    }
    files.set(item.name, entry);
  }
  if (!files.has('pages/board.md')) throw new Error('Nenhuma página encontrada no código.');
  for (const item of files.values()) {
    if (item.directory?.length && !files.has([...item.directory, boardName].join('/'))) {
      throw new Error('O código contém um arquivo sem página.');
    }
    if (item.root === 'pages' && item.directory.length > 1
        && !files.has([...item.directory.slice(0, -1), boardName].join('/'))) {
      throw new Error('O código contém uma subpágina sem página-pai.');
    }
  }
  return { origin: payload.origin, files };
}

