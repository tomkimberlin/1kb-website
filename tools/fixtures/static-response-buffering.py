"""Create regular files for the existing HTTP/2 response-buffering probe."""
import argparse
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('directory', type=Path, help='new directory to mount at /response-static')
args = parser.parse_args()
root = args.directory
root.mkdir()
files = root / '_coalesce'
files.mkdir()
for name in ('small', 'slow', 'no-body', 'headonly', 'header-error'):
    (files / name).write_bytes(b's' * 318)
for size in (1023, 1024, 1025):
    (files / f'threshold-{size}').write_bytes(b't' * size)
(files / 'empty').write_bytes(b'')
(files / 'large').write_bytes(b'L' * 200000)
(root / 'locations.conf').write_text('''root /response-static;
default_type application/octet-stream;
etag off;
location = /_coalesce/stream { js_content coalescing.serve; }
location = /_coalesce/redirect { js_content coalescing.serve; js_header_filter coalescing.headers; }
location = /_coalesce/slow { limit_rate 128; js_header_filter coalescing.headers; }
location = /_coalesce/no-body { js_header_filter coalescing.headers; js_body_filter coalescing.noBody; }
location /_coalesce/ { js_header_filter coalescing.headers; }
''')
