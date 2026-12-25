# 1 KB website

A single-file personal website built to fit the [1KB Club](https://1kb.club/) transfer limit. This repository measures the compressed page size and the total traffic for a cold HTTPS visit.

[Live site](https://tomkimberlin.com/) · [Build and test](#build) · [Optimization notes](OPTIMIZATION.md)

The [HTML and CSS](index.html) were hand-tuned in 2022. Later AI-assisted experiments covered compression, server configuration and TLS.

You can reuse my original HTML, CSS and tooling under the [MIT License](LICENSE). [Scope and third-party notices](LICENSE-SCOPE.md).

## Delivery overhead

The chart counts TLS traffic in both directions through the first complete HTTP/2 response, minus the encoded page body. The two nginx configurations served the same HTML with the same test certificates.

<!-- delivery-chart:start -->
The page is **733 B with Brotli**. In the [December 15, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,250 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,942 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 15, 2026 comparison measured 5,421 B for stock nginx and 4,455 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 15, 2026 comparison measured 5,421 B for stock nginx and 4,455 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **966 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

[Reproduce the chart](docs/delivery-overhead/README.md#refresh-after-every-optimization) · [Repeat the six-site comparison](COMPARISON.md#reproduce-a-new-sample)

## A cold browser visit

The page shows two numbers. Page views count fresh loads, including reloads and some bots. Hellos count taps on **Say hi!**. Both arrive with the HTML. The only extra request happens when you say hi.

On December 15, 2026, [Brave DevTools](COMPARISON.md#a-button-one-line-high) measured a median of **836 B** for a fresh visit and **0 B** for a cached return. A cached page keeps its last snapshot. Without JavaScript, the counters and button stay hidden.

The [December 11 packet count](COMPARISON.md#a-smaller-handshake-for-the-same-page) followed the earlier page through connection close. The median was **6,936 B** in both directions, plus 508 B for DNS. [Repacking the certificates](OPTIMIZATION.md#the-certificate-was-bigger-than-the-page) saved 35 B in the handshake.

<details>
<summary>October DebugBear scan and December page sizes</summary>

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** on October 5, 2026. That [DebugBear result](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview) belongs to the October page. [Saved scan](measurements/debugbear-20261005.json).

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 15, 2026 | [Local candidate](measurements/page-20261225-transfer-local.json) |
| --- | --- | ---: | ---: |
| Brotli response body | Encoded page body | 733 B | 694 B |
| Gzip response body | Encoded page body | 978 B | 951 B |
| Deflate response body | Encoded page body | 966 B | 939 B |
| Raw HTML | Decoded page | 1,872 B | 1,872 B |
<!-- page-sizes:end -->

</details>

## Build

Use a full Git checkout, Node.js (tested with 24.22.1), npm, curl, `sh` and Bash.

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`npm test` builds the page first. To rebuild after editing `index.html`, run `npm run build`. The build writes HTML, Brotli, gzip, deflate and nginx’s preload snapshot to `public/` and records their sizes in [build-report.json](build-report.json). The measurement checks replay saved evidence offline.

<details>
<summary>Check a change to the page</summary>

Save a copy of `index.html` before editing. Replace `PATH_TO_ORIGINAL_HTML` with the path to that copy.

```sh
npm install --no-save --package-lock=false playwright@1.63.0
npx playwright install chromium webkit
npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML
npm run test:browser:guards
```

On December 11, the [large-text fix](OPTIMIZATION.md#the-most-expensive-word-on-the-page), language declaration and main landmark added 15 Brotli bytes. A [Brotli encoding change](OPTIMIZATION.md#i-kept-the-slash) saved two bytes without changing the HTML. The page passed [all 64 layout checks](measurements/audit-20261211-local.json), up from 52.

[December 15 browser results](measurements/page-20261215-regular-local.json) · [Live verification](measurements/deployment-20261215-regular.json)

The optional optimizer tests (`npm run test:optimizers`) need Python 3.

</details>

## Hosting

The site runs on a self-hosted server with custom builds of nginx and OpenSSL. Cloudflare provides DNS only. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification).
