"""Compare two isolated HTTP/3 listeners with independent disposable counters.

Run with tools/requirements.txt. Each JSON line pairs two fresh connections.
Counts include both directions, from the first Initial through the first or
last response, then through close. Add 28 B per datagram for IPv4 and UDP.
throughDelivery and throughLast are [estimated IPv4 bytes, datagrams].
packets and udp are [sent, received]. total includes the close observation.
The 300 ms follow-up, 750 ms idle and 1 s close observation are client times.
"""
import argparse
from collections import deque
import json
from pathlib import Path
import random
import re
import select
import socket
import ssl
from time import monotonic

from aioquic.buffer import Buffer
from aioquic.h3.connection import H3Connection
from aioquic.h3.events import DataReceived, HeadersReceived
from aioquic.quic.configuration import QuicConfiguration
from aioquic.quic.connection import QuicConnection
from aioquic.quic.events import ConnectionTerminated, HandshakeCompleted, ProtocolNegotiated, StreamReset
from aioquic.quic.packet import pull_quic_transport_parameters, push_quic_transport_parameters
from aioquic.tls import CipherSuite

if not __debug__:
    raise RuntimeError('Run with assertions enabled')

HOST = 'tomkimberlin.com'
CASES = {'br': ['br'], 'hi': ['br', 'hi'], 'twice': ['br', 'br'],
         'identity': ['identity'], 'split': ['br'], 'gzip': ['gzip'], 'deflate': ['deflate']}


class Client(QuicConnection):
    def _serialize_transport_parameters(self):
        # aioquic 1.3.0 exposes the send size but not the receive ceiling.
        params = pull_quic_transport_parameters(Buffer(data=super()._serialize_transport_parameters()))
        params.max_udp_payload_size = 1472
        buf = Buffer(capacity=4096)
        push_quic_transport_parameters(buf, params)
        return buf.data


class Link:
    """Apply equal one-way delays. Count only actual socket sends and receives."""
    def __init__(self, sock, client, rtt_ms):
        self.sock, self.client = sock, client
        self.lag = rtt_ms / 2000
        self.queue = deque()
        self.udp = [0, 0]  # sent, received
        self.packets = [0, 0]
        self.first_received = self.initial_packets = None
        self.largest_received = 0

    def snapshot(self):
        n = sum(self.packets)
        return [sum(self.udp) + 28 * n, n]

    def step(self, deadline, closing=False):
        now = monotonic()
        writes = self.client.datagrams_to_send(now)
        if self.initial_packets is None:
            self.initial_packets = len(writes)
        for data, peer in writes:
            assert peer == self.sock.getpeername()
            self.queue.append((now + self.lag, True, data))
        if self.queue:
            deadline = min(deadline, self.queue[0][0])
        if not closing and (timer := self.client.get_timer()) is not None:
            deadline = min(deadline, timer)
        if select.select([self.sock], [], [], max(0, deadline - monotonic()))[0]:
            data = self.sock.recv(65535)
            assert len(data) <= 1472
            self.first_received = self.first_received or len(data)
            self.largest_received = max(self.largest_received, len(data))
            self.packets[1] += 1
            self.udp[1] += len(data)
            self.queue.append((monotonic() + self.lag, False, data))
        now = monotonic()
        while self.queue and self.queue[0][0] <= now:
            _, outbound, data = self.queue.popleft()
            if outbound:
                assert self.sock.send(data) == len(data)
                self.packets[0] += 1
                self.udp[0] += len(data)
            elif not closing:
                self.client.receive_datagram(data, self.sock.getpeername(), now)
        if not closing and (timer := self.client.get_timer()) is not None and now >= timer:
            self.client.handle_timer(now)


def request(http, stream, kind):
    hi = kind == 'hi'
    extra = ([(b'origin', b'https://tomkimberlin.com'), (b'content-length', b'0')]
             if hi else [(b'sec-fetch-dest', b'document')])
    http.send_headers(stream, [
        (b':method', b'POST' if hi else b'GET'), (b':scheme', b'https'),
        (b':authority', HOST.encode()), (b':path', b'/hi' if hi else b'/'),
        (b'accept-encoding', b'br' if hi else kind.encode()),
        (b'accept', b'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'),
        (b'accept-language', b'en-US,en;q=0.9')
    ] + extra, end_stream=True)


def verify(kind, headers, body, counts, pages):
    assert headers[b':status'] == b'200'
    if kind == 'hi':
        assert headers[b'content-type'] == b'application/json'
        assert headers[b'cache-control'] == b'no-store' and b'server-timing' not in headers
        assert body == str(counts[1] + 1).encode()
        return
    assert headers[b'content-type'] == b'text/html; charset=utf-8'
    assert headers[b'cache-control'] == b'max-age=86400' and headers[b'vary'] == b'accept-encoding'
    assert headers.get(b'content-encoding') == (None if kind == 'identity' else kind.encode())
    assert body == pages[kind]
    metric = re.fullmatch(rb'v;desc=([0-9]+)\.([0-9]+)', headers[b'server-timing'])
    assert metric
    current = tuple(map(int, metric.groups()))
    assert current[0] > 0 and (counts is None or current == (counts[0] + 1, counts[1]))
    return current


def visit(sock, root, pages, kinds, rtt, split):
    # Extend the offer to exercise two Initial datagrams without changing
    # the negotiated protocol or the server's receive policy.
    protocols = ['h3']
    if split:
        protocols += [f'example{i}-' + 'x'*180 for i in range(8)]
    config = QuicConfiguration(server_name=HOST, alpn_protocols=protocols,
                               cafile=str(root / 'root.pem'), verify_mode=ssl.CERT_REQUIRED,
                               max_datagram_size=1250, cipher_suites=[CipherSuite.AES_128_GCM_SHA256])
    client = Client(configuration=config)
    link = Link(sock, client, rtt)
    client.connect(sock.getpeername(), monotonic())
    timeout = monotonic() + 10
    http = counts = due = stream = None
    snapshots = []
    while monotonic() < timeout:
        while (event := client.next_event()) is not None:
            if isinstance(event, (ConnectionTerminated, StreamReset)):
                raise RuntimeError(event)
            if isinstance(event, ProtocolNegotiated):
                assert event.alpn_protocol == 'h3'
                http = H3Connection(client)
            if isinstance(event, HandshakeCompleted):
                assert not event.session_resumed and not event.early_data_accepted
                due = monotonic()
            for part in http.handle_event(event) if http else []:
                if not isinstance(part, (HeadersReceived, DataReceived)):
                    continue
                assert part.stream_id == stream
                if isinstance(part, HeadersReceived):
                    assert not headers
                    headers = dict(part.headers)
                    assert len(headers) == len(part.headers)
                else:
                    assert headers
                    body.extend(part.data)
                    assert len(body) <= (32 if kind == 'hi' else len(pages[kind]))
                if part.stream_ended:
                    counts = verify(kind, headers, body, counts, pages)
                    snapshots.append(link.snapshot())
                    stream = None
                    due = monotonic() + (.750 if len(snapshots) == len(kinds) else .300)
        if due is not None and monotonic() >= due:
            if len(snapshots) == len(kinds):
                break
            stream = client.get_next_available_stream_id()
            kind = kinds[len(snapshots)]
            headers, body, due = {}, bytearray(), None
            request(http, stream, kind)
        link.step(due or timeout)
    else:
        raise TimeoutError(kinds)

    sent = link.packets[0]
    client.close()
    end = monotonic() + 1
    while monotonic() < end:
        link.step(end, closing=True)
    assert link.packets[0] > sent and link.initial_packets == (2 if split else 1)
    return dict(throughDelivery=snapshots[0], throughLast=snapshots[-1],
                packets=link.packets, udp=link.udp, total=link.snapshot()[0],
                firstReceived=link.first_received, maxReceived=link.largest_received)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rounds', nargs='?', type=int, default=7)
    parser.add_argument('--fixture', type=Path, default=Path('/fixture'))
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('rounds must be positive')
    files = {'br': '.br', 'identity': '', 'gzip': '.gz', 'deflate': '.deflate'}
    pages = {k: (args.fixture / 'public' / ('index.html' + ext)).read_bytes() for k, ext in files.items()}
    rng = random.Random(93581)
    for trial in range(args.rounds):
        rtt = [20, 0, 40, 20, 40][trial % 5]
        for label, kinds in CASES.items():
            if trial and label in ('gzip', 'deflate'):
                continue
            arms = [('plain', 8443), ('small', 8444)]
            rng.shuffle(arms)
            row = dict(trial=trial, profile=label, rtt=rtt)
            for arm, port in arms:
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                    sock.bind(('127.0.0.1', 0))
                    sock.connect(('127.0.0.1', port))
                    row[arm] = visit(sock, args.fixture, pages, kinds, rtt, label == 'split')
            assert row['small']['maxReceived'] <= 1200
            print(json.dumps(row, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    main()
