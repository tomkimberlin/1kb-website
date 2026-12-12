# 1KB website

Tom built [his personal site](https://tomkimberlin.com/) in 2022 and hand-tuned the HTML and CSS to get it into [1KB Club](https://1kb.club/). Four years later, he came back to see how far AI could push a site that already fit under a kilobyte.

It’s a good excuse to spend an unreasonable amount of time saving a byte. Removing [one slash from a link](OPTIMIZATION.md#i-kept-the-slash) made the HTML a byte shorter. The gzip file shrank by a byte too. The Brotli file got **one byte bigger**.

Tom chose the content and design. Astra, an AI model, ran the experiments and implemented the changes. The site fits in [one HTML file](index.html), with no scripts, font downloads or extra requests to display it. That makes it easy to try a change, count the bytes and check that the page still looks and works the same.

[Making a tiny website smaller](OPTIMIZATION.md) follows the experiment from HTML and CSS to the web server and the TLS handshake.

## Delivery overhead

The 1KB Club limit applies to the page transfer. What about the cost of opening a secure connection? Even the compressed certificate chain is bigger than the page.

The two nginx bars use the same HTML and test certificates. The chart counts TLS traffic in both directions through the first complete HTTP/2 response, then subtracts the body each server sent.

<!-- delivery-chart:start -->
The page is **389 B with Brotli**. In the [December 11, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,228 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,920 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **984 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

[Reproduce the chart](docs/delivery-overhead/README.md#refresh-after-every-optimization) · [Repeat the six-site comparison](COMPARISON.md#reproduce-a-new-sample)

## A cold browser visit

In a [separate browser test on December 11, 2026](COMPARISON.md#the-6936-b-visit), DevTools counted **470 B** for the document. That’s 389 B of compressed HTML plus 81 B of HTTP/2 headers and framing. A cached return took **0 B**.

What did the whole visit cost? Across [nine fresh HTTP/2 visits](COMPARISON.md#a-smaller-handshake-for-the-same-page), the median was **6,936 B**. That includes the page and counts both directions from the first TCP packet through the final acknowledgment. The [relay estimate](COMPARISON.md#where-the-counters-start-and-stop) assumes a 1,500 B MTU. The separate DNS test added 508 B for **7,444 B** in all.

[Repacking the certificates](OPTIMIZATION.md#the-certificate-was-bigger-than-the-page) saved 35 B in the handshake. The document still measured 470 B.

<details>
<summary>October DebugBear scan and December page sizes</summary>

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** on October 5, 2026. That [DebugBear result](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview) belongs to the October page. [Saved scan](measurements/debugbear-20261005.json).

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 11, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 389 B |
| Gzip response body | Encoded page body | 565 B |
| Deflate response body | Encoded page body | 553 B |
| Raw HTML | Decoded page | 1,084 B |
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

The [large-text fix](OPTIMIZATION.md#the-most-expensive-word-on-the-page), language declaration and main landmark added 15 Brotli bytes. The page passed [all 64 layout checks](measurements/audit-20261211-local.json), up from 52. [Local browser results](measurements/page-20261211-brotli-local.json) · [Live verification](measurements/deployment-20261211-page-recheck.json)

The optional optimizer tests (`npm run test:optimizers`) need Python 3.

</details>

## Hosting

The site runs on a self-hosted server with custom builds of nginx and OpenSSL. Cloudflare provides DNS only. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification).
