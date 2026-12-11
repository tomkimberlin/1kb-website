"""Validate the isolated runs and export only the chart's public evidence."""
import argparse
import hashlib
import json
from pathlib import Path

if not __debug__:
    raise RuntimeError('Validation requires Python assertions')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('results', type=Path)
results = parser.parse_args().results
files = results.parent / 'input'
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
stock, optimized, client = (results / 'images.txt').read_text().splitlines()
assert (results/'cleanup.txt').read_text().strip() == 'owned containers removed'
assert (results/'completed.txt').read_text().strip() == 'all nine measured exchanges completed'
assert (results/'trust-negative.txt').read_text().strip() == 'wrong CA rejected without a result'
manifest = json.loads((files/'manifest.json').read_text())
assert manifest['testOnlyCA'] and not manifest['productionKeysAccessed']
assert manifest['certificateChainSha256'] == digest(files/'chain.pem')
assert manifest['probeSha256'] == digest(files/'probe.py')
arms = {}
for arm in ['stock-identity', 'optimized', 'stock-brotli']:
    container, = json.loads((results/f'{arm}-inspect.json').read_text())
    host = container['HostConfig']
    assert host['NetworkMode'] == 'none' and not host['PortBindings']
    assert host['ReadonlyRootfs'] and host['CapDrop'] == ['ALL']
    assert container['Config']['User'] == '101:101'
    assert [(m['Destination'], m['RW']) for m in container['Mounts']] == [('/fixture', False)]
    assert container['Image'] == (optimized if arm == 'optimized' else stock)
    config = files/f'{arm}.conf'
    assert config.read_bytes() in (results/f'{arm}-config.txt').read_bytes()
    html = files/'public/index.html'
    body = html if arm == 'stock-identity' else files/'public/index.html.br'
    samples = []
    for i in range(1, 4):
        raw = results/f'{arm}-{i}.json'
        row = json.loads(raw.read_text())
        assert row['certificate_verified'] and not row['session_reused']
        assert row['http'] == 'h2' and row['tls'] == 'TLSv1.3'
        assert row['probe_sha256'] == manifest['probeSha256']
        assert row['source_sha256'] == digest(html)
        assert row['body_sha256'] == digest(body) and row['body_bytes'] == body.stat().st_size
        counts = row['tls_through_body_complete']
        assert row['tls_minus_body'] == sum(counts.values()) - row['body_bytes']
        samples.append(dict(at=row['measured_at_utc'], **counts, rawSha256=digest(raw)))
    arms[arm] = dict(body=body.stat().st_size, sha256=digest(body), configSha256=digest(config),
                     version=(results/f'{arm}-version.txt').read_text().splitlines()[0],
                     samples=samples)
print(json.dumps(dict(stock=stock, optimized=optimized, client=client, fixture=manifest, arms=arms), indent=2))
