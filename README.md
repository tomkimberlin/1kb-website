# 1kb website

[tomkimberlin.com](https://tomkimberlin.com/) is my personal site. It fits in one HTML file, with no scripts, font downloads or extra requests to display it. The page is only part of the download: the certificate and connection setup take several times as many bytes. [How I made it smaller](OPTIMIZATION.md).

## Delivery overhead

<!-- delivery-chart:start -->
The page is **376 B with Brotli**. In the [December 2, 2026 live recheck](COMPARISON.md#latest-1kb-club-comparison), the median was **5,226 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,918 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. September hosting test: Cloudflare Worker 6,203 B. Separate October controlled test: stock nginx 5,421 B, optimized nginx 4,432 B.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. September hosting test: Cloudflare Worker 6,203 B. Separate October controlled test: stock nginx 5,421 B, optimized nginx 4,432 B.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The patched nginx build saved **989 B (18%)** in this [controlled test](docs/delivery-overhead/). Cloudflare is from the earlier hosting test, not the nginx baseline.
<!-- delivery-chart:end -->

<details>
<summary>Page sizes and 1KB Club scanner result</summary>

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 1, 2026 | [Local candidate](measurements/page-20261211-reflow-local.json) |
| --- | --- | ---: | ---: |
| Brotli response body | Encoded page body | 376 B | 391 B |
| Gzip response body | Encoded page body | 534 B | 565 B |
| Deflate response body | Encoded page body | 522 B | 553 B |
| Raw HTML | Decoded page | 1,038 B | 1,084 B |
<!-- page-sizes:end -->

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** on October 5, 2026. That’s a dated [DebugBear result](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview), not the cost of a fresh connection. [Saved scan](measurements/debugbear-20261005.json).

</details>

## Build

Use a current supported Node.js release (CI pins 24.22.1), npm, curl, `sh` and Bash:

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`index.html` is the source. The build writes HTML, Brotli, gzip, deflate and nginx’s preload snapshot to `public/` and records their sizes in [build-report.json](build-report.json). [Local browser checks](measurements/page-20261201-alias-local.json) and [live verification](measurements/deployment-20261201-guard.json).

Optional browser comparisons need Playwright (`npm install --no-save --package-lock=false playwright`) and Chromium/WebKit (`npx playwright install chromium webkit`). Save the original HTML before editing, then run `npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML`. Python optimizer tests (`npm run test:optimizers`) need Python 3.

## Hosting

nginx runs directly on an Unraid/Docker host; Cloudflare provides DNS only. This control requires maintaining the server and patches, with availability tied to home power and connectivity. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification). GitHub pushes do not deploy the site.
