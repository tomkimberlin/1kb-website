# Cold HTTP/2 delivery overhead

The [README chart](../../README.md#delivery-overhead) asks how many bytes it takes to deliver a page **after you subtract the page itself**.

Start a fresh TLS connection. Count bytes in both directions through the first complete HTTP/2 response. Subtract the entire encoded body. Stop there, before draining the connection or closing it. DNS and TCP/IP are outside this count.

| Question | Evidence |
| --- | --- |
| Where does the public number come from? | Three fresh connections to the public site with its real certificate chain |
| Which bars can I compare directly? | Both nginx bars use [three local rounds](#controlled-tests) with the same disposable chain on both servers |
| Why is Cloudflare here? | [One historical request](#why-the-old-baseline-was-replaced) through a temporary Worker on September 10, 2026 |
| What about the page and connection close? | The [Brave packet counts](../../COMPARISON.md#a-smaller-handshake-for-the-same-page) |

[verified.json](verified.json) holds the nine local exchanges, three public runs and hashes. Run `npm run check:measurements` from a built checkout to verify the saved figures offline. To collect new ones, [follow the refresh procedure](#refresh-after-every-optimization).

## Latest before and after

<!-- paired-sample:start -->
On December 15, 2026, median TLS overhead **went from 5,251 B to 5,250 B**. The Brotli body went from 565 B to 717 B. Total TLS traffic through the first page went from 5,816 B to 5,967 B. Each median comes from three fresh connections. [Paired samples](../../measurements/club/20261215T190932Z.json).
<!-- paired-sample:end -->

## December 11 check of the smaller handshake

The separate public recheck for the chart counted 5,618, 5,617 and 5,617 B. Subtract 389 B from the median and you get 5,228 B. That day’s paired medians differed by 36 B. The [compressed certificate message](../../measurements/deployment-20261211-cache.json) shrank by exactly 35 B. TLS signatures can vary slightly between connections.

## Controlled tests

<!-- controlled:start -->
| December 15, 2026 | TLS overhead | Encoded body subtracted |
| --- | ---: | ---: |
| Stock nginx 1.30.4 | 5,420 B | 1,816 B |
| Optimized nginx 1.30.8 | 4,454 B | 717 B |
| Stock nginx with precompressed HTML, 1.30.4 | 5,434 B | 717 B |
<!-- controlled:end -->

The chart uses the first two rows. Serving the same 717 B Brotli file on stock nginx raised its overhead by 14 B. Only the optimized server sends the two counters. Subtracting the body removes the savings from compressing the HTML, but the headers and framing can still change.

Each round rotates the three configurations. The [frozen October probe](default-reference/probe.py) uses identical headers and SNI with a fresh TLS context each time. It reads the OpenSSL MemoryBIO counters when the response completes. That last read can include control bytes that arrived with the page.

The servers have read-only filesystems, no external network and no published ports. The client joins only the target’s loopback namespace. A wrong test CA must fail. The [fixture builder](default-reference/prepare-fixture.py) generates the configurations and a disposable ECDSA P-256 chain. The checked-in PEM and configuration files in that folder belong to October. Production keys and caches stay out of the test.

## What “default” means here

The stock server runs the unmodified official nginx 1.30.4 Alpine image with OpenSSL 3.5.8. Its manifest is `nginx@sha256:dc5069ad14f19660b141b21236140b91656bf89bbc3e2417c70ae650cd66104c`.

I configured HTTPS, [HTTP/2](https://nginx.org/en/docs/http/ngx_http_v2_module.html#http2), the certificate and the document root. I adjusted workers, logs and temporary paths for unprivileged, read-only operation. The stock reference keeps ordinary static headers and ticket settings. [gzip](https://nginx.org/en/docs/http/ngx_http_gzip_module.html#gzip) and [certificate compression](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_certificate_compression) stay off. Only the third row serves a precompressed file on stock nginx.

The optimized server uses the deployed image, its HTTP/2 settings and its page handler, including the static file path. It starts with an empty certificate cache and compresses the test chain at runtime. Compare servers **within a run**. Generated chains, signatures and timestamps vary across runs.

## Why the old baseline was replaced

In the [September 10 route test](https://github.com/tomkimberlin/1kb-website/blob/d27361142429199c89e300630cbf9eb561eda9fe/TRANSPORT.md), the temporary Cloudflare Worker measured **6,203 B** and the direct route **5,377 B**. Each served the same 271 B Brotli body once over a cold connection.

I’d already changed OpenSSL, compressed the certificate chain, chosen a compact certificate profile, kept one small stateful ticket, stripped headers and precompressed the page. Calling that direct route “unoptimized” gave me too much credit. [history-data.json](history-data.json) keeps the original result. Only the nginx pair uses a stock reference.

## Refresh after every optimization

### Before deploying

Start the [paired public comparison](../../COMPARISON.md#reproduce-a-new-sample) with three own-site requests. After the deployment passes verification, update its evidence and finish the six-site comparison. Do this for runtime-only changes too. Keep the historical Cloudflare sample.

### On the Linux measurement host

Use the verified checkout, Python with `cryptography`, Docker and the existing images. Check the image IDs in [run-fixtures.sh](default-reference/run-fixtures.sh) against the frozen stock and client images and the deployed server. Update the optimized image pin if the runtime changed.

Run from the repository root. The public recheck here visits only the homepage. Keep the temporary directory private. Its archive contains the disposable test key.

```sh
set -eu
npm run build
stage=$(mktemp -d /tmp/onekb-default-reference-XXXXXX)
ref=docs/delivery-overhead/default-reference
# Use a separate source port range if the six-site probe has just run.
GALLERY_PORT=47530 sh tools/collect-gallery.sh "$stage/live" --own
python3 "$ref/prepare-fixture.py" --repo "$PWD" --out "$stage/source"
tar -C "$stage/source" -cf "$stage/input.tar" .
rm "$stage/source/key.pem"
sh "$ref/run-fixtures.sh" "$stage" "reference-$(date +%s)"
python3 "$ref/summarize.py" "$stage/results" > "$stage/fixture.json"
```

Check all three results per configuration. If a source port is busy or two records in one configuration have the same hash, set that batch aside and repeat all three rounds in a new directory. The probe timestamps to the second, so the runner waits a second between rounds.

### On the rendering machine

Point `stage` at the directory containing `fixture.json` and `live/`. Check the public browser cache in three fresh contexts with one return per context. Run `python3 tools/measure-transport.py --out NEW_FILE` three times with distinct output paths for fresh, resumed and reused connections. Keep these counters separate from the chart.

```sh
npm install --prefix "$stage/render" --no-save --package-lock=false sharp@0.35.5
SHARP_MODULE="$stage/render/node_modules/sharp" npm run render:chart -- --refresh "$stage/fixture.json" "$stage/live"
npm run check:measurements
```

The check recomputes the medians, checks dates, deployment evidence, image and body hashes, and compares the README and both SVGs with the generated output. Rendering alone cannot make old measurements current.

Inspect both themes and the [PNG](delivery-overhead.png). Commit the generated README sections, images and compact `verified.json` together. Verify the published GitHub README, then remove the private staging directory once the receipts are safe.

## Earlier live measurements

**Estimated delivery overhead was 6,919 B on December 1, 2026.** The estimate includes IPv4/TCP through close and DNS, minus the encoded body. The three runs varied slightly (6,918–6,970 B). [Full December 1 results](../../COMPARISON.md#cold-http2-measurements-on-december-1-2026).

The [latest 1KB Club comparison](../../COMPARISON.md#latest-1kb-club-comparison) reports the current six-site sample separately.

## December 11 check of the 389 B page

Before the certificate change, each public chart run measured 5,651 B including the page, or 5,262 B above it. [Brave](../../COMPARISON.md#counting-a-cold-browser-visit) showed 470 B in DevTools, 689 B in Navigation Timing and 0 B on return. [All four encodings, TLS and cache checks](../../measurements/transfer-20261211-brotli.json).

## Earlier December 11 check of the 391 B page

A second public run after the [December deployment](../../measurements/deployment-20261211-reflow.json) put overhead at **5,262 B** (5,263 / 5,262 / 5,262). Adding the 391 B body gives 5,653 B. The estimate including TCP/IP through close and DNS was 6,954 B above the body. A one-byte swing is within the variation between connections.

I also put the old page back on an isolated copy of the current server. The old and new pages measured 4,424 and 4,423 B above their bodies. The TLS signature message was one byte shorter in the new runs. Adding the bodies back in gives 4,800 and 4,814 B. The extra room for large text cost bytes, just as the [browser tests](../../OPTIMIZATION.md#the-most-expensive-word-on-the-page) suggested.

Brave loaded the public page in three fresh 390 × 844 contexts with JavaScript off. All three logged **472 B** in DevTools, **691 B** in Navigation Timing and **0 B** on return from a blank page in the same context. Each had one document and no subresources. The October DebugBear scan remains a separate result. All four bodies matched over HTTP/1.1, HTTP/2 and HTTP/3.

The [desktop probe](../../tools/measure-transport.py) used OpenSSL 3.5.10, without certificate compression. Across three runs, the median including the body was 6,328 B fresh, 4,115 B resumed and 485 B for another uncached GET on the same connection. The chart client uses OpenSSL 3.5.8 with certificate compression. [Control runs and browser counters](controls-20261211.json) · [Earlier public runs](../../COMPARISON.md#what-a-visit-cost-on-december-11-2026).

## Earlier nginx controls

The [391 B chart](https://github.com/tomkimberlin/1kb-website/blob/65914961b4fc63716af5e8d17fce03c8404dcf02/docs/delivery-overhead/verified.json) measured 5,414 B stock and 4,423 B optimized. The [389 B chart before the cache change](https://github.com/tomkimberlin/1kb-website/blob/1b6a51ce451d0acd714ae114fde50c58ae70adcf/docs/delivery-overhead/verified.json) measured 5,415 B and 4,441 B. Each used a different test chain. Neither used the public cache.

The [October 26 pair](default-reference-20261026.json) measured 5,421 and 4,432 B with nginx 1.30.4 on both sides. Its [public run](fresh-measurement.json) measured 5,252 B. Repeating the October pair with the December page and a new test chain gave 5,413 and 4,423 B. The December chart keeps the stock reference and uses the deployed 1.30.8 image for the optimized server.
