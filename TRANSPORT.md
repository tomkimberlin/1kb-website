# Delivery settings

The page size in [build-report.json](build-report.json) covers the response body. Total traffic also includes request and response headers, TLS, DNS and network framing. Connection reuse, browser caching and client behavior affect that total.

The [December 11 browser tests](COMPARISON.md#a-smaller-handshake-for-the-same-page) count both directions through close. Separate ledgers cover [the page](measurements/wire-20261211-brotli.json) and [the smaller handshake](measurements/wire-20261211-cache.json). The [public cache update](measurements/deployment-20261211-cache.json) took the complete Brotli CompressedCertificate message from 1,509 B to 1,474 B. The 389 B page, all three certificates and the TLS settings stayed the same. The [October 23 deployment](measurements/deployment-20261023-len.json) and [its connection measurements](measurements/overhead-20261023-len.json) describe the 389 B Brotli version served at the time.

## Main website

nginx serves `tomkimberlin.com` directly. Cloudflare provides DNS only for this hostname.

- **Compression:** nginx serves precompressed Brotli, deflate, gzip or identity bytes according to `Accept-Encoding`, including quality weights, optional whitespace and exclusions.
- **Page delivery** uses the release loaded by each worker. Common GET and HEAD requests read the selected precompressed file through a cached descriptor. For other encoding lists and conditional requests, the njs handler decodes one entry from the release’s preloaded `representations.json`. [Combined delivery benchmark](measurements/combined-delivery-20261201-local.json).
- **Counters** share a Server Timing entry. For example, `Server-Timing: v;desc=45.2` means 45 page views and two hellos. Both delivery paths count successful homepage GETs with `Sec-Fetch-Dest: document`, excluding explicit prefetches. Browser-like probes count too. The inline script assigns the numbers to text outputs.
- **Say hi** sends an empty `POST /hi` to the main HTTPS host. The handler checks the origin and returns the new total as an uncached JSON number. The button allows one success per load. Reloads, retries after lost replies and automated clients can add more. Neither counter identifies visitors.
- **Headers:** normal HTTP/2 responses keep Date, Content-Type, Content-Encoding, Vary and Cache-Control. Server is suppressed. Content-Length is omitted for HTTP/2 and HTTP/3 and retained for HTTP/1 framing. Retaining it for HTTP/1.0 lets clients that request keep-alive reuse the connection; the earlier handler closed GET connections instead.
- **HTTP/1 persistence:** the redundant `Connection: keep-alive` field is omitted on persistent HTTP/1.1 responses, saving 24 bytes. HTTP/1.0's explicit keep-alive field, close signals and upgrades are preserved. The [before/after checks](measurements/http1-20260922.json) verify framing and actual connection reuse.
- **HTTP/1 syntax:** HTTP/1.1 responses omit optional spaces after header colons and use an empty reason phrase. The required space after the status code remains. The normal 200 response saves eight more bytes, reducing its headers from 177 to 169 bytes. HTTP/1.0 serialization is unchanged. [RFC 9112 §§4–5](https://www.rfc-editor.org/rfc/rfc9112.html#section-4) defines the permitted syntax.
- **Header encoding:** the nginx patch uses HPACK static name indices and QPACK static name/value entries. HTTP/3 explicitly sends `text/html; charset=utf-8`, which has a one-byte QPACK entry. The [status-field update](measurements/status-encoding-20261023-len-live.json) saves 1 B on each tested alias redirect in HTTP/2 and HTTP/3, and 5 B on HTTP/3 404s. Main-page status fields and bodies are unchanged.
- **HTTP/2 setup:** the receive window starts at the 65,535-byte protocol default and grows when request data arrives. The maximum inbound frame size stays at the 16,384-byte default. The matching stream-window and frame-size settings, and an unnecessary initial table-size reset, are omitted.
- Requests carrying a body or an Expect header use the original body reader. In 24 public delayed-upload checks over HTTP/1.1, HTTP/2 and HTTP/3, the server finished reading before it returned the page. [Public measurements](measurements/delivery-uploads-20261201-live.json).
- **HTTP/2 response records** can carry HEADERS and DATA together for GET 200 bodies up to 1,024 B. Larger in-memory returns also qualify when the encoded headers and body total at most 1,131 B. In the December 1 staging test, the 1,038 B page saved a 22 B TLS wrapper for `Accept-Encoding: identity;q=1`. Plain `identity` uses the file and sends HEADERS before a slow read. [September record measurements](measurements/response-records-20260922.json). [December measurements and replay](measurements/http2-memory-records-20261201-local.json). On December 11 the HTML grew to 1,084 B. With `identity;q=1` the headers and data arrived in separate TLS reads after the edit and in one read before it. The 59 B cold header block in the earlier test would put this page 12 B above the combined threshold. Plain identity used separate reads both times. Both Brotli checks kept headers and data together. [First-response observations](measurements/transfer-20261211-reflow.json).
- **Redirects and errors:** empty bodies avoid HTML boilerplate and omit Content-Type. An HTTP/2 alias redirect sends only Date and Location.
- **Caching:** `max-age=86400` allows a fresh browser cache to satisfy repeat visits. Vary keeps cached representations separate.
- **Certificates:** ECDSA P-256, one hostname per certificate, Let's Encrypt's `tlsserver` profile and ISRG Root X2 chain preference.
- **Certificate compression:** the pinned OpenSSL build enables Brotli, zlib and Zstandard. nginx loads static certificates and enables compression for clients that support it. The Brotli encoder compares its default with a quality-10, 2,048-byte-window pass and keeps the smaller output. If the optional pass cannot allocate its buffer, the successful default and the caller's error queue are preserved. This runs during static-certificate precompression; renewal uses the same comparison for the new certificates.
- **Offline certificate cache:** the runtime can load a smaller precomputed Brotli message from `/tls/compressed/`. The [loader](server/certificate-cache.patch) keys files by the exact Certificate-body SHA256 and requires complete decompression, exact length and byte equality before using one. Missing or invalid files preserve ordinary compression. The [September 22 comparison](measurements/certificate-cache-20260922.json) saved 9 bytes for the measured main-host certificate, 8 for `www` and 2 for `tom.kimberlin.net`, conditional on client certificate-compression support. The [September 26 recipe tests](measurements/certificate-cache-20260926-local.json) keep the same main chain at 1,478 bytes and save another 3 and 2 bytes on the two aliases, producing 1,497 and 1,488 bytes. That recipe is now deployed; renewal may produce different savings.
- **Resumption:** a shared session cache and OpenSSL `NumTickets 1` support reuse with one stateful TLS 1.3 ticket.
- **Protocols:** TLS 1.2/1.3 and HTTP/2 are enabled. HTTP/3 is available without an Alt-Svc or DNS advertisement.
- **QUIC parameters:** omit `ack_delay_exponent=3` and `max_ack_delay=25`, their [RFC 9000 defaults](https://www.rfc-editor.org/rfc/rfc9000.html#section-18.2), saving [6 B](measurements/quic-defaults-20261023-live.json). Native OpenSSL QUIC also omits `max_udp_payload_size=65527` and `active_connection_id_limit=2`, saving [another 9 B](measurements/quic-native-defaults-20261023-live.json): 102 → 96 → 87 B, with unchanged effective values. Nondefaults stay explicit. The pinned native caller uses the full parameter buffer; other backends retain their existing encoding and early-data context. Builds check 207 serializer cases and 129 rejection controls per backend guard variant.
- **QUIC STREAM offsets:** [RFC 9000 §19.8](https://www.rfc-editor.org/rfc/rfc9000.html#section-19.8) defines an omitted Offset as zero. [Matched observations](measurements/quic-stream-offset-20261023-len-live.json) show 1 B less in each of three first-accepted zero-offset frames. The image gate covers encoding, splitting and requeue paths; this establishes no fixed whole-exchange saving.
- **QUIC response FIN:** [RFC 9000 §19.8](https://www.rfc-editor.org/rfc/rfc9000.html#section-19.8) carries FIN in the STREAM type. [Accepted response framing](measurements/quic-fin-20261023-live.json) removes a separate empty final frame: 9 → 4 B of frame headers in the observations. Type size is source-derived; other widths are observed. Local lifecycle/recovery gates passed; no fixed public exchange saving is claimed.
- **QUIC packet-final LEN:** [Separate response-field evidence](measurements/quic-stream-length-20261023-live.json) records 4 → 2 B of accepted response frame headers. Historical FIN 9 → 4 B remains dated. Local paired exchanges and the ARM64 assembly-cost tradeoff are recorded in the [deployment evidence](measurements/deployment-20261023-len.json); no fixed public exchange or speed claim follows.

- **Adjacent QUIC STREAM writes:** the [bounded queue patch](server/quic-adjacent-stream.patch) joins two fresh, contiguous, nonfinal single-buffer writes on the same application stream. It retains both chains and rejects reused buffers, gaps, closing connections, invalid offsets and a third write. In isolated paired tests, control-stream headers shrank from 7 to 3 bytes and each of three resumed exchanges saved 4 bytes after subtracting the complete 389-byte encoded body. Cold packetization varied; no uniform cold-exchange or latency saving is claimed. The build gate covers ownership, flow control, split/requeue and independent frame decoding. Fresh [public observations](measurements/quic-adjacent-20261025-adjacent-live.json) confirm the same 7 → 3 B control-header change. [Browser checks](measurements/browser-20261025-adjacent-live.json) cover native HTTP/3, ordinary TCP navigation and both fallback encodings.

The [transport audit](measurements/payload-20260912.json) measured a 63-byte HTTP/2 header block and a 43-byte HTTP/3 header block. Date compression varies with its value. Changing TLS buffers alone—1, 4, 16 or 32 KB—produced the same traffic totals. The later saving came from avoiding an early response flush.

The [Dockerfile](server/Dockerfile), [nginx configuration](server/nginx.conf) and [request handler](server/site.js) define these settings. [Server configuration](server/README.md) covers certificate renewal and deployment.

The optional [certificate optimizer](server/cache-certificates.sh) runs in a separate container before a new certificate release is published. It receives public PEM files only, has no network access and publishes cache entries atomically. It retains any smaller exact saved candidate and its matching provenance, rejects output paths that alias its inputs, and checks the prebuilt encoder's recipe and binary hash against its adjacent manifest before loading it. A 45-second deadline with five-second forced-stop grace bounds this optional step; errors retain normal compression and do not delay renewal indefinitely. The runtime loader always validates against the newly loaded certificate, so an old entry cannot substitute a stale chain.

The image build runs 12 cache-loader cases covering valid installation, interrupted and short reads, malformed/stale/non-improving input, file-type checks and preservation of the fallback cache. The harness also injects allocation failures, checks existing OpenSSL errors and marks, and verifies successful retries. The September 22 audit also recorded six nginx configuration checks covering supported static use and rejecting incompatible configurations. The archived public fixture tests serialization and cache behavior without relying on its validity dates. The [local results](measurements/transport-20260926-local.json) record the allocation sweep and ASan/UBSan runs, including their platform limits.

The [October 22 bounded distance search](measurements/certificate-distance-pool-20261022-local.json) compares 64 legal distance-code choices while retaining the existing recipe, exact decoder checks and saved smaller output. Local and constrained Docker checks reduce the main certificate payload from 1,489 to 1,487 bytes, with 2–4 bytes saved on the aliases. [Live activation](measurements/deployment-20261022-followup.json) confirms complete messages of 1,499/1,505/1,503 bytes, including framing. Three cold exchanges show a two-byte median TLS reduction; packet-estimate ranges overlap. [Fresh measurements](measurements/overhead-20261022-certificate.json). Optional trial errors keep the validated baseline; a five-second trial-launch budget supplements the existing external deadline.

The [October 23 cache update](measurements/deployment-20261023-certificate.json) saves another 1 B on the main host and 3 B on `www`, preserving the exact decoded certificates. Complete messages are 1,498/1,502/1,503 B. The [saved streams](compression/certificates/README.md) retain their original producer metadata; the deployed encoder and renewal recipe are unchanged.

## Repeated HTTP/2 page requests

nginx can reuse the public HTML headers it already sent on a connection. In a test with the production nginx build, the first Brotli response used a 63 B header block. A repeat used 6 B with the same HTTP date and 29 B with a new date. The page, cache policy and date delivered to the client were the same in both builds. A client that reduces the header table below 4,096 B keeps the original encoding. [Measurements and replay command](measurements/http2-public-fields-20261201-local.json).

## Small page packet tests

The [December 25 loopback measurements](measurements/transfer-20261225-isolated.json) hold the page, certificates and image constant while changing five settings. Both ports serve the 694 B body. The [live visits](COMPARISON.md#fewer-packets-for-the-same-page) also include the smaller body and real certificates.

- `http2_batch_ticket` lets Linux combine a TLS 1.3 ticket with output already available in that read event. It releases the socket before waiting for more input. When the client sent its handshake completion and request together, the median fell from 18 to 16 packets. Separate writes gave 19 and 18.
- `quic_batch_reads` services up to three already queued datagrams on epoll. A split Initial took six datagrams through the response instead of seven. A single Initial took five on both ports.
- `quic_skip_initial_mtu_probe` keeps the initial path at 1,200 B. Migration still uses nginx’s normal path checks. The 64 KiB control took six more packets, so this is specific to a tiny site.
- `quic_defer_idle_stream_credit` holds the last bidirectional stream credit until another request. `http3_max_concurrent_streams 129` leaves 128 credits available while idle.

A separate [HTTP/2 check](tools/verify-http2-counter.py) compares the previous and new images. For two-digit counters, the first HPACK block stayed at 85 B. A repeat went from 85 to 18 B in the same second or 41 B with a new date. The encoder can reuse the name of the timing field while sending the new counts.

To repeat the paired test on a Linux Docker host, build the [runtime](server/README.md#build-and-deploy) and the HTTP/2 client from [gallery.Dockerfile](tools/gallery.Dockerfile) using its expected base tag. Use a Python 3.13 client with [aioquic](tools/requirements.txt) for HTTP/3. Install `cryptography` locally to make the disposable chain. Supply the three local image tags below.

```sh
npm run build
work=$(mktemp -d)
(umask 022 && python3 tools/prepare-transfer-fixture.py "$work/input")
bash tools/run-transfer-fixture.sh "$work/input" "$work/reports" "$SERVER" "$H2_CLIENT" "$H3_CLIENT"
```

Only the test containers share the isolated network. Neither listener publishes a port. The HTTP/2 packet counter uses `NET_RAW` there. The credit test includes canceled streams, loss and bursts up to 300 requests. Delete the disposable fixture after saving the reports.

## Fewer HTTP/3 frame headers

nginx queued the server’s handshake in four writes. Splitting the certificate across two packets produced a fifth CRYPTO frame. The [queue change](server/quic-join-handshake.patch) joins up to four adjacent, unsent buffers at the same Handshake level before the ordinary packet split. It stops at 4,096 B. The TLS messages and their order are unchanged.

On December 25 the [isolated test](measurements/handshake-20261225-local.json) and [live browser](measurements/wire-20261225-frames.json) both went from five frame headers to two, saving 14 B. The isolated full visits took nine datagrams in both cases. The Docker build runs the [split, release and retransmission checks](tools/verify-quic-handshake.c). The [runtime report](measurements/deployment-20261225-frame-runtime.json) records the image and protocol checks.

## TLS handshake records

The runtime includes the [TLS flight patch](server/tls-flight.patch). The patch combines the server's encrypted TLS 1.3 handshake messages into fewer records. With the tested AES-128-GCM cipher and no padding, each record adds 22 bytes: a five-byte header, one inner content-type byte and a 16-byte authentication tag.

| Handshake | Original records | Combined records | Record overhead saved |
| --- | ---: | ---: | ---: |
| Full, including Certificate or CompressedCertificate | 4 | 1 | 66 bytes |
| Resumed, without early data | 2 | 1 | 22 bytes |

These figures count record overhead independently of certificate and ECDSA signature sizes. They apply when the messages fit within the permitted record size; smaller negotiated limits can require more records. They are separate from the 22-byte HTTP/2 response saving above and do not change the page body.

The patch accumulates at most 16 KiB of handshake plaintext and uses OpenSSL's existing record writer. Overflow sends the accumulated prefix and returns to ordinary writes. Each logical message still updates the transcript once. Finished remains the final message under the handshake keys, and the existing flush precedes the switch to application keys. [RFC 8446 §5.1](https://www.rfc-editor.org/rfc/rfc8446.html#section-5.1) permits combining handshake messages while preserving record boundaries at key changes; [§4.4.4](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.4) defines Finished authentication and the following application-key records.

QUIC, TLS 1.2, client authentication, early data, asynchronous mode, server message callbacks and handshake mutation callbacks retain their original paths. Pending post-handshake authentication is excluded. The change preserves the negotiated keys, cipher, certificate validation and Finished verification.

The [TLS regression harness](tools/verify-tls-flight.c) passed 23 cases locally on macOS using verified client/server handshakes and application data. It covers Brotli certificate compression, HelloRetryRequest, actual session resumption, record-size limits, oversized certificates, partial-write mode, forced write retries, clear/reuse/free during pending output, and allocation failures that deliver alerts and recover. Async mode and accepted or rejected early data retain separate handshake records. A resumed test with a negotiated test extension forces retries while the combined buffer is pending; the extension is absent from the server configuration. The September 22 build also passed 219 tests across 23 selected upstream OpenSSL recipes. These checks establish the tested protocol and lifecycle behavior; they are not a claim of universal client compatibility or a complete browser-load measurement.

The September 26 Alpine image build passes 22 TLS cases and explicitly skips the async case: its OpenSSL reports `ASYNC_is_capable() == 0`. That platform limit is recorded in the [deployment evidence](measurements/deployment-20260926.json); the earlier macOS async check remains separate evidence. The runtime patch is unchanged by the test's capability check.

A broader [October 22 upstream check](measurements/upstream-tls-20261022-local.json) runs 42 selected recipes with zlib and Brotli: 41 pass, and one exposes an upstream TLSProxy bookkeeping defect when repacking several messages in one record. An isolated diagnostic correction preserves the record byte-for-byte and passes that test. The zlib-only control also identifies an exact-trace fixture that assumes separate records. Original upstream fixtures remain unchanged; these are documented representation-sensitive limitations, not silently counted passes.

[OpenSSL 3.5.9](https://openssl-library.org/news/openssl-3.5-notes/) fixes signature-validity bounds when `SSL_set_SSL_CTX` changes context; nginx calls that API during SNI selection. The [compatibility checks](measurements/openssl-359-20261022-local.json) preserve the patches and tested defaults, including 28 nonce, 22 flight and 96 cache cases in the full Linux image, with one unsupported async case skipped. The triggering provider mismatch was not demonstrated on these hosts, and no byte or timing gain is established.

## Compact ticket nonces

The [ticket nonce patch](server/ticket-nonce.patch) encodes OpenSSL's existing public ticket counter in its shortest unsigned big-endian form, with zero represented by an empty value. [RFC 8446 §4.6.1](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.6.1) permits a zero-length nonce and requires uniqueness across tickets on the same connection. The encoding is injective; the counter fails before wrap. The exact transmitted bytes also feed HKDF, so both endpoints derive the same PSK. Random ticket generation, secret entropy, cipher suites, certificate verification and replay settings are unchanged.

For this site's stateful configuration, the first NewSessionTicket shrinks from 57 to 49 bytes while retaining its 32-byte random ticket identity. This is a component measurement, separate from complete-exchange overhead. The [28-case harness](tools/verify-ticket-nonce.c) exercises full/resumed stateful and stateless handshakes, SHA-256/SHA-384, counter boundaries and exhaustion, retries, lifecycle reuse, parser limits and TLS 1.2. It runs against the combined production-feature OpenSSL build. Chromium resumed sessions with both nonce formats in isolated tests. WebKit loaded both variants but resumed neither control, so WebKit resumption remains unverified. [Local evidence](measurements/ticket-nonce-20261022-local.json).

Deployment readiness uses the existing private TLS listener with normal hostname and CA verification, and requires the exact immutable release path before checking the four public representations. The readiness URI returns an empty 404 publicly. Certificate publication similarly verifies the full served chains, including intermediates, before stamping success. Both paths have bounded probes and verify rollback as well as forward activation; a reload command alone only confirms signal delivery. Lock contention skips an overlapping job, while operational lock failures remain errors. [Recovery and accessibility regression evidence](measurements/recovery-accessibility-20261022-local.json).

[Public browser observations](measurements/browser-resumption-20261022-live.json) confirm Chromium resumption with ordinary certificate trust. WebKit loads the exact page but offers no PSK on repeat connections, including after natural idle closure, with a persistent profile and without request interception. No equivalent trusted eight-byte-nonce control was deployed in that investigation, so empty-nonce resumption compatibility remains unestablished.

A [direct persistent WebKit 26.6 trial on October 23](measurements/browser-resumption-20261023-direct-live.json) loaded the exact page three times with normal certificate validation. The calibrated passive observer captured complete TLS 1.3 Hello pairs on three flows without PSK offers, but process ownership could not be established. No equivalent trusted positive WebKit control was available, so resumption compatibility remains unresolved.

## Alias

`tom.kimberlin.net` and `www.tomkimberlin.com` use DNS-only A records pointing to the same server. Both HTTP and HTTPS return an empty 301 directly to `https://tomkimberlin.com`, preserving the path and query. Their HTTPS listeners use separate ECDSA certificates with automatic renewal and certificate compression. An alias visit still adds a redirect and, for HTTPS, a separate TLS connection.

## Verification

New HTTP/3 measurement runs fail immediately when a pending response is reset or the connection closes. Informational headers precede the final response, and trailers preserve its status and encoding, following [RFC 9114 §4.1](https://www.rfc-editor.org/rfc/rfc9114.html#section-4.1). Offline regressions exercise those failures without publishing a report, plus successful four-response accounting: `python3 -m unittest discover -s tools -p 'test_http3_measurement.py'`. The [October 25 maintenance verification](measurements/maintenance-20261025-http3-probe.json) records the tests, exact deployed bodies and unchanged runtime. These guards do not revise the dated measurements above.

For this installation, commit and push finished website changes, then deploy with `npm run deploy -- YOUR_SSH_HOST`, using the configured hostname or local SSH alias, before running these checks. GitHub pushes alone do not update the origin server; server images and host scripts have a separate activation step in the [hosting guide](server/README.md#build-and-deploy).

```sh
npm run build
npm run verify:live -- --public-pages
npm run verify:alias -- --public-pages
```

Keep `-- --public-pages` on both commands. Public mode uses Node.js and curl with HTTP/2 support to check the homepages with GET and HEAD, one second apart. It verifies the exact HTTP/1.1 and HTTP/2 bodies, encoding negotiation, cache headers and redirects. The alias check validates the redirect and requests the fixed HTTPS destination directly.

Without the flag, the full suites exercise other methods, errors, paths and queries. Run them only in isolation. The full alias check follows a redirect to the main site, so both hosts must resolve inside the fixture. `ONEKB_ALIAS_IP` covers only the alias.

The [December 11 checks](measurements/transfer-20261211-reflow.json) also verified all four HTTP/3 bodies on separate streams of one connection using the request helper from `tools/verify-http3.py`. The [comparison](COMPARISON.md#what-a-visit-cost-on-december-11-2026) separates browser counters, cached visits, fresh TLS, resumed sessions and uncached connection reuse.

### Transport measurements

These commands contact the site and a DNS resolver. Both HTTP probes request only the homepage with GET.

```sh
mkdir -p optimization
python3 -m venv .venv
.venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/measure-transport.py --out optimization/http2.json
.venv/bin/python tools/measure-http3.py --ip YOUR_ORIGIN_IP --out optimization/http3.json
.venv/bin/python tools/measure-dns.py tomkimberlin.com optimization/dns.json
```

Replace `YOUR_ORIGIN_IP` with the public IPv4 address of the website's server. Both HTTP measurement probes require status 200, Brotli encoding and exact bytes on every response, including reused connections. They default to the local Brotli file; `--expected-body` selects an explicit deployment fixture, and `--ca` supplies a test CA. The HTTP/3 probe defaults to `tomkimberlin.com`. Reports redact cookie header values, including nested HTTP/3 header events. The Python TLS client must use an OpenSSL build with certificate compression enabled to measure that feature. These probes measure controlled exchanges, not a complete browser load; their output states the measurement boundary.

The DNS probe accepts ordinary, fully qualified and IDNA hostnames. It verifies the resolver, response flags and echoed question before counting bytes; truncated or mismatched replies fail instead of becoming measurements. Its tests use local datagram fixtures and need no network access: `python3 tools/test_measure_dns.py`.

### Isolated regression tests

Run `npm test` to exercise both verification modes with offline fixtures. For full HTTP/1 and HTTP/2 probes, use the loopback runner below. It passes `--ip 127.0.0.1`, `--port` and `--ca` to `verify-http1.py` and `verify-http2.py`. Both scripts default to the public host and test POST requests and missing paths.

To run all Python regression fixtures without contacting the published servers, install both `tools/requirements.txt` and `tools/gallery-requirements.txt` in the virtual environment, then run `.venv/bin/python -m unittest discover -s tools -p 'test_*.py' -v`. `npm run test:probes` runs the same command with `python3` from the active environment.

The [response-buffering regression probe](tools/verify-response-buffering.py) uses an isolated TLS server with the [fixture snippets](tools/fixtures/response-buffering.conf) and [request handlers](tools/fixtures/response-buffering.js). Mount `tools/fixtures` at `/response-tests`, placing the import inside `http{}` and the locations inside the test server. Run the baseline with `--out baseline.json`, then the candidate with `--compare baseline.json --out candidate.json`; `--ip` and `--port` select each test listener. It compares statuses, body hashes, stream resets and connection outcomes while exercising stream and connection window stalls, rate limits, delayed readers, streaming and filter errors. These fixtures are not part of the public server configuration.

For an already built nginx with these patches and statically linked njs and headers-more, [run-local-transport.py](tools/run-local-transport.py) prepares and removes the test configuration. It needs the Python dependencies above, Node.js 22+, curl with HTTP/2, and a test certificate valid for all three configured hostnames. With a local self-signed test certificate:

```sh
.venv/bin/python tools/run-local-transport.py \
  --nginx /path/to/patched/nginx \
  --ca /path/to/test-certificate.pem --key /path/to/test-key.pem \
  --baseline-ref da7b5f5 --baseline-legacy-http10 \
  --out optimization/transport-local.json
```

The runner binds only to loopback, serves identical current page files through the baseline and current handlers, and stops its nginx process on success or failure. `--cert` supplies a separate server chain when `--ca` is an issuer certificate. The probes verify against that explicit CA; they do not change system trust. The local checks include HTTP/1.0 reuse, encoding whitespace, HTTP/2 headers split across CONTINUATION frames, request bodies larger than the initial receive window, and response delivery after connection credit is exhausted. Building nginx and the OpenSSL C harnesses remains a separate step; the measurement records the tested source versions and build configuration.

To run the buffering probe against regular files, run `python3 tools/fixtures/static-response-buffering.py NEW_DIRECTORY`. Mount that directory at `/response-static`, keep the `coalescing` JavaScript import, and include `/response-static/locations.conf` inside the test server. Run the baseline first, then pass its report to the candidate with `--compare BASELINE.json --expect-coalesced-records`.


The separate [HTTP/3 regression probe](tools/verify-http3.py) requires a QUIC listener. With the same test certificate, run `.venv/bin/python tools/verify-http3.py --ip 127.0.0.1 --port TEST_PORT --ca /path/to/test-certificate.pem --public-dir public --out optimization/http3-checks.json`. Its 36 checks cover the four exact representations, HEAD, encoding whitespace, redirects, errors, aliases and 16 concurrent requests. The local measurements include decoded QPACK fields and cold/resumed exchanges; the HTTP/1–2 runner does not launch QUIC.

The [header-encoding probe](tools/verify-header-encoding.py) uses its own [fixture snippets](tools/fixtures/header-encoding.conf) and [handler](tools/fixtures/header-encoding.js). After loading those on an isolated TLS/QUIC listener, run `.venv/bin/python tools/verify-header-encoding.py --ip 127.0.0.1 --port TEST_PORT --ca /path/to/test-certificate.pem`. Its 24 checks cover HPACK table-size changes, QPACK with no dynamic table, static and literal fields, duplicate values, and a response header block large enough to require CONTINUATION. `--protocol h2` selects TCP-only fixtures.
