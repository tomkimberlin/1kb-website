"""Check the canonical page's handling of a delayed GET/HEAD body on local TLS listeners.

Example (after npm run build):
  python3 tools/verify-request-body.py --port 8443 --ca local-ca.pem
Use a loopback server with the normal page configuration and a certificate for --host.
Requires tools/requirements.txt. The pause is an observation window on the local host.
"""
import argparse
import asyncio
import importlib.util
import ipaddress
import json
import ssl
from pathlib import Path

from aioquic.asyncio.client import connect
from aioquic.h3.connection import H3_ALPN
from aioquic.quic.configuration import QuicConfiguration
from h2.connection import H2Connection
from h2.events import DataReceived, ResponseReceived, StreamEnded

spec = importlib.util.spec_from_file_location('verify_http3', Path(__file__).with_name('verify-http3.py'))
http3 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(http3)

ACCEPT = {'browser': 'gzip, deflate, br, zstd', 'curl': 'deflate, gzip, br, zstd'}
PAUSE = 0.25


def fields(args, method, accept, declared):
    headers = [(':method', method), (':scheme', 'https'), (':authority', args.host),
               (':path', '/'), ('accept-encoding', accept)]
    if declared:
        headers.append(('content-length', '4'))
    return headers


async def before_body(read_headers):
    try:
        await asyncio.wait_for(read_headers(), PAUSE)
    except asyncio.TimeoutError:
        return
    raise ValueError('Final response arrived before the delayed request body')


async def http1(reader, writer, args, method, accept, declared):
    framing = 'Content-Length: 4' if declared else 'Transfer-Encoding: chunked'
    writer.write((f'{method} / HTTP/1.1\r\nHost: {args.host}\r\nAccept-Encoding: {accept}\r\n'
                  f'{framing}\r\nConnection: close\r\n\r\n').encode())
    await writer.drain()
    await before_body(lambda: reader.readuntil(b'\r\n\r\n'))
    writer.write(b'test' if declared else b'4\r\ntest\r\n0\r\n\r\n')
    await writer.drain()
    headers = await reader.readuntil(b'\r\n\r\n')
    status, *lines = headers.rstrip(b'\r\n').split(b'\r\n')
    values = {name.lower(): value.strip() for name, value in (line.split(b':', 1) for line in lines)}
    if status.split()[:2] != [b'HTTP/1.1', b'200'] or values.get(b'content-encoding') != b'br':
        raise ValueError('Unexpected HTTP/1.1 response headers')
    return await reader.read()


async def http2(reader, writer, args, method, accept, declared):
    codec = H2Connection()
    codec.initiate_connection()
    codec.send_headers(1, fields(args, method, accept, declared), end_stream=False)
    writer.write(codec.data_to_send())
    await writer.drain()
    headers, body = {}, bytearray()
    ended = False

    async def receive():
        nonlocal ended
        data = await reader.read(32768)
        if not data:
            raise EOFError('HTTP/2 connection closed')
        for event in codec.receive_data(data):
            if isinstance(event, ResponseReceived):
                headers.update(event.headers)
            if isinstance(event, DataReceived):
                body.extend(event.data)
            if isinstance(event, StreamEnded):
                ended = True
        writer.write(codec.data_to_send())

    async def read_headers():
        while not headers:
            await receive()

    await before_body(read_headers)
    codec.send_data(1, b'test', end_stream=True)
    writer.write(codec.data_to_send())
    await writer.drain()
    while not ended:
        await receive()
    if headers.get(b':status') != b'200' or headers.get(b'content-encoding') != b'br':
        raise ValueError('Unexpected HTTP/2 response headers')
    return body


async def quic(args, method, accept, declared, limit):
    config = QuicConfiguration(is_client=True, alpn_protocols=H3_ALPN, server_name=args.host)
    config.load_verify_locations(cafile=str(args.ca))
    async with connect(args.ip, args.port, configuration=config, create_protocol=http3.Client) as client:
        stream = client._quic.get_next_available_stream_id()
        response = client.responses[stream] = {'headers': [], 'body': bytearray(), 'trailers': [], 'bodyLimit': limit}
        done = client.waiters[stream] = asyncio.get_running_loop().create_future()
        client.http.send_headers(stream, [(k.encode(), v.encode()) for k, v in fields(args, method, accept, declared)],
                                 end_stream=False)
        client.transmit()
        await asyncio.sleep(PAUSE)
        if done.done():
            done.result()
        if response['headers']:
            raise ValueError('Final response arrived before the delayed request body')
        client.http.send_data(stream, b'test', end_stream=True)
        client.transmit()
        result = await done
        headers = dict(result['headers'])
        if headers.get(b':status') != b'200' or headers.get(b'content-encoding') != b'br':
            raise ValueError('Unexpected HTTP/3 response headers')
        return result['body']


async def run(args):
    source = (args.public_dir / 'index.html.br').read_bytes()
    for protocol in ['http/1.1', 'h2', 'h3']:
        context = ssl.create_default_context(cafile=args.ca)
        context.set_alpn_protocols([protocol])
        for profile, accept in ACCEPT.items():
            for method in ['GET', 'HEAD']:
                for declared in [False, True]:
                    label = dict(protocol=protocol, profile=profile, method=method, declaredLength=declared)
                    try:
                        async with asyncio.timeout(5):
                            if protocol == 'h3':
                                body = await quic(args, method, accept, declared, len(source))
                            else:
                                reader, writer = await asyncio.open_connection(args.ip, args.port, ssl=context,
                                                                              server_hostname=args.host)
                                try:
                                    if writer.get_extra_info('ssl_object').selected_alpn_protocol() != protocol:
                                        raise ValueError('Unexpected ALPN')
                                    probe = http1 if protocol == 'http/1.1' else http2
                                    body = await probe(reader, writer, args, method, accept, declared)
                                finally:
                                    writer.close()
                                    await writer.wait_closed()
                            if body != (source if method == 'GET' else b''):
                                raise ValueError('Completed response body differs')
                    except Exception as error:
                        raise RuntimeError(f'{label}: {error}') from error
                    print(json.dumps({**label, 'passed': True}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ip', default='127.0.0.1')
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--host', default='tomkimberlin.com')
    parser.add_argument('--ca', type=Path, required=True)
    parser.add_argument('--public-dir', type=Path, default=Path(__file__).resolve().parents[1] / 'public')
    args = parser.parse_args()
    if not ipaddress.ip_address(args.ip).is_loopback:
        parser.error('This timing check requires a loopback listener')
    asyncio.run(run(args))
