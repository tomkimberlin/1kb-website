"""Rebuild a saved Brotli stream from the public TLS Certificate body and its sidecar."""
import argparse
from bisect import bisect_right
import hashlib
import json
from pathlib import Path
import runpy

shared = runpy.run_path(str(Path(__file__).with_name('reproduce-page-parse.py')))
codec = shared['codec']
encode_distance = shared['encode_distance']
signed_boundaries = (1, 16, 64, 128, 192, 240, 255)


def signed_context(source, offset):
    """Brotli SIGNED context (RFC 7932 §7.1), using the preceding decoded bytes."""
    previous = source[offset - 1] if offset else 0
    prior = source[offset - 2] if offset > 1 else 0
    return 8 * bisect_right(signed_boundaries, previous) + bisect_right(signed_boundaries, prior)


def reproduce(source, metadata):
    if len(source) != metadata['inputBytes'] or hashlib.sha256(source).hexdigest() != metadata['inputSha256']:
        raise ValueError('TLS Certificate body differs from the sidecar')
    plan = metadata['plan']
    postfix, direct = plan['postfix'], plan['direct']
    runs = plan['literalRuns']
    # All three streams use two literal alphabets and one or two alternating
    # block types. Every block type uses the same SIGNED context function.
    types = 2 if runs else 1
    mapping = plan['literalContextMap']
    if len(mapping) != 64 * types or set(mapping) != {'0', '1'}:
        raise ValueError('Expected a binary literal context map for each block type')
    parts = ['01000', codec.numeric(len(source) - 1, 16), plan['literalTypeHeader'], '00',
             codec.numeric(postfix, 2), codec.numeric(direct >> postfix, 4),
             '11' * types, plan['literalContextMapHeader'], '0']
    codes = []
    for tree in plan['trees']:
        bits, book = codec.brotli_header(tree)
        parts.append(bits)
        codes.append(book)
    first, second, command_codes, distance_codes = codes
    literal_codes = (first, second)
    groups = list(zip(codec.INSERT_GROUP, codec.COPY_GROUP))
    cursor = literals = run = 0
    for insert, produced, base, distance in plan['commands']:
        # Dictionary transforms can change the number of output bytes. The
        # command codes the base length and the source cursor advances by produced.
        ins_code, ins_extra = codec.value_code(insert, 0, codec.INSERT_EXTRA)
        copy_code, copy_extra = codec.value_code(base, 2, codec.COPY_EXTRA)
        group = groups.index((ins_code // 8, copy_code // 8), 0 if distance is None else 2)
        command = 64 * group + 8 * (ins_code % 8) + copy_code % 8
        parts.extend((command_codes[command], ins_extra, copy_extra))
        for offset in range(cursor, cursor + insert):
            if runs and literals == runs[run][0]:
                run += 1
                parts.append(runs[run][1])
            context = 64 * (run % 2) + signed_context(source, offset)
            book = literal_codes[int(mapping[context])]
            parts.append(book[source[offset]])
            literals += 1
        cursor += insert + produced
        if produced and distance is not None:
            symbol, extra = encode_distance(distance, postfix, direct)
            parts.extend((distance_codes[symbol], extra))
    if cursor != len(source) or (runs and literals != runs[-1][0]):
        raise ValueError('Encoding plan did not account for the full source')
    bits = ''.join(parts)
    encoded = codec.pack(bits)
    if (len(bits) != plan['bits'] or len(encoded) != metadata['brotliBytes']
            or hashlib.sha256(encoded).hexdigest() != metadata['brotliSha256']):
        raise ValueError('Result differs from the saved stream')
    return encoded


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='uncompressed TLS 1.3 Certificate message body')
    parser.add_argument('sidecar', type=Path)
    parser.add_argument('output', type=Path, help='a new .br file')
    args = parser.parse_args()
    output = reproduce(args.source.read_bytes(), json.loads(args.sidecar.read_text()))
    with args.output.open('xb') as dest:
        dest.write(output)
