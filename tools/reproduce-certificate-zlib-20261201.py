"""Reproduce certificate message sizes. Requires Brotli and zopfli==0.4.3."""
import hashlib
import json
from pathlib import Path
import zlib

import brotli
import zopfli.zlib

root = Path(__file__).resolve().parents[1]
record = json.loads((root / 'measurements/certificate-zlib-20261201-local.json').read_text())
for row in record['chains']:
    key = row['inputSha256']
    source = brotli.decompress((root / 'compression/certificates' / (key + '.br')).read_bytes())
    assert hashlib.sha256(source).hexdigest() == key
    saved = zopfli.zlib.compress(source, numiterations=1)
    for field, encoded in [('stock', zlib.compress(source)), ('candidate', saved)]:
        decoder = zlib.decompressobj()
        assert decoder.decompress(encoded) == source and decoder.eof and not decoder.unused_data
        assert len(encoded) + 12 == row[field]['messageBytes']
        assert hashlib.sha256(encoded).hexdigest() == row[field]['payloadSha256']
    print(row['host'] or key[:12], row['stock']['messageBytes'], '->', len(saved) + 12, 'bytes')
