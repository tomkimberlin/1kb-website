"""Check HTTP/3 request credit with aioquic 1.3.0. Loopback fixtures in /fixture only.

Run after starting the isolated control and candidate at ports 8443 and 8444.
Use the candidate initial stream limit as the optional first argument."""
import asyncio
import hashlib
import json
import runpy
import ssl
import sys
from pathlib import Path

from aioquic.asyncio.client import connect
from aioquic.quic.configuration import QuicConfiguration
from aioquic.quic.events import StreamReset
from aioquic.quic.logger import QuicLogger

ROOT = Path('/fixture')
HOST = 'tomkimberlin.com'
Client = runpy.run_path(str(Path(__file__).with_name('verify-http3.py')))['Client']


class Probe(Client):
    drop = False
    lost = 0

    def datagram_received(self, data, addr):
        # Only the second GET is outstanding. Exclude the 1472 B MTU probe
        # and small control packets. No inference about encrypted frame types.
        if self.drop and 550 <= len(data) <= 1200:
            self.lost = len(data)
            self.drop = False
            return
        super().datagram_received(data, addr)

    def quic_event_received(self, event):
        if isinstance(event, StreamReset):
            self.resets.add(event.stream_id)
        super().quic_event_received(event)


async def until(check):
    async def poll():
        while not check():
            await asyncio.sleep(.005)
    await asyncio.wait_for(poll(), 4)


async def exercise(port, initial, deferred, expected):
    cfg = QuicConfiguration(is_client=True, alpn_protocols=['h3'], server_name=HOST,
                            cafile=str(ROOT / 'root.pem'), verify_mode=ssl.CERT_REQUIRED,
                            quic_logger=QuicLogger())
    async with connect('127.0.0.1', port, configuration=cfg, create_protocol=Probe) as c:
        q = c._quic
        c.resets = set()
        assert q.tls.alpn_negotiated == 'h3' and q._remote_max_streams_bidi == initial
        def free():
            return q._remote_max_streams_bidi - q.get_next_available_stream_id() // 4
        waves = []
        completed = set()
        for i, count in enumerate((1, 1, 2, 16, 127, 128, 129, 300, 129)):
            if i == 8:
                # Cancel unfinished request headers on four distinct streams.
                ids = set()
                for _ in range(4):
                    sid = q.get_next_available_stream_id()
                    ids.add(sid)
                    q.send_stream_data(sid, b'\x01', end_stream=False)
                c.transmit()
                await asyncio.sleep(.02)
                for sid in sorted(ids):
                    q.stop_stream(sid, 0x10c)
                    q.reset_stream(sid, 0x10c)
                c.transmit()
                await until(lambda: c.resets == ids and free() == initial)
            if i == 1:
                c.drop = True
            spare = free()
            jobs = [asyncio.create_task(c.request(HOST, body_limit=len(expected))) for _ in range(count)]
            # Give each coroutine one turn to queue requests. An application
            # burst may exceed the actual concurrent allowance.
            await asyncio.sleep(0)
            queued = len(q._streams_blocked_bidi)
            assert queued == max(0, count - spare), (port, i, count, spare, queued)
            results = await asyncio.wait_for(asyncio.gather(*jobs), 10)
            for result in results:
                h = result['headers']
                assert h[':status'] == '200' and h['content-encoding'] == 'br'
                assert h['content-type'] == 'text/html; charset=utf-8'
                assert result['body'] == expected and not result['trailers']
                assert result['stream'] not in completed
                completed.add(result['stream'])
            assert not q._streams_blocked_bidi and not c.drop
            await until(lambda: free() >= initial - deferred)
            await asyncio.sleep(.05)
            assert initial - deferred <= free() <= initial
            if i == 0:
                assert free() == initial - deferred, (port, initial, free())
            waves.append([count, queued, free()])

        # Replay the advertised maximum chronologically. Count unique stream
        # IDs, allowing retransmitted and reordered MAX_STREAMS frames.
        limit, grants, sent = initial, 0, set()
        for event in q._quic_logger._events:
            for f in event['data'].get('frames', []):
                if event['name'] == 'transport:packet_received' and f['frame_type'] == 'max_streams' and f['stream_type'] == 'bidirectional':
                    limit = max(limit, f['maximum'])
                    grants += 1
                if event['name'] == 'transport:packet_sent' and f['frame_type'] == 'stream' and f['stream_id'] % 4 == 0:
                    assert f['stream_id'] // 4 < limit
                    sent.add(f['stream_id'])
        assert limit == q._remote_max_streams_bidi and sent == completed | c.resets
        assert len(c.resets) == 4 and c.lost
        return dict(port=port, initial=initial, waves=waves, verified=len(completed),
                    canceled=len(c.resets), droppedUdpBytes=c.lost,
                    receivedMaxStreamsFrames=grants, finalLimit=limit)


async def main():
    body = (ROOT / 'public' / 'index.html.br').read_bytes()
    candidate = int(sys.argv[1]) if len(sys.argv) > 1 else 129
    rows = [await exercise(8443, 128, 0, body), await exercise(8444, candidate, 1, body)]
    print(json.dumps(dict(passed=True, brBytes=len(body), brSha256=hashlib.sha256(body).hexdigest(),
                          waveFields=['requests', 'initiallyQueuedForCredit', 'idleCredit'], arms=rows)))


if __name__ == '__main__':
    asyncio.run(main())
