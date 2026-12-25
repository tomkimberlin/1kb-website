"""Compare two local renewal images with the archived public chains and a synthetic fixture."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shlex
import ssl
import statistics
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1] if '__file__' in globals() else None
PREVIOUS_CACHE = '2034077847616eb04bc45cf8016e82db6574d7c3'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def inside():
    import resource
    import time
    payload = json.load(sys.stdin)
    root = Path('/tmp')
    (root / 'chain.pem').write_text(payload['pem'])
    key = payload['key']
    for suffix, value in payload['seed'].items():
        (root / f'{key}.{suffix}').write_bytes(base64.b64decode(value))
    entry = Path('/opt/optimize-certificates.py')
    if 'legacyCaller' in payload:
        entry = root / 'legacy-caller.py'
        entry.write_text(payload['legacyCaller'])
    start = time.monotonic()
    subprocess.run([sys.executable, str(entry), '--encoder', '/opt/onekb-encoder.so',
                    '--pem', str(root / 'chain.pem'), '--output', str(root), '--zlib-cache'],
                   stdout=subprocess.PIPE, check=True)
    milliseconds = (time.monotonic() - start) * 1000
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    files = {path.suffix[1:]: base64.b64encode(path.read_bytes()).decode()
             for path in root.glob(key + '.*')}
    cgroup = Path('/sys/fs/cgroup')
    producer = {name: digest((Path('/opt') / name).read_bytes()) for name in
                ('optimize-certificates.py', 'onekb-encoder.so', 'onekb-encoder.so.json')}
    print(json.dumps({'files': files, 'producer': producer, 'wallMs': round(milliseconds, 3),
                      'cpuMs': round((usage.ru_utime + usage.ru_stime) * 1000, 3),
                      'peakMemoryBytes': int((cgroup / 'memory.peak').read_text()),
                      'memoryLimitBytes': int((cgroup / 'memory.max').read_text()),
                      'cpuLimit': (cgroup / 'cpu.max').read_text().strip(),
                      'pidsLimit': int((cgroup / 'pids.max').read_text())}))


def sources():
    import brotli
    cache = ROOT / 'compression/certificates'
    # A renewed chain has a new identity and may postdate the reference.
    archived = set(subprocess.check_output([
        'git', '-C', ROOT, 'ls-tree', '-r', '--name-only', PREVIOUS_CACHE, 'compression/certificates',
    ], text=True).splitlines())
    for file in sorted(cache.glob('*.br')):
        identity = file.stem
        body = brotli.decompress(file.read_bytes())
        if digest(body) != identity:
            raise ValueError('Archived certificate differs from its filename')
        offset, blocks = 4, []
        while offset < len(body):
            size = int.from_bytes(body[offset:offset+3], 'big')
            der = body[offset+3:offset+3+size]
            offset += 3 + size
            if body[offset:offset+2] != b'\0\0':
                raise ValueError('Expected an archived empty certificate entry extension')
            offset += 2
            blocks.append(ssl.DER_cert_to_PEM_cert(der))
        saved = {'repository': {'br': file.read_bytes(), 'json': file.with_suffix('.json').read_bytes()}}
        paths = {ext: file.with_suffix('.' + ext).relative_to(ROOT).as_posix() for ext in ('br', 'json')}
        if archived.intersection(paths.values()):
            if not archived.issuperset(paths.values()):
                raise ValueError(f'Incomplete reference pair for {identity}')
            previous = {ext: subprocess.check_output(['git', '-C', ROOT, 'show', f'{PREVIOUS_CACHE}:{path}'])
                        for ext, path in paths.items()}
            if previous['br'] != saved['repository']['br']:
                saved['firstDecember'] = previous
        yield identity, ''.join(blocks), body, saved
    for label, file in [('repositoryFixture', 'certificate-cache.pem'), ('syntheticChain', 'certificate-renewal-synthetic.pem')]:
        pem = (ROOT / 'tools/fixtures' / file).read_text()
        parts = pem.strip().split('-----END CERTIFICATE-----')[:-1]
        for name, blocks in [(label, parts)] + ([('syntheticLeaf', parts[:1])] if label == 'syntheticChain' else []):
            pems = [item.strip() + '\n-----END CERTIFICATE-----\n' for item in blocks]
            ders = [ssl.PEM_cert_to_DER_cert(item) for item in pems]
            entries = b''.join(len(der).to_bytes(3, 'big') + der + b'\0\0' for der in ders)
            yield name, ''.join(pems), b'\0' + len(entries).to_bytes(3, 'big') + entries, {}


def run(image, pem, body, seed, ssh, legacy=False):
    import brotli
    import zlib
    import uuid
    key = digest(body)
    payload = {'pem': pem, 'key': key, 'seed': {k: base64.b64encode(v).decode() for k, v in seed.items()}}
    if legacy:
        payload['legacyCaller'] = (ROOT / 'tools/optimize-certificates.py').read_text()
    name = 'onekb-renewal-test-' + uuid.uuid4().hex
    def command(args):
        return ['ssh', '-o', 'BatchMode=yes', ssh, shlex.join(args)] if ssh else args
    args = ['docker', 'run', '--rm', '-i', '--name', name, '--network', 'none', '--read-only',
            '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '32',
            '--cpus', '1', '--memory', '128m', '--tmpfs', '/tmp:rw,noexec,nosuid,size=1m',
            '--entrypoint', 'python3', image, '-c', Path(__file__).read_text(), '--inside']
    try:
        result = subprocess.run(command(args), input=json.dumps(payload).encode(), capture_output=True, timeout=10)
    except subprocess.TimeoutExpired:
        subprocess.run(command(['docker', 'rm', '-f', name]), stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=5)
        raise
    if result.returncode:
        raise RuntimeError(result.stderr.decode())
    row = json.loads(result.stdout)
    files = {k: base64.b64decode(v) for k, v in row.pop('files').items()}
    decoder = brotli.Decompressor()
    if (decoder.process(files['br']) != body or not decoder.is_finished()
            or row.pop('memoryLimitBytes') != 128 * 1024**2 or row.pop('pidsLimit') != 32
            or row.pop('cpuLimit') != '100000 100000'):
        raise ValueError('Certificate decode or container limits differ')
    if 'zz' in files:
        decoder = zlib.decompressobj()
        if decoder.decompress(files['zz']) != body or not decoder.eof or decoder.unused_data:
            raise ValueError('Incomplete zlib round trip')
    metadata = json.loads(files['json'])
    if (metadata['inputSha256'] != key or metadata['brotliSha256'] != digest(files['br'])
            or metadata['brotliBytes'] != len(files['br'])):
        raise ValueError('Sidecar differs from the independently decoded output')
    return files, row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline-image', required=True)
    parser.add_argument('--candidate-image', required=True)
    parser.add_argument('--ssh', help='host running Docker, if remote')
    parser.add_argument('--samples', type=int, default=3)
    parser.add_argument('--out', type=Path, required=True, help='a new JSON file')
    args = parser.parse_args()
    if args.samples < 1 or args.out.exists():
        parser.error('Use at least one sample and a new output path')
    report = {'baselineImage': args.baseline_image, 'candidateImage': args.candidate_image,
              'samplesPerImage': args.samples, 'limits': {'cpus': 1, 'memoryBytes': 128 * 1024**2, 'pids': 32,
              'timeoutSeconds': 10, 'tmpfsBytes': 1024**2}, 'producers': {}, 'chains': []}
    for label, pem, body, seeds in sources():
        row = {'source': label, 'inputSha256': digest(body), 'inputBytes': len(body), 'retention': []}
        results = []
        for name, image in [('baseline', args.baseline_image), ('candidate', args.candidate_image)]:
            samples, files = [], None
            for _ in range(args.samples):
                current, sample = run(image, pem, body, {}, args.ssh)
                if files is not None and current != files:
                    raise ValueError('Repeated cache outputs differ')
                producer = sample.pop('producer')
                if report['producers'].setdefault(name, producer) != producer:
                    raise ValueError('Image contents changed during measurement')
                samples.append(sample)
                files = current
            metadata = json.loads(files['json'])
            row[name] = {'brotliBytes': len(files['br']), 'brotliSha256': digest(files['br']),
                         'zlibBytes': len(files['zz']) if 'zz' in files else None,
                         'zlibSha256': digest(files['zz']) if 'zz' in files else None,
                         'params': metadata['params'], 'search': metadata['parameterSearchResult'],
                         'medianCpuMs': statistics.median(s['cpuMs'] for s in samples),
                         'samples': samples}
            results.append(files)
        before, after = results
        if before.get('zz') != after.get('zz') or len(after['br']) > len(before['br']):
            raise ValueError('Renewal regression')
        legacy, _ = run(args.baseline_image, pem, body, {}, args.ssh, legacy=True)
        if legacy != before:
            raise ValueError('Legacy manifest replay changed an encoded stream or its sidecar')
        row['legacyReplayVerified'] = True
        for name, seed in seeds.items():
            seed = {**seed, **({'zz': before['zz']} if 'zz' in before else {})}
            actual, _ = run(args.candidate_image, pem, body, seed, args.ssh)
            expected = seed if len(seed['br']) <= len(after['br']) else after
            if actual != expected:
                raise ValueError('Seeded cache or provenance differs from the smaller verified result')
            row['retention'].append({'cache': name, 'seedBytes': len(seed['br']),
                                     'seedSha256': digest(seed['br']), 'resultBytes': len(actual['br']),
                                     'resultSha256': digest(actual['br']), 'zlibUnchanged': seed.get('zz') == actual.get('zz')})
        report['chains'].append(row)
        print(label, row['baseline']['brotliBytes'], '->', row['candidate']['brotliBytes'], flush=True)
    with args.out.open('x') as out:
        json.dump(report, out, indent=2)
        out.write('\n')


if __name__ == '__main__':
    if sys.argv[1:] == ['--inside']:
        inside()
    else:
        main()
