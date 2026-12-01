"""Rebuild the page encodings from the HTML, LZ matches and prefix-code tables."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import struct
import subprocess
from types import SimpleNamespace
import zlib

codec = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('reproduce-encodings-20261201.py'))))


def encode_distance(distance_code, postfix, direct):
    """Return the distance symbol and its uncoded low bits (RFC 7932 §4)."""
    if distance_code < 16 + direct:
        return distance_code, ''
    value = (4 << postfix) + distance_code - 16 - direct
    bucket = value.bit_length() - 2
    prefix = (value >> bucket) & 1
    width = bucket - postfix
    low = value & ((1 << postfix) - 1)
    symbol = 16 + direct + ((2*(width-1) + prefix) << postfix) + low
    extra = (value - ((2+prefix) << bucket)) >> postfix
    return symbol, codec.numeric(extra, width)


def length_bases(first, widths):
    bases = [first]
    for width in widths[:-1]:
        bases.append(bases[-1] + (1 << width))
    return bases


def brotli(source, plan):
    """Emit a single final block using the saved LZ commands and prefix codes."""
    postfix, direct = plan['postfix'], plan['direct']
    # 16-bit window, final nonempty block, four-nibble size, one block type
    # in each alphabet, UTF-8 literal context, no context-map splits.
    parts = ['01000', codec.numeric(len(source)-1, 16), '000', codec.numeric(postfix, 2),
             codec.numeric(direct >> postfix, 4), '0100']
    books = []
    for tree in plan['trees']:
        bits, book = codec.brotli_header(tree)
        parts.append(bits)
        books.append(book)
    insert_bases = length_bases(0, codec.INSERT_EXTRA)
    copy_bases = length_bases(2, codec.COPY_EXTRA)
    cursor = 0
    # A transformed dictionary word can emit more or fewer bytes than its
    # base word. The command codes the base length; the cursor uses the output length.
    for insert, produced, base, distance in plan['commands']:
        ic = max(i for i, v in enumerate(insert_bases) if v <= insert)
        cc = max(i for i, v in enumerate(copy_bases) if v <= base)
        group = next(i for i, (ig, cg) in enumerate(zip(codec.INSERT_GROUP, codec.COPY_GROUP))
                     if (ig, cg) == (ic//8, cc//8) and (i < 2) == (distance is None))
        command = group*64 + (ic%8)*8 + cc%8
        parts.extend((books[1][command], codec.numeric(insert-insert_bases[ic], codec.INSERT_EXTRA[ic]),
                      codec.numeric(base-copy_bases[cc], codec.COPY_EXTRA[cc])))
        parts.extend(books[0][byte] for byte in source[cursor:cursor+insert])
        cursor += insert + produced
        if distance is not None and produced:
            symbol, extra = encode_distance(distance, postfix, direct)
            parts.extend((books[2][symbol], extra))
    if cursor != len(source):
        raise ValueError('Brotli commands did not account for the full source')
    return codec.pack(''.join(parts))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root = Path(__file__).resolve().parents[1]
    parser.add_argument('output', type=Path, help='new directory for the encoded files')
    parser.add_argument('--input', type=Path, default=root/'tools/fixtures/comparison-split/index.html',
                        help='source HTML (defaults to the first December page)')
    parser.add_argument('--plan', type=Path, default=root/'measurements/encoding-plan-20261201-parse.json',
                        help='saved encoding plan for the input')
    args = parser.parse_args()
    output = args.output
    plan = json.loads(args.plan.read_text())
    source = args.input.read_bytes()
    if hashlib.sha256(source).hexdigest() != plan['htmlSha256']:
        raise ValueError('source differs from the saved plan')

    gz = codec.gzip_member(source, plan['deflate'])
    bodies = {
        'br': brotli(source, plan['brotli']),
        'gz': gz,
        'deflate': bytes.fromhex('78da') + gz[10:-8] + struct.pack('>I', zlib.adler32(source)),
    }
    check = """
const fs = require('node:fs');
const zlib = require('node:zlib');
const input = fs.readFileSync(0);
const decode = {br: zlib.brotliDecompressSync, gz: zlib.gunzipSync, deflate: zlib.inflateSync};
const result = decode[process.argv[1]](input, {info: true});
if (result.engine.bytesWritten !== input.length) process.exit(1);
process.stdout.write(result.buffer);
"""
    for suffix, data in bodies.items():
        if hashlib.sha256(data).hexdigest() != plan['outputSha256'][suffix]:
            raise ValueError(f'{suffix} differs from the recorded encoding')
        result = subprocess.run(['node', '-e', check, suffix], input=data,
                                capture_output=True, check=True)
        if result.stdout != source:
            raise ValueError(f'{suffix} differs from the source')
    output.mkdir(parents=True, exist_ok=False)
    for suffix, data in bodies.items():
        (output / f'index.html.{suffix}').write_bytes(data)
        print(f'{suffix:7} {len(data):4} B  {plan["outputSha256"][suffix]}')


if __name__ == '__main__':
    main()
