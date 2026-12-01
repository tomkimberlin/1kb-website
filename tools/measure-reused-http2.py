"""Measure the final response's HPACK block on one trusted, reused HTTP/2 connection."""
import argparse
from collections import deque
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import ipaddress
import json
from pathlib import Path
import socket
import ssl
import time
import zlib

import brotli
from h2 import events
from h2.config import H2Configuration
from h2.connection import H2Connection
from h2.frame_buffer import FrameBuffer
from h2.settings import SettingCodes
from hyperframe.frame import HeadersFrame

from probe_response import require_report_outputs


HOST = 'tomkimberlin.com'
FILES = {'identity': 'index.html', 'br': 'index.html.br',
         'gzip': 'index.html.gz', 'deflate': 'index.html.deflate'}
TIMEOUT = 10


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def verify_representations(bodies):
    source = bodies['identity']
    stream = brotli.Decompressor()
    if stream.process(bodies['br']) != source or not stream.is_finished():
        raise ValueError('Local Brotli body does not decode to the HTML')
    for coding, window in [('gzip', 31), ('deflate', 15)]:
        decoder = zlib.decompressobj(window)
        decoded = decoder.decompress(bodies[coding]) + decoder.flush()
        if decoded != source or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            raise ValueError(f'Local {coding} body does not decode exactly to the HTML')


def response_date(headers, coding):
    required = {':status': ['200'], 'content-type': ['text/html'],
                'cache-control': ['max-age=86400'], 'vary': ['accept-encoding'],
                'content-encoding': [] if coding == 'identity' else [coding]}
    for key, expected in required.items():
        values = [v.strip().lower() for k, v in headers if k == key]
        if values != expected:
            raise ValueError(f'Unexpected {key} on the {coding} response')
    dates = [v for k, v in headers if k == 'date']
    if len(dates) != 1:
        raise ValueError('Expected one response Date')
    date = parsedate_to_datetime(dates[0])
    if date.tzinfo is None:
        raise ValueError('Response Date lacks a time zone')
    return date.astimezone(timezone.utc)


class Session:
    def __init__(self, sock):
        self.sock = sock
        self.h2 = H2Connection(config=H2Configuration(client_side=True, header_encoding='utf-8'))
        # Observe the frame payloads separately from hyper-h2's HPACK decoder.
        # FrameBuffer strips padding and priority and joins CONTINUATION fragments.
        self.frames = FrameBuffer()
        self.frames.max_frame_size = self.h2.max_inbound_frame_size
        self.table_limit = 4096
        self.last_date = None
        self.h2.initiate_connection()
        self.flush()
        self.wait_settings_ack()

    def flush(self):
        data = self.h2.data_to_send()
        if data:
            self.sock.sendall(data)

    def receive(self, deadline):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Timed out waiting for the HTTP/2 peer')
        self.sock.settimeout(remaining)
        data = self.sock.recv(65536)
        if not data:
            raise EOFError('Connection closed before the response or SETTINGS ACK')
        self.frames.add_data(data)
        blocks = deque((f.stream_id, len(f.data)) for f in self.frames if isinstance(f, HeadersFrame))
        observed = []
        for event in self.h2.receive_data(data):
            size = None
            if isinstance(event, (events.ResponseReceived, events.InformationalResponseReceived,
                                  events.TrailersReceived)):
                if not blocks or blocks[0][0] != event.stream_id:
                    raise ValueError('Header frame and decoded response stream disagree')
                _, size = blocks.popleft()
            elif isinstance(event, events.DataReceived):
                self.h2.acknowledge_received_data(event.flow_controlled_length, event.stream_id)
            elif isinstance(event, (events.ConnectionTerminated, events.StreamReset)):
                raise RuntimeError(f'HTTP/2 exchange ended early: {event}')
            observed.append((event, size))
        if blocks:
            raise ValueError('Unmatched HTTP/2 header block')
        self.flush()
        return observed

    def wait_settings_ack(self, expected=None):
        deadline = time.monotonic() + TIMEOUT
        while True:
            for event, _ in self.receive(deadline):
                if isinstance(event, events.SettingsAcknowledged):
                    if expected is not None:
                        change = event.changed_settings.get(SettingCodes.HEADER_TABLE_SIZE)
                        if change is None or change.new_value != expected:
                            raise ValueError('Unexpected header table SETTINGS acknowledgement')
                    return

    def set_table_limit(self, size):
        self.h2.update_settings({SettingCodes.HEADER_TABLE_SIZE: size})
        self.flush()
        self.wait_settings_ack(size)
        self.table_limit = size

    def request(self, phase, coding, expected):
        sid = self.h2.get_next_available_stream_id()
        self.h2.send_headers(sid, [(':method', 'GET'), (':scheme', 'https'), (':authority', HOST),
                                  (':path', '/'), ('accept-encoding', coding)], end_stream=True)
        self.flush()
        deadline = time.monotonic() + TIMEOUT
        offset = 0
        date = block_size = None
        while True:
            for event, size in self.receive(deadline):
                if getattr(event, 'stream_id', sid) != sid:
                    raise ValueError('Unexpected response stream')
                if isinstance(event, events.ResponseReceived):
                    if date is not None:
                        raise ValueError('Duplicate final response')
                    date, block_size = response_date(event.headers, coding), size
                elif isinstance(event, events.DataReceived):
                    end = offset + len(event.data)
                    if event.data != expected[offset:end]:
                        raise ValueError(f'{coding} response differs from the local representation')
                    offset = end
                elif isinstance(event, events.StreamEnded):
                    if date is None or offset != len(expected):
                        raise ValueError('Incomplete final response')
                    if self.last_date is None:
                        relation = 'first'
                    elif date > self.last_date:
                        relation = 'later'
                    elif date < self.last_date:
                        relation = 'earlier'
                    else:
                        relation = 'same'
                    self.last_date = date
                    return {'phase': phase, 'streamId': sid, 'encoding': coding,
                            'advertisedTableLimit': self.table_limit, 'date': date.isoformat(),
                            'dateComparedWithPrevious': relation, 'headerBlockBytes': block_size,
                            'bodyBytes': offset}


def measure(args):
    paths = {coding: args.public_dir / name for coding, name in FILES.items()}
    require_report_outputs([args.out], [*paths.values(), __file__, *([args.ca] if args.ca else [])])
    bodies = {coding: path.read_bytes() for coding, path in paths.items()}
    verify_representations(bodies)
    context = ssl.create_default_context(cafile=args.ca)
    context.set_alpn_protocols(['h2'])
    rows = []
    connect_host = str(args.ip or HOST)
    with socket.create_connection((connect_host, args.port), timeout=TIMEOUT) as tcp:
        with context.wrap_socket(tcp, server_hostname=HOST) as tls:
            if tls.selected_alpn_protocol() != 'h2':
                raise ValueError('Peer did not negotiate HTTP/2')
            session = Session(tls)

            def get(phase, coding='br'):
                row = session.request(phase, coding, bodies[coding])
                rows.append(row)
                return row['dateComparedWithPrevious']

            get('first request')
            for _ in range(4):
                if get('immediate repeat') == 'same':
                    break
            for _ in range(3):
                time.sleep(1.05)
                if get('delayed repeat') == 'later':
                    break
            get('immediate repeat after delay')
            for coding in ('identity', 'gzip', 'deflate'):
                get('change encoding', coding)
                get('repeat encoding', coding)
            for limit in (0, 4096):
                session.set_table_limit(limit)
                get('first after SETTINGS ACK')
                get('repeat after SETTINGS ACK')
            version = tls.version()
    return {'measuredAt': utc_now(), 'url': f'https://{HOST}/', 'tlsVersion': version,
            'trust': 'supplied CA' if args.ca else 'system CA store',
            'connectHost': connect_host, 'port': args.port,
            'sameDateRepeatObserved': any(r['phase'] == 'immediate repeat' and
                                          r['dateComparedWithPrevious'] == 'same' for r in rows),
            'laterDateRepeatObserved': any(r['phase'] == 'delayed repeat' and
                                           r['dateComparedWithPrevious'] == 'later' for r in rows),
            'scope': 'Final response HPACK block octets only. Counts exclude HTTP/2 frame headers, padding, priority, TLS and response bodies.',
            'verifiedBodySha256': {k: hashlib.sha256(v).hexdigest() for k, v in bodies.items()},
            'rows': rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ip', type=ipaddress.ip_address, help='connect to this address with the usual hostname and SNI')
    parser.add_argument('--port', type=int, default=443)
    parser.add_argument('--ca', type=Path, help='CA file for a trusted fixture')
    parser.add_argument('--public-dir', type=Path, default=Path(__file__).resolve().parents[1] / 'public')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    report = measure(args)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    for row in report['rows']:
        print(f"{row['phase']:28} {row['encoding']:8} {row['dateComparedWithPrevious']:7} {row['headerBlockBytes']:3} B")


if __name__ == '__main__':
    main()
