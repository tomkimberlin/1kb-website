import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = join(root, 'measurements/club');
const read = path => JSON.parse(readFileSync(path));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const october = read(join(root, 'measurements/gallery-20261023-integrated.json'));
const urls = october.runs[0].results.map(row => row.url);
const digest = /^[0-9a-f]{64}$/;
const isoTime = str => {
  const stamp = Date.parse(str);
  assert.ok(Number.isFinite(stamp), 'Missing or invalid measurement time');
  return stamp;
};

// Retain the observed failure class without publishing raw client diagnostics.
export function failureLabel(error) {
  if (/CERTIFICATE_VERIFY_FAILED/.test(error)) return 'Certificate check failed';
  return /timed? ?out|timeout/i.test(error) ? 'Timeout' : 'Probe failed';
}

function compact(row) {
  if (row.error) return { url: row.url, error: failureLabel(row.error) };
  assert.equal(row.certificate_verified, true);
  assert.deepEqual(row.response_headers.filter(([name]) => name === ':status'), [[':status', '200']]);
  assert.equal(row.packet_capture_handshake.completeSynObserved, true);
  const { available, kernelDrops, kernelPackets } = row.packet_capture_statistics;
  assert.ok(available && kernelDrops === 0 && kernelPackets >= row.packets.length, 'Incomplete capture');
  const ipv4 = row.packets.reduce((sum, packet) => sum + packet.ip_bytes_at_1500_mtu, 0);
  const dns = row.dns_queries.reduce((sum, q) => sum + q.ipv4_udp_bytes, 0);
  assert.equal(ipv4 + dns, row.estimated_tcp_plus_dns_bytes);
  const { sent, received } = row.tls_through_body_complete;
  return { url: row.url, http: row.http, body: row.body_bytes, bodySha256: row.body_sha256,
    tlsSent: sent, tlsReceived: received, ipv4, dns };
}

// Ignore only the staged page link in the two generated local sections.
// A citation elsewhere, or promotion to verified, still requires a fresh sample.
export function publishedNames(doc, markdown, candidate) {
  const section = { 'README.md': 'page-sizes', 'COMPARISON.md': 'comparison:candidate' }[doc];
  const start = section ? markdown.indexOf('<!-- ' + section + ':start -->') : -1;
  const end = section ? markdown.indexOf('<!-- ' + section + ':end -->') : -1;
  const names = [];
  for (const match of markdown.matchAll(/\]\((?:\.\.\/)?measurements\/([\w.-]+\.json)\)/g)) {
    if (start !== -1 && start < match.index && match.index < end && 'measurements/' + match[1] === candidate) continue;
    names.push(match[1]);
  }
  return names;
}

// New evidence cited for a shipped result (including CPU-only changes) needs a fresh peer sample.
function publishedEvidenceHash() {
  const names = new Set();
  const candidate = read(join(root, 'measurements/comparison-current.json')).candidate?.page.path;
  for (const doc of ['README.md', 'COMPARISON.md', 'OPTIMIZATION.md', 'TRANSPORT.md', 'server/README.md']) {
    const markdown = readFileSync(join(root, doc), 'utf8');
    for (const name of publishedNames(doc, markdown, candidate)) names.add(name);
  }
  const files = [...names].sort().map(name => [name, hash(readFileSync(join(root, 'measurements', name)))]);
  return hash(JSON.stringify(files));
}

export function importRounds(dir) {
  const field = name => readFileSync(join(dir, name + '.txt'), 'utf8').trim();
  assert.equal(field('runtime-before'), field('runtime-after'), 'Runtime changed during the sample');
  assert.equal(field('probe-sha256'), hash(readFileSync(join(root, 'tools/compare-gallery.py'))));
  return {
    startedAt: field('started-at'), probeSha256: field('probe-sha256'),
    clientImage: field('image'), serverImage: field('runtime-before'),
    rounds: [1, 2, 3].map(n => {
      const buf = readFileSync(join(dir, 'round-' + n, 'results.json'));
      const raw = JSON.parse(buf);
      assert.deepEqual(raw.request_headers, october.client.requestHeaders);
      assert.equal(raw.forced_curve, null);
      return { completedAt: raw.time_utc, rawSha256: hash(buf), sites: raw.results.map(compact) };
    }),
  };
}

export function validateRounds(sample, expectedUrls) {
  let previous = isoTime(sample.startedAt);
  assert.match(sample.probeSha256, digest);
  assert.match(sample.serverImage, /^sha256:[0-9a-f]{64}$/);
  assert.match(sample.clientImage, /^sha256:[0-9a-f]{64}$/);
  assert.equal(sample.rounds.length, 3);
  assert.equal(new Set(sample.rounds.map(r => r.rawSha256)).size, 3, 'Repeated capture');
  for (const round of sample.rounds) {
    assert.match(round.rawSha256, digest);
    const time = isoTime(round.completedAt);
    // The probe stores whole seconds. Fast own-site rounds can finish in the same second.
    assert.ok(time >= previous, 'Round times must be chronological');
    previous = time;
    assert.deepEqual(round.sites.map(row => row.url), expectedUrls, 'Missing or unexpected sites in capture round');
    for (const row of round.sites) {
      if (row.error) {
        assert.ok(row.url !== urls[0] && ['Timeout', 'Certificate check failed', 'Probe failed'].includes(row.error));
        continue;
      }
      for (const n of [row.tlsSent, row.tlsReceived, row.ipv4, row.dns, row.body])
        assert.ok(Number.isSafeInteger(n) && n >= 0, 'Invalid byte count');
      assert.match(row.bodySha256, digest);
      assert.ok(row.tlsSent + row.tlsReceived >= row.body && row.ipv4 >= row.body);
    }
    const own = round.sites[0];
    assert.equal(own.http, 'h2');
    assert.equal(own.bodySha256, sample.rounds[0].sites[0].bodySha256, 'Page changed between rounds');
    assert.equal(own.body, sample.rounds[0].sites[0].body);
  }
}

function validatePair(sample) {
  validateRounds(sample.baseline, [urls[0]]);
  assert.equal(sample.baseline.clientImage, sample.clientImage, 'Use the same client before and after');
  assert.equal(sample.baseline.probeSha256, sample.probeSha256, 'Use the same probe before and after');
  assert.ok(isoTime(sample.baseline.rounds.at(-1).completedAt) <= isoTime(sample.startedAt), 'Baseline overlaps deployment recheck');
}

function validate(sample) {
  const current = read(join(root, 'measurements/comparison-current.json'));
  const deployment = read(join(root, current.current.deployment.path));
  const body = deployment.representations.find(rep => rep.encoding === 'br');
  const cold = read(join(root, current.coldHttp2.path));
  const startedAt = isoTime(sample.startedAt);
  const pairedAt = Math.max(...cold.phases.flatMap(p => p.runs.map(r => isoTime(r.at))));
  assert.ok(startedAt >= Math.max(pairedAt, isoTime(deployment.verifiedAt)), 'Rerun peers after verifying the optimization');
  assert.equal(sample.publishedEvidenceSha256, publishedEvidenceHash(), 'Published performance evidence changed. Collect a new peer sample.');
  validateRounds(sample, urls);
  const own = sample.rounds[0].sites[0];
  assert.deepEqual([own.body, own.bodySha256], [body.bytes, body.sha256], 'Live body differs from the verified Brotli page');
  if (sample.baseline) validatePair(sample);
}

export const galleryFilename = sample => sample.rounds.at(-1).completedAt.replace(/[-:]/g, '') + '.json';
export const median = values => [...values].sort((a, b) => a - b)[1];
export const tlsOverhead = row => row.tlsSent + row.tlsReceived - row.body;
const captures = () => readdirSync(archive).filter(n => /^\d{8}T\d{6}Z\.json$/.test(n)).sort().reverse();
export function latestGallery() {
  const [name] = captures();
  assert.ok(name, 'Missing 1KB Club comparison');
  const sample = read(join(archive, name));
  validate(sample);
  assert.equal(galleryFilename(sample), name);
  return sample;
}

export function latestGalleryPair() {
  for (const name of captures()) {
    const sample = read(join(archive, name));
    if (sample.baseline) {
      assert.equal(name, galleryFilename(sample));
      validateRounds(sample, urls);
      validatePair(sample);
      return sample;
    }
  }
}

function table(sample) {
  const lines = ['## Latest 1KB Club comparison', '',
    `Our probe tried three fresh connections per site on ${sample.rounds.at(-1).completedAt.slice(0, 10)}. This is separate from the 1KB Club scanner. Both columns subtract the full encoded body and show the median and range in bytes.`, '',
    '| Website | TLS through first page | Estimated TCP/IP + DNS through close |',
    '| --- | ---: | ---: |'];
  const format = n => n.toLocaleString('en-US');
  const interval = a => `${format(median(a))} (${format(Math.min(...a))}–${format(Math.max(...a))})`;
  for (const [i, url] of urls.entries()) {
    const rows = sample.rounds.map(round => round.sites[i]);
    const failed = rows.filter(row => row.error);
    const cells = failed.length ? [`${failed.length}/3 failed (${[...new Set(failed.map(r => r.error))].join(', ')})`, '—'] :
      [interval(rows.map(tlsOverhead)), interval(rows.map(r => r.ipv4 + r.dns - r.body))];
    const label = i === 0 ? 'This website' : url.slice(8).replace(/\/$/, '');
    lines.push(`| [${label}](${url}) | ${cells.join(' | ')} |`);
  }
  lines.push('', `[Samples and client image](measurements/club/${galleryFilename(sample)}). Earlier tables below retain their original measurements.`);
  return lines.join('\n');
}

function run() {
  const [, , mode, dir, baselineDir] = process.argv;
  assert.ok(mode === '--check' && !dir || mode === '--import' && dir && process.argv.length <= 5, 'Use --check or --import AFTER_DIRECTORY [BEFORE_DIRECTORY]');
  const path = join(root, 'COMPARISON.md');
  const doc = readFileSync(path, 'utf8');
  const block = /(?<=<!-- club:latest:start -->\n)[\s\S]*?(?=\n<!-- club:latest:end -->)/g;
  assert.equal([...doc.matchAll(block)].length, 1, 'Missing or duplicate latest peer table');
  if (mode === '--import') {
    const sample = importRounds(resolve(dir));
    sample.publishedEvidenceSha256 = publishedEvidenceHash();
    if (baselineDir) sample.baseline = importRounds(resolve(baselineDir));
    validate(sample);
    mkdirSync(archive, { recursive: true });
    const target = join(archive, galleryFilename(sample));
    if (existsSync(target)) assert.deepEqual(read(target), sample, 'Refusing to replace a dated capture');
    else writeFileSync(target, JSON.stringify(sample, null, 2) + '\n', { flag: 'wx' });
  }
  const expected = doc.replace(block, () => table(latestGallery()));
  if (mode === '--check') assert.equal(doc, expected, 'Published 1KB Club comparison is stale');
  else writeFileSync(path, expected);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
