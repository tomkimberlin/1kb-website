import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brotliDecompressSync, gunzipSync, inflateSync} from 'node:zlib';

// Exact inputs for the native browser decoding checks.
export const EXPECTED = Object.freeze({
  identity: {file: 'index.html', bytes: 1872, sha256: 'fd5b20222cd0c7e549d8d245ae7a49ee45b05c6b16d467d1dfe89fc772d52c11'},
  br: {file: 'index.html.br', bytes: 733, sha256: '34bd7e9faee5f8b72f0cae4208828b0c5a1bbb8860b98876b91a04afad7d79e8'},
  gzip: {file: 'index.html.gz', bytes: 978, sha256: '13b6b1c92428216390e75336cdbbd2a8c39634f432aca3ba5e0c624a9c005612'},
  deflate: {file: 'index.html.deflate', bytes: 966, sha256: 'd47b938448e8d9b7bc734484a089e563b2385b023b5996744d1350c089cf0162'},
});
export const MANIFEST_SHA256 = 'a632bf1265ea74599b3962cd18da4b02dccb5a8273ea88cbfb989fbc35f7f9af';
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
