import { encodeBundle, readBundle } from './page-codec.js';

self.addEventListener('message', async ({ data }) => {
  try {
    if (data.code !== undefined) {
      const bundle = await readBundle(data.code);
      const transfer = [...bundle.files.values()].filter((entry) => entry.bytes).map((entry) => entry.bytes.buffer);
      self.postMessage({ result: bundle }, transfer);
    } else self.postMessage({ result: await encodeBundle(data.origin, data.files) });
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
});
