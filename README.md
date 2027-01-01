# 1 KB website

My [homepage](https://tomkimberlin.com/) is a single HTML file that fits under the [1KB Club](https://1kb.club/) limit. On a fresh HTTPS connection, the TLS handshake alone transfers more data than the compressed page.

[View the HTML](index.html) · [Build and test](#build) · [Optimization notes](OPTIMIZATION.md) · [Measurements](COMPARISON.md)

## How it works

One request loads the page, including the styles, script and 🐙 favicon. It uses system fonts and follows the browser’s light or dark theme.

The build compresses the file with Brotli, gzip and deflate. On each request, nginx picks a version the browser accepts.

The server sends [page views and hellos](OPTIMIZATION.md#a-counter-without-a-second-request) in a `Server-Timing` header so everyone gets the same compressed HTML. JavaScript reads the counts and sends another request only if you tap **Say hi!**

<details>
<summary>Page sizes by encoding</summary>

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 31, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 791 B |
| Gzip response body | Encoded page body | 1,019 B |
| Deflate response body | Encoded page body | 1,007 B |
| Raw HTML | Decoded page | 2,081 B |
<!-- page-sizes:end -->

[Browser checks](measurements/page-20261231-input-rate-local.json) · [Live verification](measurements/deployment-20261231-input-rate.json)

</details>

## Delivery overhead

The chart counts TLS traffic in both directions through the first complete HTTP/2 response, minus the page itself. Both nginx builds served the same HTML with the same test certificates.

<!-- delivery-chart:start -->
The page is **791 B with Brotli**. In the [December 31, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,250 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,942 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 31, 2026 comparison measured 5,421 B for stock nginx and 4,458 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 31, 2026 comparison measured 5,421 B for stock nginx and 4,458 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **963 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

[Reproduce the chart](docs/delivery-overhead/README.md#refresh-after-every-optimization) · [Compare six 1KB Club sites](COMPARISON.md#latest-1kb-club-comparison) · [Inspect the protocol settings](TRANSPORT.md)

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

The optional optimizer tests (`npm run test:optimizers`) need Python 3.

</details>

## Hosting

I hand-tuned the original HTML and CSS in 2022 and later used AI to experiment with compression, caching and TLS. Today I self-host the site with [custom builds of nginx and OpenSSL](server/README.md). Cloudflare handles DNS.

## License

You can reuse my original HTML, CSS and tooling under the [MIT License](LICENSE). [Scope and third-party notices](LICENSE-SCOPE.md).
