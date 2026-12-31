# Making a tiny website smaller

I built the original page years ago. Astra helped optimize it.

The initial goal was fitting into [1KB Club](https://1kb.club/). Once it qualified, I wanted to see how much smaller it could get. That expanded the work from HTML and CSS into headers, caching, nginx and TLS.

Every optimization had to preserve these minimum requirements:

- The same content and link destinations.
- The mobile and desktop layout, readable text, light/dark appearance and keyboard navigation.
- Valid HTTPS, supported protocols and encodings, caching and session reuse.

For a smaller file to win, it had to survive those checks. Occasionally the checks made a good case for a bigger file.

## Seven direct links

The gzip file had one byte to spare before [Input Rate for Decky](COMPARISON.md#input-rate-for-decky). I shortened the source link to “Source code”, let the email address stand alone and used the default font size in a smaller SVG viewBox for the octopus. The homepage grew by 2 B with Brotli and shrank by 4 B with gzip.

Replay the [compression plan](measurements/encoding-plan-20261231-input-rate.json) in a new directory.

```sh
python3 tools/reproduce-page-parse.py input-rate --input index.html --plan measurements/encoding-plan-20261231-input-rate.json
```

## One tag for the octopus

The old favicon was empty to prevent a request for `/favicon.ico`. The [CSS-Tricks method](https://css-tricks.com/emoji-as-a-favicon/) puts 🐙 inside an SVG in the same tag. The HTML spells it `&#x1f419;` so the file stays ASCII even when the server omits the charset.

The [new page](COMPARISON.md#octopus-favicon) costs 68 B more with Brotli. The counter now stops at the first matching Server-Timing entry. The page loads no other resources, so only the document supplies the counts.

Replay [the original favicon encodings](measurements/encoding-plan-20261229-octopus.json) with the [six-project HTML](https://github.com/tomkimberlin/1kb-website/blob/31322e1d0e86f4b2954569680c0c319accc68b58/index.html).

```sh
python3 tools/reproduce-page-parse.py octopus --input index.html --plan measurements/encoding-plan-20261229-octopus.json
```

## Six projects, six lines

The December 29 list uses native bullets and a one-em indent. Even at 320 px, each name fits on one line at the default text size. The [six-project page](COMPARISON.md#six-projects) took 721 B with Brotli, 28 B more than the old one.

Replay [all three encodings](measurements/encoding-plan-20261229-projects.json) with the [pre-favicon `index.html`](https://github.com/tomkimberlin/1kb-website/blob/6ee7cee001ef01b64369866680b0a7c973acaaf8/index.html) and a new output directory.

```sh
python3 tools/reproduce-page-parse.py dec29 --input index.html --plan measurements/encoding-plan-20261229-projects.json
```

## The packet that arrived after the page

The biggest saving on December 25 came after the browser had the whole page. nginx sent a padded 1,472 B ping to find out how large the next datagram could be. Every compressed version of the page already fit in 1,200 B.

I turned off that first size probe on this site. nginx now waits until the next request to return the last spare stream credit. It can also acknowledge packets together when they’re already waiting. In [three Brave visits](COMPARISON.md#fewer-packets-for-the-same-page), the median went from 29 datagrams to 14. A large download could take more packets with this setup.

The HTML stayed at 1,872 B. Changing the order of the CSS and rewriting the counter callbacks gave the compressor better matches. With the old HTML, a new Brotli encoding alone got down to 714 B. With the edits it reached **694 B**. The [saved encoding choices](measurements/encoding-plan-20261225-transfer.json) reproduce the three files without rerunning the search.

```sh
git show 80978a10d5713abe9245ebccd0f9d20c0c9e96dc:index.html > dec25.html
python3 tools/reproduce-page-parse.py dec25-encodings --input dec25.html --plan measurements/encoding-plan-20261225-transfer.json
```

One more byte came from how Brotli remembers distances. Six times the encoder could say “same distance again” instead of spelling it out. The [final plan](measurements/encoding-plan-20261225-frames.json) uses 5,543 bits, or **693 B**. To replay it, use the same `dec25.html` above with a fresh output directory.

```sh
python3 tools/reproduce-page-parse.py dec25-final --input dec25.html --plan measurements/encoding-plan-20261225-frames.json
```

## A counter without a second request

Putting a number in the HTML would change the bytes on every visit. I wanted to keep the precompressed files and the one-day cache. The number travels in the description of a Server Timing entry instead. A few lines of inline JavaScript read it from the navigation that already happened.

The [counter](COMPARISON.md#page-views-in-one-request) cost 81 B of Brotli and another 22 B in the first browser measurements. The number is a snapshot. Reloading gets a new one. Leaving a tab open costs nothing.

## A one-byte hello

The [Say hi button](COMPARISON.md#say-hi) shares the view counter’s header. One dot separates the two numbers. The browser can still reuse the whole page, and an open tab never polls.

A tap sends an empty POST. The server increments a shared number and returns just its digits. The first reply was `1`. The button disables immediately and offers a retry if the request fails. Matching its font to the page made it easier to tap for five extra Brotli bytes.

The first button was taller than its line. I tried [styling it like a link](COMPARISON.md#even-line-spacing), then went back to a [native button](COMPARISON.md#a-button-one-line-high) with its height set to 1.5 em, the same as the surrounding line. Each counter gets its own paragraph. That saved 54 B of Brotli over the link styling and kept the original spacing.

## First, decide what “small” means

There are three different sizes worth keeping separate:

| Measurement | What it includes |
| --- | --- |
| HTML source | The text in `index.html`, including its CSS |
| Compressed response body | The Brotli, gzip or deflate bytes carrying that file |
| Complete exchange | Requests, responses, DNS, connection setup, TLS and network framing |

[1KB Club's submission test](https://1kb.club/submit/) uses the linked scanner's Network Bytes total. [DebugBear distinguishes compressed transfer size from uncompressed resource size](https://www.debugbear.com/blog/page-weight-website-speed). Its page-weight result is separate from the complete DNS/TLS exchange. The [README](README.md) keeps the dated scanner result separate from the raw and compressed sizes.

A page can qualify for the club and still require several kilobytes to establish a secure connection. Getting the HTML smaller helps one part of that exchange. It doesn't shrink a certificate or a browser's request headers.

## Why this ended up on a home server

For a while, the website ran entirely in a Cloudflare Worker. It served the same compressed HTML without depending on the home server. That worked.

The reason to move back was control over the bytes surrounding the page. Cloudflare's edge adds headers, and its [response-header rules](https://developers.cloudflare.com/rules/transform/response-header-modification/) restrict changes to fields such as `cf-*` and `server`. [Netlify's custom-header support](https://docs.netlify.com/manage/routing/headers/#limitations) also leaves fields such as `Server`, `Content-Encoding` and `Content-Length` under platform control. Neither arrangement provides a place to install this project's patched nginx and OpenSSL builds at the public endpoint.

The Cloudflare decision was measured. On September 10, 2026, a controlled comparison served the **same 271-byte Brotli body** through both paths:

| Earlier hosting comparison | Direct nginx | Cloudflare Worker |
| --- | ---: | ---: |
| Encoded HTTP/2 response headers | 91 B | 181 B |
| Cold TLS traffic through the first response, both directions | 5,648 B | 6,474 B |

That was an 826-byte reduction in the cold TLS exchange, about 13%. Both clients offered certificate compression, both servers used it, and certificate verification stayed enabled. These are historical results from an earlier page version; the [original audit](https://github.com/tomkimberlin/1kb-website/blob/d273611/TRANSPORT.md) gives the conditions and raw measurements. Netlify wasn't part of that benchmark.

Caddy was tested too. Its compact response headers looked promising, but the tested build lacked TLS certificate compression. nginx with a suitable OpenSSL build produced the smaller overall exchange. The particular builds and settings mattered more than the server names.

Cloudflare still provides DNS. The records are DNS-only, so visitors connect directly to nginx. A small updater handles changes to the public IP address.

There is a cost to that control: the site depends on home power and connectivity, and the server, certificates and custom patches need maintenance. A managed host would remove much of that work, and an edge location closer to a visitor may respond faster. This setup was chosen for this byte-counting exercise; that 13% result isn't a claim that home hosting is generally faster.

## Keep enough CSS to make reading comfortable

The page had a detour through animated backgrounds, tilted rows and a waving hand. It was possible to fit quite a lot of CSS into the budget. Eventually I preferred a quiet page and a lower byte count.

The current CSS buys a narrow centered column, padding, 18px text, a larger heading and comfortable line spacing. Native serif fonts avoid a font download. `color-scheme:light dark` lets the browser supply matching page, text and link colors without a theme script or toggle.

Those are deliberate constraints on the optimization. Removing the viewport declaration can break mobile sizing. Removing the doctype can change layout rules. Removing a style declaration can make a narrow screenshot look unchanged while breaking the desktop layout. A smaller result has to survive both.

## The most expensive word on the page

I got the website under a kilobyte and still managed to make it too big for a phone.

The culprit was my email address. At the usual 18px it fits. Double the text on a 320px screen and the page grew to 417px wide. Add some extra space between letters and words and it reached 516px. To read the last few letters of my address, you had to scroll sideways.

I tried giving the browser one place to split the address with `<wbr>`. That still left two failing cases. With `word-wrap:anywhere`, the browser picks a break only when it needs one. The page stayed inside the screen in [all 64 checks](measurements/audit-20261211-local.json), up from 52. I also declared the language and wrapped the heading and paragraphs in `<main>` so a screen reader can find them as a group.

The bill on December 11 was **15 bytes**. Brotli went from 376 to 391. The regular version and the 24px versions still matched the old screenshots, right down to the focus outline on each of the nine links. [Browser comparisons](measurements/page-20261211-reflow-local.json) · [What crossed the network](COMPARISON.md#what-a-visit-cost-on-december-11-2026).

## I kept the slash

I took the last slash off a link. The HTML got a byte shorter. So did the gzip file. The Brotli file came out **one byte bigger** than the best version with the slash.

I ended up keeping the entire page, right down to the last space. I gave Brotli one more instruction instead. That cost four bits in the stream, but the tables that tell the browser how to read it got 18 bits shorter. Two fewer bits of padding made it an even 16. [391 bytes became 389](measurements/audit-20261211-brotli-local.json).

Then I counted the packets. The browser spent 1,734 bytes saying hello in [one of the runs](COMPARISON.md#one-http2-visit-down-to-the-acks). The whole visit took 7,001 bytes before DNS. I can find my two bytes in there. I can't tell you the page painted any faster.

## Let the compressor settle arguments

HTML permits some closing tags and attribute quotes to be omitted. Those are straightforward savings. After that, the results get less intuitive.

Brotli takes advantage of repeated strings, a built-in dictionary and the distribution of symbols. Changing declaration order, quote styles or whitespace can change the compressed result without changing the rendered page. Some apparently unnecessary whitespace survived because deleting it made the download larger. One pass added five bytes to the HTML source but removed four from its Brotli response; gzip and deflate stayed the same.

The build compares thousands of Brotli settings and checks that every compressed file decodes exactly to the source. Broader searches try different serializations of the same page. An alternate encoder and longer gzip searches provide another check on the result. “Maximum quality” is a search setting, not a guarantee that every other configuration produces a larger file.

On the December 1 page, 4,514 settings produced the same stream as an earlier setting. Skipping those calls reduced the median local build from 0.86 to 0.39 seconds. [Benchmark and reproduction](measurements/build-grid-20261201-local.json).

On December 11, the new HTML took 415 bytes with the best stock Brotli setting I tried. The [first encoding](measurements/encoding-plan-20261211-reflow.json) got it down to 391. The [second](measurements/encoding-plan-20261211-brotli.json) fits in 389. Gzip stayed at 565 and deflate at 553. To reproduce all three, use a new output directory.

```sh
python3 tools/reproduce-page-parse.py OUTPUT --input index.html --plan measurements/encoding-plan-20261211-brotli.json
```

There was an easier win in the build. Asking the encoder the same question twice still takes time. On the two Brotli versions I checked, 1.2.0 and 1.2.1, the search can skip duplicate work. With the new page and Brotli 1.2.0 that took 938 calls instead of 1,474 for the same 5,988 settings. [Twelve alternating pairs](measurements/audit-20261211-local.json) took a median 438 ms before and 311 ms after. The build report and every output byte matched. An unfamiliar Brotli version gets the full search.

Back in September, the stock encoder stopped at 320 bytes. Two changes to its internal search found a 318-byte encoding of exactly the same HTML: a shorter window for estimating nearby literal frequencies, and a slightly higher estimated cost for those literals. That nudged the encoder toward different matches. The output is still ordinary Brotli, readable by an unmodified decoder; neither the browser nor the server needs a custom compression library.

The Huffman stage saved another byte. Preserving shorter runs of zero counts and adjusting the bias used to smooth nearby counts made the code trees cheaper to describe. That version reached 317 bytes, with the HTML unchanged.

The earlier September 26 local build reached 315 bytes before “my” was moved inside the GitHub hyperlink. Equivalent CSS values and changes to quoting, whitespace and existing short-link aliases gave the encoder a different input; another pass tuned its literal, command and distance estimates. That result also reduced gzip from 471 to 468 bytes and raw HTML from 746 to 743 bytes. Sixteen Chromium/WebKit comparisons found identical pixels, content, layout and keyboard order. The [local measurements](measurements/page-20260926-local.json) record the exact hashes and encoder recipe; the published DebugBear result remains a separate, dated measurement.

Expanding the link text to “my GitHub” leaves the visible sentence and raw HTML size unchanged. The updated build is 321 bytes with Brotli, 468 with gzip and 456 with deflate; the [new measurements](measurements/page-20260926-link-label.json) keep that edit separate from the earlier visual-equivalence results. The [September 26 deployment record](measurements/deployment-20260926.json) verifies this version on the production host.

An October 5 local review keeps the visible content and destinations unchanged and measures 744 bytes of HTML, 315 with Brotli, 467 with gzip and 455 with deflate. Metadata order, equivalent heading CSS and whitespace first reduced stock Brotli to 317 bytes. Five offline Brotli search adjustments (distance seed, literal and distance costs, literal window and zero-run threshold) saved two more bytes; the existing tuned Zopfli search saved one fallback byte at 1,000 iterations. Fresh pinned compilations reproduced both saved encodings, and 16 Chromium/WebKit comparisons matched pixels, content, geometry, focus and link activation. The [local evidence](measurements/page-20261005-local.json) describes the unchanged-copy candidate before the approved copy; no global optimum or new DebugBear result is claimed.

The user-approved October 5 copy adds “The most optimized 1 KB website on the planet. Probably.” The qualifier signals playful opinion; no global record is established. This version is measured separately in the [approved-copy build](measurements/page-20261005-approved-copy.json): 760 bytes HTML, 324 with Brotli, 478 with gzip and 466 with deflate. Equivalent serialization and compression save four Brotli bytes against the initial approved-copy build. A simplified encoder recipe uses distance-cost scale 1.3, a 256-byte literal-estimation half-window and 28 direct distance codes; saved output is standard Brotli and independently decodes to the exact HTML. Fresh [browser comparisons](measurements/browser-20261005-approved-copy.json) use a baseline containing that exact intended text, preserving appearance and nine destinations across equivalent serializations. The earlier 315-byte experiment continues to describe the old copy. The [October 5 deployment](measurements/deployment-20261005.json) confirms the initial approved version was published with those exact body sizes.

A serialization that wins with Brotli can lose with gzip. This search prioritizes Brotli while checking the fallback sizes too; all encodings still decompress to the same HTML.

All of that work happens before deployment. nginx serves precompressed bytes; visitors don't wait for a compression search. At equal quality weights, Brotli is preferred, with gzip, deflate and plain HTML available according to the request's encoding preferences. Deflate reuses the optimized gzip compression stream with a smaller wrapper.

The server had another avoidable cost: njs ran the module's four file reads on every request, including redirects. The build now also packs the representations into one JSON file, which nginx preloads when loading its configuration. Since December 1, nginx serves common requests straight from the precompressed files. The handler still decodes just the selected entry for more complicated encoding choices. Existing workers keep their snapshot through a release switch; new workers receive the new snapshot on reload. The [local runtime comparison](measurements/runtime-20260926-local.json) checks the exact bytes, headers and reload behavior alongside a loopback benchmark. Its throughput figures are local measurements, not public-server capacity or browser load times.

The [build report](build-report.json) records the selected settings or precompressed source. `node optimize.mjs` writes a candidate and a shortlist under `optimization/` for comparison. Its seed, attempt count, input and output paths can be specified, and its default search caps each candidate's Node-gzip size at the source's Node-gzip size. That is an early filter; the final comparison still uses the optimized gzip files and real browsers. The serializer rejects unfamiliar page structure rather than silently dropping it.

`python3 optimize-gzip.py`, with `zopfli==0.4.3` installed, generates the optional gzip candidate. Its `--tuned` mode changed one Huffman histogram threshold to reach 468 bytes on the September page. `python3 optimize-brotli.py` reproduced the earlier tuned Brotli result. The December 11 streams use the saved plan above. Both tuned encoders compile checksum-verified source archives and need Python 3.12+ and a C compiler; the Brotli validator also needs Node. `--archive` supplies an already downloaded archive.

Both optimizers accept `--input` and `--output` for experiments. They validate the complete compressed stream, retain an existing smaller encoding of the same input and publish replacements atomically. Input and output cannot refer to the same file. Both saved streams must decode to the current HTML. The saved Brotli stream has to beat the stock size. Gzip keeps the saved member on a tie so its header stays identical across platforms. An old compressed file cannot override an edit to the page.

## October 22: smaller bodies and reliable activation

An equivalent serialization of the October 22 direct-link serif page reduced Brotli from 397 to 389 bytes, gzip from 546 to 536 and deflate from 534 to 524. Raw HTML grew from 1,017 to 1,021 bytes. Stock Brotli won that pass. The custom encoder saved nothing extra. A 127-candidate comparison used 5,988 encoder settings per candidate, with longer serialization and gzip searches. These are bounded searches, not proof of a global minimum. [Build and browser evidence](measurements/page-20261022-local.json).

All 48 Chromium/WebKit comparisons preserve pixels, content, geometry, keyboard focus and all nine destinations, including separate 24px root/body font overrides. Search candidates must retain 18px padding, a 540px maximum width and a heading relative to its parent font. Relative widths and fixed heading sizes could look equivalent at default settings but fail enlarged-font behavior; the optimizer now excludes them.

Body savings alone do not reduce delivery overhead after subtracting the entire encoded body. A separate [TLS ticket change](TRANSPORT.md#compact-ticket-nonces) removes eight bytes from the first ticket's public counter encoding. Deployment and certificate publication now verify the actually served generation and full chains rather than treating a successful reload signal as proof of activation. The [hosting guide](server/README.md) describes those checks.

Further checks caught a measurement gap: an H1 hidden from screen readers could pass the old pixel/focus comparison. The checker now compares semantic attributes, and all 48 normal/enlarged-font cases were rerun. [Updated verification](measurements/page-20261022-accessibility-local.json). Rollback proves the prior generation and chains were restored; CI covers the full runtime/cache build, Python fixtures and browser guards. A bounded certificate search saves two bytes on the main certificate without changing trust or key material. [Live evidence](measurements/deployment-20261022-followup.json) separates that component result from complete-exchange overhead.

## What the short links cost

The earlier October 5 opening version used nine one-character paths. A link such as `<a href=g>my GitHub</a>` leaves the long destination URL on the server. Following it returns an empty redirect with the destination in its `Location` header.

This reduces the initial document, but an uncached click adds a same-origin request and response. All nine current aliases returned empty 301 responses with no explicit freshness duration or cookie in the [read-only review](measurements/link-review-20261005-local.json). A 301 [can be heuristically cached](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.2.2), so repeat-click behavior depends on the client. The later published version uses explicit destinations, including direct mailto, while retaining the old aliases for bookmarks and cached pages. Full URLs also expose the real destination when hovering or copying a link and keep saved-page links usable. The destinations were already public in the redirects and source; aliases did not conceal them.

## The response has its own overhead

A normal response retains Date, Content-Type, Content-Encoding, Vary and Cache-Control. They describe the document, its encoding and how it can be cached. Server identification and unnecessary fields are omitted. Even the Date header can change the total slightly as its text changes.

`Content-Length` stays on HTTP/1 responses to delimit the body and permit connection reuse. The handler now retains it for HTTP/1.0 too: the earlier handler omitted it and closed GET connections even when the client requested keep-alive. HTTP/2 and HTTP/3 already frame their data, so it is omitted there. Error pages and redirects have empty bodies rather than generated HTML explanations.

HTTP/1.1 also [defaults to persistent connections](https://www.rfc-editor.org/rfc/rfc9112.html#section-9.3). nginx still emitted `Connection: keep-alive`, so omitting that redundant field saved 24 bytes per persistent HTTP/1.1 response. The patch retains HTTP/1.0's explicit keep-alive field, close signals and upgrades. Tests send multiple requests over the same TLS socket to verify actual reuse. HTTP/2 and HTTP/3 are unaffected.

HTTP/1.1 leaves a little room in its text format too. The space after each header colon is optional, and a status line can omit its reason phrase. The response still says `200`; it simply stops spelling out `OK`. Removing six optional spaces and those two letters reduces the normal response headers from 177 to 169 bytes. The required space after the status code stays. Both choices follow [HTTP/1.1's message syntax](https://www.rfc-editor.org/rfc/rfc9112.html#section-4), including its [header-field grammar](https://www.rfc-editor.org/rfc/rfc9112.html#section-5). HTTP/1.0 keeps its existing format.

The nginx patch also uses the compact entries available in HTTP/2's HPACK and HTTP/3's QPACK header tables. In HTTP/3, the longer value `text/html; charset=utf-8` is cheaper to encode than `text/html` because the complete value has a predefined table entry. Counting characters would have picked the wrong winner.

Connection setup has similar opportunities. Keeping HTTP/2's default 16,384-byte inbound frame limit lets the server omit a six-byte setting. The limit is enforced: a frame one byte too large is rejected, while larger requests split across valid frames still work. Protocol defaults save bytes only when the implementation actually follows them.

Sending the HTTP/2 headers and body together can save a 22-byte TLS record wrapper. The first patch covered buffered GET responses up to 1,024 bytes. The [December 1 test](measurements/http2-memory-records-20261201-local.json) extended that to larger in-memory returns when the encoded header block and body fit into 1,131 bytes. The static file path still sends the headers promptly when it has to wait for a larger file. [How the December 11 page behaved](TRANSPORT.md#main-website).

Caching earns its space. The one-day cache policy lets returning visitors use a fresh local copy. Removing that header would give up an explicit freshness period to save a few bytes on the first response.

## The certificate was bigger than the page

The last certificate in the chain took 682 bytes before compression. On December 11 I tried leaving it out. That worked beautifully until I tried [a client that needed it](measurements/certificate-20261211-local.json).

So I kept all three. Together they took 2,216 bytes in TLS. The server already had them down to 1,497 with Brotli. Trying three more settings saved two bytes. I got further by changing which stretches of the certificates Brotli copied and how it grouped the bytes left over. The [winning file](compression/certificates/README.md#december-11-renewal) took **1,462 bytes**. It unpacks to the same 2,216 bytes, right down to the signatures.

The most satisfying part was opening the page again and seeing exactly the same 470 bytes in DevTools. All 35 bytes came off [the handshake](COMPARISON.md#a-smaller-handshake-for-the-same-page). The next time the certificate changes, the server will have to start over.

TLS certificates were one of the largest useful targets. The server uses ECDSA certificates, a compact Let's Encrypt profile and a shorter trusted chain. A still-shorter chain that failed trust validation was discarded.

Certificate compression reduces the certificate message for clients that support it. This preserves the same certificate and verification process. In the gallery measurements, that compressed message was around 1.5 KB; several other sites sent uncompressed messages over 3 KB. That difference outweighed small advantages in their HTML-response headers.

Session reuse matters too. Sending one small session ticket allows a later connection to resume. Completely disabling tickets saved a little on the first connection but gave up the larger saving available on a return visit.

Even the compressor settings got another pass. A smaller Brotli window saved one byte on the main domain's certificate, but made both alias certificates larger. The OpenSSL patch tries that alternative and keeps it only when it beats the default. Tests compare both sizes, decompress the result and exercise buffer limits. The optional pass also retains the successful default if its allocation fails, without leaving a new error in OpenSSL's queue; fault-injection tests check both an empty queue and an existing caller error. For the measured main certificate, the smaller window saved one byte on a full handshake when Brotli certificate compression was negotiated. The certificate and its signature are unchanged.

The same idea used for the HTML also helped the certificates: tune the encoder offline, then serve the resulting standard Brotli bytes. The September 22 optimizer saved another nine bytes on the main certificate, eight on `www`, and two on the alternate domain. The [September 26 recipe tests](measurements/certificate-cache-20260926-local.json) keep the main certificate at 1,478 bytes and reduce the same `www` and alternate chains from 1,500 to 1,497 bytes and 1,490 to 1,488 bytes. Fresh pinned compilations and 80 independent decode checks confirm the exact bytes. Two synthetic single-certificate variants grew one byte; the optimizer preserves any smaller exact entry already saved. It receives only public certificate chains, with no network access or private-key mount. The new recipe is deployed on the production host; these savings remain specific to the measured certificates.

The server cannot simply trust a compressed file. It regenerates the exact Certificate message, uses its hash to find the candidate, decompresses it, and checks every byte before accepting a smaller result. Renewed certificates get their own entries. Missing, stale or damaged entries fall back to ordinary compression; a timeout prevents the optional optimizer from holding up renewal. The [measurements and rejection tests](measurements/certificate-cache-20260922.json) record that boundary. These savings affect a full TLS handshake, separately from the page's size.

The handshake messages had their own wrappers. OpenSSL sent EncryptedExtensions, the compressed certificate, CertificateVerify and Finished in four encrypted records. Each added 22 bytes with the cipher used in these measurements. They can share a record because they use the same handshake keys. Combining them removed 66 bytes; combining the two messages in a resumed handshake removed 22.

This needed more care than changing an encoder setting. A small buffer holds the messages, while the existing transcript calculation and record writer keep their jobs. Finished must still leave before the keys change. Tests forced partial writes, exhausted buffers and failed allocations to check that retries neither duplicate a message nor lose it. Oversized flights fall back to ordinary writes, and paths such as QUIC and client authentication keep their original behavior. The local macOS harness passed 23 focused cases, including async mode and accepted or rejected early data. The September 22 build passed 219 selected upstream tests and address/undefined-behavior sanitizer checks alongside Chromium and WebKit checks. The [delivery reference](TRANSPORT.md#tls-handshake-records) gives the scope and measurements.

HTTP/3 remains available, although the server doesn't spend bytes advertising it in every response. TLS 1.2 and 1.3 remain supported. The [delivery reference](TRANSPORT.md) documents the exact settings and the limits of the measurements.

## Checking the result

Every candidate has to preserve the text, links and layout. Chromium and WebKit checks cover narrow and wide viewports, light and dark appearance, unexpected requests and horizontal overflow. Network checks compare the exact response bytes and exercise encoding negotiation, redirects, protocol limits and session reuse.

The [gallery comparison](COMPARISON.md) subtracts each site's response body. That makes it useful for comparing delivery overhead without rewarding a site simply for having less to say. It uses repeated measurements and identifies the clients and stopping points; packet timing and browser behavior still vary.

The recorded optimization passes found smaller Brotli representations while preserving the content and layout of each baseline, with reproducible measurements and a working rollback. A new idea gets a separate test first. The number has to go down, and the website still has to work.

<details>
<summary>October 5: link and copy experiments</summary>

The later October 5 link correction extends the 1KB Club anchor to “1 KB website” while preserving the sentence, layout and all destinations. The [new build](measurements/page-20261005-club-link.json) is 760 bytes HTML, 322 with Brotli, 477 with gzip and 465 with deflate. Fresh compilation uses the existing compressor recipes. Sixteen [browser checks](measurements/browser-20261005-club-link.json) verify the intentional anchor boundary and all nine keyboard activations; pixel equality to the shorter anchor is not claimed.

The [corrected deployment](measurements/deployment-20261005-club-link.json) verifies those exact bodies and the extended link on the public website.

The final October 5 opening is “This is the most optimized 1 KB website on the planet. Probably.” The [revised build](measurements/page-20261005-opening-copy.json) measures 768 bytes HTML, 326 with Brotli, 481 with gzip and 469 with deflate. The full “1 KB website” anchor and all destinations remain intact. Fresh pinned compression and [16 browser checks](measurements/browser-20261005-opening-copy.json) verify the exact edit; earlier source and deployment measurements remain separate.

The [final October 5 deployment](measurements/deployment-20261005-opening-copy.json) confirms those exact bodies and the final approved sentence on the public website.

The next October 5 pass found a 323-byte standard Brotli representation of the exact published 768-byte alias source, saving three body bytes without a text or layout edit. A fresh pinned build and two independent complete-stream decoders reproduced it. This is an optional local alternative: the selected design uses direct links, so the alias-only compressor recipe is preserved with the local review artifacts rather than installed as the default. The finite custom-encoder search and scoring used 7,984 trials; normal stock build grids and serialization searches are recorded separately.

The [selected direct-link local build](measurements/page-20261005-direct-links-local.json) measures **1,021 bytes HTML, 391 Brotli, 536 gzip and 524 deflate**. It keeps fixed 540px maximum width, 18px padding and a relative 150% heading. Three redundant host-root URL slashes, optional paragraph endings, quotes and whitespace are omitted using valid syntax; all canonical destinations and visible content remain identical. The full-URL baseline measures 1,037/389/546/534 bytes. Choosing the compact source saves 16 raw bytes and ten bytes in each fallback for a two-byte Brotli cost. Compared with the published aliases, the selected document costs 65 Brotli bytes and avoids an uncached redirect on each click. No endpoint or hosting configuration changed.

A fixed 27px heading and a 30em maximum width initially passed normal screenshots but differed under a root-font override. Those candidates were rejected. The final [normal matrix](measurements/browser-20261005-direct-links-local.json) and [24px font-override matrix](measurements/browser-20261005-font-override-local.json) each pass 16 Chromium/WebKit comparisons with identical pixels, content, geometry, focused appearance and nine native Enter destinations. Each case has one document load, eight intercepted HTTP probes and one intercepted trusted mailto click; no mail client or external request is launched. [Compression evidence](measurements/compression-20261005-direct-links-local.json) records stock Brotli settings, a fresh pinned tuned Zopfli run and exact complete consumption with independent decoders. The user approved this candidate, and the [direct-link deployment](measurements/deployment-20261005-direct-links.json) verifies exact live bodies, all compatibility aliases and 16 [live browser comparisons](measurements/browser-20261005-direct-links-live.json). That deployment verification did not include a new DebugBear scan. The later real scanner check is recorded below; no global optimum is established.

</details>

## What the October 5 scanner measured

A fresh public [DebugBear test](https://www.debugbear.com/test/website-speed/Gv3z2tDz/overview), submitted once in Brave, measured the deployed direct-link page at **472 B**, with one uncached HTTP/2 document request and no subresources. The [normalized result](measurements/debugbear-20261005.json) preserves the exact counters, run settings, source hash and report timestamps. Its HTML matches the approved 1,021-byte source; the explicit Brotli body is 391 B. [Independent live HTTP verification](measurements/http-20261005-debugbear-check.json) confirms all four deployed bodies over HTTP/1.1 and HTTP/2, with complete independent decoding.

The [original September 22 report](https://www.debugbear.com/test/website-speed/SqYs6RrN/overview) was recovered from its saved public data, rather than inferred from the README. Its [normalized historical evidence](measurements/debugbear-20260922-recovered.json) records **400 B** page weight, 319 B Brotli and 746 B HTML, matching the dated source hash. The October 5 scanner total was **72 B larger (+18%)**. No scans were saved for the intervening versions, and the table does not manufacture their scanner totals.

The 72 B increase also appears exactly in the explicit Brotli body: 319 → 326 → 391 B. Moving from the approved opening with aliases to the selected direct-link serialization adds 65 B. The remaining net 7 B spans preceding copy, link-label, serialization and compression changes; it is not a controlled measurement of wording alone. The scanner counter exceeds the body by 81 B in both runs. This observation does not measure literal HTTP/2 header bytes or complete connection overhead. The September 22 and October 5 scans share the Mobile US East packet-level profile, but Chrome and Lighthouse versions and observed latency differ; byte comparisons do not establish a timing improvement.

The earlier unchanged-copy optimization saved bytes against its own baseline. The final approved copy and direct-link choices increased the first-load total relative to September 22 while removing uncached redirect requests when links are followed. The encoded-response counter minus body remained 81 B; the larger content did not increase this measured residual. The established comparison subtracts the whole compressed body from TLS and TCP/IP/DNS traffic, rather than treating a smaller body as a better delivery-overhead ranking. Both effects are recorded separately. The fresh test and documentation correction preserve the approved live wording, design and direct destinations.

The follow-up [exact-source compression experiment](measurements/compression-20261005-exact-source-390-local.json) saves one additional local body byte: **391 → 390 B**. A 197-trial bounded search found an encoder-only change to the zero-symbol run threshold in `c/enc/entropy_encode.c` (5 → 4), with current parameters unchanged. Two fresh checksum-pinned compiles reproduce the exact stream, and Node plus an independently compiled unmodified C decoder consume all 390 bytes and recover the same approved 1,021-byte HTML. The existing normal and enlarged-font evidence remains bound to those unchanged decoded bytes.

This is a local review option, not a published improvement or a measured scanner result. If the same 81-byte counter/body difference recurred, the arithmetic prediction would be 471 B; an actual authorized test would be required to establish that number. The October 5 scanner result was 472 B. This one-byte body saving does not demonstrate lower body-subtracted delivery overhead. It remains local; the approved content and direct destinations are preserved.

A fresh [October 5 delivery-overhead check](measurements/overhead-20261005.json) uses the established gallery probe and subtracts the then-current 391-byte body from each of three cold exchanges. HTTP/2 plaintext overhead remains 105 B; the 63-byte header block and control frames match the September 22 gallery. TLS median changes 5,251 → 5,253 B, fully tracking variable CertificateVerify message lengths. Estimated TCP/IP + DNS median changes 6,995 → 6,945 B, with overlapping ranges and no repeatable saving established. The useful content and direct links did not add measured HTTP/2 framing. This dated verification preserves the original body-subtracted objective; it does not redefine content as separately compressed substrings or establish a new global ranking.

## October 23–28 experiment notes

<details>
<summary>Transport, fallback encodings and the fixed-source Brotli search</summary>

A [finite casing search](measurements/body-case-20261023-local.json) tested 215 HTML/URL casing variants across 12 Brotli settings. All 2,580 streams decoded exactly, and Chromium preserved canonical DOM and destinations; none beat 389 B. No source change was adopted.

The [verified transport updates](measurements/deployment-20261023-native-quic.json) instead save 15 B in the QUIC parameter block across two changes (102 → 96 → 87 B), 1 B in the main compressed certificate and 3 B on `www`. The page body stays unchanged. [Current comparison](COMPARISON.md) keeps exact component savings separate from variable whole-exchange overhead.

Three further [certificate-encoding searches](measurements/certificate-search-20261023-local.json) ran 8,448 trials, including controls, across model combinations, refinement passes and mode/context settings. None beat the installed 1,486/1,490/1,491-byte Brotli payloads. C and Python decoder checks, 132 exact replays and 264 malformed-stream controls passed. No cache or encoder change was adopted.

The [status-field update](measurements/status-encoding-20261023-live.json) uses the existing HPACK Huffman encoder and all QPACK static status entries: alias 301 fields shrink from 5 to 4 B in HTTP/2 and 6 to 5 B in HTTP/3; HTTP/3 404 shrinks from 6 to 1 B. Main-page fields and bodies stay unchanged. Paired Linux fixtures, independent decoders and normally trusted public responses verify the component savings; they do not establish a fixed whole-exchange or latency reduction.

An [18-trial Zopfli fallback experiment](measurements/compression-20261023-zopfli-zero3-local.json) compared zero-run thresholds 3, 4 and 5. Complete Node/Python decoding and malformed-stream controls passed; none beat the installed 536-byte gzip or 524-byte deflate bodies. The encoder is unchanged.

A [header-only follow-up](measurements/compression-20261023-rle-local.json) finds one byte in those saved streams: **535 B gzip and 523 B deflate**, with the exact HTML and 389 B Brotli body unchanged. A shorter run-length description of the same Huffman table removes four bits and the seed's four padding bits. The seed's compressed page payload is unchanged. This is a fallback-body saving; it establishes no delivery-overhead or latency reduction. The optional `python3 tools/replay-gzip-rle.py` command reproduces this saved stream from a frozen seed; the ordinary threshold-4 `--tuned` encoder remains unchanged. [Live verification](measurements/deployment-20261023-fallback.json) and [current comparison](COMPARISON.md).

The [October 27 local candidate](measurements/page-20261027-brotli-first-local.json) preserves the renamed page’s copy, destinations and styles while reordering CSS declarations and whitespace. It measures **1,040 B HTML, 392 B Brotli, 542 B gzip and 530 B deflate**, compared with 1,039/396/549/537 for the preceding build. Bounded serialization searches and a 5,988-setting stock Brotli grid selected the candidate; a checksum-pinned tuned Zopfli run produced the 542 B gzip stream, reproduced by fresh compilations on the same Mac and completely decoded by independent Node and Python checks. [Search and compression evidence](measurements/compression-20261027-brotli-first-local.json). A separately tested [393/540/528 B alternative](measurements/page-20261027-393-alternative-local.json) saves two bytes in each fallback; this candidate prioritizes Brotli and still reduces both fallbacks against the preceding build. These finite searches do not establish a global minimum or cross-platform encoder reproducibility. Three 16-case Chromium/WebKit matrices cover normal and separately enlarged root and body fonts, including pixels, accessibility attributes and keyboard destinations. A separate passive loopback test decoded all four representations in Chromium and WebKit with explicit encoding requests and no interception. These are local results; neither delivery overhead nor a new scanner result is claimed.

The [October 28 fallback update](measurements/page-20261028-fallback-local.json) keeps the same HTML and 392 B Brotli representation. A bounded search jointly varied DEFLATE code lengths and the match parse, yielding a 541 B gzip member and a 529 B zlib-wrapped deflate representation. Those are alternative encodings, so the reduction is one byte per affected response. The [standard-library recipe](tools/reproduce-fallback-20261028.py) reproduces this exact fixed-source stream; it is not a general compressor or proof of a global minimum. Independent decoders and local builds agreed. A [CI browser matrix](measurements/browser-20261028-fallback-encodings-ci.json) decoded all four representations in Chromium and WebKit with explicit encoding requests and no interception; this is local fixture evidence, not a deployment or transport measurement. The [deployment](measurements/deployment-20261028-fallback-page-only.json) verified the new representations live; no new transport measurement was made. In the browser report, `fixtureSourceSha256` identifies the runner; its `sourceSha256` map separately identifies the fixture, handler and test files.

An [October 28 local Brotli candidate](measurements/page-20261028-brotli-391-local.json) encodes the same 1,040-byte HTML in **391 B**, leaving the 541 B gzip and 529 B deflate bodies unchanged. A bounded screen of single unequal-depth swaps chose one literal-tree and one command-tree swap; together the emitted stream saves eight meaningful bits against the 392 B control. The screen does not establish a global minimum. The [research and reproduction record](measurements/compression-20261028-brotli-391-local.json) describes the scope and hashes. An [independent bit audit](measurements/brotli-391-bit-audit-20261028.json) checked the canonical trees, unchanged command and literal values, and exact 3,128-bit endpoint; its reader did not independently execute dictionary transforms. Separate Node and C decoder builds consumed the stream completely and recovered the source, but both use Brotli-project decoder code. The [local native browser run](measurements/browser-20261028-brotli-391-encodings-local.json) decoded all four representations in Chromium and WebKit over loopback; the unchanged HTML retains the earlier normal and enlarged-font visual evidence. This is not a live, scanner or transport measurement.

The bit-audit script is retained as provenance alongside its hash, not as a standalone repository replay: its captured inputs remain in the separate research archive.

The fixed-source [reproduction recipe](tools/reproduce-brotli-391-20261028.py) applies the two guarded swaps to a temporary build of [Brotli 1.2.1](https://github.com/google/brotli/tree/db24a98aed38a16de78cc05ca15cdd8dc2a0d92d), whose [MIT license](tools/brotli-391-20261028-LICENSE) is retained. It needs Python 3.12+, a C compiler and the checksum-pinned source archive; it does not replace the normal build or act as a general encoder. Supply the archive using `--archive`, the exact page using `--input`, and a new directory using `--output-dir`. The supplied encoder settings include one postfix bit and 28 direct distance codes; the emitted header instead has zero postfix bits and one direct code, as the bit audit records. Two fresh Mac compilations reproduced the 392 B control and 391 B candidate; Linux reproduction also passed in CI.

The [October 28 deployment](measurements/deployment-20261028-brotli-391-page-only.json) verified the 391 B Brotli body and unchanged 541 B gzip, 529 B deflate and 1,040 B HTML on the existing site. The merged commit's Linux CI also reproduced the fixed-source streams and passed native Chromium/WebKit decoding. These checks do not establish a new transport measurement.

</details>
