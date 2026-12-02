# 1kb website

My personal page at [tomkimberlin.com](https://tomkimberlin.com/), and an experiment in HTTPS delivery overhead. One HTML document carries the text, CSS and direct links, with native light/dark styling and no scripts or font downloads.

Certificates and connection setup cost more than the page itself. Precompressed bodies and patched nginx/OpenSSL builds reduce those bytes while preserving certificate validation and connection reuse. I built the original page years ago; Astra helped optimize it. [How it works](OPTIMIZATION.md).

## Delivery overhead

<!-- delivery-chart:start -->
![Cold HTTP/2 overhead: 5,247 B before, 5,226 B after, and 5,226 B on December 2, 2026. Earlier test values are in the chart data.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 overhead: 5,247 B before, 5,226 B after, and 5,226 B on December 2, 2026. Earlier test values are in the chart data.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

On December 1, 2026, median TLS transfer fell by 36 B through the first page. The Brotli body fell by 15 B and connection overhead fell by 21 B. [Chart data and method](docs/delivery-overhead/).

The [1KB Club recheck on December 2, 2026](COMPARISON.md#latest-1kb-club-comparison) measured **5,226 B** of TLS overhead here, or **6,918 B** including estimated TCP/IP and DNS through close.
<!-- delivery-chart:end -->

<details>
<summary>Page sizes, earlier delivery measurements and 1KB Club qualification</summary>

**Estimated delivery overhead was 6,919 B on December 1, 2026.** Across three cold connections (6,918–6,970 B), the estimate includes IPv4/TCP through close and DNS, with the 376 B Brotli body subtracted. Median TLS overhead through receipt of the page was 5,226 B. [Runs and certificate changes](COMPARISON.md#cold-http2-measurements-on-december-1-2026).

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 1, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 376 B |
| Gzip response body | Encoded page body | 534 B |
| Deflate response body | Encoded page body | 522 B |
| Raw HTML | Decoded page | 1,038 B |
<!-- page-sizes:end -->

Removing two line breaks saves two bytes in the HTML and three bytes in each gzip or deflate response.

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

`index.html` is the source; the build writes four representations and nginx's preload snapshot to `public/`, plus [build-report.json](build-report.json). Keep source ASCII and use character references for Unicode. The 128 B response allowance is a build budget. [Local build and browser checks](measurements/page-20261201-alias-local.json) · [Live verification](measurements/deployment-20261201-guard.json).

Optional browser comparisons need Playwright (`npm install --no-save --package-lock=false playwright`) and Chromium/WebKit (`npx playwright install chromium webkit`). Save the original HTML before editing, then run `npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML`. Python optimizer tests (`npm run test:optimizers`) need Python 3.

## Hosting

nginx runs directly on an Unraid/Docker host; Cloudflare provides DNS only. This control requires maintaining the server and patches, with availability tied to home power and connectivity. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification). GitHub pushes do not deploy the site.
