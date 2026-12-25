"""Validate the saved public Certificate encodings with an independent decoder."""
import hashlib
import importlib.util
import json
from pathlib import Path
import runpy
import unittest

import brotli

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'compression/certificates'
SAVED = {
    '1201def0cac0c200f75af1319bfb865d7b4e60622a0c9cecc0ac72c903e0f985':
        ('686693a07158c330ad4945f41bfdca188b955ec9782c8395429f25ae9f74f293',
         'aefcb1f26e20cb6a79eb3f3e7f1d2090b599498d8a110a257b0fefbdd5310f23'),
    '3e07008329bce3f17405eba4ce091cb871dd29b17028bf8847b6d3cc702f5f37':
        ('204da36c026f122c6b31c5621c7aee594c3f1b995f09cf719060ea20e1c0fbe6',
         'a5a8caad759d34037c105a9e5889c3d11b230a5ca1707d49505e8437e04fb0ed'),
    '3c331afe67915f400ff96642ac459dbd2c7ba8446a51b76b4c06d442f7df9f16':
        ('4dda67fb1adb9600953026ef7fb353ff61d3cdc42ffc446aead6f9121fdae19e',
         '584d00d844f335e4aa297604c41584cb444f245f2a557af2e8d8b86c5fc520f2'),
    '06775c21de30195f66bf5f991e73fe3b5ab59c3195b46f620ee5b1119701e0d7':
        ('ffe8ca224aa655579e8fc472bfa3b818dfdb0d441f5637eb192a83cc523ec0fe',
         '3f1093a5a46aaeee1412726722b74b4865dd80885af7144941879d0917aa7ebc'),
    '10d003a9fcefe2199c69d4a16f8916b3343947c88c83f254afbd558f5810b91f':
        ('90f2fbfce98994ffeba62aacf34c679c33302332ce1ee1ae89826928bde6f4c9',
         'e8006a8face2291325914cdb63461e389e7aba77032398460882ef84c25d5a89'),
    'a06bcd7a74dc9dade04c40a196137141c790add620d9ad5fa64e60073887e8d1':
        ('ed539aea510e60c2271ac011ae5b065cb4f209dc5862ad980d2a47ad21ddb839',
         '7d2131166607519e12698b7ac540abda5c17bf00d8b050e9c304407cfbfae19b'),
    '354f83e7797c442827915be08efabf0844693066382d213f64fe2b56dbd194c6':
        ('bbb48151ad19639c55afe6c132ef9900c9f0ec51dbc08a85d9fd6c580dad73d7',
         '08270aa14c6c43c78909e9f82a69a6e64b99cc0fa532772a8506d722f28f30cb'),
    'c6c94966ec285a4ef4e61eda3fff9e0d60632865050827ac9df7cfc74bb20eea':
        ('53feffac52574e3f5152d8ce10484e1a76bbe39f4dd37ed2e10adf574aff51d2',
         'd9dc7f64dc906bfdef18214eb4ed309d8c5634d52cefe0b09786698fdcf3a6be'),
}
spec = importlib.util.spec_from_file_location('certificate_optimizer', ROOT / 'tools/optimize-certificates.py')
optimizer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(optimizer)
replay = runpy.run_path(str(ROOT / 'tools/reproduce-certificate-contexts.py'))['reproduce']


def decode_complete(encoded, expected_length):
    decoder = brotli.Decompressor()
    decoded = bytearray()
    for byte in encoded:
        if decoder.is_finished():
            raise ValueError('Trailing Brotli input')
        decoded.extend(decoder.process(bytes([byte])))
        if len(decoded) > expected_length:
            raise ValueError('Decoded Certificate exceeds its recorded size')
    if not decoder.is_finished() or len(decoded) != expected_length:
        raise ValueError('Incomplete Certificate encoding')
    return bytes(decoded)


class SavedCertificateTests(unittest.TestCase):
    def test_zlib_recipes_match_the_archived_bodies_and_framing(self):
        codec = runpy.run_path(str(ROOT / 'tools/reproduce-certificate-zlib.py'))
        hosts = json.loads(codec['RECORD'].read_text())['hosts']
        self.assertEqual({row['host'] for row in hosts},
                         {'tomkimberlin.com', 'www.tomkimberlin.com', 'tom.kimberlin.net'})
        for row in hosts:
            with self.subTest(host=row['host']):
                stream = CACHE / (row['inputSha256'] + '.br')
                body = decode_complete(stream.read_bytes(), row['rawBytes'])
                encoded = codec['replay'](body, row)
                self.assertEqual(len(encoded) + 12, row['messageBytesAfter'])
                self.assertEqual(row['payloadBytesBefore'] + 12, row['messageBytesBefore'])
                self.assertEqual(row['payloadBytesBefore'] - len(encoded), row['savedBytes'])
                self.assertGreater(row['savedBytes'], 0)
                with self.assertRaisesRegex(ValueError, 'body differs'):
                    codec['replay'](body[:-1], row)
                with self.assertRaisesRegex(ValueError, 'Result differs'):
                    codec['replay'](body, {**row, 'zlibSha256After': '0' * 64})

    def test_exact_saved_streams_and_provenance(self):
        self.assertEqual({p.stem for p in CACHE.glob('*.br')}, set(SAVED))
        self.assertEqual({p.stem for p in CACHE.glob('*.json')}, set(SAVED))
        for identity, (encoded_hash, metadata_hash) in SAVED.items():
            with self.subTest(input=identity):
                encoded = (CACHE / (identity + '.br')).read_bytes()
                metadata_bytes = (CACHE / (identity + '.json')).read_bytes()
                metadata = json.loads(metadata_bytes)
                self.assertEqual(hashlib.sha256(encoded).hexdigest(), encoded_hash)
                self.assertEqual(hashlib.sha256(metadata_bytes).hexdigest(), metadata_hash)
                self.assertEqual(metadata['brotliSha256'], encoded_hash)
                self.assertEqual(metadata['brotliBytes'], len(encoded))
                decoded = decode_complete(encoded, metadata['inputBytes'])
                self.assertEqual(hashlib.sha256(decoded).hexdigest(), identity)
                self.assertEqual(metadata['inputSha256'], identity)
                self.assertEqual(metadata['inputFormat'], 'TLS 1.3 Certificate body')
                self.assertEqual(optimizer.validate_body(decoded), metadata['certificates'])

    def test_context_plans_reproduce_each_stream_from_the_certificate_body(self):
        for identity in SAVED:
            metadata = json.loads((CACHE / (identity + '.json')).read_text())
            if 'plan' not in metadata:
                continue
            with self.subTest(input=identity):
                encoded = (CACHE / (identity + '.br')).read_bytes()
                body = decode_complete(encoded, metadata['inputBytes'])
                self.assertEqual(replay(body, metadata), encoded)
                with self.assertRaisesRegex(ValueError, 'body differs'):
                    replay(bytes([body[0] ^ 1]) + body[1:], metadata)
                with self.assertRaisesRegex(ValueError, 'Result differs'):
                    replay(body, {**metadata, 'brotliSha256': '0' * 64})

    def test_truncated_or_trailing_saved_streams_are_rejected(self):
        for identity in SAVED:
            encoded = (CACHE / (identity + '.br')).read_bytes()
            metadata = json.loads((CACHE / (identity + '.json')).read_text())
            for invalid in (encoded[:-1], encoded + b'\0'):
                with self.subTest(input=identity, bytes=len(invalid)):
                    with self.assertRaises((ValueError, brotli.error)):
                        decode_complete(invalid, metadata['inputBytes'])


if __name__ == '__main__':
    unittest.main()
