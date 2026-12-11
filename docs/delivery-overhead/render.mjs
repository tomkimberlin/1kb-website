import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { galleryFilename, latestGallery, latestGalleryPair, median, tlsOverhead } from '../../tools/club-comparison.mjs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const check = process.argv[2] === '--check';
const chartDir = fileURLToPath(new URL('.', import.meta.url));
const dir = resolve((check ? process.argv[3] : process.argv[2]) || chartDir);
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const fixture = readJSON(resolve(dir, 'default-reference-20261026.json'));
const root = resolve(chartDir, '../..');
const current = readJSON(resolve(root, 'measurements/comparison-current.json'));

const date = (value, style) => new Date(value).toLocaleDateString('en-US', { ...style, timeZone: 'UTC' });
const shortDate = value => date(value, { month: 'short', day: 'numeric' });
const longDate = value => date(value, { month: 'long', day: 'numeric', year: 'numeric' });
// The December archive predates the paired gallery collector.
function chartPair() {
  const pair = latestGalleryPair();
  if (pair) {
    const phase = capture => ({
      at: capture.rounds.at(-1).completedAt,
      body: capture.rounds[0].sites[0].body,
      tls: median(capture.rounds.map(r => tlsOverhead(r.sites[0]))),
    });
    return { before: phase(pair.baseline), after: phase(pair), path: 'measurements/club/' + galleryFilename(pair) };
  }
  const record = readJSON(resolve(root, current.coldHttp2.path));
  const phase = p => ({
    at: p.runs.at(-1).at, body: p.bodyBytes,
    tls: median(p.runs.map(r => r.tlsSent + r.tlsReceived - p.bodyBytes)),
  });
  return { before: phase(record.phases[0]), after: phase(record.phases.at(-1)), path: current.coldHttp2.path };
}
const pair = chartPair();
const { before, after } = pair;
const gallery = latestGallery();
const latestDate = gallery.rounds.at(-1).completedAt;
const own = gallery.rounds.map(round => round.sites[0]);
const latestTls = median(own.map(tlsOverhead));
const latestPacket = median(own.map(r => r.ipv4 + r.dns - r.body));
const history = readJSON(resolve(dir, 'history-data.json'));
const cloudflare = history.points.find(point => point.label === 'Cloudflare test' && point.connection === 'cold');
const bars = [
  ['Cloudflare Worker', cloudflare.extra_bytes],
  ['Stock nginx', fixture.arms['stock-identity'].median],
  ['Optimized nginx', fixture.arms.optimized.median],
];
const bytes = value => `${value.toLocaleString('en-US')} B`;
const palettes = {
  light: { text: '#1f2328', divider: '#d0d7de', cloudflare: '#a64912', stock: '#687785', optimized: '#19746e' },
  dark: { text: '#e6edf3', divider: '#30363d', cloudflare: '#f0a35d', stock: '#98a8b6', optimized: '#68c8ba' },
};

function render(palette) {
  const maxBytes = Math.max(6500, ...bars.map(([, value]) => value));
  const height = 234;
  const title = 'Cold HTTP/2 TLS overhead';
  const description = `September 10, 2026 separate hosting test, one cold request: Cloudflare Worker ${bytes(bars[0][1])}. October 26, 2026 controlled test using the same certificate chain: stock nginx ${bytes(bars[1][1])}, optimized nginx ${bytes(bars[2][1])}. Counts TLS bytes through the first page, minus its encoded body.`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="610" height="${height}" viewBox="0 0 610 ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${title}</title>`,
    `<desc id="desc">${description}</desc>`,
    `<g font-family="Arial, Helvetica, sans-serif" fill="${palette.text}">`,
    `<text x="8" y="26" font-size="23" font-weight="700">${title}</text>`,
  ];
  const subtitle = (y, label) => svg.push(`<text x="8" y="${y}" font-size="17">${label}</text>`);
  function bar([label, value], y, color) {
    const width = (value * 344 / maxBytes).toFixed(3);
    svg.push(
      `<text x="8" y="${y}" font-size="19">${label}</text>`,
      `<rect data-value="${value}" x="177" y="${y - 14}" width="${width}" height="13" fill="${color}"/>`,
      `<text x="602" y="${y}" text-anchor="end" font-size="19">${bytes(value)}</text>`
    );
  }
  subtitle(56, `Hosting test · ${longDate(cloudflare.measured_from_utc)}`);
  bar(bars[0], 90, palette.cloudflare);
  svg.push(`<path d="M8 115H602" stroke="${palette.divider}"/>`);
  subtitle(145, 'Controlled test, same certificate chain · October 26, 2026');
  bar(bars[1], 179, palette.stock);
  bar(bars[2], 211, palette.optimized);
  svg.push('</g>', '</svg>');
  return svg.join('\n') + '\n';
}

const light = render(palettes.light);
const pngPath = resolve(dir, 'delivery-overhead.png');
if (!check) {
  const sharp = require(process.env.SHARP_MODULE || 'sharp');
  await sharp(Buffer.from(light)).flatten({ background: 'white' }).png().toFile(pngPath);
}
// Font rasterization varies by platform. Bind both SVGs to the published PNG.
const pngHash = createHash('sha256').update(readFileSync(pngPath)).digest('hex');
function publish(path, expected) {
  if (check) {
    if (readFileSync(path, 'utf8') !== expected) throw new Error(`Stale ${path}. Regenerate the README chart.`);
  } else writeFileSync(path, expected);
}
for (const [file, svg] of [['delivery-overhead.svg', light], ['delivery-overhead-dark.svg', render(palettes.dark)]]) {
  publish(resolve(dir, file), svg.replace('</svg>', `<!-- PNG preview SHA-256: ${pngHash} -->\n</svg>`));
}

const [[, worker], [, stock], [, optimized]] = bars;
const alt = `Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured ${bytes(worker)}. A separate October comparison measured ${bytes(stock)} for stock nginx and ${bytes(optimized)} for optimized nginx.`;
const images = ['light', 'dark'].map(theme => {
  const file = theme === 'light' ? 'delivery-overhead.svg' : 'delivery-overhead-dark.svg';
  return `![${alt}](docs/delivery-overhead/${file}#gh-${theme}-mode-only)`;
}).join(' ');
const beforeTls = before.tls, afterTls = after.tls;
const page = readJSON(resolve(root, current.current.page.path));
const summary = `The page is **${bytes(page.brotli)} with Brotli**. In the [${longDate(latestDate)} live recheck](COMPARISON.md#latest-1kb-club-comparison), the median was **${bytes(latestTls)} of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was ${bytes(latestPacket)}. Both figures exclude the encoded page body.`;
const percent = Math.round(100 * (stock - optimized) / stock);
const fixtureCaption = `The patched nginx build saved **${bytes(stock - optimized)} (${percent}%)** in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.`;
function replaceSection(doc, name, text) {
  const start = `<!-- ${name}:start -->\n`;
  const end = `\n<!-- ${name}:end -->`;
  const [prefix, rest, duplicate] = doc.split(start);
  const parts = rest?.split(end);
  if (duplicate !== undefined || parts?.length !== 2) throw new Error(`Missing or duplicate ${name} section`);
  return prefix + start + text + end + parts[1];
}

const deployment = readJSON(resolve(root, current.current.deployment.path));
// Keep the last verified sizes visible while a new local build awaits rollout.
const candidate = current.candidate && readJSON(resolve(root, current.candidate.page.path));
const row = (label, key, scope = 'Encoded page body') =>
  `| ${label} | ${scope} | ${bytes(page[key])} |` + (candidate ? ` ${bytes(candidate[key])} |` : '');
const sizes = [
  `| Measurement | Scope | Verified live ${longDate(deployment.verifiedAt)} |` +
    (candidate ? ` [Local candidate](${current.candidate.page.path}) |` : ''),
  '| --- | --- | ---: |' + (candidate ? ' ---: |' : ''),
  row('Brotli response body', 'brotli'),
  row('Gzip response body', 'gzip'),
  row('Deflate response body', 'deflate'),
  row('Raw HTML', 'html', 'Decoded page'),
].join('\n');
const readmePath = resolve(root, 'README.md');
const withChart = replaceSection(readFileSync(readmePath, 'utf8'), 'delivery-chart', [summary, images, fixtureCaption].join('\n\n'));
publish(readmePath, replaceSection(withChart, 'page-sizes', sizes));

const methodPath = resolve(dir, 'README.md');
const movement = (a, b) => a === b ? `held at ${bytes(a)}` : `went from ${bytes(a)} to ${bytes(b)}`;
const method = `On ${longDate(after.at)}, median TLS overhead **${movement(beforeTls, afterTls)}**. The Brotli body ${movement(before.body, after.body)}. Total TLS traffic through the first page ${movement(beforeTls + before.body, afterTls + after.body)}. Each median comes from three fresh connections. [Paired samples](../../${pair.path}).`;
publish(methodPath, replaceSection(readFileSync(methodPath, 'utf8'), 'paired-sample', method));
