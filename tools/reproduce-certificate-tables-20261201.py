"""Apply a saved December Huffman table plan to its original certificate stream.

Use the .br produced by the October certificate optimizer for the same public
chain. The sidecar identifies that input by SHA-256. No keys are required.
"""
from pathlib import Path
import argparse
import hashlib
import json
import runpy

codec = runpy.run_path(str(Path(__file__).with_name('reproduce-encodings-20261201.py')))


def reproduce(source, plan):
    if hashlib.sha256(source).hexdigest() != plan['sourceBrotliSha256']:
        raise ValueError('original compressed certificate differs from the sidecar')
    reader = codec['BitReader'](source)
    # These three reference streams use a single final block and one context
    # per tree. Preserve the 34-bit prefix, including each chain's distance settings.
    parts = [reader.take(34)]
    prefix = parts[0]
    postfix = int(prefix[24:26][::-1], 2)
    direct = int(prefix[26:30][::-1], 2) << postfix
    sizes = (256, 704, 16 + direct + (48 << postfix))
    old = [codec['read_brotli_tree'](reader, n) for n in sizes]
    new = []
    for table in plan['tables']:
        header, codes = codec['brotli_header'](table)
        parts.append(header)
        new.append(codes)

    def copy_symbol(tree):
        symbol = reader.symbol(old[tree])
        parts.append(new[tree][symbol])
        return symbol

    def copy_bits(width):
        bits = reader.take(width)
        parts.append(bits)
        return int(bits[::-1], 2) if bits else 0

    insert_base = [0]
    for width in codec['INSERT_EXTRA'][:-1]:
        insert_base.append(insert_base[-1] + (1 << width))
    end = plan['encodingChoices']['baselineBits']
    while reader.pos < end:
        command = copy_symbol(1)
        group = command // 64
        ins = codec['INSERT_GROUP'][group]*8 + (command % 64)//8
        copy = codec['COPY_GROUP'][group]*8 + command % 8
        literal_count = insert_base[ins] + copy_bits(codec['INSERT_EXTRA'][ins])
        copy_bits(codec['COPY_EXTRA'][copy])
        for _ in range(literal_count):
            copy_symbol(0)
        if command >= 128 and reader.pos < end:
            symbol = copy_symbol(2)
            if symbol >= 16 + direct:
                copy_bits(((symbol-16-direct) >> (postfix+1)) + 1)
    if reader.pos != end or any(b != '0' for b in reader.bits[end:]):
        raise ValueError('unexpected input padding')
    bits = ''.join(parts)
    if end-len(bits) != plan['encodingChoices']['savedBits']:
        raise ValueError('bit count differs from the recorded search')
    output = codec['pack'](bits)
    if len(output) != plan['brotliBytes'] or hashlib.sha256(output).hexdigest() != plan['brotliSha256']:
        raise ValueError('result differs from the saved encoding')
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('original', type=Path)
    parser.add_argument('sidecar', type=Path)
    parser.add_argument('output', type=Path, help='a new file')
    args = parser.parse_args()
    encoded = reproduce(args.original.read_bytes(), json.loads(args.sidecar.read_text()))
    with args.output.open('xb') as dest:
        dest.write(encoded)
