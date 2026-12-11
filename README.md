# 1kb website

[tomkimberlin.com](https://tomkimberlin.com/) is my personal site. One HTML file, no scripts, no font downloads and no extra requests to display it.

On December 11 I spent **15 Brotli bytes** to keep my email address on the screen at double text size, declare English and add a main landmark. The page used to overflow in 12 of 64 layout checks. It now fits in all 64. [Why the page grew](OPTIMIZATION.md#the-most-expensive-word-on-the-page) · [Browser and build results](measurements/audit-20261211-local.json).

## Delivery overhead

<!-- delivery-chart:start -->
The page is **391 B with Brotli**. In the [December 11, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,262 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,954 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,414 B for stock nginx and 4,423 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,414 B for stock nginx and 4,423 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **991 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

<details>
<summary>Page sizes and 1KB Club scanner result</summary>

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 11, 2026 | [Local candidate](measurements/page-20261211-brotli-local.json) |
| --- | --- | ---: | ---: |
| Brotli response body | Encoded page body | 391 B | 389 B |
| Gzip response body | Encoded page body | 565 B | 565 B |
| Deflate response body | Encoded page body | 553 B | 553 B |
| Raw HTML | Decoded page | 1,084 B | 1,084 B |
<!-- page-sizes:end -->

On December 11, 2026, [Chromium measured 472 B](COMPARISON.md#what-a-visit-cost-on-december-11-2026) for the received document in a fresh context and 0 B on a cached return. The 1 KB budget applies to the transfer. The decoded source is 1,084 B.

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** on October 5, 2026. The identical number is a coincidence. That [DebugBear result](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview) belongs to the October page. [Saved scan](measurements/debugbear-20261005.json).

</details>

## Build

Use a current supported Node.js release (CI pins 24.22.1), npm, curl, `sh` and Bash:

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`index.html` is the source. The build writes HTML, Brotli, gzip, deflate and nginx’s preload snapshot to `public/` and records their sizes in [build-report.json](build-report.json). [Local browser checks](measurements/page-20261211-reflow-local.json) and [live verification](measurements/deployment-20261211-reflow.json).

Skipping duplicate Brotli settings cut the median local build time from 438 ms to 311 ms over 12 alternating pairs. The deployment now checks all seven uploaded files against the local snapshot before activation. [Build and upload tests](measurements/audit-20261211-local.json).

Optional browser comparisons need Playwright (`npm install --no-save --package-lock=false playwright@1.63.0`) and Chromium/WebKit (`npx playwright install chromium webkit`). Save the original HTML before editing, then run `npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML`. Run `npm run test:browser:guards` to check reflow through 200% text size with extra spacing. Python optimizer tests (`npm run test:optimizers`) need Python 3.

## Hosting

nginx runs directly on an Unraid/Docker host. Cloudflare provides DNS only. This control requires maintaining the server and patches, with availability tied to home power and connectivity. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification). GitHub pushes do not deploy the site.
