import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brotliDecompressSync, gunzipSync, inflateSync} from 'node:zlib';

// Exact inputs for the native browser decoding checks.
export const EXPECTED = Object.freeze({
  identity: {file: 'index.html', bytes: 1872, sha256: 'a5c0bc188b8c2156170247fe1098f4925767eb31ee77edf092bcd95b5f191134'},
  br: {file: 'index.html.br', bytes: 693, sha256: 'a1cfd7bc14fda32793bdc945f208e5a8187f53ded99b796717f8e92f47f96692'},
  gzip: {file: 'index.html.gz', bytes: 951, sha256: '70e9f105f6befe23f5625ba9cd5428d6a0241678db7d0681a1d5b4c79e82e149'},
  deflate: {file: 'index.html.deflate', bytes: 939, sha256: '40550916d4817bc02c58aca5a6724a454505cb47a73bec946d870e21b766e528'},
});
export const MANIFEST_SHA256 = 'c422ce0f3b72d2c41c33a196ec676f3090f64d32f6fb5ef128ee0796edd2f093';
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
