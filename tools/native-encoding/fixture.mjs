import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brotliDecompressSync, gunzipSync, inflateSync} from 'node:zlib';

// Exact inputs for the native browser decoding checks.
export const EXPECTED = Object.freeze({
  identity: {file: 'index.html', bytes: 1251, sha256: '31ec0614b055fcf57c4144ad3c36bb4d8d04c47e99c2cd9f2003ba236e594e13'},
  br: {file: 'index.html.br', bytes: 461, sha256: '5643faf6a73018ee9b6407f015878aa8f7a7717f718a715122bf4e0987fdd7ed'},
  gzip: {file: 'index.html.gz', bytes: 625, sha256: '0877e88a9afa7823c21f60b74a5acec26c910f6e2c2e18cf51afb595d3987105'},
  deflate: {file: 'index.html.deflate', bytes: 613, sha256: '0d6b5834a8404ef2b9a6e04a7fb10530f9dd2e440f7abf915ecde0f2e0f07e70'},
});
export const MANIFEST_SHA256 = '0e7a9e46f899454d38b964a0f2a88a2741b5e15b6670ca57ca47cb64ce44b8e5';
export const CODINGS = Object.freeze(Object.keys(EXPECTED));
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function need(condition, message) {
  if (!condition) throw new Error(message);
}

// info.bytesWritten catches compressed data following the end of a stream.
export function exactDecoded(coding, body, source) {
  try {
    if (coding === 'identity') return body.equals(source);
    const decode = {br: brotliDecompressSync, gzip: gunzipSync, deflate: inflateSync}[coding];
    if (!decode) return false;
    const result = decode(body, {info: true, maxOutputLength: source.length + 1});
    return result.engine.bytesWritten === body.length && result.buffer.equals(source);
  } catch {
    return false;
  }
}

export function validateBodies(bodies) {
  need(Object.keys(bodies).sort().join(',') === [...CODINGS].sort().join(','), 'E_FIXTURE_CODINGS');
  for (const coding of CODINGS) {
    const body = bodies[coding];
    need(Buffer.isBuffer(body) && body.length === EXPECTED[coding].bytes && sha256(body) === EXPECTED[coding].sha256,
      `E_FIXTURE_HASH:${coding}`);
    need(exactDecoded(coding, body, bodies.identity), `E_FIXTURE_DECODE:${coding}`);
  }
}

export function loadFixtures(directory) {
  const bodies = Object.fromEntries(CODINGS.map(coding => [coding, readFileSync(join(directory, EXPECTED[coding].file))]));
  validateBodies(bodies);
  const manifestBytes = readFileSync(join(directory, 'representations.json'));
  need(sha256(manifestBytes) === MANIFEST_SHA256, 'E_FIXTURE_MANIFEST_HASH');
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); }
  catch { throw new Error('E_FIXTURE_MANIFEST_JSON'); }
  need(manifest && typeof manifest === 'object' && !Array.isArray(manifest)
    && Object.keys(manifest).sort().join(',') === [...CODINGS].sort().join(','), 'E_FIXTURE_MANIFEST_CODINGS');
  for (const coding of CODINGS) {
    need(manifest[coding] === bodies[coding].toString('base64'), `E_FIXTURE_MANIFEST_BODY:${coding}`);
  }
  return {bodies, manifestSha256: sha256(manifestBytes)};
}
