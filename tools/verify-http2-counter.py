"""Exercise the real page and view counter on an isolated loopback nginx.

Use a dedicated counter volume. This makes real document GETs, increments
its disposable view count, and requires exclusive access during the check.
The report measures HTTP/2 HEADERS payloads excluding frame/TLS overhead.
"""
import argparse
import json
import re
import socket
import ssl
import time
from contextlib import contextmanager
from pathlib import Path

from h2.config import H2Configuration
from h2.connection import H2Connection
from h2.events import ConnectionTerminated, DataReceived, ResponseReceived, StreamEnded, StreamReset
from h2.settings import SettingCodes
from hpack import Encoder

if not __debug__:
    raise RuntimeError('Run without -O or PYTHONOPTIMIZE')
p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--port', type=int, required=True)
p.add_argument('--public-dir', type=Path, required=True)
p.add_argument('--baseline', action='store_true', help='Expect the original unindexed counter')
mode = p.add_mutually_exclusive_group()
mode.add_argument('--ca', type=Path, help='Trust this test CA for tomkimberlin.com')
mode.add_argument('--h2c', action='store_true', help='Use a prior-knowledge cleartext fixture')
a = p.parse_args()
host = 'tomkimberlin.com'
bodies = {k: (a.public_dir / ('index.html' + ext)).read_bytes()
          for k, ext in [('br', '.br'), ('identity', ''), ('gzip', '.gz'), ('deflate', '.deflate')]}
huffman = Encoder().huffman_coder
rows = []
last_count = None


def literal(s):
    raw = s.encode('ascii')
    encoded = huffman.encode(raw)
    assert len(raw) < 127
    if len(encoded) < len(raw):
        return bytes([128 + len(encoded)]) + encoded
    return bytes([len(raw)]) + raw


@contextmanager
def client(name):
    with socket.create_connection(('127.0.0.1', a.port), timeout=5) as raw:
        wire = raw
        if not a.h2c:
            ctx = ssl.create_default_context(cafile=a.ca)
            ctx.set_alpn_protocols(['h2'])
            wire = ctx.wrap_socket(raw, server_hostname=host)
            assert wire.selected_alpn_protocol() == 'h2'
        with wire:
            h = H2Connection(config=H2Configuration(client_side=True, header_encoding='utf-8'))
            h.initiate_connection()
            seed = previous_date = None
            timed_seed = disabled = False
            dates = 0

            def get(coding='br', kind='document', path='/', settings=()):
                nonlocal seed, previous_date, timed_seed, disabled, dates
                global last_count
                for n in settings:
                    h.update_settings({SettingCodes.HEADER_TABLE_SIZE: n})
                    disabled |= n < 4096
                sid = h.get_next_available_stream_id()
                timed = kind in ('document', 'fallback')
                method = 'HEAD' if kind == 'head' else 'GET'
                accept = coding + ';q=1,identity;q=0.5' if kind == 'fallback' else coding
                req = [(':method', method), (':scheme', 'http' if a.h2c else 'https'),
                       (':authority', host), (':path', path), ('accept-encoding', accept)]
                if kind != 'ordinary':
                    req.append(('sec-fetch-dest', 'document'))
                if kind == 'prefetch':
                    req.append(('sec-purpose', 'prefetch'))
                h.send_headers(sid, req, end_stream=True)
                wire.sendall(h.data_to_send())
                block, body, pending = bytearray(), bytearray(), b''
                fields, done = [], False
                while not done:
                    data = wire.recv(65536)
                    assert data, 'EOF before END_STREAM'
                    pending += data
                    while len(pending) >= 9:
                        end = 9 + int.from_bytes(pending[:3], 'big')
                        if len(pending) < end:
                            break
                        if pending[3] in (1, 9):
                            assert int.from_bytes(pending[5:9], 'big') == sid
                            assert not (pending[4] & 0x28), 'Unexpected padding or priority'
                            block += pending[9:end]
                        pending = pending[end:]
                    for ev in h.receive_data(data):
                        if isinstance(ev, ResponseReceived):
                            fields = ev.headers
                        elif isinstance(ev, DataReceived):
                            body += ev.data
                            h.acknowledge_received_data(ev.flow_controlled_length, ev.stream_id)
                        elif isinstance(ev, StreamEnded):
                            assert ev.stream_id == sid
                            done = True
                        elif isinstance(ev, (ConnectionTerminated, StreamReset)):
                            raise RuntimeError(str(ev))
                    output = h.data_to_send()
                    if output:
                        wire.sendall(output)
                assert not pending
                date = dict(fields)['date']
                expected = [(':status', '200'), ('date', date), ('content-type', 'text/html'),
                            ('vary', 'accept-encoding'), ('cache-control', 'max-age=86400')]
                if coding != 'identity':
                    expected.append(('content-encoding', coding))
                metric = dict(fields).get('server-timing')
                if timed:
                    assert metric and re.fullmatch(r'v;desc=[0-9]+\.[0-9]+', metric), fields
                    views, hellos = map(int, metric[7:].split('.'))
                    if last_count:
                        assert (views, hellos) == (last_count[0] + 1, last_count[1])
                    last_count = views, hellos
                    expected.append(('server-timing', metric))
                assert fields == expected, (fields, expected)
                assert body == (b'' if method == 'HEAD' else bodies[coding])
                reuse = not disabled and seed == coding and not (a.baseline and timed)
                changing = date != previous_date
                previous_date = date
                if not reuse:
                    seed = None if disabled or (a.baseline and timed) else coding
                    timed_seed = bool(seed and timed)
                    dates = 0
                elif changing:
                    dates += 1
                if timed:
                    if timed_seed and reuse:
                        prefix = bytes([15, 62 + dates - 15])
                    else:
                        prefix = bytes([64 if timed_seed else 0]) + literal('server-timing')
                    assert block.endswith(prefix + literal(metric)), (name, sid, block.hex())
                if reuse:
                    assert block[0] == 136
                    assert (block[1] == 97) if changing else (block[1] >= 190)
                else:
                    assert len(block) >= 56, (name, sid, block.hex())
                rows.append(dict(test=name, stream=sid, coding=coding, kind=kind,
                                 settings=settings, date=date, metric=metric,
                                 headerBytes=len(block), bodyBytes=len(body), reused=reuse))

            yield get


for coding in bodies:
    with client(coding) as get:
        get(coding)
        get(coding, path='/?repeat')
        if coding == 'br':
            time.sleep(1.1)
            get(coding)
        get(coding, 'head')
        get(coding, 'ordinary')
        get(coding, 'prefetch')
        if coding != 'identity':
            get(coding, 'fallback')
        get(coding)
with client('untimed-first') as get:
    get(kind='ordinary')
    get()
    get('gzip')
    get('gzip')
    get()
    get()
for table in [0, 128, 4095, 4096, 65536]:
    with client('table-' + str(table)) as get:
        get()
        get(settings=[table])
        get()
        get(settings=[4096])
        get()
with client('batched-settings') as get:
    get()
    get(settings=[65536, 0, 4096])
    get()
print(json.dumps(dict(passed=True, baseline=a.baseline, checks=len(rows), results=rows), indent=2))
