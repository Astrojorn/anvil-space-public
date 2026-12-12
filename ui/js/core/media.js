const REFERENCE = /^media:([a-f0-9]{64})\.([a-z0-9]{1,8})$/;

export function mediaPath(reference) {
  const match = REFERENCE.exec(reference || '');
  return match ? `.tela/media/${match[1].slice(0, 2)}/${match[1]}.${match[2]}` : null;
}

export const mediaReferences = (text) => String(text || '').match(/media:[a-f0-9]{64}\.[a-z0-9]{1,8}\b/g) || [];

const audioMimes = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac',
};
export const AUDIO_LIMIT = 24 * 1024 * 1024;
export const AUDIO_ACCEPT = Object.keys(audioMimes).map((ext) => '.' + ext).join(',');
export const audioExtension = (name) => String(name || '').split('.').at(-1).toLowerCase();
export const audioMime = (name) => Object.hasOwn(audioMimes, audioExtension(name)) ? audioMimes[audioExtension(name)] : '';

export function mediaSize(bytes) {
  const units = ['B', 'KiB', 'MiB'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) { bytes /= 1024; unit++; }
  return new Intl.NumberFormat(document.documentElement.lang || 'pt-BR', { maximumFractionDigits: 1 }).format(bytes) + ' ' + units[unit];
}

const imageTypes = new Set(['image', 'image-frame', 'banner']);
export const isImageType = (type) => imageTypes.has(type);

export async function isAnimatedImage(blob) {
  if (blob.type === 'image/gif') return true;
  if (blob.type !== 'image/webp') return false;
  const header = new Uint8Array(await blob.slice(12, 21).arrayBuffer());
  // O bit de animação do VP8X fica no primeiro byte após o cabeçalho do chunk.
  return String.fromCharCode(...header.subarray(0, 4)) === 'VP8X' && Boolean(header[8] & 0x02);
}

export function makeMotionFrame(image) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', .9));
}
