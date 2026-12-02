import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require(process.env.SHARP_MODULE || 'sharp');
const chartDir = fileURLToPath(new URL('.', import.meta.url));
const dir = resolve(process.argv[2] || chartDir);
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const history = readJSON(resolve(dir, 'history-data.json'));
const fixture = readJSON(resolve(dir, 'default-reference-20261026.json'));
const live = readJSON(resolve(chartDir, '../../measurements/cold-http2-20261201.json'));

function liveMedian(id) {
  const { runs, bodyBytes } = live.phases.find(phase => phase.id === id);
  if (runs.length !== 3) throw new Error(`Expected three cold connections for ${id}`);
  return runs.map(run => run.tlsSent + run.tlsReceived - bodyBytes).sort((a, b) => a - b)[1];
}

const groups = [
  { title: 'Live site · December 1, 2026', rows: [
    ['Before', liveMedian('baseline')], ['After', liveMedian('certificateContexts')],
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
  const title = 'TLS overhead per cold HTTP/2 connection';
  const description = groups.map(group =>
    `${group.title}. ${group.rows.map(([label, value]) => `${label} ${bytes(value)}`).join(', ')}.`
  ).join(' ');
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="610" height="352" viewBox="0 0 610 352" role="img" aria-labelledby="title desc">',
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
      const width = (value * 344 / 6500).toFixed(3);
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
writeFileSync(resolve(dir, 'delivery-overhead.svg'), light);
writeFileSync(resolve(dir, 'delivery-overhead-dark.svg'), render(palettes.dark));
await sharp(Buffer.from(light)).flatten({ background: 'white' }).png().toFile(resolve(dir, 'delivery-overhead.png'));
