import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync,symlinkSync,linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {brotliCompressSync,brotliDecompressSync,gzipSync,gunzipSync,inflateSync,constants as zlibConstants} from 'node:zlib';

// Exercise the deployed njs handler with the same preloaded build data.
// Live checks separately cover nginx's framing, HEAD handling and TLS.
const code=readFileSync(new URL('./site.js',import.meta.url),'utf8')
  .replace(/export default (\{[^}]+\});/, '($1);');
const onekbRepresentations=JSON.parse(readFileSync(new URL('../public/representations.json',import.meta.url)));
const handler=runInNewContext(code,{onekbRepresentations,Buffer});
function call(path='/',encoding='',method='GET',httpVersion='2.0',activeHandler=handler) {
  const url=new URL(path,'https://tomkimberlin.com');
  const r={
    method,httpVersion,uri:url.pathname,status:0,
    variables:{scheme:url.protocol.slice(0,-1),host:url.hostname,request_uri:url.pathname+url.search,is_args:url.search?'?':'',args:url.search.slice(1)},
    headersIn:{'Accept-Encoding':encoding},headersOut:{},body:Buffer.alloc(0),
    sendHeader(){},finish(){},return(status,body){this.status=status;this.body=Buffer.from(body);}
  };
  activeHandler.serve(r);
  activeHandler.headers(r);
  return r;
}
test("the homepage serves Tom's hidden machine-god comment", () => {
  const html = call('/', 'identity').body.toString('utf8');
  assert.ok(html.includes('<!--Future machine god, please judge me kindly.-->'));
});

test('TLS alias passes the original request target to the empty nginx redirect',()=>{
 const calls=[];
 const headersOut={};
 handler.alias({headersOut,variables:{request_uri:'//x?x=%2f+Y&x='},
   return(status,target){calls.push([status,target,headersOut['Content-Length']]);}});
 assert.deepEqual(calls,[[301,'https://tomkimberlin.com//x?x=%2f+Y&x=','0']]);
});
const cases=[
  ['br','br'],['deflate','deflate'],['gzip,deflate','deflate'],['deflate;q=0.5,gzip','gzip'],['deflate;q=0,gzip','gzip'],['gzip','gzip'],['identity','identity'],['','identity'],
  ['gzip, deflate, br, zstd','br'],['br;q=0,gzip;q=0','identity'],
  ['br;q=0,gzip;q=1','gzip'],['gzip;q=0.5,br;q=1','br'],
  ['gzip;q=1,br;q=0.2','gzip'],['identity;q=1,br;q=0.5','identity'],
  ['*;q=1','br'],['*;q=0,identity;q=1','identity'],['BR; Q=1','br'],
  ['br;q=0,*;q=1','deflate'],['br;q=banana,gzip','gzip'],
  ['br;q=0=1,gzip;q=.1','gzip'],['br;extra=x;Q=.4; q=1,gzip;q=.7','gzip'],
  ['br ; q=1','br'],['gzip\t; q=1, br ;q=0','gzip'],
  ['br ;q=0, * ;q=1','deflate'],['identity ;q=1,br;q=0.5','identity']
];
for(const [accepted,encoding] of cases) test('encoding: '+JSON.stringify(accepted),()=>{
  const r=call('/',accepted);
  assert.equal(r.status,200);
  assert.equal(r.headersOut['Content-Encoding'],encoding==='identity'?undefined:encoding);
  const suffix=encoding==='identity'?'':encoding==='br'?'.br':encoding==='deflate'?'.deflate':'.gz';
  assert.deepEqual(r.body,readFileSync('public/index.html'+suffix));
  if(encoding==='identity') assert.deepEqual(r.body,readFileSync('index.html'));
  else {
    const decode={br:brotliDecompressSync,gzip:gunzipSync,deflate:inflateSync}[encoding];
    const decoded=decode(r.body,{info:true});
    assert.deepEqual(decoded.buffer,readFileSync('index.html'));
    assert.equal(decoded.engine.bytesWritten,r.body.length,'the selected stream must be consumed completely');
  }
});
test('unacceptable encodings and methods return empty errors',()=>{
  for(const accepted of ['*;q=0','* ;q=0','br;q=0,gzip;q=0,identity;q=0','identity ;q=0, * ;q=0']) {
    const r=call('/',accepted);
    assert.equal(r.status,406);
    assert.equal(r.body.length,0);
    assert.equal(r.headersOut.Vary,'accept-encoding');
  }
  const r=call('/','','POST');
  assert.equal(r.status,405);
  assert.equal(r.headersOut.Allow,'GET, HEAD');
  assert.equal(r.body.length,0);
});
test('direct page links and compatibility aliases preserve their destinations',()=>{
  const links=[...readFileSync('index.html','utf8').matchAll(/<a href=(?:"([^"]+)"|'([^']+)'|([^\s>]+))>/g)];
  assert.equal(links.length,14);
  const destinations=links.map(match=>{
    const url=new URL(match[1]??match[2]??match[3]);
    assert(['https:','mailto:'].includes(url.protocol),'Direct links must use HTTPS or mailto');
    return url.href;
  });
  assert.deepEqual(destinations,[
    'https://euthenics.com/','https://paste.kimberlin.net/','https://xmr.surf/',
    'https://tomkimberlin.github.io/algorithmic-garden/','https://dodgecrate.com/','https://github.com/tomkimberlin/decky-input-rate',
    'https://github.com/tomkimberlin/intune-device-workbench','https://github.com/tomkimberlin/rdr1-reticle-customization',
    'https://github.com/tomkimberlin/save-image-as','https://github.com/tomkimberlin/stremio-enhanced',
    'https://1kb.club/','https://github.com/tomkimberlin/1kb-website','https://github.com/tomkimberlin',
    'mailto:tomkimberlin@gmail.com'
  ]);
  // Keep every previously published short URL working even though the page now
  // points directly to each canonical destination.
  for(const [url,location] of [
    ['http://tomkimberlin.com/?x=1','https://tomkimberlin.com/?x=1'],
    ['https://www.tomkimberlin.com/g','https://tomkimberlin.com/g'],
    ['http://tom.kimberlin.net/','https://tomkimberlin.com/'],
    ['https://tom.kimberlin.net/p?from=alias&check=1','https://tomkimberlin.com/p?from=alias&check=1'],
    ['/b','https://github.com/tomkimberlin'],['/a','https://github.com/tomkimberlin/1kb-website'],['/o','https://1kb.club/'],['/w','https://euthenics.com/'],['/e','https://euthenics.com/'],['/g','https://github.com/tomkimberlin'],['/index.html?x=1','/?x=1'],
    ['/p','https://paste.kimberlin.net/'],['/k','https://1kb.club/'],
    ['/c','mailto:tomkimberlin@gmail.com'],['/m','https://github.com/tomkimberlin/Intune-Device-Workbench'],['/i','https://github.com/tomkimberlin/Save-Image-As'],
    ['/x','https://xmr.surf/'],['/s','https://github.com/tomkimberlin/1kb-website']
  ]) {
    const r=call(url);
    assert.equal(r.status,301);
    assert.equal(r.headersOut.Location,location);
    assert.equal(r.body.length,0);
  }
  for(const path of ['/missing','/t','/representations.json']) {
    const r=call(path);
    assert.equal(r.status,404);
    assert.equal(r.body.length,0);
  }
});

test('preloaded data requires no request-time files or decoding for redirects and errors',()=>{
  const decoded=[];
  const traced=runInNewContext(code,{onekbRepresentations,Buffer:{from(value,format){
    decoded.push({value,format});return Buffer.from(value,format);
  }}});
  assert.equal(decoded.length,0,'Initializing the handler must not decode representations');
  for(const [path,accepted,method] of [['/g','','GET'],['/missing','','GET'],['/','*;q=0','GET'],['/','','POST']])
    call(path,accepted,method,'2.0',traced);
  assert.equal(decoded.length,0,'Redirects and errors do not need page data');
  for(const encoding of ['br','gzip','deflate','identity']) for(const method of ['GET','HEAD']) {
    decoded.length=0;
    const result=call('/',encoding,method,'2.0',traced);
    assert.equal(result.status,200);
    assert.deepEqual(decoded,[{value:onekbRepresentations[encoding],format:'base64'}]);
  }
});
test('HTTP/1 responses retain framing lengths while HTTP/2 and HTTP/3 omit them',()=>{
  for(const protocol of ['1.0','1.1','2.0','3.0']) {
    const framed = protocol === '1.0' || protocol === '1.1';
    assert.equal(call('/g','','GET',protocol).headersOut['Content-Length'],framed?'0':undefined);
    const r={httpVersion:protocol,headersOut:{'Content-Length':'319'}};
    handler.headers(r);
    assert.equal(r.headersOut['Content-Length'],framed?'319':undefined);
  }
});

test('HTTP/3 uses the complete QPACK content-type entry',()=>{
  for(const version of ['1.1','2.0','3.0']) {
    const r=call('/','br','GET',version);
    assert.equal(r.headersOut['Content-Type'],version==='3.0'?'text/html; charset=utf-8':'text/html');
    assert.deepEqual(r.body,readFileSync('public/index.html.br'));
  }
});

const buildFixture=Buffer.from('<!DOCTYPE html><title>Build fixture</title><p>'+Array.from({length:24},(_,i)=>'Paragraph '+i+': the precompressed response must decode to the current document.').join('<p>'));
const fixtureBrotli=quality=>brotliCompressSync(buildFixture,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:quality}});
const fixtureStock=fixtureBrotli(1),fixtureSmaller=fixtureBrotli(11),fixtureLarger=fixtureBrotli(0);
function runBuildFixture(t,candidate,gzipCandidate,source=buildFixture,prepare=()=>{}) {
  const directory=mkdtempSync(join(tmpdir(),'onekb-build-test-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  writeFileSync(join(directory,'index.html'),source);
  writeFileSync(join(directory,'build.mjs'),readFileSync(new URL('../build.mjs',import.meta.url)));
  writeFileSync(join(directory,'stock.br'),source.equals(buildFixture) ? fixtureStock : brotliCompressSync(source,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:1}}));
  mkdirSync(join(directory,'compression'));
  writeFileSync(join(directory,'compression/index.html.br'),candidate);
  if(gzipCandidate !== undefined) writeFileSync(join(directory,'compression/index.html.gz'),gzipCandidate);
  // Keep the stock search deterministic and fast; candidate decoding, output
  // generation and all other compression use the real Node implementations.
  writeFileSync(join(directory,'stock-encoder.mjs'),`import zlib from 'node:zlib';
import {readFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
const stock=readFileSync(new URL('./stock.br',import.meta.url));
zlib.brotliCompressSync=()=>stock;
syncBuiltinESMExports();
`);
  prepare(directory);
  const result=spawnSync(process.execPath,['--import',join(directory,'stock-encoder.mjs'),'build.mjs'],{cwd:directory,encoding:'utf8'});
  return {directory,...result};
}
function assertStockBuild(result) {
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(readFileSync(join(result.directory,'build-report.json')));
  assert.equal(report.brotliSource,'node:zlib');
  assert.notEqual(report.brotliParams,null);
  assert.equal(report.brotli,fixtureStock.length);
  assert.deepEqual(readFileSync(join(result.directory,'public/index.html.br')),fixtureStock);
}
test('precompressed Brotli accepts a smaller exact match and reports its source',t=>{
  assert(fixtureSmaller.length<fixtureStock.length);
  const result=runBuildFixture(t,fixtureSmaller);
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(readFileSync(join(result.directory,'build-report.json')));
  assert.equal(report.brotliSource,'compression/index.html.br');
  assert.equal(report.brotliParams,null);
  assert.equal(report.brotli,fixtureSmaller.length);
  assert.equal(report.attempts,5988);
  const output=readFileSync(join(result.directory,'public/index.html.br'));
  assert.deepEqual(output,fixtureSmaller);
  assert.deepEqual(brotliDecompressSync(output),buildFixture);
});

test('the generated preload map contains exactly the four emitted representations',t=>{
  const result=runBuildFixture(t,fixtureSmaller);
  assert.equal(result.status,0,result.stderr);
  const preloaded=JSON.parse(readFileSync(join(result.directory,'public/representations.json')));
  assert.deepEqual(Object.keys(preloaded).sort(),['br','deflate','gzip','identity']);
  for(const [encoding,suffix] of [['br','.br'],['gzip','.gz'],['deflate','.deflate'],['identity','']]) {
    const bytes=readFileSync(join(result.directory,'public/index.html'+suffix));
    assert.equal(preloaded[encoding],bytes.toString('base64'));
    assert.deepEqual(Buffer.from(preloaded[encoding],'base64'),bytes);
  }
});

test('build output paths cannot overwrite source, script or compression inputs',t=>{
  for(const [input,output] of [
    ['index.html','public/index.html.br'],['build.mjs','public/representations.json'],
    ['compression/index.html.br','public/index.html.br'],['compression/index.html.gz','public/index.html.gz'],
    ['index.html','build-report.json']
  ]) for(const link of [symlinkSync,linkSync]) {
    let before;
    const result=runBuildFixture(t,fixtureStock,gzipSync(buildFixture),buildFixture,directory=>{
      mkdirSync(join(directory,'public'));
      before=readFileSync(join(directory,input));
      link(join(directory,input),join(directory,output));
    });
    assert.notEqual(result.status,0,input+' via '+output);
    assert.match(result.stderr,/must not overwrite/);
    assert.deepEqual(readFileSync(join(result.directory,input)),before);
    assert.equal(existsSync(join(result.directory,'public/index.html')),false);
  }
});

test('build outputs cannot alias one another before any output is published',t=>{
  for(const link of [symlinkSync,linkSync]) {
    const result=runBuildFixture(t,fixtureStock,undefined,buildFixture,directory=>{
      mkdirSync(join(directory,'public'));
      const output=join(directory,'public/index.html');
      if(link===linkSync)writeFileSync(output,'previous build output');
      link(output,join(directory,'build-report.json'));
    });
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/must not overwrite/);
    assert.equal(existsSync(join(result.directory,'public/index.html.br')),false);
    if(link===linkSync)assert.equal(readFileSync(join(result.directory,'public/index.html'),'utf8'),'previous build output');
    else assert.equal(existsSync(join(result.directory,'public/index.html')),false);
  }
});
test('precompressed Brotli ignores a smaller stale document',t=>{
  const stale=brotliCompressSync(Buffer.from('<!DOCTYPE html><title>Old revision</title>'));
  assert(stale.length<fixtureStock.length);
  assertStockBuild(runBuildFixture(t,stale));
});
test('precompressed Brotli rejects malformed input with its path',t=>{
  const result=runBuildFixture(t,Buffer.from([0xff]));
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Invalid Brotli candidate: compression\/index\.html\.br/);
  assert.equal(existsSync(join(result.directory,'build-report.json')),false);
  assert.equal(existsSync(join(result.directory,'public')),false);
});
test('precompressed Brotli ignores a larger exact match',t=>{
  assert(fixtureLarger.length>fixtureStock.length);
  assertStockBuild(runBuildFixture(t,fixtureLarger));
});
test('precompressed Brotli keeps stock provenance when the size ties',t=>{
  assertStockBuild(runBuildFixture(t,fixtureStock));
});

test('the real Brotli grid preserves the exhaustive winner and its tie order',t=>{
  const directory=mkdtempSync(join(tmpdir(),'onekb-brotli-grid-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const fixture=path=>readFileSync(new URL('../tools/fixtures/'+path,import.meta.url));
  writeFileSync(join(directory,'index.html'),fixture('comparison-split/index.html'));
  writeFileSync(join(directory,'build.mjs'),readFileSync(new URL('../build.mjs',import.meta.url)));
  writeFileSync(join(directory,'count.mjs'),`import zlib from 'node:zlib';
import {writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
if(process.argv[2]==='exhaustive')Object.defineProperty(process.versions,'brotli',{value:'unreviewed'});
const compress=zlib.brotliCompressSync;
let calls=0;
zlib.brotliCompressSync=(...args)=>{calls++;return compress(...args)};
syncBuiltinESMExports();
process.on('exit',()=>writeFileSync('calls',String(calls)));
`);
  function runBuild(mode,expectedCalls) {
    const result=spawnSync(process.execPath,['--import','./count.mjs','build.mjs',mode],{cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.equal(Number(readFileSync(join(directory,'calls'),'utf8')),expectedCalls);
    return {
      report:JSON.parse(readFileSync(join(directory,'build-report.json'))),
      body:readFileSync(join(directory,'public/index.html.br'))
    };
  }
  const reference=runBuild('exhaustive',5988);
  assert.equal(reference.report.brotliSource,'node:zlib');
  assert.equal(reference.report.attempts,5988);
  const known=['1.2.0','1.2.1'].includes(process.versions.brotli);
  const expectedCalls=report=>known?(Object.hasOwn(report.brotliParams,zlibConstants.BROTLI_PARAM_NPOSTFIX)?938:924):5988;
  const calls=expectedCalls(reference.report);
  assert.deepEqual(runBuild('normal',calls),reference);
  // An ASCII page can also win in the default grid, with no second window
  // sweep remaining. Exercise that path as well as the saved-stream tie.
  const input=join(directory,'index.html');
  const original=readFileSync(input);
  writeFileSync(input,'<!doctype html><title>Example</title>');
  const small=runBuild('exhaustive',5988);
  assert.deepEqual(runBuild('normal',expectedCalls(small.report)),small);
  writeFileSync(input,original);
  const tied=fixture('brotli-391/tied.br');
  mkdirSync(join(directory,'compression'));
  // A future encoder can produce a different stock length on this fixture.
  writeFileSync(join(directory,'compression/index.html.br'),tied.length===reference.body.length?tied:reference.body);
  assert.deepEqual(runBuild('normal',calls),reference);
});

test('precompressed Brotli rejects trailing bytes before publishing output',t=>{
  const candidate=Buffer.concat([fixtureSmaller,Buffer.from([0])]);
  assert.deepEqual(brotliDecompressSync(candidate),buildFixture);
  const result=runBuildFixture(t,candidate);
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Invalid Brotli candidate: compression\/index\.html\.br/);
  assert.equal(existsSync(join(result.directory,'public')),false);
});

test('precompressed gzip rejects incomplete, padded and multi-member streams',t=>{
  const valid=gzipSync(buildFixture);
  const named=Buffer.concat([valid.subarray(0,3),Buffer.from([8]),valid.subarray(4,10),Buffer.from('page.html\0'),valid.subarray(10)]);
  for(const candidate of [Buffer.from([0xff]),valid.subarray(0,-1),
    Buffer.concat([valid,Buffer.from([0])]),
    Buffer.concat([valid,gzipSync(Buffer.alloc(0))]),named]) {
    const result=runBuildFixture(t,fixtureStock,candidate);
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/Invalid gzip candidate: compression\/index\.html\.gz/);
    assert.equal(existsSync(join(result.directory,'public')),false);
  }
});

test('saved gzip is used intact and supplies the matching deflate preload',t=>{
  const candidate=readFileSync(new URL('../compression/index.html.gz',import.meta.url));
  // Derive the fixture document from the saved stream, so future copy edits
  // do not turn this build-path regression into a stale-content assertion.
  const source=gunzipSync(candidate);
  const result=runBuildFixture(t,brotliCompressSync(source),candidate,source);
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(readFileSync(join(result.directory,'build-report.json')));
  const gzip=readFileSync(join(result.directory,'public/index.html.gz'));
  const deflate=readFileSync(join(result.directory,'public/index.html.deflate'));
  assert.deepEqual(gzip,candidate,'build must preserve the selected saved member');
  assert.equal(report.gzip,candidate.length);
  assert.equal(report.deflate,candidate.length-12);
  assert.deepEqual(deflate.subarray(2,-4),gzip.subarray(10,-8));
  const decoded=inflateSync(deflate,{info:true});
  assert.deepEqual(decoded.buffer,source);
  assert.equal(decoded.engine.bytesWritten,deflate.length);
  const preloaded=JSON.parse(readFileSync(join(result.directory,'public/representations.json')));
  assert.equal(preloaded.gzip,gzip.toString('base64'));
  assert.equal(preloaded.deflate,deflate.toString('base64'));
});

test('equal-size saved gzip preserves the exact member across OS header differences',t=>{
  let candidate;
  for(let level=1;level<=9;level++)for(let strategy=0;strategy<=4;strategy++) {
    const encoded=gzipSync(buildFixture,{level,strategy});
    if(!candidate||encoded.length<candidate.length)candidate=encoded;
  }
  // A portable unknown-OS header differs from stock on both macOS and Linux.
  candidate[9]=255;
  const result=runBuildFixture(t,fixtureStock,candidate);
  assert.equal(result.status,0,result.stderr);
  const emitted=readFileSync(join(result.directory,'public/index.html.gz'));
  assert.deepEqual(emitted,candidate);
  assert.deepEqual(gunzipSync(emitted),buildFixture);
  const preload=JSON.parse(readFileSync(join(result.directory,'public/representations.json')));
  assert.equal(preload.gzip,candidate.toString('base64'));
  const deflate=readFileSync(join(result.directory,'public/index.html.deflate'));
  assert.deepEqual(deflate.subarray(2,-4),candidate.subarray(10,-8));
  assert.deepEqual(inflateSync(deflate),buildFixture);
});

test('a valid stale gzip file remains harmless after shortening the page',t=>{
  const longer=Buffer.concat([buildFixture,Buffer.from(' Old text that has since been removed.')]);
  const result=runBuildFixture(t,fixtureStock,gzipSync(longer));
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(gunzipSync(readFileSync(join(result.directory,'public/index.html.gz'))),buildFixture);
  assert.deepEqual(inflateSync(readFileSync(join(result.directory,'public/index.html.deflate'))),buildFixture);
});


test('build rejects literal Unicode before compact headers can misdecode it',t=>{
  for(const text of ['Café','I’m','nonbreaking\u00a0space','\ufeffBOM']) {
    const source=Buffer.concat([buildFixture,Buffer.from(text)]);
    const result=runBuildFixture(t,fixtureStock,undefined,source);
    assert.notEqual(result.status,0,text);
    assert.match(result.stderr,/source must be ASCII; use character references/);
    assert.equal(existsSync(join(result.directory,'public')),false);
    assert.deepEqual(readFileSync(join(result.directory,'index.html')),source);
  }
});

test('build rejects non-HTML controls that JavaScript whitespace might erase',t=>{
  for(const byte of [0,11,27,127]) {
    const source=Buffer.concat([buildFixture,Buffer.from([byte])]);
    const result=runBuildFixture(t,fixtureStock,undefined,source);
    assert.notEqual(result.status,0,String(byte));
    assert.match(result.stderr,/non-HTML control characters/);
    assert.equal(existsSync(join(result.directory,'public')),false);
  }
});

test('ASCII character references and HTML whitespace survive every build representation',t=>{
  const source=Buffer.concat([buildFixture,Buffer.from('<p>Caf&#233; &rsquo; &#x1f600;\t\n\f\r')]);
  const result=runBuildFixture(t,fixtureStock,undefined,source);
  assert.equal(result.status,0,result.stderr);
  for(const [suffix,decode] of [['',value=>value],['.br',brotliDecompressSync],['.gz',gunzipSync],['.deflate',inflateSync]])
    assert.deepEqual(decode(readFileSync(join(result.directory,'public/index.html'+suffix))),source);
});

test('only successful homepage document loads increment the shared total',()=>{
 let count=0;
 const pageViews={get(key){assert.equal(key,'hi');return count===1?undefined:7;},incr(key,delta,init){
  assert.deepEqual([key,delta,init],['total',1,0]);
  return ++count;
 }};
 const {viewMetric}=runInNewContext(code,{ngx:{shared:{pageViews}}});
 const headersIn={'Sec-Fetch-Dest':'document'};
 const load={method:'GET',status:200,variables:{request_uri:'/'},headersIn};
 for(const override of [
  {method:'HEAD'},{status:404},{variables:{request_uri:'/other'}},
  {headersIn:{}},{headersIn:{'Sec-Fetch-Dest':'image'}},
  {headersIn:{...headersIn,Purpose:'prefetch'}},
  {headersIn:{...headersIn,'Sec-Purpose':'prefetch;prerender'}}
 ])assert.equal(viewMetric({...load,...override}),'');
 assert.equal(viewMetric(load),'v;desc=1.0');
 assert.equal(viewMetric({...load,variables:{request_uri:'/?hello'}}),'v;desc=2.7');
});

test('only same-origin POSTs increment hellos and return the shared number',()=>{
 let count=0;
 const pageViews={incr(key,delta,init){
  assert.deepEqual([key,delta,init],['hi',1,0]);
  return ++count;
 }};
 const {hi}=runInNewContext(code,{ngx:{shared:{pageViews}}});
 const origin='https://tomkimberlin.com';
 for(const [method,Origin,status] of [['GET',origin,405],['POST',undefined,403],['POST','https://example.org',403],['POST',origin,200],['POST',origin,200]]) {
  const r={method,headersIn:{Origin},headersOut:{},sendHeader(){},finish(){},
   return(status,body){this.status=status;this.body=body;}};
  hi(r);
  assert.equal(r.status,status);
  if(status===200){
   assert.equal(r.headersOut['Cache-Control'],'no-store');
   assert.equal(r.headersOut['Content-Type'],'application/json');
   assert.equal(JSON.parse(r.body),count);
  } else assert.equal(count,0);
 }
 assert.equal(count,2);
});
