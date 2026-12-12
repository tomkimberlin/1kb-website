# 1KB website

[My website](https://tomkimberlin.com/) compresses to **389 bytes**. On [one cold visit](COMPARISON.md#the-6936-b-visit), my browser sent an estimated **3,074 bytes** in the other direction.

Years after I built my personal site, I tried to get it into [1KB Club](https://1kb.club/) without making it harder to read. It’s [one HTML file](index.html) with 18px type and room between the lines. No scripts, font downloads or extra requests to display the page.

The club’s scanner counts the page transfer. Once I got under a kilobyte, I wanted to know what it cost to open a connection, ask for that one file and hang up.

[Read the whole story](OPTIMIZATION.md) · [Build it locally](#build) · [Reproduce the chart](docs/delivery-overhead/README.md#refresh-after-every-optimization)

## A cold browser visit

Brave showed **470 B** for the document in DevTools on December 11, 2026. That covered 389 B of compressed HTML and 81 B of HTTP/2 headers and framing. A cached return took **0 B**.

I counted both directions from the first TCP packet through the last acknowledgment. Here’s the median of [nine fresh visits](COMPARISON.md#a-smaller-handshake-for-the-same-page), estimated [at a relay](COMPARISON.md#where-the-counters-start-and-stop) with a 1,500 B MTU.

| HTTP/2 over IPv4 | Bytes |
| --- | ---: |
| Browser → server | 3,074 |
| Server → browser, including those 470 B | 3,862 |
| **Total with DNS cached** | **6,936** |
| Separately measured DNS queries and replies | 508 |
| **Total with those lookups** | **7,444** |

<details>
<summary>The October DebugBear scan and December page sizes</summary>

[1KB Club’s scanner](https://1kb.club/submit/) measured **472 B** in [DebugBear on October 5, 2026](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview). That [Network Bytes result](measurements/debugbear-20261005.json) belongs to the October page.

<!-- page-sizes:start -->
| Measurement | Scope | Verified live December 11, 2026 |
| --- | --- | ---: |
| Brotli response body | Encoded page body | 389 B |
| Gzip response body | Encoded page body | 565 B |
| Deflate response body | Encoded page body | 553 B |
| Raw HTML | Decoded page | 1,084 B |
<!-- page-sizes:end -->

</details>

## Delivery overhead

At double text size, [my email address ran off the screen](OPTIMIZATION.md#the-most-expensive-word-on-the-page). Letting it wrap, declaring English and adding a main landmark cost 15 Brotli bytes. I got [two back](OPTIMIZATION.md#i-kept-the-slash) without changing the HTML.

Then I saved [35 bytes on the certificates](OPTIMIZATION.md#the-certificate-was-bigger-than-the-page). DevTools still said 470 B. All 35 came off the TLS handshake.

To see how much the server mattered, I gave two versions of nginx the same HTML and test certificates. I used a fixed HTTP/2 client for the graph so I could repeat the same request.

<!-- delivery-chart:start -->
The page is **389 B with Brotli**. In the [December 11, 2026 live recheck](docs/delivery-overhead/verified.json), the median was **5,228 B of TLS overhead** through the first response on three fresh connections. The estimated wire overhead through close, including DNS, was 6,920 B. Both figures exclude the encoded page body.

![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead.svg#gh-light-mode-only) ![Cold HTTP/2 TLS overhead. The September Cloudflare Worker hosting test measured 6,203 B. A separate December 11, 2026 comparison measured 5,415 B for stock nginx and 4,431 B for optimized nginx.](docs/delivery-overhead/delivery-overhead-dark.svg#gh-dark-mode-only)

The optimized server used **984 B (18%)** less TLS overhead in this [controlled test](docs/delivery-overhead/). The Cloudflare bar comes from a separate September hosting test.
<!-- delivery-chart:end -->

[Repeat the six-site comparison](COMPARISON.md#reproduce-a-new-sample) · [Check the protocols](TRANSPORT.md#verification)

## Build

From a full Git checkout, use Node.js (CI uses 24.22.1), npm, curl, `sh` and Bash.

```sh
npm ci
npm test
npm run check
npm run check:measurements
```

`npm test` builds the page first. To rebuild after editing `index.html`, run `npm run build`. The HTML, Brotli, gzip, deflate and nginx preload files go in `public/`. See [build-report.json](build-report.json) for sizes. The measurement checks replay saved evidence offline. The optional optimizer tests (`npm run test:optimizers`) need Python 3.

<details>
<summary>Compare a change in Chromium and WebKit</summary>

Save a copy of `index.html` before editing. Replace `PATH_TO_ORIGINAL_HTML` with the path to that copy.

```sh
npm install --no-save --package-lock=false playwright@1.63.0
npx playwright install chromium webkit
npm run test:browser -- --baseline PATH_TO_ORIGINAL_HTML
npm run test:browser:guards
```

With the email address wrapping, the page passed [all 64 layout checks](measurements/audit-20261211-local.json), up from 52. [Local browser results](measurements/page-20261211-brotli-local.json) · [Live verification](measurements/deployment-20261211-page-recheck.json)

</details>

## Hosting

I moved the page from a Cloudflare Worker to nginx at home so I could change what the server sends during the handshake. Cloudflare still handles DNS. I maintain the patches. When my power or internet goes out, so does the site.

The [hosting guide](server/README.md) covers the Unraid/Docker setup, deployment and rollback. Pushing to GitHub leaves the running site alone.
