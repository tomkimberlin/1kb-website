"""Rebuild the December page encodings from the HTML and the saved encoding choices.

Run with Python 3 and Node from any directory. The Brotli reference preserves
the October encoder's dictionary matches. The DEFLATE parse lists only matches;
all literal bytes come from the HTML.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import zlib

BROTLI_ORDER = (1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15)
STATIC_DEPTHS = ('00', '1110', '110', '01', '10', '1111')
INSERT_GROUP = (0, 0, 0, 0, 1, 1, 0, 2, 1, 2, 2)
COPY_GROUP = (0, 1, 0, 1, 0, 1, 2, 0, 2, 1, 2)
INSERT_EXTRA = (0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24)
COPY_EXTRA = (0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24)
DEFLATE_ORDER = (16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15)
LENGTH_EXTRA = (0,)*8 + tuple(n for n in range(1, 6) for _ in range(4)) + (0,)
DISTANCE_EXTRA = (0,)*4 + tuple(n for n in range(1, 14) for _ in range(2))


def numeric(value, width):
    """Stream order for a little-endian integer field."""
    if not 0 <= value < 1 << width:
        raise ValueError('integer outside bit field')
    return format(value, f'0{width}b')[::-1] if width else ''


def pack(bits):
    bits += '0' * (-len(bits) % 8)
    return bytes(int(bits[i:i+8][::-1], 2) for i in range(0, len(bits), 8))


def canonical(depths):
    """Map each symbol to its canonical prefix code in transmission order."""
    code, previous, result = 0, 0, {}
    for depth, symbol in sorted((d, s) for s, d in enumerate(depths) if d):
        code <<= depth - previous
        if code >= 1 << depth:
            raise ValueError('overfull Huffman tree')
        result[symbol] = format(code, f'0{depth}b')
        code += 1
        previous = depth
    if not previous or code != 1 << previous:
        raise ValueError('incomplete Huffman tree')
    return result


class BitReader:
    def __init__(self, data):
        self.bits = ''.join(numeric(byte, 8) for byte in data)
        self.pos = 0

    def take(self, width):
        result = self.bits[self.pos:self.pos+width]
        if len(result) != width:
            raise ValueError('truncated reference stream')
        self.pos += width
        return result

    def number(self, width):
        return int(self.take(width)[::-1], 2) if width else 0

    def symbol(self, by_bits):
        prefix = ''
        for _ in range(15):
            prefix += self.take(1)
            if prefix in by_bits:
                return by_bits[prefix]
        raise ValueError('unknown prefix code')


def inverse(codes):
    return {value: key for key, value in codes.items()}


def read_brotli_tree(reader, size):
    """Read one complex tree from the fixed, single-block October reference."""
    skip = reader.number(2)
    secondary, space = [0]*18, 32
    for symbol in BROTLI_ORDER[skip:]:
        depth = reader.symbol(inverse(dict(enumerate(STATIC_DEPTHS))))
        secondary[symbol] = depth
        if depth:
            space -= 32 >> depth
            if not space:
                break
    codes = inverse(canonical(secondary))
    depths = []
    space, previous, repeat, last = 32768, 8, 0, None
    while space > 0 and len(depths) < size:
        symbol = reader.symbol(codes)
        if symbol < 16:
            depth, count, repeat = symbol, 1, 0
            if depth:
                previous = depth
        else:
            width = 2 if symbol == 16 else 3
            depth = previous if symbol == 16 else 0
            old = repeat if last == depth else 0
            repeat = (((old - 2) << width) if old else 0) + 3 + reader.number(width)
            count, last = repeat - old, depth
        depths.extend([depth]*count)
        if depth:
            space -= count * (32768 >> depth)
    if space or len(depths) > size:
        raise ValueError('invalid reference tree')
    return inverse(canonical(depths))


def brotli_header(plan):
    secondary, tokens = plan['secondary'], plan['tokens']
    start = 0 if secondary[1] or secondary[2] else (2 if secondary[3] else 3)
    end = 1 + max(i for i, symbol in enumerate(BROTLI_ORDER) if secondary[symbol])
    bits = numeric(start, 2) + ''.join(STATIC_DEPTHS[secondary[s]] for s in BROTLI_ORDER[start:end])
    codes = canonical(secondary)
    previous, last, repeat = 8, None, 0
    depths = []
    for symbol, extra in tokens:
        bits += codes[symbol]
        if symbol < 16:
            depths.append(symbol)
            if symbol:
                previous = symbol
            repeat = 0
        else:
            width = 2 if symbol == 16 else 3
            bits += numeric(extra, width)
            value = previous if symbol == 16 else 0
            old = repeat if last == value else 0
            repeat = (((old - 2) << width) if old else 0) + 3 + extra
            depths.extend([value]*(repeat-old))
            last = value
    return bits, canonical(depths)


def brotli(reference, plan):
    reader = BitReader(reference)
    parts = [reader.take(34)]
    old = [read_brotli_tree(reader, n) for n in (256, 704, 65)]
    books = []
    for tree in plan['trees']:
        header, codes = brotli_header(tree)
        parts.append(header)
        books.append(codes)
    insert_base = [0]
    for width in INSERT_EXTRA[:-1]:
        insert_base.append(insert_base[-1] + (1 << width))
    for _ in range(plan['commands']):
        cmd = reader.symbol(old[1])
        parts.append(books[1][cmd])
        group = cmd // 64
        ins = INSERT_GROUP[group]*8 + (cmd % 64)//8
        copy = COPY_GROUP[group]*8 + cmd % 8
        extra = reader.take(INSERT_EXTRA[ins])
        parts.extend((extra, reader.take(COPY_EXTRA[copy])))
        literals = insert_base[ins] + (int(extra[::-1], 2) if extra else 0)
        for _ in range(literals):
            parts.append(books[0][reader.symbol(old[0])])
        if cmd >= 128:
            dist = reader.symbol(old[2])
            parts.append(books[2][dist])
            # The reference has zero postfix bits and one direct distance code.
            parts.append(reader.take(0 if dist < 17 else (dist-17)//2 + 1))
    if reader.pos != len(reader.bits):
        raise ValueError('reference payload was not consumed exactly')
    return pack(''.join(parts))


def value_code(value, base, widths):
    for symbol, width in enumerate(widths):
        if value < base + (1 << width):
            return symbol, numeric(value-base, width)
        base += 1 << width
    raise ValueError('value outside DEFLATE table')


def gzip_member(source, plan):
    cl = plan['secondary']
    lengths, tokens = [], []
    codes = canonical(cl)
    for symbol, count in plan['runs']:
        tokens.append(codes[symbol])
        if symbol < 16:
            lengths.append(symbol)
        else:
            low, width = {16: (3, 2), 17: (3, 3), 18: (11, 7)}[symbol]
            tokens.append(numeric(count-low, width))
            lengths.extend([lengths[-1] if symbol == 16 else 0]*count)
    boundary = plan['literalLengthCount']
    literal, distance = canonical(lengths[:boundary]), canonical(lengths[boundary:])
    prefix = plan['fixedPrefixBytes']
    fixed = canonical([8]*144 + [9]*112 + [7]*24 + [8]*8)
    # A zero prefix starts directly with the dynamic block.
    parts = ['010', *(fixed[byte] for byte in source[:prefix]), fixed[256]] if prefix else []
    end = max(4, 1+max(i for i, symbol in enumerate(DEFLATE_ORDER) if cl[symbol]))
    parts.extend(('101', numeric(boundary-257, 5), numeric(len(lengths)-boundary-1, 5), numeric(end-4, 4)))
    parts.extend(numeric(cl[symbol], 3) for symbol in DEFLATE_ORDER[:end])
    parts.extend(tokens)
    cursor = prefix
    for at, length, offset in plan['matches']:
        if not cursor <= at < len(source) or not 0 < offset <= at or at+length > len(source):
            raise ValueError('invalid match extent')
        if source[at:at+length] != source[at-offset:at-offset+length]:
            raise ValueError('match differs from source')
        parts.extend(literal[byte] for byte in source[cursor:at])
        ls, extra = (28, '') if length == 258 else value_code(length, 3, LENGTH_EXTRA)
        ds, tail = value_code(offset, 1, DISTANCE_EXTRA)
        parts.extend((literal[257+ls], extra, distance[ds], tail))
        cursor = at+length
    parts.extend(literal[byte] for byte in source[cursor:])
    parts.append(literal[256])
    raw = pack(''.join(parts))
    return bytes.fromhex('1f8b0800000000000203') + raw + struct.pack('<II', zlib.crc32(source), len(source))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='new directory for the encoded files')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    plan = json.loads((root/'measurements/encoding-plan-20261201.json').read_text())
    source = (root/'tools/fixtures/comparison-split/index.html').read_bytes()
    ref = (root/'tools/fixtures/brotli-391/candidate.br').read_bytes()
    digest = lambda data: hashlib.sha256(data).hexdigest()
    if digest(source) != plan['htmlSha256'] or digest(ref) != plan['referenceBrotliSha256']:
        raise ValueError('inputs differ from the recorded source and reference')
    gz = gzip_member(source, plan['deflate'])
    blobs = {'br': brotli(ref, plan['brotli']), 'gz': gz,
             'deflate': b'\x78\xda' + gz[10:-8] + struct.pack('>I', zlib.adler32(source))}
    for name, data in blobs.items():
        if digest(data) != plan['outputSha256'][name]:
            raise ValueError(f'{name} differs from the recorded encoding')
    # Ask the same standard decoder used by the build to consume the full input.
    check_brotli = """
const fs = require('node:fs');
const input = fs.readFileSync(0);
const decoded = require('node:zlib').brotliDecompressSync(input, {info: true});
if (decoded.engine.bytesWritten !== input.length) process.exit(1);
process.stdout.write(decoded.buffer);
"""
    decoded = subprocess.run(['node', '-e', check_brotli], input=blobs['br'],
                             capture_output=True, check=True).stdout
    if decoded != source:
        raise ValueError('Brotli result differs from the source')
    for name, mode in [('gz', 31), ('deflate', 15)]:
        decoder = zlib.decompressobj(mode)
        decoded = decoder.decompress(blobs[name]) + decoder.flush()
        if decoded != source or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            raise ValueError(f'{name} did not decode exactly')
    args.output.mkdir(parents=True, exist_ok=False)
    for name, data in blobs.items():
        (args.output/f'index.html.{name}').write_bytes(data)
        print(f'{name:7} {len(data):4} B  {digest(data)}')


if __name__ == '__main__':
    main()
