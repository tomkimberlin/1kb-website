# Delivery overhead comparison

<!-- comparison:current:start -->
## Latest verified page

On 2026-12-31, the [live responses](measurements/deployment-20261231-input-rate.json) matched the [local build](measurements/page-20261231-input-rate-local.json) byte for byte. The bodies measured **2,081 B HTML, 791 B Brotli, 1,019 B gzip and 1,007 B deflate**. The transfer measurements below also account for delivery overhead.
<!-- comparison:current:end -->

## Input Rate for Decky

On December 31, 2026, [Input Rate for Decky](https://github.com/tomkimberlin/decky-input-rate) became the seventh project. All seven links go directly to their destinations.

| Median per visit | Six projects | Seven projects |
| --- | ---: | ---: |
| HTML | 2,052 B | 2,081 B |
| Brotli body | 789 B | 791 B |
| Gzip body | 1,023 B | 1,019 B |
| Deflate body | 1,011 B | 1,007 B |
| Brave HTTP/2 document response | 892 B | 894 B |
| HTTP/2 TLS through the first response | 6,040 B | 6,041 B |
| Estimated IPv4/TCP through close plus DNS | 7,680 B | 7,732 B |

[Brave](measurements/browser-20261231-input-rate-live.json) and the [paired probe](measurements/club/20261231T163013Z.json) each made three fresh visits per version. The last two rows count both directions. All six cached returns transferred 0 B.

To repeat the [16 browser comparisons](measurements/page-20261231-input-rate-local.json), save [the previous page](https://github.com/tomkimberlin/1kb-website/blob/31322e1d0e86f4b2954569680c0c319accc68b58/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --input-rate`. The reference adds the new link and shortens the source and email lines. The favicon is checked separately.

## Octopus favicon

On December 29, 2026, an inline SVG replaced the empty favicon. Shorter counter code and CSS helped keep gzip one byte below 1,024 B.

| Median per visit | Empty icon | 🐙 |
| --- | ---: | ---: |
| HTML | 1,960 B | 2,052 B |
| Brotli body | 721 B | 789 B |
| Gzip body | 981 B | 1,023 B |
| Deflate body | 969 B | 1,011 B |
| Brave HTTP/2 document response | 824 B | 892 B |
| HTTP/2 TLS through the first response | 5,971 B | 6,039 B |
| Estimated IPv4/TCP through close plus DNS | 7,663 B | 7,679 B |

[Brave](measurements/browser-20261229-octopus-live.json) and the [paired probe](measurements/club/20261229T160435Z.json) each made three fresh visits per version. The last two rows count both directions. All six cached returns transferred 0 B.

To repeat the [16 browser comparisons](measurements/page-20261229-octopus-local.json), save [the previous page](https://github.com/tomkimberlin/1kb-website/blob/6ee7cee001ef01b64369866680b0a7c973acaaf8/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --octopus`. Both pages use the same fixed counts.

## Six projects

On December 29, 2026, [Dodgecrate](https://dodgecrate.com/) joined the homepage. The six projects now appear in alphabetical order, one link per list item. The page still loads in one request.

| Median per visit | Five projects | Six projects |
| --- | ---: | ---: |
| Brotli body | 693 B | 721 B |
| Gzip body | 951 B | 981 B |
| Deflate body | 939 B | 969 B |
| Brave HTTP/2 document response | 796 B | 824 B |
| HTTP/2 TLS through the first response | 5,943 B | 5,971 B |
| Estimated IPv4/TCP through close plus DNS | 7,582 B | 7,611 B |

[Brave](measurements/browser-20261229-projects-live.json) and the [paired probe](measurements/club/20261229T152806Z.json) each made three fresh visits per version. The last two rows count both directions. All six cached returns transferred 0 B.

To repeat the [browser checks](measurements/page-20261229-projects-local.json), save [the previous page](https://github.com/tomkimberlin/1kb-website/blob/96cc982fee2c8828b83399f2fc620e25611bc5e3/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --list-projects`. The reference changes only the projects paragraph.

## The last byte

The second December 25 release kept every byte of the [earlier HTML](measurements/page-20261225-transfer-local.json). Reusing the previous match distance six times trimmed the Brotli body from [694 B](measurements/deployment-20261225-transfer.json) to 693 B. Gzip and deflate were unchanged.

| Median per visit | First release | Final release |
| --- | ---: | ---: |
| Brave HTTP/2 document response | 797 B | 796 B |
| HTTP/3 Handshake CRYPTO frame headers | 5 frames · 23 B | 2 frames · 9 B |
| Brave HTTP/3 through the page | 12 datagrams · 8,806 B | 12 datagrams · 8,794 B |
| Brave HTTP/3 through close | 14 datagrams · 8,967 B | 14 datagrams · 8,955 B |
| Club probe, HTTP/2 TLS through the page | 5,944 B | 5,943 B |
| Club probe, estimated IPv4/TCP through close plus DNS | 7,584 B | 7,583 B |

The [Brave visits](measurements/wire-20261225-frames.json) and [Club probe](measurements/club/20261225T230821Z.json) repeat the methods below with a fresh baseline. Joining adjacent writes saved 14 B of HTTP/3 handshake framing. Signatures, padding and ACKs can move the total independently. [Cached visits](measurements/browser-20261225-frames-live.json) still transferred 0 B.

## Fewer packets for the same page

On December 25, 2026, all three forced HTTP/3 visits finished in 14 datagrams. Previously they took 29, 27 and 29. The median saving through close was 2,398 B (21%). By the last byte of the page, the saving was 271 B.

| Median per visit | Before | After |
| --- | ---: | ---: |
| Brotli body | 733 B | 694 B |
| Gzip body | 978 B | 951 B |
| Deflate body | 966 B | 939 B |
| Brave HTTP/2 document response | 836 B | 797 B |
| Brave HTTP/3 through the page | 15 datagrams · 9,081 B | 12 datagrams · 8,810 B |
| Brave HTTP/3 through close | 29 datagrams · 11,369 B | 14 datagrams · 8,971 B |
| Club probe, HTTP/2 TLS through the page | 5,982 B | 5,944 B |
| Club probe, estimated IPv4/TCP through close plus DNS | 7,726 B | 7,584 B |

The [Brave 158 samples](measurements/wire-20261225-transfer.json) used fresh profiles and a 750 ms pause before close. HTTP/3 counts UDP in both directions plus 28 B per datagram for IPv4 and UDP, excluding DNS. No losses were reported. The [Club probe](measurements/club/20261225T225553Z.json) made three fresh connections per version. A separate three-run recheck supplies the README chart.

The HTTP/2 packet result varied. Five direct Brave visits per version used a median 6,255 B and 6,249 B of TLS respectively. The median ClientHello grew by 32 B. Through a relay, the estimated packet count at a 1,500 B MTU stayed at 20. The [isolated test](measurements/transfer-20261225-isolated.json) shows when a ticket can share a packet with the page.

[Three cached returns](measurements/transfer-20261225-transfer.json) transferred 0 B on each version. Chromium and WebKit kept the native 27 px button and 45 px paragraph spacing at 320 px. For the [pixel comparison](measurements/browser-20261225-transfer-local.json), save [the old page](https://github.com/tomkimberlin/1kb-website/blob/f55cadfee4bf38755d1938772baadfe090f8cce5/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --compact-counter`.

## A button one line high

On December 15, 2026, I restored the original paragraph margins. The [local build](measurements/page-20261215-regular-local.json) matched the [live page](measurements/deployment-20261215-regular.json). The email address, page views and hellos sit 45 px apart. Wrapped lines stay 27 px apart. At 320 px wide, [Chromium and WebKit](measurements/transfer-20261215-regular.json) both measured a 27 px native button.

| Median bytes including the page | Link styling | Native button |
| --- | ---: | ---: |
| Brotli body | 787 B | 733 B |
| Brave DevTools document | 890 B | 836 B |
| TLS through the first response | 6,037 B | 5,983 B |
| Estimated IPv4/TCP through close plus DNS | 7,781 B | 7,675 B |

The [paired HTTP/2 measurements](measurements/club/20261215T193420Z.json) used three fresh connections per version. Brave transferred 836 B on all three fresh visits and 0 B on each cached return. Navigation Timing includes a 300 B allowance and reported 1,033 B in Chromium and 1,042 B in WebKit.

To repeat the visual check, save [the previous HTML](https://github.com/tomkimberlin/1kb-website/blob/5a9f73e45a34fca0e69d0c288abe5f54755bc756/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --regular-button`. The browser guards check the paragraph margins and button height before a tap, on retry and after a reply.

## Even line spacing

On December 15, 2026, I removed the paragraph gaps and restyled the hello button. At 390 px wide, Brave had shown 45 px above the view count and 30 px between counters. In that version every body line sat 27 px below the previous one. At 320 px, Chromium and WebKit each measured [14 gaps of 27 px](measurements/transfer-20261215-lines.json).

| Median bytes including the page | Before | After |
| --- | ---: | ---: |
| Brotli body | 717 B | 787 B |
| Brave DevTools document | 820 B | 890 B |
| TLS through the first response | 5,966 B | 6,038 B |
| Estimated IPv4/TCP through close plus DNS | 7,710 B | 7,728 B |

Brave transferred 890, 890 and 889 B on fresh visits and 0 B on each cached return. Navigation Timing adds a 300 B allowance and reported 1,087 B in Chromium and 1,096 B in WebKit. The last two rows use [three cold HTTP/2 connections per version](measurements/club/20261215T192455Z.json).

To repeat the visual check, save [the previous HTML](https://github.com/tomkimberlin/1kb-website/blob/cf48e44196e7df9cbe58599c7ae42e0638b730aa/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --even-lines`. Run `npm run test:browser:guards` to check the spacing before a tap, on retry and after a reply.

## Say hi

On December 15, 2026, the button and hello total added 152 B of Brotli. [Brave DevTools](measurements/transfer-20261215-hi.json) recorded one document at 819, 820 and 820 B. All three cached returns transferred 0 B.

| Median bytes including the page | Views only | Views and hellos |
| --- | ---: | ---: |
| Brotli body | 565 B | 717 B |
| Brave DevTools document | 669 B | 820 B |
| TLS through the first response | 5,816 B | 5,967 B |
| Estimated IPv4/TCP through close plus DNS | 7,509 B | 7,659 B |

The [paired HTTP/2 sample](measurements/club/20261215T190932Z.json) used three fresh connections per version for the last two rows. The README chart subtracts the body and uses a separate recheck.

At 320 px, a single test tap in Chromium changed the button to “Hi back!” and returned one byte of JSON (`1`). A reload and a new WebKit visit both showed one hello. The tap is separate from the page load.

Navigation Timing reported 1,017 B in Chromium and 1,026 B in WebKit. Both figures include a 300 B allowance. WebKit counted 726 B for the encoded body. The raw Brotli response matched the 717 B build.

For the layout check, save [the views-only page](https://github.com/tomkimberlin/1kb-website/blob/a11f2605a62a057995610307e525752325062a00/index.html) as `before.html` and run `npm run test:browser -- --baseline before.html --add-hi`. Both pages get the same fixed totals. The reference changes only the counter paragraph.

## Page views in one request

On December 15, 2026, I added a page-view counter. The Brotli body grew by 81 B. The first three [Brave visits](measurements/transfer-20261215-views.json) showed 1, 2 and 3. Each cached return kept its number and transferred 0 B.

| Median bytes including the page | Before | With counter |
| --- | ---: | ---: |
| Brotli body | 484 B | 565 B |
| Brave DevTools document | 565 B | 668 B |
| TLS through the first response | 5,711 B | 5,816 B |
| Estimated IPv4/TCP through close plus DNS | 7,403 B | 7,508 B |

The last two rows use the [same HTTP/2 probe](measurements/club/20261215T184712Z.json) on three fresh connections per version, counting both directions. The chart uses a separate recheck. Header size can vary as the count grows.

At 320 px, Chromium showed 7 and then 8 on reload. WebKit showed 9 and then 10. Both matched the response header and loaded a single document. WebKit reported 574 B for the encoded body in Navigation Timing. The raw HTTP/2 Brotli response matched the 565 B build exactly.

To repeat the layout check, save [the prior page](https://github.com/tomkimberlin/1kb-website/blob/ae65961d8e5db0d8d798ee3286ae0cb71cc5f86b/index.html) as `before.html`. Run `npm run test:browser -- --baseline before.html --add-counter`. The reference adds only the counter. Both pages receive the same six-digit value.

## Algorithmic Garden

On December 14, 2026, I added a fifth project. [Algorithmic Garden](https://tomkimberlin.github.io/algorithmic-garden/) opens directly from the homepage. The link added 23 B with Brotli and no extra request on page load.

| Median bytes including the page | Four projects | Five projects |
| --- | ---: | ---: |
| Brotli body | 461 B | 484 B |
| Brave DevTools document | 542 B | 565 B |
| TLS through the first response | 5,689 B | 5,712 B |
| Estimated IPv4/TCP through close plus DNS | 7,380 B | 7,404 B |

[Brave](measurements/transfer-20261214-garden.json) made three fresh visits per version and transferred 0 B on every cached return. The [paired HTTP/2 probe](measurements/club/20261214T215014Z.json) counted both directions on three fresh connections per version. The README chart uses a separate recheck and subtracts the body.

## Four projects on the homepage

On December 14, 2026, I added RDR1 Reticle Customization and Stremio Enhanced. All four links go straight to GitHub. The page still loads in one request.

| Bytes including the page | Two projects | Four projects |
| --- | ---: | ---: |
| Brotli body | 389 B | 461 B |
| Brave DevTools document | 470 B | 542 B |
| TLS through the first response | 5,617 B | 5,690 B |
| Estimated IPv4/TCP through close plus DNS | 7,309 B | 7,434 B |

The table shows medians for three fresh visits per client. [Brave](measurements/transfer-20261214-projects.json) transferred 0 B on every cached return. The last two rows use the [same HTTP/2 probe](measurements/club/20261214T064206Z.json) before and after, with both directions counted together.

The wire estimate rose 125 B. The HTML accounted for 72 B and TLS overhead for 1 B. Each new sample had one extra 52 B TCP acknowledgment. That can vary between visits. The [separate chart recheck](https://github.com/tomkimberlin/1kb-website/blob/59315ff0cb8ebcfe24511cc7695661f0a6872b8f/docs/delivery-overhead/verified.json) came to 7,381 B including the page.

To reproduce the page check, save [the previous HTML](https://github.com/tomkimberlin/1kb-website/blob/c5e6a4fa1315349c0695d71e2513c2cba45b1c88/index.html) as `before.html`. Run `npm run test:browser -- --baseline before.html --update-projects`. Only the project paragraph changes in the reference. The build selected Node’s Brotli stream. Python zopfli 0.2.3.post1 with `numiterations=500` reproduced the saved gzip file.

## A smaller handshake for the same page

The browser got the same 389 B page and the same three certificates. On December 11, 2026, I changed how I packed those certificates. The [message on the public site](measurements/deployment-20261211-cache.json) went from **1,509 to 1,474 B**, including 12 B of framing. The server sent 35 fewer bytes in the median HTTP/2 handshake and 35 fewer in the median HTTP/3 CRYPTO stream.

I repeated [the same test](#where-the-counters-start-and-stop) with nine fresh Brave processes per route on each side of the change. The [new ledger](measurements/wire-20261211-cache.json) includes all 54 visits. Each cell shows the median in bytes and the full range. Both directions and the page are included. DNS is separate.

| Cold visit through close | Original encoding | New encoding |
| --- | ---: | ---: |
| Direct HTTP/2, TLS at the browser socket | 5,957 (5,893–6,011) | 5,912 (5,889–5,955) |
| HTTP/2, IPv4 observed at the relay | 6,910 (6,718–7,066) | 6,874 (6,788–7,115) |
| HTTP/2, IPv4 with a 1,500 B MTU | 7,014 (6,822–7,118) | **6,936 (6,840–7,167)** |
| Forced HTTP/3, IPv4 estimate from UDP | 11,036 (10,935–12,680) | **11,003 (10,997–12,574)** |

The 78 B drop in the HTTP/2 estimate is more than I can take credit for. The browser varied the size of its hello. The two ends also varied how they grouped their writes and when they acknowledged them. In the three before/after pairings with matching packet counts in each direction, client byte counts and record overhead, the differences were 34, 34 and 36 B. Handshake signatures can vary by a byte or two. The exact saving in the compressed message is 35 B.

### The 6,936 B visit

Trial 3 after the change was the median by bytes. It used 19 estimated packets. The median packet count across the nine visits was 20, the same as before. The observer saw 6,884 B in 18 packets in this trial. Splitting one large client write at a 1,448 B TCP payload adds one 52 B header. Here and below, each packet appears in one row.

| HTTP/2 over TCP and TLS 1.3 | Client packets | Client B | Server packets | Server B |
| --- | ---: | ---: | ---: | ---: |
| SYN, SYN-ACK and third ACK | 2 | 112 | 1 | 60 |
| TLS handshake only | 2 | 1,934 | 2 | 2,955 |
| Finished and first HTTP/2 bytes together | 1 | 685 | 0 | 0 |
| Remaining data, including session ticket | 1 | 83 | 2 | 691 |
| Standalone ACKs during the exchange | 3 | 156 | 2 | 104 |
| Retransmissions | 0 | 0 | 0 | 0 |
| FINs and final ACK | 2 | 104 | 1 | 52 |
| **Total before DNS** | **11** | **3,074** | **8** | **3,862** |
| Separate DNS queries and replies | 3 | 186 | 3 | 322 |

A resolver hit that sends nothing leaves **6,936 B**. Adding the measured A, AAAA and HTTPS lookups gives **7,444 B in 25 packets**. That is a separate client-to-resolver test. It excludes upstream DNS work and says nothing about the cost of an encrypted resolver.

Inside the TCP packets were 2,494 B of TLS sent and 3,438 B received. That divides into handshake traffic (1,894 / 2,851 B), ticket and record overhead (66 / 93 B) and HTTP/2 (534 / 494 B). Of the 494 B coming back, 24 B set up HTTP/2, 81 B carried document headers and framing, and 389 B carried the page. DevTools counted the last two pieces. None of these bytes should be added to the table.

At a 1,492 B MTU, the server's 2,885–2,887 B handshake would have needed three full or partial segments. The new 2,850–2,852 B flight fits into two. That [simple model](measurements/certificate-20261211-local.json) saves another 52 B header if the sender fills each segment. It holds ACKs and retries fixed. At 1,500 B both versions fit into two.

### The 11,003 B visit

Brave picked HTTP/2. I forced HTTP/3 on the same origin in a separate run. Trial 4 was the new median. Each UDP datagram includes an estimated 28 B for UDP and IPv4.

| HTTP/3 over QUIC | Client packets | Client B | Server packets | Server B |
| --- | ---: | ---: | ---: | ---: |
| CRYPTO | 3 | 2,669 | 3 | 3,183 |
| CRYPTO and STREAM together | 0 | 0 | 1 | 154 |
| HTTP/3 streams, including control | 2 | 626 | 1 | 490 |
| ACKs alone or with padding | 7 | 1,712 | 2 | 159 |
| Pings, including a 1,500 B padded probe | 1 | 77 | 7 | 1,794 |
| Other control | 0 | 0 | 1 | 49 |
| Retransmissions reported by the browser | 0 | 0 | 0 | 0 |
| Connection close | 1 | 90 | 0 | 0 |
| **Total before DNS** | **14** | **5,174** | **15** | **5,829** |

The 437 B document stream included the same 389 B of HTML. Padding accounted for 1,822 B out and 1,465 B back, already in the rows above. The browser log ends at shutdown. It cannot show late arrivals or lower-layer retransmissions. With the separate DNS profile, this visit would cost 11,511 B in 35 packets.

The [other clients](measurements/transfer-20261211-cache.json) make a useful control. The desktop probe received the same uncompressed 2,220 B Certificate message both times. Its three-run medians held at 6,327 B cold, 4,113 B on resumption and 483 B for a second uncached request on the first connection. The gallery negotiated Brotli and went from 5,653 to 5,617 B through the first response. Brave still recorded 470 B for the HTTP/2 document, 689 B in Navigation Timing and zero on return. WebKit recorded 698 B and zero. The earlier [delay and loss trials](#delay-loss-and-a-second-visit) used a disposable chain and tested the page bodies.

The next section records the earlier change from 391 to 389 B, before the certificate encoding changed.

## Counting a cold browser visit

**7,001 B in 21 IPv4 packets** was the median estimate for the 389 B page over HTTP/2 on December 11, 2026. That includes both directions through connection close. A separate DNS test adds 508 B in six packets for **7,509 B**. A cache hit that avoids all resolver traffic adds zero. Those two cases bracket this particular lookup test. A different resolver can cost more.

Nine new Brave Origin processes per route loaded each release. Each got the same 1,084 B HTML in one response, with no other requests to display it. The [packet ledger](measurements/wire-20261211-brotli.json) keeps every run, including the retransmission. Ranges below cover the smallest and largest observations. Packet estimates omit DNS unless specified.

| Both directions, including the page | 391 B page | 389 B page |
| --- | ---: | ---: |
| Direct HTTP/2, TLS bytes at the browser socket | 5,949 (5,895–5,992) | 5,957 (5,893–5,990) |
| HTTP/2 via relay, IPv4 bytes at the capture point | 6,951 (6,752–8,429) | 6,949 (6,770–7,044) |
| Same captures split at a 1,500 B MTU | 7,003 (6,856–8,481) | 7,001 (6,874–7,096) |
| Direct forced HTTP/3, estimated IPv4 bytes | 11,033 (10,603–12,439) | 11,034 (10,599–12,608) |

The two median HTTP/2 captures had the same total handshake size, TLS wrapping and packet overhead. The page supplied the entire 2 B difference. The browser’s ClientHello alone varied by 96 B across runs. The small change in the direct TLS median went the other way. I can reproduce a two-byte reduction in the document. These runs cannot establish a fixed whole-visit saving or a faster paint.

### One HTTP/2 visit, down to the ACKs

Here is the first run at the new median, trial 3 in the relay ledger. The packet counts include the estimated split of a large client write. Every byte belongs to one row.

| Traffic | Client packets | Client B | Server packets | Server B |
| --- | ---: | ---: | ---: | ---: |
| TCP setup, including the third ACK | 2 | 112 | 1 | 60 |
| TLS handshake only | 2 | 1,838 | 2 | 2,990 |
| Client Finished and first HTTP/2 bytes together | 1 | 208 | 0 | 0 |
| Remaining data, including ticket and protocol framing | 2 | 612 | 3 | 765 |
| Standalone ACKs between setup and close | 3 | 156 | 2 | 104 |
| Retransmitted data | 0 | 0 | 0 | 0 |
| FINs and final ACK | 2 | 104 | 1 | 52 |
| **Total** | **12** | **3,030** | **9** | **3,971** |
| Separate DNS miss profile | 3 | 186 | 3 | 322 |

Inside those data packets, TLS accounted for 2,398 B sent and 3,495 B received. The handshake used 1,798 B out and 2,886 B back. The ticket and remaining record overhead added 66 B out and 115 B back. HTTP/2 contributed 534 B from the browser and 494 B from the server. Of those 494 B, 24 dealt with HTTP/2 setup, 81 carried response headers and framing, and 389 carried HTML. DevTools counted the last two pieces as 470 B. Adding any of them to the packet total would count them twice.

The largest earlier capture included a repeated 1,489 B server packet. The filter recorded no kernel drops. The DNS test sent three 34 B messages for A, AAAA and HTTPS records. Replies took 50, 94 and 94 B, plus 28 B per datagram both ways. The browser’s own resolver traffic and traffic beyond that resolver were outside the capture.

### Why the smaller HTTP/3 response cost more here

Brave used HTTP/2 on its own. I forced HTTP/3 for the same address in a separate set of processes. The new median run, trial 4, sent 5,171 B in 14 datagrams and received 5,863 B in 15. Estimated IPv4 and UDP headers are included.

| Datagram contents | Client packets | Client B | Server packets | Server B |
| --- | ---: | ---: | ---: | ---: |
| QUIC CRYPTO | 3 | 2,669 | 3 | 3,217 |
| CRYPTO and STREAM together | 0 | 0 | 1 | 154 |
| HTTP/3 streams, including control | 2 | 623 | 1 | 490 |
| ACKs alone or with padding | 7 | 1,712 | 2 | 159 |
| Pings, including a 1,500 B padded probe | 1 | 77 | 7 | 1,794 |
| Other control | 0 | 0 | 1 | 49 |
| Connection close | 1 | 90 | 0 | 0 |
| **Total** | **14** | **5,171** | **15** | **5,863** |

The same 11,034 B breaks down into 4,754 B of unique CRYPTO data, 930 B of stream data, 3,323 B of logged padding, 1,215 B of remaining QUIC bytes and 812 B of UDP/IP headers. The request stream carried 428 B out and 437 B back, including the 389 B body. The server’s response datagram went from 492 to 490 B in all nine trials. Some runs also had a second large ping. NetLog reported no packet losses or retransmission sends. This forced route says little about a returning client with a ticket or a different network. HTTP/3 remains available.

### Where the counters start and stop

Use fresh isolated Brave Origin 158.0.8127.92 processes with a 390 × 844 mobile viewport and JavaScript disabled. Rotate direct, relayed and forced HTTP/3 runs. Navigate to the HTTPS homepage once, check the decoded file and ensure there are no redirects or subresources. Close the browser 750 ms after the document’s DevTools `Network.loadingFinished` event. Keep normal trust checks and TLS 1.3 with X25519MLKEM768. All timings and counters here belong to this test client.

- For direct TLS, sum socket events for the HTTP/2 session from the start of TLS through browser close. For QUIC, start with the first UDP datagram. Count 28 B above each UDP payload assuming unfragmented IPv4. For the breakdown, merge overlapping byte ranges by direction and encryption level for CRYPTO, or by direction and stream number for STREAM. A datagram carrying data can also acknowledge bytes. Count that datagram once. Neither browser log sees late traffic after process exit.
- For TCP packets, run one HTTPS connection through a dedicated CONNECT relay. The browser still negotiates TLS with the site. The [Linux probe’s capture filter](tools/compare-gallery.py) reserves the source port and filters both addresses and both ports before SYN. Count IPv4 lengths on the site-facing leg from SYN through the final ACK, allowing one second after write shutdown. Require both FINs, zero drops and matching TLS byte counts and hashes at both ends of the relay. Keep repeated sequence intervals in the totals. The relay affects packet timing. Its local CONNECT and instrumentation links sit outside the measured leg.
- The observer saw 20 packets in the 6,949 B example. Splitting the coalesced 1,734 B payload at 1,448 B adds a 52 B TCP/IP header. That gives the 21-packet estimate. The ledger uses positive lengths for client packets and negative for server packets. Sum absolute values for observed bytes. No capture here measures Ethernet, Wi-Fi, physical retransmissions or a direct laptop TCP packet trace.

### Delay, loss and a second visit

The [public verification runs](measurements/transfer-20261211-brotli.json) used three fresh contexts and three returns in each browser. DevTools fell from 472 to 470 B in Brave. Navigation Timing went from 691 to 689 B in Brave and 700 to 698 B in WebKit. Both browsers transferred 0 B on the immediate return. A cached page can avoid a new request even while an older connection is still open.

The desktop TLS probe measured 6,328 → 6,327 B for a cold HTTP/2 request, 4,115 → 4,113 B on a resumed connection and 485 → 483 B for a second uncached request on the first connection. The gallery probe with certificate compression measured 5,654 → 5,652 B cold, or 5,263 B above either body. Each is the median of three. These are different TLS clients. [Definitions and the earlier accessibility change](#what-a-visit-cost-on-december-11-2026).

In [24 paired browser trials per profile](measurements/audit-20261211-brotli-local.json), the median paired change in first contentful paint was 0 ms at 0, 40 and 125 ms of simulated request delay. The separate in-memory HTTP/3 experiment in the ledger ran 360 transfers with a test certificate and the two published files. It used 12 alternating pairs per condition and counted dropped datagrams at the sender. At 40 ms RTT the 389 B page took a median 5,614 B and 80 ms. Dropping the first client datagram raised that to 6,842 B and 280 ms. Dropping the first server datagram instead took 8,294 B and 120 ms. No loss was introduced on the public site.

<!-- club:latest:start -->
## Latest 1KB Club comparison

Our probe tried three fresh connections per site on 2026-12-31. This is separate from the 1KB Club scanner. Both columns subtract the full encoded body and show the median and range in bytes.

| Website | TLS through first page | Estimated TCP/IP + DNS through close |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | 5,250 (5,249–5,250) | 6,941 (6,890–6,942) |
| [pba.im/200B](https://pba.im/200B) | 3/3 failed (Certificate check failed) | — |
| [cv.btxx.org](https://cv.btxx.org/) | 6,693 (6,672–6,694) | 8,581 (8,455–8,632) |
| [5.vg](https://5.vg/) | 7,252 (7,252–7,252) | 9,101 (9,101–9,101) |
| [1k.lom.me](https://1k.lom.me/) | 9,140 (9,139–9,140) | 11,242 (11,190–11,293) |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 6,771 (6,771–6,771) | 8,595 (8,595–8,595) |

[Samples and client image](measurements/club/20261231T163013Z.json). Earlier tables below retain their original measurements.
<!-- club:latest:end -->

## What a visit cost on December 11, 2026

The [reflow change](OPTIMIZATION.md#the-most-expensive-word-on-the-page) added 15 Brotli bytes. The [public checks](measurements/transfer-20261211-reflow.json) matched all four representations over HTTP/1.1, HTTP/2 and HTTP/3. The [previous build](measurements/page-20261201-alias-local.json) and its [December 1 deployment](measurements/deployment-20261201-guard.json) are the baseline.

| Measurement in bytes | Before | After |
| --- | ---: | ---: |
| Chromium, fresh context, received document in DevTools | 457 | 472 |
| Chromium, fresh context, Navigation Timing transferSize | 676 | 691 |
| WebKit, fresh context, Navigation Timing transferSize | 685 | 700 |
| Both browsers, immediate return from cache | 0 | 0 |
| Desktop TLS, full handshake and first response | 6,313 | 6,329 |
| Desktop TLS, resumed handshake and first response | 4,100 | 4,115 |
| Desktop TLS, second uncached GET on the first connection | 470 | 485 |
| Gallery client, full handshake and first response | 5,639 | 5,654 |
| Gallery client, **minus the body** | 5,263 | 5,263 |

**Browser counters.** Three fresh contexts per engine each made a return visit after going to a blank page. The document had no subresources. Both browsers reported a zero-byte return, and Chromium confirmed a disk-cache hit. For network loads, Navigation Timing added 300 B to each engine’s reported encoded size. WebKit reported nine more encoded bytes than the Brotli file. Chromium’s DevTools counter includes the HTTP/2 response frames. The [October scanner result](measurements/debugbear-20261005.json) remains a separate test.

**TLS medians.** Each version had three runs per client. These count sent and received TLS bytes through the complete first HTTP/2 response, excluding TCP/IP, DNS and teardown. A second GET counts only additional bytes. The desktop [transport probe](tools/measure-transport.py) used representative Chromium headers with OpenSSL 3.5.10. It received a 2,220 B Certificate message on a new connection and none on resumption. The gallery client used OpenSSL 3.5.8 with certificate compression and received a 1,509 B compressed Certificate message. The two clients have different handshakes and request profiles. The gallery table above subtracts each body, and its wire estimate continues through close and adds DNS.

For the 391 B release, the gallery’s median estimated wire overhead changed from 6,956 B to 6,955 B. The ranges overlap. Three connections give no reason to claim a one-byte saving. The ordinary Brotli response still delivered headers and data together. An explicit `identity;q=1` request for uncompressed HTML now took two TLS reads where one used to suffice.

## Six-site sample before the certificate change on December 11, 2026

Our probe tried three fresh connections per site on 2026-12-11. This is separate from the 1KB Club scanner. Both columns subtract the full encoded body and show the median and range in bytes.

| Website | TLS through first page | Estimated TCP/IP + DNS through close |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | 5,263 (5,262–5,264) | 6,904 (6,903–7,006) |
| [pba.im/200B](https://pba.im/200B) | 3/3 failed (Certificate check failed) | — |
| [cv.btxx.org](https://cv.btxx.org/) | 7,641 (7,640–7,669) | 10,032 (9,957–10,101) |
| [5.vg](https://5.vg/) | 7,251 (7,251–7,251) | 9,100 (9,048–9,100) |
| [1k.lom.me](https://1k.lom.me/) | 8,895 (8,895–8,895) | 10,997 (10,997–10,997) |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 3/3 failed (Timeout) | — |

[Samples and client image](measurements/club/20261211T224249Z.json). Earlier tables below retain their original measurements.

## Six-site sample for the 391 B page on December 11, 2026

Our probe tried three fresh connections per site on 2026-12-11. This is separate from the 1KB Club scanner. Both columns subtract the full encoded body and show the median and range in bytes.

| Website | TLS through first page | Estimated TCP/IP + DNS through close |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | 5,263 (5,263–5,264) | 6,955 (6,955–7,060) |
| [pba.im/200B](https://pba.im/200B) | 3/3 failed (Certificate check failed) | — |
| [cv.btxx.org](https://cv.btxx.org/) | 7,642 (7,641–7,670) | 9,998 (9,981–10,034) |
| [5.vg](https://5.vg/) | 7,251 (7,251–7,251) | 9,048 (9,048–9,100) |
| [1k.lom.me](https://1k.lom.me/) | 8,894 (8,894–8,895) | 10,996 (10,945–11,112) |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 3/3 failed (Timeout) | — |

[Samples and client image](measurements/club/20261211T205240Z.json). Earlier tables below retain their original measurements.

## Six-site sample on December 2, 2026

Our probe tried three fresh connections per site on 2026-12-02. This is separate from the 1KB Club scanner. Both columns subtract the full encoded body and show the median and range in bytes.

| Website | TLS through first page | Estimated TCP/IP + DNS through close |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | 5,226 (5,226–5,227) | 6,918 (6,918–6,971) |
| [pba.im/200B](https://pba.im/200B) | 7,693 (7,692–7,694) | 9,420 (9,370–9,421) |
| [cv.btxx.org](https://cv.btxx.org/) | 7,630 (7,628–7,658) | 10,020 (9,998–10,050) |
| [5.vg](https://5.vg/) | 7,251 (7,251–7,251) | 9,100 (9,048–9,152) |
| [1k.lom.me](https://1k.lom.me/) | 8,895 (8,895–8,896) | 10,997 (10,997–10,998) |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 3/3 failed (Timeout) | — |

[Samples and client image](measurements/club/20261202T163752Z.json).

## Reused HTTP/2 connections and certificate compression

On December 1, the first live Brotli response used 63 bytes of HTTP/2 header data before and after the runtime change. The next request on the same connection fell from 63 to 6 bytes when the date matched, or from 63 to 29 after the date changed. The body stayed at 376 bytes. With Zstandard as the sole certificate algorithm, complete TLS certificate messages fell from 1,588 to 1,551 bytes on the main site, 1,596 to 1,555 on `www`, and 1,600 to 1,562 on `tom.kimberlin.net`. [Public handshakes, HTTP/2 and browser checks](measurements/delivery-runtime-20261201-live.json).

A paired loopback benchmark measured nginx worker CPU per browser-style GET at 17.700 → 13.428 µs over HTTP/1.1 and 30.518 → 20.142 µs over HTTP/2. Weighted HTTP/1.1 requests had the same median in both runs. [Workloads, repetitions and byte counts](measurements/combined-delivery-20261201-local.json).

<!-- comparison:cold-http2:start -->
## Cold HTTP/2 measurements on December 1, 2026

Three fresh connections to the main site per row. Values are median (minimum–maximum), in bytes. TLS counts both directions through receipt of the first document. The IPv4 TCP and DNS estimate includes packets through connection close. Each overhead column subtracts the complete Brotli body.

| Stage | Body | TLS total | TLS overhead | TCP/IP + DNS total | TCP/IP + DNS overhead |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 391 | 5,638 (5,638–5,638) | 5,247 (5,247–5,247) | 7,278 (7,278–7,382) | 6,887 (6,887–6,991) |
| New page codes | 384 | 5,630 (5,630–5,630) | 5,246 (5,246–5,246) | 7,270 (7,270–7,322) | 6,886 (6,886–6,938) |
| New certificate codes | 384 | 5,624 (5,623–5,625) | 5,240 (5,239–5,241) | 7,316 (7,315–7,317) | 6,932 (6,931–6,933) |
| New page encoding | 376 | 5,616 (5,615–5,617) | 5,240 (5,239–5,241) | 7,308 (7,307–7,309) | 6,932 (6,931–6,933) |
| Shorter HTML | 376 | 5,616 (5,615–5,616) | 5,240 (5,239–5,240) | 7,256 (7,255–7,360) | 6,880 (6,879–6,984) |
| Static page delivery | 376 | 5,616 (5,616–5,617) | 5,240 (5,240–5,241) | 7,308 (7,308–7,309) | 6,932 (6,932–6,933) |
| In-memory response buffering | 376 | 5,616 (5,615–5,616) | 5,240 (5,239–5,240) | 7,308 (7,307–7,308) | 6,932 (6,931–6,932) |
| New certificate literal tables | 376 | 5,602 (5,602–5,603) | 5,226 (5,226–5,227) | 7,295 (7,294–7,346) | 6,919 (6,918–6,970) |

HTTP/2 response headers and frame overhead added 105 B in each final run. Packet counts varied across connections. The memory change affects uncompressed responses. These connections requested Brotli. [Runs and probe details](measurements/cold-http2-20261201.json).

Fresh TLS handshakes also measured the complete compressed certificate message for each host, including its 12-byte envelope.

| Certificate | Baseline (B) | First codes (B) | Literal tables (B) | Saved overall (B) |
| --- | ---: | ---: | ---: | ---: |
| tomkimberlin.com | 1,493 | 1,486 | 1,472 | 21 |
| www.tomkimberlin.com | 1,495 | 1,491 | 1,473 | 22 |
| tom.kimberlin.net | 1,504 | 1,496 | 1,481 | 23 |
<!-- comparison:cold-http2:end -->

<!-- comparison:measured:start -->
## October 25 transport and earlier components

Measured 2026-10-25: **1,021 B HTML; 389 B Brotli; 535 B gzip; 523 B deflate.** Three cold first-document exchanges count both directions. Delivery overhead subtracts the entire encoded body from each exchange.

Certificate components at this measurement: **tomkimberlin.com 1,498 B; www.tomkimberlin.com 1,502 B; tom.kimberlin.net 1,503 B** (complete compressed Certificate handshake messages). These are component bytes; aliases have no complete-exchange measurement here.

| Measurement | Median | Range |
| --- | ---: | ---: |
| Complete TLS through first document | 5,641 B | 5,641–5,642 B |
| TLS minus complete body | 5,252 B | 5,252–5,253 B |
| Estimated TCP/IP + DNS through close | 7,334 B | 7,333–7,385 B |
| TCP/IP + DNS minus complete body | 6,945 B | 6,944–6,996 B |
| HTTP/2 plaintext minus complete body | 105 B | 105–105 B |

Earlier verified HTTP/3 transport-parameter component: **96 B → 87 B (9 B less)** with unchanged effective parameters ([verified component evidence](measurements/quic-parameters-20261025-adjacent-live.json)); this does not establish a fixed complete-exchange or HTTP/2 saving.

Earlier verified status-field components: **301: HTTP/2 5 → 4 B; HTTP/3 6 → 5 B. HTTP/3 404: 6 → 1 B; main 200 unchanged.** [Verified component evidence](measurements/status-encoding-20261025-adjacent-live.json); no fixed whole-exchange saving is established.

HTTP/3 STREAM components: **1 B less in each of 3 first-accepted zero-offset frames** ([component evidence](measurements/quic-stream-offset-20261025-adjacent-live.json)); no fixed whole-exchange saving is established.

Earlier verified HTTP/3 response STREAM framing: **9 → 4 B (5 B less)** across the accepted response frames; the final marker is attached to the data frame ([component evidence](measurements/quic-fin-20261023-live.json)). Type-byte size is source-derived; other widths are observed. This does not establish a fixed complete-exchange saving.

Earlier verified HTTP/3 response STREAM headers: **4 → 2 B (2 B less)** in the one accepted FIN response frame; its two-byte LEN field is omitted ([component evidence](measurements/quic-stream-length-20261023-live.json)). The earlier FIN 9 → 4 B result remains dated evidence; this is a separate response-only field observation, not a fixed packet or complete-exchange saving.

HTTP/3 accepted control STREAM headers: **7 → 3 B (4 B less)** across the complete nine-byte setup sequence through the first exact document response ([component evidence](measurements/quic-adjacent-20261025-adjacent-live.json)); type-byte width is source-derived. No fixed packet, complete-exchange, HTTP/2 or latency saving is established.

<!-- comparison:fresh-gallery:start -->
### Six-site sample — October 23, 2026

Three cold first-document exchanges per site count both directions and subtract each complete encoded body. Values are median (range), in bytes.

| Website | TLS through first document, minus body | Estimated TCP/IP + DNS through close, minus body |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | 5,253 (5,252–5,253) | 6,893 (6,892–6,945) |
| [cv.btxx.org](https://cv.btxx.org/) | 6,541 (6,539–6,570) | 8,753 (8,742–8,843) |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 6,765 (6,764–6,765) | 8,693 (8,653–8,764) |
| [5.vg](https://5.vg/) | 7,251 (7,251–7,251) | 9,048 (8,996–9,100) |
| [pba.im/200B](https://pba.im/200B) | 7,693 (7,693–7,693) | 9,369 (9,369–9,421) |
| [1k.lom.me](https://1k.lom.me/) | 8,894 (8,893–8,895) | 11,047 (10,945–11,048) |

[Peer evidence](measurements/gallery-20261023-integrated.json). All 18 requests passed normal certificate validation, complete SYN visibility and zero capture-drop checks. The frozen Python/OpenSSL client measured document exchanges. This dated sample remains separate from later own-site updates; three samples do not establish a timing or universal ranking claim.
<!-- comparison:fresh-gallery:end -->

[Overhead evidence](measurements/overhead-20261025-adjacent.json), [verified deployment](measurements/deployment-20261025-adjacent.json) and [page measurements](measurements/page-20261025-font-validation-local.json). The own-site result above and the dated peer sample have separate evidence. TLS and packet totals stop at different points, so their difference does not isolate TCP overhead. Three samples do not establish a timing or universal saving.

These October figures belong to the page and deployment measured then.
<!-- comparison:measured:end -->

The [README chart](docs/delivery-overhead/) compares stock nginx with the deployed build using the same test certificate chain. The [October 26 pair](docs/delivery-overhead/default-reference-20261026.json) remains available for comparison.

<!-- comparison:gallery:start -->
## Historical six-site sample — September 22, 2026

Measured September 22, 2026, against five pages from [1kb.club](https://1kb.club/). This website had the lowest delivery overhead in this sample. Each result subtracts the response body, so having less text does not improve the ranking.

Each cell shows the median of three cold connections, in bytes. Both directions are counted.

| Website | TLS through first document, minus body | Estimated TCP/IP + DNS through connection close, minus body |
| --- | ---: | ---: |
| [This website](https://tomkimberlin.com/) | **5,251** | **6,995** |
| [cv.btxx.org](https://cv.btxx.org/) | 6,737 | 8,947 |
| [hi.mrkrk.me](https://hi.mrkrk.me/) | 6,763 | 8,692 |
| [5.vg](https://5.vg/) | 7,246 | 9,043 |
| [pba.im/200B](https://pba.im/200B) | 7,692 | 9,393 |
| [1k.lom.me](https://1k.lom.me/) | 8,892 | 11,098 |

The first column counts encrypted TLS traffic up to completion of the HTML response. The second includes TCP/IP setup, acknowledgments and teardown, an 80 ms idle window, and A/AAAA/HTTPS DNS queries over UDP to 1.1.1.1. It estimates segmentation of offloaded frames at a 1,500-byte MTU. The columns end at different points; subtracting them does not give TCP overhead.

### Why this site used fewer bytes in September

This server sent a 1,490-byte compressed Certificate handshake message. The other servers sent uncompressed Certificate messages of 3,399–4,124 bytes. It also sent one 57-byte session ticket. Certificate compression and ticket size outweigh the slightly smaller response headers on some other sites. Combining the encrypted handshake messages also removes 66 bytes of TLS record overhead; the [before/after measurements](measurements/tls-flight-20260922.json) separate that saving from signature-length variation.

All sites received the same representative Chromium request fields and compression preferences from OpenSSL 3.5.8, with certificate compression, hybrid key exchange and certificate verification enabled. Every request used a new TLS context, without session resumption or a browser cache.

`pba.im` selected HTTP/1.1; the others selected HTTP/2. `5.vg` selected TLS 1.2. `cv.btxx.org` and `hi.mrkrk.me` selected X25519; this website, `pba.im` and `1k.lom.me` selected X25519MLKEM768.

### September measurement scope

At measurement time, the page was 742 bytes of HTML, 317 bytes with Brotli and 468 bytes with gzip. The [raw measurements](measurements/gallery-20260922.json) identify that HTML and Brotli by SHA-256 and include all three runs, ranges, response headers, TLS message lengths and packet metadata. The live Brotli hash matched in every run. Packet payloads, peer HTML and TLS secrets are not included.

The measurements cover the first document exchange on a cold connection. They exclude favicon/subresource discovery, link clicks, link-layer overhead, ARP/NDP cache misses and recursive DNS traffic beyond the chosen resolver. Subtracting the body does not remove incidental framing differences caused by its length. Client capabilities, connection reuse, cached state, routing and packet timing can change the totals.

The [October 5 own-site check](measurements/overhead-20261005.json) and [October 22 certificate check](measurements/overhead-20261022-certificate.json) remain dated evidence. Neither updates the September peer table. For a later set of peers, see the [December comparison](#latest-1kb-club-comparison).

The October 22 runtime comparison used a frozen OpenSSL 3.5.8 client against the updated OpenSSL 3.5.9 server, with the same request fields and exact page bodies before and after. TLS and packet-overhead medians did not change during that runtime update. The evidence identifies client and server separately, including source hashes and versions. Historical package versions were not recorded, so the September client is not claimed bit-for-bit identical.

<!-- comparison:gallery:end -->

## Reproduce a new sample

`npm run check:measurements` checks the current comparison against hashed live evidence, exact page bodies and the latest published verification. A changed working build requires a separate local-candidate section and matching evidence until deployed and verified. Advance the page references with verified deployment evidence; transport remains tied to its measured page until a fresh measurement is reviewed. The historical peer sample stays dated.

The [probe](tools/compare-gallery.py) measures the first document over a fresh TLS connection and captures IPv4/TCP metadata on the Linux host’s `br0` interface. The probe reserves its TCP port and filters both addresses and both ports in the kernel before activating the socket. The parser checks them again. The packet estimate uses a 1,500-byte MTU and adds DNS for A, AAAA and HTTPS. The frozen client offers HTTP/2 and HTTP/1.1. Each successful capture requires HTTP 200, normal certificate validation, both handshake packets and zero kernel drops.

On the origin, use the same gallery image for both captures. Before deploying, capture this site alone. Once the change is active and verified, capture all six sites. Choose new private directories for each release.

```sh
sh tools/collect-gallery.sh /tmp/onekb-before-RELEASE --own
# Deploy and verify the change, then run the peer comparison.
sh tools/collect-gallery.sh /tmp/onekb-after-RELEASE
```

Copy the capture directories back to the checkout if needed. Save the dated performance evidence and update its links first, then publish the three rounds and rebuild the README images.

```sh
node tools/club-comparison.mjs --import /tmp/onekb-after-RELEASE /tmp/onekb-before-RELEASE
```

Next, [rerun the controlled tests and refresh the card](docs/delivery-overhead/README.md#refresh-after-every-optimization). The renderer checks that both the public recheck and the fixture runs followed the verified deployment and peer capture.

For a standalone recheck, omit the before directory and the chart retains the last measured before-and-after. The importer publishes byte counts and raw-report hashes. Captured HTML, addresses and packet records stay in the private directory. A peer needs three successful responses for a median. Failed attempts remain visible in the table. CI replays the saved measurements offline. The public sites are contacted only when collecting a new sample.

### What the checks establish

Deployment logs record aggregate redirect checks, not every response or the worker that served it. The [latest verified page](#latest-verified-page) links the deployment record and the expected destinations. The October 27 deployment did not record Node or zlib versions: recomputing gzip selection today verifies the current runtime’s result, not the original one. The checker rejects committed symlinks and caps saved gzip/Brotli decoding at the larger of 1 MiB or source size plus one byte; the build handles symlinks and unrelated oversized candidates differently.

The September 26 probe fixes preserve query strings and reject failed captures, incomplete responses and unrequested HTTP/2 streams; decoding is capped at 1 MiB per layer and each TLS/HTTP exchange at 30 seconds. These checks apply to future runs, leaving the September 22 table unchanged; run the offline regressions with `python3 tools/test_compare_gallery.py` after installing `tools/gallery-requirements.txt` in a Python virtual environment.
