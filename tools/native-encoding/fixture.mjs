import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brotliDecompressSync, gunzipSync, inflateSync} from 'node:zlib';

// Exact inputs for the native browser decoding checks.
export const EXPECTED = Object.freeze({
  identity: {file: 'index.html', bytes: 1334, sha256: '9b55e9e77dd870fde19ae97d31b368ace5b758c5e7a8d3a9ed3ad3ebf95f3acb'},
  br: {file: 'index.html.br', bytes: 484, sha256: 'cc0fb3af8957092e55735ddebccf1860e7105d45519aef68772d74dfd80f1b3a'},
  gzip: {file: 'index.html.gz', bytes: 653, sha256: 'efa4cd60488b034018de6e080f0f045fc8e0a888edc5755e68bfd280cb8aa9a5'},
  deflate: {file: 'index.html.deflate', bytes: 641, sha256: 'af4475c8fb00d479ebe81cdeec966780520d2962e0681afe42f2750d8c496828'},
});
export const MANIFEST_SHA256 = '4196a4164bc14fecf9a449d6d13565c3933095f37cfff4e617e8bfd37fa7ddd8';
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
