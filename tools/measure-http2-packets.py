"""Compare HTTP/2 packet boundaries on two isolated Linux loopback listeners.

Run beside compare-gallery.py with the default-reference fixture mounted at
/fixture. Requires CAP_NET_RAW only in the isolated test network. No DNS.
"""
import hashlib
import json
from pathlib import Path
import runpy
import socket
import ssl
import struct
import sys
import time

from h2.config import H2Configuration
from h2.connection import H2Connection
from h2.events import (ConnectionTerminated, DataReceived, RemoteSettingsChanged,
                       ResponseReceived, StreamEnded, StreamReset)
from hyperframe.frame import SettingsFrame

if not __debug__:
    raise RuntimeError("Assertions required")
gallery = runpy.run_path(str(Path(__file__).with_name('compare-gallery.py')))
HOST, IP = 'tomkimberlin.com', '127.0.0.1'
ROOT = Path('/fixture')


def activate(raw, local, port):
    # Adapt only the two hardcoded HTTPS-port tests. Both addresses are local.
    rows = gallery['kernel_capture_filter'](IP, local, IP)
    tests = [r for r in rows if r[0] == 0x15 and r[3] == 443]
    assert len(tests) == 2 and port in (8443, 8444) and local > 443
    for test in tests:
        test[3] = port
    gallery['attach_capture_filter'](raw, rows)
    raw.setsockopt(263, 23, 1)  # SOL_PACKET, PACKET_IGNORE_OUTGOING
    raw.bind(('lo', 3))


def ledger(raw, local, port, tls_bytes):
    # Inbound copy only. Include SYN through TCP close, including pure ACKs.
    rows, data = [], [[], []]
    next_seq, repeats, segments = [None, None], [0, 0], {}
    counts, ip = [0, 0], [0, 0]
    raw.setblocking(False)
    while True:
        try:
            frame, addr = raw.recvfrom(65599)
        except BlockingIOError:
            break
        assert addr[0] == 'lo' and addr[2] == socket.PACKET_HOST
        p = frame[14:]
        ih = 4 * (p[0] & 15)
        length, fragment, proto = struct.unpack_from('!H2xHxB', p, 2)
        assert p[0] >> 4 == 4 and ih >= 20 and proto == 6 and not fragment & 0x3fff
        assert p[12:20] == socket.inet_aton(IP) * 2 and len(p) >= length
        src, dst = struct.unpack_from('!HH', p, ih)
        side = int(src == port)
        assert (src, dst) == ((port, local) if side else (local, port))
        th = (p[ih+12] >> 4) * 4
        size, flags = length - ih - th, p[ih+13]
        assert th >= 20 and size >= 0 and not flags & 4
        rows.append((side, flags))
        ip[side] += length
        counts[side] += 1
        seq = struct.unpack_from('!I', p, ih+4)[0]
        if flags & 2:
            next_seq[side] = (seq + 1) % (2**32)
        if size:
            # Loopback can retransmit (especially when the GET is delayed).
            # Account for every packet but match unique data to TLS bytes.
            assert next_seq[side] is not None
            key = (side, seq)
            payload = p[ih+th:length]
            if seq == next_seq[side]:
                segments[key] = payload
                next_seq[side] = (seq + size) % (2**32)
            else:
                assert segments[key] == payload
                repeats[side] += size
            data[side].append(size)
    stats = gallery['read_packet_statistics'](raw)
    assert stats['kernelDrops'] == 0 and stats['kernelPackets'] == len(rows), stats
    assert [sum(d)-r for d,r in zip(data,repeats)] == tls_bytes, (data, tls_bytes)
    assert [(i, f & 18) for i, f in rows if f & 2] == [(0, 2), (1, 18)]
    assert sorted(i for i, f in rows if f & 1) == [0, 1] and rows[-1][1] == 16
    return dict(packets=counts, ipv4=ip, data=data, repeated=repeats)


def request():
    h2 = H2Connection(config=H2Configuration(client_side=True, header_encoding='utf-8'))
    h2.initiate_connection()
    # Omit three settings already at the protocol defaults. Include a
    # connection WINDOW_UPDATE. Match the browser's 70 and 455 B plaintext.
    prefix = h2.data_to_send()[:24]
    settings = SettingsFrame(0)
    settings.settings = {k: h2.local_settings[k] for k in (1, 3, 4, 6)}
    h2.increment_flow_control_window(15 * 1024 * 1024 - 65535)
    preface = prefix + settings.serialize() + h2.data_to_send()
    headers = [(':method', 'GET'), (':scheme', 'https'), (':authority', HOST), (':path', '/')]
    for k, v in gallery['HEADERS']:
        if k == 'accept-language':
            v += ', uk;q=0.8,uk-UA;q=0.7,es;q=0.6,de;q=0.5,fr-FR;q=0.4'
        headers.append((k, v))
    h2.send_headers(1, headers, end_stream=True)
    get = h2.data_to_send()
    assert (len(preface), len(get)) == (70, 455)
    return h2, preface, get


def measure(port, mode, ctx, session, expected):
    h2, preface, get = request()
    rx, tx = ssl.MemoryBIO(), ssl.MemoryBIO()
    tickets = []

    def note(obj, direction, version, kind, typ, data):
        if direction == 'read' and int(kind) == 22 and int(typ) == 4:
            tickets.append(len(data))

    ctx._msg_callback = note
    tls = ctx.wrap_bio(rx, tx, server_hostname=HOST, session=session)
    totals, body, headers = [0, 0], bytearray(), {}
    now = time.monotonic

    with socket.socket(socket.AF_PACKET, socket.SOCK_RAW, 0) as raw, socket.socket() as sock:
        sock.settimeout(2)
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sock.bind((IP, 0))
        local = sock.getsockname()[1]
        activate(raw, local, port)

        def flush():
            if tx.pending:
                b = tx.read()
                sock.sendall(b)
                totals[0] += len(b)

        def receive():
            b = sock.recv(65536)
            assert b and sum(totals) < 65536
            rx.write(b)
            totals[1] += len(b)

        def events():
            while True:
                try:
                    data = tls.read(65536)
                    assert data
                    return h2.receive_data(data)
                except ssl.SSLWantReadError:
                    flush()
                    receive()

        start = now()
        sock.connect((IP, port))
        while True:
            try:
                tls.do_handshake()
                break
            except ssl.SSLWantReadError:
                flush()
                receive()
        hs = now()
        assert tls.version() == 'TLSv1.3' and tls.selected_alpn_protocol() == 'h2'
        assert tls.session_reused == (session is not None)
        # Preserve three TLS records. Vary only the TCP write boundaries.
        finished = tx.read()
        tls.write(preface)
        first = tx.read()
        tls.write(get)
        second = tx.read()
        assert finished and len(first) == 92 and len(second) == 477
        flight = now()
        if mode == 'joined':
            sock.sendall(finished + first + second)
        else:
            sock.sendall(finished + first)
            if mode == 'settings':
                # No request bytes until the server's SETTINGS arrives.
                while not any(isinstance(e, RemoteSettingsChanged) for e in events()):
                    pass
            elif mode == 'delayed':
                time.sleep(.025)
            sock.sendall(second)
        totals[0] += len(finished) + len(first) + len(second)
        sent = now()
        done = False
        while not done:
            for e in events():
                assert not isinstance(e, (ConnectionTerminated, StreamReset))
                if isinstance(e, ResponseReceived):
                    headers = dict(e.headers)
                elif isinstance(e, DataReceived):
                    body.extend(e.data)
                elif isinstance(e, StreamEnded):
                    assert e.stream_id == 1
                    done = True
            if ack := h2.data_to_send():
                tls.write(ack)
                flush()
        end = now()
        through_page = totals.copy()
        assert body == expected and headers[':status'] == '200'
        assert headers['content-encoding'] == 'br' and 'server-timing' in headers
        stored = tls.session
        if session is None:
            assert stored.has_ticket and len(tickets) == 1
        # Give the peer's delayed TCP ACK a chance to arrive before close.
        time.sleep(.055)
        try:
            tls.unwrap()
        except ssl.SSLWantReadError:
            pass
        flush()
        sock.shutdown(socket.SHUT_WR)
        while (b := sock.recv(65536)):
            totals[1] += len(b)
            assert totals[1] < 65536
        time.sleep(.01)
        capture = ledger(raw, local, port, totals)

    return stored, dict(port=port, mode=mode, resumed=session is not None,
        tlsToBody=through_page, ticketMessages=tickets, finished=len(finished),
        us=[round((b-a)*1e6) for a,b in ((start,hs), (flight,sent), (sent,end), (start,end))],
        **capture)


def main(rounds):
    assert 1 <= rounds <= 100
    expected = (ROOT / 'public/index.html.br').read_bytes()
    print(json.dumps(dict(brBytes=len(expected), brSha256=hashlib.sha256(expected).hexdigest(),
        us=['connectToHandshake', 'flightToGetSent', 'getSentToBody', 'connectToBody'],
        columns=['client', 'server'], tls=ssl.OPENSSL_VERSION)), flush=True)
    for n in range(rounds):
        for i, mode in enumerate(('joined', 'split', 'settings', 'delayed')):
            for port in ((8443, 8444) if (i+n) % 2 == 0 else (8444, 8443)):
                ctx = ssl.create_default_context(cafile=str(ROOT / 'root.pem'))
                ctx.minimum_version = ssl.TLSVersion.TLSv1_3
                ctx.set_alpn_protocols(['h2'])
                session = None
                for _ in range(2):
                    session, result = measure(port, mode, ctx, session, expected)
                    print(json.dumps(dict(trial=n, **result), separators=(',', ':')), flush=True)


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 5)
