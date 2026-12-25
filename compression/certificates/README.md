# Saved certificate encodings

These files let you reproduce exactly what the server sent to a client that accepted Brotli certificate compression. Each `.br` contains a public TLS 1.3 Certificate body. The filename is the SHA-256 of the **decoded** body. The matching JSON file records the SHA-256 of the **compressed** bytes in `brotliSha256`.

A renewal that changes even one byte gets a different filename. The server can still compress the new certificate normally. Nothing here changes the HTML.

## Verify and replay

From the repository root, install the [Python dependencies](../../tools/gallery-requirements.txt) in a virtual environment. Check all saved streams for complete decoding, TLS framing and matching hashes.

```sh
python3 -m pip install -r tools/gallery-requirements.txt
python3 tools/test_saved_certificates.py
```

To reproduce the December 11 stream, use the saved file itself as the source of the public certificate bytes. The replay tool reads the encoding plan from JSON and writes a new file. `cmp` should print nothing and exit successfully.

```sh
set -eu
pair=compression/certificates/3c331afe67915f400ff96642ac459dbd2c7ba8446a51b76b4c06d442f7df9f16
work=$(mktemp -d)
python3 - "$pair.br" "$work/body.bin" <<'PY'
import brotli
import sys
from pathlib import Path
Path(sys.argv[2]).write_bytes(brotli.decompress(Path(sys.argv[1]).read_bytes()))
PY
python3 tools/reproduce-certificate-contexts.py "$work/body.bin" "$pair.json" "$work/replay.br"
cmp "$pair.br" "$work/replay.br"
```

This works offline. To install a pair, follow the [hosting guide](../../server/README.md#certificates-and-dns). Hold the certificate and optimizer locks, back up the selected pair, preserve ownership and modes, test nginx and verify the message served on a fresh connection.

## December 25 encodings

[Verified handshake messages](../../measurements/deployment-20261225-transport.json) include 12 B of framing. Brotli stayed at 1,474 B on the main host and fell from 1,507 to 1,477 B on `www` and from 1,510 to 1,475 B on `tom.kimberlin.net`. For clients negotiating zlib the savings were 15, 11 and 14 B respectively.

`python3 tools/reproduce-certificate-zlib.py dec25-zlib` rebuilds all three payloads from the archived public bodies and [DEFLATE plans](../../measurements/certificate-zlib-20261225-local.json). A new certificate needs a new plan.

## December 11 renewal

The [offline comparison](../../measurements/certificate-20261211-local.json) started with a 2,216 B Certificate body. Removing the last certificate broke validation for a client trusting ISRG Root X2. I kept all three certificates.

| Encoding | Brotli payload | Complete TLS CompressedCertificate message |
| --- | ---: | ---: |
| Original | 1,497 B | 1,509 B |
| Three extra encoder trials (offline) | 1,495 B | 1,507 B |
| [Saved plan](3c331afe67915f400ff96642ac459dbd2c7ba8446a51b76b4c06d442f7df9f16.json) | 1,462 B | 1,474 B |

The framing costs 12 B in every row. [Three fresh public connections](../../measurements/deployment-20261211-cache.json) each received the 1,474 B message. All three certificates decoded byte for byte.

## December encodings

Before that renewal, the [first December encodings](https://github.com/tomkimberlin/1kb-website/tree/2034077847616eb04bc45cf8016e82db6574d7c3/compression/certificates) kept the encoder’s original matches and shortened the Huffman tables. The second pass found more repeated sequences and used two tables for the remaining literals. The preceding two decoded bytes pick the table. The aliases also switch context maps at saved literal offsets.

| Certificate | TLS body | First December Brotli | Second pass |
| --- | ---: | ---: | ---: |
| tomkimberlin.com | 2,206 B | 1,474 B | 1,460 B |
| www.tomkimberlin.com | 2,221 B | 1,479 B | 1,461 B |
| tom.kimberlin.net | 2,215 B | 1,484 B | 1,469 B |

Use the same replay command with the corresponding file pair.

## October encodings

The [October 23 deployment](../../measurements/deployment-20261023-certificate.json) verified payloads of 1,486 B for the main host and 1,490 B for `www`. Add 12 B for each complete message.

The October sidecars record the Darwin producer, model, parameters and source hashes. Their `producerManifest` paths refer to retained build artifacts. No native library ships here.

To rebuild these older streams in scratch, start with the pinned Brotli 1.2.1 recipe in [the baseline optimizer](https://github.com/tomkimberlin/1kb-website/blob/299a921b7b42baab9a0d7004fa9d7fa650a037a7/tools/optimize-certificates.py). Decode the saved stream for input and use its sidecar’s encoder parameters. Apply only the change for that host.

- Main host — change the histogram streak from 1,536 to 1,280.
- `www` — change the literal-cost scale from `0.9f` to `0.88f`.

Native library hashes can differ between builds. The compressed bytes must match the saved payload hash.
