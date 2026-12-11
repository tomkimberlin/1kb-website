# Cold HTTP/2 delivery overhead

The graph counts **TLS bytes sent and received on a cold connection through the first complete HTTP/2 page response, minus the entire encoded body**. TCP/IP, DNS and connection-close traffic are excluded.

The top line of the [main README](../../README.md#delivery-overhead) comes from the public site. The two nginx bars answer a different question. What happens if both servers get the same certificate and the same page? The [latest nine local exchanges and three public visits](verified.json) include the byte counts and hashes behind the chart.

## Latest before and after

<!-- paired-sample:start -->
On December 11, 2026, median TLS overhead **went from 5,264 B to 5,228 B**. The Brotli body held at 389 B. Total TLS traffic through the first page went from 5,653 B to 5,617 B. Each median comes from three fresh connections. [Paired samples](../../measurements/club/20261211T232002Z.json).
<!-- paired-sample:end -->

## December 11 check of the smaller handshake

The public chart probe counted 5,618, 5,617 and 5,617 B including the 389 B body. That gives **5,228 B** of median TLS overhead. The [browser packet counts](../../COMPARISON.md#a-smaller-handshake-for-the-same-page) include the page and continue through connection close. The [public cache receipt](../../measurements/deployment-20261211-cache.json) records the exact 35 B saving in the compressed certificate message.

The two nginx tests use a fresh disposable chain and an empty certificate cache. The [preceding chart](https://github.com/tomkimberlin/1kb-website/blob/1b6a51ce451d0acd714ae114fde50c58ae70adcf/docs/delivery-overhead/verified.json) used a different test chain and measured 5,415 B for stock and 4,441 B for optimized nginx. The difference between those charts cannot measure the public cache change.

## December 11 check of the 389 B page

The three separate chart runs each measured 5,651 B in both directions through the first response, including the 389 B page. That leaves 5,262 B above the body. The [browser packet counts](../../COMPARISON.md#counting-a-cold-browser-visit) go further, through connection close. A fresh Brave document measured 470 B in DevTools, 689 B in Navigation Timing and 0 B on return. [All four encodings, TLS and cache checks](../../measurements/transfer-20261211-brotli.json).

Both nginx images used the same newly generated test chain for this comparison. The [earlier chart on December 11](https://github.com/tomkimberlin/1kb-website/blob/65914961b4fc63716af5e8d17fce03c8404dcf02/docs/delivery-overhead/verified.json) used a different disposable chain and measured 5,414 B for stock and 4,423 B for optimized nginx. Compare the two servers within each run. The live handshake used the public chain in both runs.

## Earlier December 11 check of the 391 B page

A second public run after the [December deployment](../../measurements/deployment-20261211-reflow.json) put overhead at **5,262 B** (5,263 / 5,262 / 5,262). Adding the 391 B body gives 5,653 B. The estimate including TCP/IP through close and DNS was 6,954 B above the body. A one-byte swing is within the variation between connections.

I also put the old page back on an isolated copy of the current server. The old and new pages measured 4,424 and 4,423 B above their bodies. The TLS signature message was one byte shorter in the new runs. Adding the bodies back in gives 4,800 and 4,814 B. The extra room for large text cost bytes, just as the [browser tests](../../OPTIMIZATION.md#the-most-expensive-word-on-the-page) suggested.

Brave loaded the public page in three fresh 390 × 844 contexts with JavaScript off. All three logged **472 B** in DevTools, **691 B** in Navigation Timing and **0 B** on return from a blank page in the same context. Each had one document and no subresources. The October DebugBear scan remains a separate result. All four bodies matched over HTTP/1.1, HTTP/2 and HTTP/3.

The [desktop probe](../../tools/measure-transport.py) used OpenSSL 3.5.10, without certificate compression. Across three runs, the median including the body was 6,328 B fresh, 4,115 B resumed and 485 B for another uncached GET on the same connection. The chart client uses OpenSSL 3.5.8 with certificate compression. [Control runs and browser counters](controls-20261211.json) · [Earlier public runs](../../COMPARISON.md#what-a-visit-cost-on-december-11-2026).

## Earlier live measurements

**Estimated delivery overhead was 6,919 B on December 1, 2026.** The estimate includes IPv4/TCP through close and DNS, minus the encoded body. The three runs varied slightly (6,918–6,970 B). [Full December 1 results](../../COMPARISON.md#cold-http2-measurements-on-december-1-2026).

The [latest 1KB Club comparison](../../COMPARISON.md#latest-1kb-club-comparison) reports the current six-site sample separately.

## Controlled tests

<!-- controlled:start -->
| December 11, 2026 | TLS overhead | Encoded body subtracted |
| --- | ---: | ---: |
| Stock nginx 1.30.4 | 5,415 B | 1,084 B |
| Optimized nginx 1.30.8 | 4,431 B | 389 B |
| Stock nginx with precompressed HTML, 1.30.4 | 5,431 B | 389 B |
<!-- controlled:end -->

The chart uses the first two rows. In the third, stock nginx serves the same Brotli file as the optimized server. Subtracting each entire body keeps compression savings out of the result. Headers and framing can still differ.

The [October 26 pair](default-reference-20261026.json) measured 5,421 and 4,432 B with nginx 1.30.4 on both sides. Its [public run](fresh-measurement.json) measured 5,252 B. On December 11 I kept the stock reference and compared it with the deployed nginx 1.30.8 image. As a cross-check, repeating the October 1.30.4 pair with the December page and the new test chain gave **5,413 and 4,423 B**. The test chain changed between October and December, so differences across those dates cannot be credited to the page or server alone.

The September 10 [Cloudflare route test](https://github.com/tomkimberlin/1kb-website/blob/d27361142429199c89e300630cbf9eb561eda9fe/TRANSPORT.md) was a separate experiment: **6,203 B** over a temporary Worker route versus **5,377 B** direct, with the same 271 B Brotli body. One cold connection per route. Those are not stock nginx measurements or a general provider ranking.

## What “default” means here

The stock reference is the existing **official nginx 1.30.4 Alpine image**, manifest `nginx@sha256:dc5069ad14f19660b141b21236140b91656bf89bbc3e2417c70ae650cd66104c`, running OpenSSL 3.5.8. Its unmodified binary serves the same HTML with ordinary static-response headers. HTTPS, HTTP/2, the test certificate and document root are explicitly configured. Worker count, logs and temporary paths are adapted for unprivileged, read-only isolation. No custom TLS library, certificate compression, ticket tuning, response-header stripping or application compression is enabled.

This is one defined stock-server reference, **not a default for every self-hosted website**. nginx's documented defaults leave [gzip](https://nginx.org/en/docs/http/ngx_http_gzip_module.html#gzip) and [certificate compression](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_certificate_compression) off; HTTPS and [HTTP/2](https://nginx.org/en/docs/http/ngx_http_v2_module.html#http2) need configuration.

The optimized arm uses the deployed image with its HTTP/2 settings and page handler, including the static file path. Both servers get the same disposable ECDSA P-256 chain. The optimized server compresses that chain at runtime with an empty certificate cache. Production keys and caches stay out of the experiment. The [frozen probe](default-reference/probe.py) is byte-identical to October’s. The [fixture builder](default-reference/prepare-fixture.py) generates the current configurations. The checked-in PEM and configuration files in that folder belong to October.

## Why the old baseline was replaced

The old **5,377 B** point already had custom OpenSSL with certificate compression, a compact certificate profile/chain, one small stateful ticket, stripped response headers and precompressed page bodies. Calling it “unoptimized” overstated the baseline. It remains in [history-data.json](history-data.json), with its original source references, rather than being rewritten as a stock measurement.

## Refresh after every optimization

After verifying the deployment, update the [paired public samples](../../COMPARISON.md#reproduce-a-new-sample) and the current deployment reference. Keep the historical Cloudflare sample. Repeat the following before publishing the README, including for a runtime-only change.

1. Build the verified page. Check the image IDs in [run-fixtures.sh](default-reference/run-fixtures.sh) against the frozen stock and client images and the deployed server image. Update the optimized image pin if the runtime changed.
2. On the Linux measurement host with those images already present, use a private temporary directory, Python with `cryptography` and the matching checkout. Run the public probe only against the homepage. Keep the private results outside Git.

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

The fixture probe timestamps samples to the second. Two stock runs at 23:21:32 UTC on December 11 had the same byte counts and identical records. The chart check rejected that batch. The runner now leaves a second between rounds. Rerun the whole fixture if two records in one arm have the same hash.

Check all three results before importing. A source port still in use can fail before any request leaves the client. Keep the failed attempt separate and repeat all three rounds with free ports.

3. On the rendering machine, point `stage` at the directory containing `fixture.json` and `live/`. Use Node.js and Sharp 0.35.5. Check the public browser cache with three fresh contexts and three returns. Run `python3 tools/measure-transport.py --out NEW_FILE` three times for fresh, resumed and connection-reuse counters. Record them separately from the chart.

```sh
npm install --prefix "$stage/render" --no-save --package-lock=false sharp@0.35.5
SHARP_MODULE="$stage/render/node_modules/sharp" npm run render:chart -- --refresh "$stage/fixture.json" "$stage/live"
npm run check:measurements
```

4. Inspect both themes and the [PNG](delivery-overhead.png). Commit the generated README sections, images and compact `verified.json` together. Verify the GitHub README after merging. Remove the private staging directory once the receipts are safe.

The existing offline check binds the chart to the verified deployment, latest evidence, server image and body hashes. It recomputes medians from three fresh connections per arm, checks sample dates and compares both SVGs and the README with the generated output. Running the renderer alone cannot refresh old measurements.

The three isolated rounds rotate stock identity, optimized Brotli and stock Brotli. Each request gets a fresh TLS context and the same headers and SNI. A wrong test CA must fail. The servers have read-only filesystems, no external network and no published ports. The client joins only the target’s loopback namespace. The probe counts MemoryBIO bytes at the completed response, before drain or close. A read can include co-arriving control bytes. Generated certificates, signatures and timestamps vary between runs.
