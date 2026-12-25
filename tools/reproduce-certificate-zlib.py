"""Replay the December 25 zlib encodings from the archived public Certificate bodies."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import struct
import zlib

import brotli

ROOT = Path(__file__).resolve().parents[1]
RECORD = ROOT / 'measurements/certificate-zlib-20261225-local.json'
gzip_member = runpy.run_path(str(ROOT / 'tools/reproduce-encodings-20261201.py'))['gzip_member']


def replay(body, row):
    if len(body) != row['rawBytes'] or hashlib.sha256(body).hexdigest() != row['inputSha256']:
        raise ValueError('Certificate body differs from the saved input')
    member = gzip_member(body, row['deflate'])
    stream = bytes.fromhex('78da') + member[10:-8] + struct.pack('>I', zlib.adler32(body))
    if (len(stream) != row['payloadBytesAfter']
            or hashlib.sha256(stream).hexdigest() != row['zlibSha256After']):
        raise ValueError('Result differs from the saved zlib payload')
    decoder = zlib.decompressobj()
    if (decoder.decompress(stream, len(body) + 1) != body or not decoder.eof
            or decoder.unused_data or decoder.unconsumed_tail):
        raise ValueError('Invalid zlib stream')
    return stream


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New output directory')
    args = parser.parse_args()
    args.output.mkdir()
    for row in json.loads(RECORD.read_text())['hosts']:
        identity = row['inputSha256']
        archive = ROOT / 'compression/certificates' / (identity + '.br')
        encoded = replay(brotli.decompress(archive.read_bytes()), row)
        with (args.output / (identity + '.zz')).open('xb') as output:
            output.write(encoded)
        print(row['host'], len(encoded), 'payload bytes')


if __name__ == '__main__':
    main()
