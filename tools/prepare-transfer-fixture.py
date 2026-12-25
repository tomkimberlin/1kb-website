"""Make loopback-only server configurations for the paired transfer probes.

Use the same config, image, files and disposable certificates on both ports.
The control disables the opt-in packet changes. Both use the HTTP/2 counter
encoder, which has its own comparison against the earlier image.
"""
import argparse
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('out', type=Path, help='new directory to mount read-only at /fixture')
args = parser.parse_args()
out = args.out.resolve()
if out.exists() or out.is_symlink():
    parser.error('Use a new directory')
subprocess.run([sys.executable, ROOT/'docs/delivery-overhead/default-reference/prepare-fixture.py',
                '--repo', ROOT, '--out', out], check=True)
for tool in ('verify-http1', 'verify-http2', 'verify-http2-counter', 'verify-http3',
             'verify-http3-credit', 'measure-http2-packets', 'measure-http3-visits',
             'compare-gallery', 'probe_response', 'dns_measurement'):
    shutil.copyfile(ROOT/'tools'/(tool + '.py'), out/(tool + '.py'))

config = (out/'optimized.conf').read_text()
source = (ROOT/'server/nginx.conf').read_text()
# The HTTP/3 regression checks also request both alias hosts.
aliases = source[source.index('    server {\n        listen 443 ssl;\n'
                              '        listen 443 quic;\n        http2 on;\n        server_name www.'):]
aliases = re.sub(r'/tls/current/[^;]+\.crt;', '/fixture/chain.pem;', aliases)
aliases = re.sub(r'/tls/current/[^;]+\.key;', '/fixture/key.pem;', aliases)
aliases = aliases.replace('/tls/compressed;', '/fixture/empty-cache;')
aliases = aliases.replace('listen 443 ', 'listen 127.0.0.1:8443 ')
config = config.rstrip()[:-1] + aliases
listen = 'listen 127.0.0.1:8443 ssl;'
config = config.replace(listen, listen + '\n  listen 127.0.0.1:8443 quic reuseport;', 1)
config = config.replace('events { worker_connections 1024; }',
                        re.search(r'^events \{[^}]*\}', source, re.M)[0])
if '/tls/' in config or '/acme/' in config or '/srv/' in config or 'listen 443' in config:
    raise ValueError('Unexpected production path or listener in test fixture')
control = config
for setting in ('http2_batch_ticket on;', 'quic_batch_reads on;',
                'quic_skip_initial_mtu_probe on;', 'quic_defer_idle_stream_credit on;',
                'http3_max_concurrent_streams 129;'):
    if control.count(setting) != 1:
        raise ValueError(f'Expected one {setting}')
    control = control.replace(setting, '')
(out/'plain.conf').write_text(control)
(out/'small.conf').write_text(config.replace('127.0.0.1:8443', '127.0.0.1:8444'))
