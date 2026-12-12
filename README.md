# 1kb website

Years after I built [tomkimberlin.com](https://tomkimberlin.com/), I tried to get my personal site into [1KB Club](https://1kb.club/) without making it harder to read. It’s one HTML file, with no scripts, font downloads or extra requests to display it.

Once the page transfer fit under 1 KB, I wondered how small I could make the whole first visit. The browser and server exchange thousands of bytes before the page even arrives. I count packets in both directions through connection close and measure DNS separately.

I wrote up [the optimization story](OPTIMIZATION.md) and [how to reproduce the measurements](COMPARISON.md#reproduce-a-new-sample).

## Delivery overhead

<!-- delivery-chart:start -->
The page is **389 B with Brotli**. In the [December 11, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,228 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,920 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **984 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

## A cold browser visit

On December 11, 2026, nine fresh HTTP/2 visits through the measurement relay used a median **6,936 B** in both directions through connection close, including the page. That estimate assumes a 1,500 B MTU. The separate DNS test added 508 B for **7,444 B** in all. [See the packet counts](COMPARISON.md#a-smaller-handshake-for-the-same-page).

I spent [15 Brotli bytes](OPTIMIZATION.md#the-most-expensive-word-on-the-page) to keep my email address on screen at double text size, declare English and add a main landmark. The page passed all 64 layout checks, up from 52. I got [two bytes back](OPTIMIZATION.md#i-kept-the-slash) without changing a character and saved [35 more in the TLS handshake](OPTIMIZATION.md#the-certificate-was-bigger-than-the-page).

<details>
<summary>Page sizes and 1KB Club scanner result</summary>

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 11, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 389 B |
| Gzip response body | Encoded page body | 565 B |
| Deflate response body | Encoded page body | 553 B |
| Raw HTML | Decoded page | 1,084 B |
<!-- page-sizes:end -->

On December 11, 2026, [Brave measured 470 B](COMPARISON.md#the-6936-b-visit) for the received HTTP/2 document in DevTools and 0 B on a cached return.

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** on October 5, 2026. That [DebugBear result](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview) belongs to the October page. [Saved scan](measurements/debugbear-20261005.json).

</details>

## Build

Use a current supported Node.js release (CI pins 24.22.1), npm, curl, `sh` and Bash:

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`index.html` is the source. The build writes HTML, Brotli, gzip, deflate and nginx’s preload snapshot to `public/` and records their sizes in [build-report.json](build-report.json). [Local browser checks](measurements/page-20261211-brotli-local.json) and [live verification](measurements/deployment-20261211-page-recheck.json).

Skipping duplicate Brotli settings cut the median local build time from 438 ms to 311 ms over 12 alternating pairs. The deployment now checks all seven uploaded files against the local snapshot before activation. [Build and upload tests](measurements/audit-20261211-local.json).

Optional browser comparisons need Playwright (`npm install --no-save --package-lock=false playwright@1.63.0`) and Chromium/WebKit (`npx playwright install chromium webkit`). Save the original HTML before editing, then run `npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML`. Run `npm run test:browser:guards` to check reflow through 200% text size with extra spacing. Python optimizer tests (`npm run test:optimizers`) need Python 3.

## Hosting

nginx runs directly on an Unraid/Docker host. Cloudflare provides DNS only. This control requires maintaining the server and patches, with availability tied to home power and connectivity. See [hosting and rollback](server/README.md) and [protocol verification](TRANSPORT.md#verification). GitHub pushes do not deploy the site.
