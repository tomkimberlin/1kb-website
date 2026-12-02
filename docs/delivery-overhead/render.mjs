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
const history = readJSON(resolve(dir, 'history-data.json'));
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
const groups = [
  { title: 'Live site', rows: [
    [`Before · ${shortDate(before.at)}`, before.tls],
    [`After · ${shortDate(after.at)}`, after.tls],
    ...(after.at === latestDate ? [] : [[`Recheck · ${shortDate(latestDate)}`, latestTls]]),
  ] },
  { title: 'Matched nginx tests · October 26, 2026', rows: [
    ['Stock nginx', fixture.arms['stock-identity'].median], ['Optimized nginx', fixture.arms.optimized.median],
  ] },
  { title: 'Cloudflare route test · September 10, 2026', rows: [
    ['Cloudflare', history.points.find(point => point.label === 'Cloudflare test').extra_bytes],
  ] },
];
const bytes = value => `${value.toLocaleString('en-US')} B`;
const palettes = {
  light: { text: '#1f2328', live: '#19746e', archive: '#687785' },
  dark: { text: '#e6edf3', live: '#68c8ba', archive: '#98a8b6' },
};

function render(palette) {
  const maxBytes = Math.max(6500, ...groups.flatMap(g => g.rows.map(([, value]) => value)));
  const height = groups[0].rows.length === 3 ? 377 : 346;
  const title = 'TLS overhead per cold HTTP/2 connection';
  const description = groups.map(group =>
    `${group.title}. ${group.rows.map(([label, value]) => `${label} ${bytes(value)}`).join(', ')}.`
  ).join(' ');
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="610" height="${height}" viewBox="0 0 610 ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${title}</title>`,
    `<desc id="desc">TLS bytes through receipt of the first page, minus its encoded body. ${description}</desc>`,
    `<g font-family="Arial, Helvetica, sans-serif" fill="${palette.text}">`,
    `<text x="8" y="29" font-size="26" font-weight="700">${title}</text>`,
  ];
  let y = 71;
  for (const [index, group] of groups.entries()) {
    svg.push(`<text x="8" y="${y}" font-size="20" font-weight="700">${group.title}</text>`);
    for (const [label, value] of group.rows) {
      y += 31;
      const width = (value * 344 / maxBytes).toFixed(3);
      const color = index === 0 ? palette.live : palette.archive;
      svg.push(
        `<text x="8" y="${y}" font-size="19">${label}</text>`,
        `<rect data-value="${value}" x="158" y="${y - 14}" width="${width}" height="13" fill="${color}"/>`,
        `<text x="602" y="${y}" text-anchor="end" font-size="19">${bytes(value)}</text>`
      );
    }
    y += 47;
  }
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

const alt = `Cold HTTP/2 overhead: ${bytes(before.tls)} before, ${bytes(after.tls)} after, and ${bytes(latestTls)} on ${longDate(latestDate)}. Earlier test values are in the chart data.`;
const images = ['light', 'dark'].map(theme => {
  const file = theme === 'light' ? 'delivery-overhead.svg' : 'delivery-overhead-dark.svg';
  return `![${alt}](docs/delivery-overhead/${file}#gh-${theme}-mode-only)`;
}).join(' ');
const delta = (label, oldValue, newValue) => oldValue === newValue ? `${label} stayed at ${bytes(newValue)}` :
  `${label} ${newValue < oldValue ? 'fell' : 'rose'} by ${bytes(Math.abs(newValue - oldValue))}`;
const beforeTls = before.tls, afterTls = after.tls;
const total = delta('median TLS transfer', beforeTls + before.body, afterTls + after.body);
const body = delta('The Brotli body', before.body, after.body);
const overhead = delta('connection overhead', beforeTls, afterTls);
const caption = `On ${longDate(after.at)}, ${total} through the first page. ${body} and ${overhead}. [Chart data and method](docs/delivery-overhead/).`;
const peerLine = `The [1KB Club recheck on ${longDate(latestDate)}](COMPARISON.md#latest-1kb-club-comparison) measured **${bytes(latestTls)}** of TLS overhead here, or **${bytes(latestPacket)}** including estimated TCP/IP and DNS through close.`;
function replaceSection(doc, name, text) {
  const start = `<!-- ${name}:start -->\n`;
  const end = `\n<!-- ${name}:end -->`;
  const [prefix, rest, duplicate] = doc.split(start);
  const parts = rest?.split(end);
  if (duplicate !== undefined || parts?.length !== 2) throw new Error(`Missing or duplicate ${name} section`);
  return prefix + start + text + end + parts[1];
}

const page = readJSON(resolve(root, current.current.page.path));
const deployment = readJSON(resolve(root, current.current.deployment.path));
const sizes = [
  `| Measurement | Scope | Verified live ${longDate(deployment.verifiedAt)} |`,
  '| --- | --- | ---: |',
  `| Brotli response body | Encoded page body | ${bytes(page.brotli)} |`,
  `| Gzip response body | Encoded page body | ${bytes(page.gzip)} |`,
  `| Deflate response body | Encoded page body | ${bytes(page.deflate)} |`,
  `| Raw HTML | Decoded page | ${bytes(page.html)} |`,
].join('\n');
const readmePath = resolve(root, 'README.md');
const withChart = replaceSection(readFileSync(readmePath, 'utf8'), 'delivery-chart', [images, caption, peerLine].join('\n\n'));
publish(readmePath, replaceSection(withChart, 'page-sizes', sizes));

const methodPath = resolve(dir, 'README.md');
const method = `On ${longDate(after.at)}, median TLS overhead went from **${bytes(beforeTls)} to ${bytes(afterTls)}**. The Brotli body went from ${bytes(before.body)} to ${bytes(after.body)}, bringing the total TLS transfer from ${bytes(beforeTls + before.body)} to ${bytes(afterTls + after.body)}. Each median comes from three fresh connections. [Paired samples](../../${pair.path}).`;
publish(methodPath, replaceSection(readFileSync(methodPath, 'utf8'), 'paired-sample', method));
