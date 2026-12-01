// Reproduce the normal and candidate Zstandard encodings of five public chains.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {brotliDecompressSync,zstdCompressSync,zstdDecompressSync,constants} from 'node:zlib';

const root=new URL('../',import.meta.url);
const record=JSON.parse(readFileSync(new URL('measurements/certificate-zstd-20261201-local.json',root)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const row of record.chains) {
  const br=readFileSync(new URL('compression/certificates/'+row.inputSha256+'.br',root));
  const source=brotliDecompressSync(br);
  assert.equal(hash(source),row.inputSha256);
  for(const [field,level] of [['stock',3],['candidate',16]]) {
    const encoded=zstdCompressSync(source,{params:{[constants.ZSTD_c_compressionLevel]:level}});
    assert.equal(hash(encoded),row[field].payloadSha256);
    assert.equal(encoded.length+12,row[field].messageBytes);
    assert.deepEqual(zstdDecompressSync(encoded),source);
  }
  console.log(row.host??row.inputSha256.slice(0,12),row.stock.messageBytes,'->',row.candidate.messageBytes,'bytes');
}
