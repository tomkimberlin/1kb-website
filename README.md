# 1kb website

My personal page at [tomkimberlin.com](https://tomkimberlin.com/), and an experiment in HTTPS delivery overhead. One HTML document carries the text, CSS and direct links, with native light/dark styling and no scripts or font downloads.

Certificates and connection setup cost more than the page itself. Precompressed bodies and patched nginx/OpenSSL builds reduce those bytes while preserving certificate validation and connection reuse. I built the original page years ago; Astra helped optimize it. [How it works](OPTIMIZATION.md).

## Delivery overhead

![Archived TLS overhead was 6,203 B for Cloudflare, 5,421 B for stock nginx and 4,432 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Archived TLS overhead was 6,203 B for Cloudflare, 5,421 B for stock nginx and 4,432 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The archived chart subtracts the complete page body from TLS bytes through the first HTTP/2 response. Both nginx tests used the same certificate chain. [Chart method and samples](docs/delivery-overhead/).

**Estimated delivery overhead was 6,932 B on December 1, 2026.** Across three cold connections (6,931–6,933 B), the estimate includes IPv4/TCP through close and DNS, with the 376 B Brotli body subtracted. Median TLS overhead through receipt of the page was 5,240 B. [Runs and certificate changes](COMPARISON.md#cold-http2-measurements-on-december-1-2026).

<details>
<summary>Current page sizes and 1KB Club qualification</summary>

| Measurement | Scope | Verified live December 1, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 376 B |
| Gzip response body | Encoded page body | 537 B |
| Deflate response body | Encoded page body | 525 B |
| Raw HTML | Decoded page | 1,040 B |

All four versions decode to the same HTML. Compared with October, the Brotli body is 15 bytes smaller and each fallback saves 4 bytes.

The last [1KB Club](https://1kb.club/submit/) scanner check was October 5: [report](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview), [evidence](measurements/debugbear-20261005.json).

</details>

## Build

Use a current supported Node.js release (CI pins 24.22.1), npm, curl, `sh` and Bash:

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`index.html` is the source; the build writes four representations and nginx's preload snapshot to `public/`, plus [build-report.json](build-report.json). Keep source ASCII and use character references for Unicode. The 128 B response allowance is a build budget. See the [December build measurements](measurements/page-20261201-parse-local.json) and the [live verification](measurements/deployment-20261201-parse.json).

Optional browser comparisons need Playwright (`npm install --no-save --package-lock=false playwright`) and Chromium/WebKit (`npx playwright install chromium webkit`). Save the original HTML before editing, then run `npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML`. Python optimizer tests (`npm run test:optimizers`) need Python 3.

## Hosting

nginx runs directly on an Unraid/Docker host; Cloudflare provides DNS only. This control requires maintaining the server and patches, with availability tied to home power and connectivity. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification). GitHub pushes do not deploy the site.
