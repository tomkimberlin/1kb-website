// Compare two built directories on loopback. Keep CDP's simulated request
// latency separate from a real TLS connection and from public transfer sizes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {brotliDecompressSync} from 'node:zlib';

const inputs=process.argv.slice(2);
assert.equal(inputs.length,2,'Pass the control and candidate public/ directories');
const sha=b=>createHash('sha256').update(b).digest('hex');
const fixtures=inputs.map(dir=>{
  const html=readFileSync(join(dir,'index.html')), body=readFileSync(join(dir,'index.html.br'));
  const decoded=brotliDecompressSync(body,{info:true,maxOutputLength:html.length});
  assert.equal(decoded.engine.bytesWritten,body.length);
  assert.deepEqual(decoded.buffer,html);
  return {html,body};
});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,
  args:['--disable-background-networking','--dns-prefetch-disable']});
const profiles=[[0,-1],[40,1250000],[125,62500]];
const rows=[];
let url,active,requests=0,unexpected=0;
const server=createServer((req,res)=>{
  if(req.url!=='/'||req.headers.host!==url.host||req.method!=='GET'||!/\bbr\b/.test(req.headers['accept-encoding'])) {
    unexpected++;res.writeHead(404);res.end();return;
  }
  requests++;
  res.writeHead(200,{'Content-Encoding':'br','Vary':'accept-encoding','Content-Type':'text/html',
    'Cache-Control':'max-age=86400','Content-Length':active.body.length});
  res.end(active.body);
});

async function pair(arm,round,[latency,rate]) {
  active=fixtures[arm];
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    javaScriptEnabled:false,serviceWorkers:'block',proxy:{server:url.origin,bypass:'127.0.0.1'}});
  try {
    const p=await ctx.newPage(),cdp=await ctx.newCDPSession(p);
    p.setDefaultTimeout(12000);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency,downloadThroughput:rate,uploadThroughput:rate});
    let id,disk,bytes;
    cdp.on('Network.requestWillBeSent',e=>{if(e.request.url===url.href)id=e.requestId;});
    cdp.on('Network.responseReceived',e=>{if(e.requestId===id)disk=e.response.fromDiskCache;});
    cdp.on('Network.loadingFinished',e=>{if(e.requestId===id)bytes=e.encodedDataLength;});
    const observed=[];
    p.on('request',r=>observed.push(r.url()));
    for(const cached of [false,true]) {
      const before=requests;
      id=disk=bytes=undefined;
      const response=await p.goto(url.href);
      assert.equal(response.status(),200);
      assert.equal(response.headers()['content-encoding'],'br');
      assert.deepEqual(await response.body(),active.html);
      const deadline=Date.now()+5000;
      while(!await p.evaluate(()=>performance.getEntriesByName('first-contentful-paint').length)) {
        assert(Date.now()<deadline,'First paint missing');
        await delay(10);
      }
      const r=await p.evaluate(()=>{
        const e=performance.getEntriesByType('navigation')[0];
        return {transfer:e.transferSize,encoded:e.encodedBodySize,decoded:e.decodedBodySize,
          firstByte:e.responseStart,done:e.responseEnd,fcp:performance.getEntriesByName('first-contentful-paint')[0].startTime,
          protocol:e.nextHopProtocol,resources:performance.getEntriesByType('resource').length,
          links:document.links.length,scripts:document.scripts.length};
      });
      assert.equal(requests-before,cached?0:1);
      assert.equal(unexpected,0);
      assert(observed.every(u=>u===url.href));
      assert.equal(disk,cached);
      assert(Number.isInteger(bytes)&&(cached?bytes===0:bytes>=active.body.length));
      assert.equal(r.encoded,active.body.length);
      assert.equal(r.decoded,active.html.length);
      assert.equal(r.transfer,cached?0:300+r.encoded);
      assert.equal(r.resources+r.scripts,0);
      assert.equal(r.links,9);
      if(round>=0)rows.push({variant:arm?'candidate':'control',round,latency,rate,cached,...r,disk,bytes});
      await p.goto('about:blank');
    }
  } finally {await ctx.close();}
}
try {
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  url=new URL('http://127.0.0.1:'+server.address().port+'/');
  for(const arm of [0,1])await pair(arm,-1,profiles[0]);
  for(let i=0;i<24;i++)for(let j=0;j<profiles.length;j++)for(let k=0;k<2;k++)
    await pair((i+j+k)%2,i,profiles[(j+i)%profiles.length]);
  assert.equal(requests,146);
  const representations={control:sha(fixtures[0].body),candidate:sha(fixtures[1].body)};
  console.log(JSON.stringify({browser:browser.version(),representations,rows}));
} finally {
  server.closeAllConnections();
  await new Promise(r=>server.close(r));
  await browser.close();
}
