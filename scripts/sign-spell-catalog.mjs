// Assina o JSON do catálogo offline. A chave privada fica com o mantenedor.
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [keyPath, input, output] = process.argv.slice(2);
if (!keyPath || !input || !output) {
  throw new Error('Uso: node scripts/sign-spell-catalog.mjs chave.pem catalogo.json catalogo-assinado.json');
}

const privateKey = createPrivateKey(readFileSync(keyPath));
if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Use uma chave Ed25519.');

const payload = readFileSync(input);
if (payload.length > 512 * 1024) throw new Error('Catálogo excede 512 KiB.');
const catalog = JSON.parse(payload.toString('utf8'));
if (catalog?.versao !== 1 || !Array.isArray(catalog.pacotes)) throw new Error('Catálogo inválido.');

const envelope = {
  payload: payload.toString('base64'),
  signature: sign(null, payload, privateKey).toString('base64'),
};
writeFileSync(output, JSON.stringify(envelope) + '\n', { flag: 'wx' });

// O JWK contém os 32 bytes da chave pública no campo x, codificados em Base64URL.
const { x } = createPublicKey(privateKey).export({ format: 'jwk' });
console.log('ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY=' + Buffer.from(x, 'base64url').toString('base64'));

