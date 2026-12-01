"""Exercise DNS maintenance without real credentials or network access."""
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
BASH = shutil.which('bash')


class DnsLockTests(unittest.TestCase):
    def run_script(self, lock_status, credential=True):
        with tempfile.TemporaryDirectory(prefix='onekb-dns-lock-') as temporary:
            root = Path(temporary)
            (root / 'state').mkdir()
            (root / 'bin').mkdir()
            marker = root / 'unexpected-access'
            if credential:
                (root / 'secrets').mkdir()
                (root / 'secrets/cloudflare-dns-token').write_text('fixture-only')
            for name in ['stat', 'cat', 'curl']:
                command = root / 'bin' / name
                command.write_text('#!/bin/sh\nprintf accessed > ' + shlex.quote(str(marker)) + '\nexit 99\n')
                command.chmod(0o755)
            if lock_status is not None:
                command = root / 'bin/flock'
                command.write_text('#!/bin/sh\nexit ' + str(lock_status) + '\n')
                command.chmod(0o755)
            source = (REPO / 'server/update-dns.sh').read_text()
            binding = 'base=/mnt/user/appdata/onekb-website'
            self.assertEqual(source.count(binding), 1)
            script = root / 'update-dns.sh'
            script.write_text(source.replace(binding, 'base=' + shlex.quote(str(root))))
            environment = os.environ.copy()
            environment['PATH'] = str(root / 'bin')
            result = subprocess.run([BASH, str(script)], env=environment,
                                    capture_output=True, text=True, timeout=5)
            self.assertFalse(marker.exists(), 'Lock handling must precede token or network access')
            self.assertEqual(result.stdout, '')
            return result

    def test_contention_is_a_quiet_success(self):
        result = self.run_script(1)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stderr, '')

    def test_operational_lock_errors_are_reported_and_preserved(self):
        for status in [64, 73]:
            with self.subTest(status=status):
                result = self.run_script(status)
                self.assertEqual(result.returncode, status)
                self.assertIn('DNS update lock failed (exit ' + str(status) + ').', result.stderr)

    def test_missing_flock_is_an_error(self):
        result = self.run_script(None)
        self.assertEqual(result.returncode, 127)
        self.assertIn('DNS update lock failed (exit 127).', result.stderr)

    def test_acquired_lock_continues_to_credential_validation(self):
        result = self.run_script(0, credential=False)
        self.assertEqual(result.returncode, 1)
        self.assertIn('DNS token is unavailable.', result.stderr)
        self.assertNotIn('lock failed', result.stderr)


@unittest.skipUnless(BASH and shutil.which('jq'), 'requires Bash and jq')
class DnsReadTests(unittest.TestCase):
    def run_poll(self, changed=False):
        with tempfile.TemporaryDirectory(prefix='onekb-dns-read-') as temporary:
            root = Path(temporary)
            for name in ['state', 'secrets', 'bin']:
                (root / name).mkdir()
            (root / 'secrets/cloudflare-dns-token').write_text('fixture-only')
            log = root / 'requests'
            for name, output in [('flock', 'exit 0'), ('stat', "echo '600:0'")]:
                stub = root / 'bin' / name
                stub.write_text('#!/bin/sh\n' + output + '\n')
                stub.chmod(0o755)
            stub = root / 'bin/curl'
            stub.write_text('''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
assert 'fixture-only' not in ' '.join(args)
assert 'cf_dns_token' not in os.environ
urls = [word for word in args if word.startswith('https://')]
if urls == ['https://api.ipify.org']:
    print('192.0.2.10')
elif urls == ['https://www.cloudflare.com/cdn-cgi/trace']:
    print('ip=192.0.2.10')
else:
    assert sys.stdin.read().strip() == 'header = "Authorization: Bearer fixture-only"'
    names = {'2739a3e7e72f98bbcde00b097639f62f': 'tomkimberlin.com',
             'adeb7ba4660e7e9aac978ab869ba4eb6': 'www.tomkimberlin.com',
             '8a65b98431f75a16f5af8027e26d032a': 'tom.kimberlin.net'}
    method = args[args.index('--request') + 1] if '--request' in args else 'GET'
    with open(os.environ['POLL_LOG'], 'a') as f:
        print(method, len(urls), file=f)
    for url in urls:
        key = url.rsplit('/', 1)[-1]
        stale = os.environ['POLL_CHANGED'] == '1' and names[key].startswith('www.') and method == 'GET'
        record = dict(id=key, name=names[key], type='A', proxied=False,
                      content='192.0.2.11' if stale else '192.0.2.10')
        print(json.dumps({'success': True, 'result': record}, indent=2))
''')
            stub.chmod(0o755)
            src = (REPO / 'server/update-dns.sh').read_text()
            script = root / 'update-dns.sh'
            script.write_text(src.replace('base=/mnt/user/appdata/onekb-website', 'base=' + shlex.quote(temporary)))
            env = dict(os.environ, PATH=str(root / 'bin') + ':' + os.environ['PATH'],
                       POLL_LOG=str(log), POLL_CHANGED=str(int(changed)))
            subprocess.run([BASH, str(script)], env=env, capture_output=True, check=True, timeout=10)
            return log.read_text().splitlines()

    def test_matching_records_share_one_curl_invocation(self):
        self.assertEqual(self.run_poll(), ['GET 3'])

    def test_changed_record_gets_a_fresh_check_before_update(self):
        self.assertEqual(self.run_poll(changed=True), ['GET 3', 'GET 1', 'GET 1', 'PATCH 1', 'GET 1'])


if __name__ == '__main__':
    unittest.main()
