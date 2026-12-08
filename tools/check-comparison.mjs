// Current live evidence and a pending local build are separate comparison states.
import {readFileSync, readdirSync, realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {brotliDecompressSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {checkStreamOffsets,renderStreamOffsets,checkFreshQuicAfter} from './check-stream-offsets.mjs';
import {checkFinCoalescing,requireFinEvidence,renderFinCoalescing} from './check-fin-coalescing.mjs';
import {checkLenAdoption,renderLen} from './check-stream-lengths.mjs';
import {requireAdjacentEvidence,checkAdjacentAdoption,renderAdjacent} from './check-adjacent-streams.mjs';
import {checkPageState} from './check-page-state.mjs';

const target='https://tomkimberlin.com/';
const ownHosts=new Set(['tomkimberlin.com','www.tomkimberlin.com','tom.kimberlin.net']);
const ownPagePaths=new Set(['/','/index.html']);
function pageUrl(value) {
  if(typeof value!=='string'||value.trim()!==value||value.length===0)return null;
  try {
    const url=new URL(value);
    return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url:null;
  } catch {return null;}
}
// server/site.js redirects HTTP, the two aliases and /index.html to this page.
// Restrict recognition to its known hosts, paths and default public ports.
const targetPage=url=>url!==null&&ownHosts.has(url.hostname)&&url.port===''&&ownPagePaths.has(url.pathname);
const hash=data=>createHash('sha256').update(data).digest('hex');
const need=(condition,message)=>{if(!condition)throw Error(message);};
const equal=isDeepStrictEqual;
const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const keys=(value,expected)=>value&&typeof value==='object'&&!Array.isArray(value)&&equal(Object.keys(value).sort(),[...expected].sort());
const stats=values=>({median:[...values].sort((a,b)=>a-b)[1],minimum:Math.min(...values),maximum:Math.max(...values)});
const stamp=value=>{need(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19),'Invalid evidence timestamp');return Date.parse(value);};
// Date.parse truncates sub-millisecond digits. Preserve those digits when
// deciding whether a published verification or measurement is newer.
function compareStamps(a,b) {
  stamp(a);stamp(b);
  const aSecond=Date.parse(a.slice(0,19)+'Z'),bSecond=Date.parse(b.slice(0,19)+'Z');
  if(aSecond!==bSecond)return aSecond<bSecond?-1:1;
  const fraction=value=>/\.(\d+)(?:Z|\+00:00)$/.exec(value)?.[1]??'';
  const left=fraction(a),right=fraction(b),width=Math.max(left.length,right.length);
  const x=left.padEnd(width,'0'),y=right.padEnd(width,'0');
  return x===y?0:x<y?-1:1;
}
const representations={identity:['html','index.html'],br:['brotli','index.html.br'],gzip:['gzip','index.html.gz'],deflate:['deflate','index.html.deflate']};
const metrics=['tlsThroughBodyCompleteMinusBody','estimatedTcpPlusDnsMinusBody','responseHttpPlainMinusBody'];
const componentHosts=['tomkimberlin.com','www.tomkimberlin.com','tom.kimberlin.net'];
// Resolve source provenance in this repository, ignoring injected Git object,
// routing and configuration variables as well as repository replacement refs.
function readCommitted(root,commit,path,{optional=false}={}) {
  need(typeof commit==='string'&&/^[0-9a-f]{40}$/.test(commit)&&typeof path==='string'
    &&/^[A-Za-z0-9._/-]+$/.test(path)&&!path.startsWith('/')&&!path.split('/').includes('..'),'Invalid immutable source reference');
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_')));
  // Ask Git not to fetch missing promisor objects during a provenance read.
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'});
  const type=execFileSync('git',['--no-replace-objects','cat-file','-t',commit],{cwd:root,env,stdio:['ignore','pipe','pipe']}).toString('utf8').trim();
  need(type==='commit','Immutable source reference must be a Git commit');
  if(optional) {
    // An absent file is different from a missing commit, Git failure, symlink,
    // or other non-regular object. Only the genuinely absent file is optional.
    const ls=entry=>execFileSync('git',['--no-replace-objects','ls-tree','--full-tree','-z',commit,'--',entry],{cwd:root,env,stdio:['ignore','pipe','pipe']}).toString('utf8');
    const parts=path.split('/');
    for(let i=1;i<parts.length;i++) {
      const parent=parts.slice(0,i).join('/'),entry=ls(parent);
      if(entry==='')return null;
      need(/^040000 tree [0-9a-f]{40}\t/.test(entry)&&entry.endsWith('\t'+parent+'\0'),'Invalid immutable optional file parent');
    }
    const entry=ls(path);
    if(entry==='')return null;
    need(/^100(?:644|755) blob [0-9a-f]{40}\t/.test(entry)&&entry.endsWith('\t'+path+'\0'),'Invalid immutable optional file');
  }
  return execFileSync('git',['--no-replace-objects','show',commit+':'+path],{cwd:root,env,stdio:['ignore','pipe','pipe']});
}
const markers=kind=>[`<!-- comparison:${kind}:start -->`,`<!-- comparison:${kind}:end -->`];
const bytes=n=>n.toLocaleString('en-US')+' B';
const interval=s=>`${s.minimum.toLocaleString('en-US')}–${s.maximum.toLocaleString('en-US')} B`;

function block(markdown,kind,required=true) {
  const [start,end]=markers(kind),a=markdown.split(start),b=markdown.split(end);
  if(!required&&a.length===1&&b.length===1)return null;
  need(a.length===2&&b.length===2&&markdown.indexOf(start)<markdown.indexOf(end),'Missing or duplicate comparison '+kind+' block');
  return markdown.slice(markdown.indexOf(start),markdown.indexOf(end)+end.length).trim();
}

const peerUrls=[target,'https://pba.im/200B','https://cv.btxx.org/','https://5.vg/','https://1k.lom.me/','https://hi.mrkrk.me/'];
const peerLabels=['This website','pba.im/200B','cv.btxx.org','5.vg','1k.lom.me','hi.mrkrk.me'];
const peerMetrics=['bodyBytes',...metrics];

function checkPeers(p,{root,historical}) {
  need(keys(p,['schemaVersion','normalizedAt','date','startedAt','completedAt','scope','probe','client','serverRuntime','ownSite','privateInputSha256','ownReferenceSha256','historicalGallery','runs','summary','validation','limits'])
    &&p.schemaVersion===1&&typeof p.scope==='string'&&p.scope.length>0,'Invalid peer comparison schema');
  const start=stamp(p.startedAt),end=stamp(p.completedAt);
  need(start<end&&end<=stamp(p.normalizedAt)&&p.date===p.startedAt.slice(0,10),'Invalid peer comparison dates');
  need(keys(p.probe,['sourceCommit','mountedProbeSha256','frozenImageHelperSha256','helperProvenance'])
    &&/^[0-9a-f]{40}$/.test(p.probe.sourceCommit)&&digest(p.probe.mountedProbeSha256),'Invalid peer probe identity');
  const source=readCommitted(root,p.probe.sourceCommit,'tools/compare-gallery.py');
  need(hash(source)===p.probe.mountedProbeSha256,'Peer probe differs from immutable source');
  need(equal(p.probe.frozenImageHelperSha256,{dnsHelperSha256:'7bc8672e9b5d483f635c7a226b9bf1ad4114835fbc5e1c78dad8a497a7a669e0',responseHelperSha256:'e16a4fba43ee63f94cedcdb16b8e76bba53544109b55e275872883e31ab07eaa'})
    &&typeof p.probe.helperProvenance==='string'&&p.probe.helperProvenance.length>0,'Invalid frozen peer helper identities');
  need(keys(p.client,['imageId','openssl','python','packages','requestHeaders'])
    &&p.client.imageId==='sha256:597ef273b8ca5b3abb5710801fb111005c53374718952191940af032b9424ac9'
    &&p.client.openssl==='OpenSSL 3.5.8 25 Aug 2026'&&p.client.python==='3.14.8'
    &&equal(p.client.packages,{brotli:'1.2.1',h11:'0.16.0',h2:'4.1.0',hpack:'4.1.0',hyperframe:'6.1.0',zstandard:'0.25.0'})
    &&hash(JSON.stringify(p.client.requestHeaders))==='ea3189e754b4d6ca984634eb5152355b0146b62041fd13b9029bd51328636270','Peer measurement client/profile differs');
  need(keys(p.privateInputSha256,['clientBefore','clientAfter','runtimeBefore','runtimeAfter','runScript'])
    &&Object.values(p.privateInputSha256).every(digest)&&digest(p.ownReferenceSha256),'Invalid peer provenance hashes');
  need(keys(p.historicalGallery,['path','sha256','date'])&&p.historicalGallery.path===historical.path
    &&p.historicalGallery.sha256===historical.sha256&&p.historicalGallery.date==='2026-09-22','Peer historical evidence binding differs');
  const own=p.ownSite,runtime=p.serverRuntime,bounded=(n,min,max)=>integer(n)&&n>=min&&n<=max;
  need(keys(own,['sourceSha256','bodySha256','bodyBytes','decodedBodyBytes','pageCommit'])&&digest(own.sourceSha256)&&digest(own.bodySha256)
    &&bounded(own.bodyBytes,1,1<<20)&&bounded(own.decodedBodyBytes,1,1<<20)&&/^[0-9a-f]{40}$/.test(own.pageCommit),'Invalid dated peer own-site identity');
  const html=readCommitted(root,own.pageCommit,'index.html');
  need(html.length===own.decodedBodyBytes&&hash(html)===own.sourceSha256,'Peer own-site source differs from immutable commit');
  const body=readCommitted(root,own.pageCommit,'compression/index.html.br');
  need(body.length===own.bodyBytes&&hash(body)===own.bodySha256,'Peer own-site body differs from immutable commit');
  need(keys(runtime,['imageId','running','pageRelease','openssl'])&&/^sha256:[0-9a-f]{64}$/.test(runtime.imageId)
    &&runtime.running===true&&/^releases\/[A-Za-z0-9._-]{1,200}$/.test(runtime.pageRelease)
    &&typeof runtime.openssl==='string'&&/^OpenSSL [0-9][A-Za-z0-9 .-]{1,100}$/.test(runtime.openssl),'Invalid dated peer runtime');
  const validation=['allHttp200','allCertificateVerified','allCompleteSynObserved','allKernelDropsZero','allKernelCountersConsistent','exactRequestProfile','committedMountedProbeBound','clientRuntimeBracketsChecked','tlsReleasePointerUnchanged','packetDnsTlsAndBodyArithmeticChecked','capturedOwnHtmlMatchesSource'];
  need(keys(p.validation,['completeSuccessfulRows',...validation])&&p.validation.completeSuccessfulRows===18
    &&validation.every(k=>p.validation[k]===true)&&Array.isArray(p.limits)&&p.limits.length>0&&p.limits.every(s=>typeof s==='string'&&s.length>0),'Peer validation did not pass');
  need(Array.isArray(p.runs)&&p.runs.length===3,'Peer comparison requires three rounds');
  const raw=new Set(),rows=[];let previous=start;
  const rowKeys=['url','statusCode','certificateVerified','httpProtocol','tlsProtocol','cipher','keyShareGroupIds','contentEncoding',
    'bodyBytes','bodySha256','decodedBodyBytes','tlsThroughBodyComplete','tlsBeforeClientClose','tlsThroughBodyCompleteMinusBody','responseHttpPlainBytes','responseHttpPlainMinusBody',
    'captureIntegrity','packetDirections','observedIpv4TcpBytes','estimatedIpv4TcpBytesAt1500Mtu','dnsIpv4UdpBytes','estimatedTcpPlusDnsBytes','estimatedTcpPlusDnsMinusBody','dnsQueries','tlsHandshakeMessages'];
  for(const [i,run] of p.runs.entries()) {
    need(keys(run,['run','startedAt','completedAt','rawReportCompletedAt','commandExitCode','privateRawSnapshotSha256','results'])
      &&run.run===i+1&&run.commandExitCode===0&&digest(run.privateRawSnapshotSha256),'Invalid peer round/provenance');
    const a=stamp(run.startedAt),b=stamp(run.completedAt),reported=stamp(run.rawReportCompletedAt);
    need(previous<=a&&a<=reported&&reported<=b&&b<=end,'Peer round timestamps are unordered');previous=b;raw.add(run.privateRawSnapshotSha256);
    need(Array.isArray(run.results)&&run.results.length===6&&equal(run.results.map(r=>r.url).sort(),[...peerUrls].sort()),'Peer round must contain each of six URLs exactly once');
    for(const row of run.results) {
      need(keys(row,[...rowKeys,...(row.httpProtocol==='h2'?['responseHttp2Frames','responseHttp2TrailingPartialBytes']:[])])
        &&row.statusCode===200&&row.certificateVerified===true&&['h2','http/1.1'].includes(row.httpProtocol)
        &&['TLSv1.2','TLSv1.3'].includes(row.tlsProtocol),'Peer row requires successful normal-trust response');
      need(typeof row.cipher==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(row.cipher)&&Array.isArray(row.keyShareGroupIds)
        &&row.keyShareGroupIds.length<=16&&row.keyShareGroupIds.every(n=>bounded(n,0,65535))
        &&typeof row.contentEncoding==='string'&&row.contentEncoding.split(',').length<=8
        &&row.contentEncoding.split(',').every(s=>['identity','br','gzip','deflate','zstd'].includes(s.trim().toLowerCase())),'Invalid peer protocol metadata');
      need(bounded(row.bodyBytes,1,1<<20)&&digest(row.bodySha256)&&bounded(row.decodedBodyBytes,1,1<<20)
        &&bounded(row.responseHttpPlainBytes,row.bodyBytes,2<<20),'Invalid peer body/plaintext bounds');
      if(row.url===target)need(row.bodyBytes===own.bodyBytes&&row.bodySha256===own.bodySha256
        &&row.decodedBodyBytes===own.decodedBodyBytes&&row.contentEncoding==='br','Peer own-site body differs from dated identity');
      need(keys(row.tlsThroughBodyComplete,['sent','received'])&&keys(row.tlsBeforeClientClose,['sent','received']),'Invalid peer TLS counters');
      for(const direction of ['sent','received'])need(bounded(row.tlsThroughBodyComplete[direction],0,4<<20)
        &&bounded(row.tlsBeforeClientClose[direction],row.tlsThroughBodyComplete[direction],4<<20),'Peer TLS stopping points differ');
      need([row.tlsThroughBodyCompleteMinusBody,row.estimatedTcpPlusDnsMinusBody,row.responseHttpPlainMinusBody,row.observedIpv4TcpBytes,row.estimatedIpv4TcpBytesAt1500Mtu,row.dnsIpv4UdpBytes,row.estimatedTcpPlusDnsBytes].every(integer)
        &&row.tlsThroughBodyCompleteMinusBody===row.tlsThroughBodyComplete.sent+row.tlsThroughBodyComplete.received-row.bodyBytes
        &&row.responseHttpPlainMinusBody===row.responseHttpPlainBytes-row.bodyBytes,'Peer overhead must subtract the complete body');
      const ci=row.captureIntegrity,dirs=row.packetDirections;
      need(keys(ci,['sentSynPackets','receivedSynAckPackets','completeSynObserved','ownedPackets','kernelPackets','kernelDrops'])
        &&ci.completeSynObserved===true&&integer(ci.ownedPackets)&&integer(ci.kernelPackets)&&ci.kernelPackets>=ci.ownedPackets&&ci.kernelDrops===0
        &&keys(dirs,['sent','received']),'Incomplete peer capture or kernel drops');
      for(const d of Object.values(dirs))need(keys(d,['packets','observedIpv4TcpBytes','estimatedIpv4TcpBytesAt1500Mtu'])
        &&bounded(d.packets,1,1<<20)&&integer(d.observedIpv4TcpBytes)&&d.observedIpv4TcpBytes>=40*d.packets
        &&integer(d.estimatedIpv4TcpBytesAt1500Mtu)&&d.estimatedIpv4TcpBytesAt1500Mtu>=d.observedIpv4TcpBytes,'Invalid peer packet-direction counts');
      need(bounded(ci.sentSynPackets,1,dirs.sent.packets)&&bounded(ci.receivedSynAckPackets,1,dirs.received.packets)
        &&ci.ownedPackets===dirs.sent.packets+dirs.received.packets,'Peer SYN/owned packet counts differ');
      need(row.observedIpv4TcpBytes===dirs.sent.observedIpv4TcpBytes+dirs.received.observedIpv4TcpBytes
        &&row.estimatedIpv4TcpBytesAt1500Mtu===dirs.sent.estimatedIpv4TcpBytesAt1500Mtu+dirs.received.estimatedIpv4TcpBytesAt1500Mtu,'Peer packet sums differ');
      need(Array.isArray(row.dnsQueries)&&equal(row.dnsQueries.map(q=>q.qtype),[1,28,65]),'Missing peer DNS query types');
      for(const q of row.dnsQueries)need(keys(q,['qtype','query_bytes','response_bytes','ipv4_udp_bytes','answer_count','flags'])
        &&['query_bytes','response_bytes','ipv4_udp_bytes','answer_count'].every(k=>integer(q[k]))&&typeof q.flags==='string'&&/^[0-9a-f]{4}$/.test(q.flags)
        &&q.query_bytes+q.response_bytes+56===q.ipv4_udp_bytes,'Peer DNS byte arithmetic differs');
      need(row.dnsIpv4UdpBytes===row.dnsQueries.reduce((n,q)=>n+q.ipv4_udp_bytes,0)
        &&row.estimatedTcpPlusDnsBytes===row.estimatedIpv4TcpBytesAt1500Mtu+row.dnsIpv4UdpBytes
        &&row.estimatedTcpPlusDnsMinusBody===row.estimatedTcpPlusDnsBytes-row.bodyBytes,'Peer packet/DNS/full-body arithmetic differs');
      need(Array.isArray(row.tlsHandshakeMessages)&&row.tlsHandshakeMessages.length<=1024&&row.tlsHandshakeMessages.every(m=>keys(m,['direction','type','bytes'])
        &&['read','write'].includes(m.direction)&&bounded(m.type,0,255)&&bounded(m.bytes,0,4<<20)),'Invalid peer TLS message metadata');
      if(row.httpProtocol==='h2') {
        need(Array.isArray(row.responseHttp2Frames)&&row.responseHttp2Frames.length<=65536
          &&row.responseHttp2Frames.every(f=>keys(f,['type','stream','payload_bytes'])&&bounded(f.type,0,255)&&bounded(f.stream,0,0x7fffffff)&&bounded(f.payload_bytes,0,0xffffff))
          &&integer(row.responseHttp2TrailingPartialBytes),'Invalid peer HTTP/2 frame metadata');
        need(row.responseHttp2Frames.reduce((n,f)=>n+9+f.payload_bytes,0)+row.responseHttp2TrailingPartialBytes===row.responseHttpPlainBytes
          &&row.responseHttp2Frames.filter(f=>f.type===0&&f.stream===1).reduce((n,f)=>n+f.payload_bytes,0)>=row.bodyBytes,'Peer HTTP/2 plaintext/body arithmetic differs');
      }
      rows.push(row);
    }
  }
  need(raw.size===3,'Duplicate peer raw snapshots');
  need(stamp(p.runs[0].startedAt)===start&&stamp(p.runs.at(-1).completedAt)===end,'Peer total interval differs from its rounds');
  need(Array.isArray(p.summary)&&p.summary.length===6&&equal(p.summary.map(s=>s.url).sort(),[...peerUrls].sort()),'Missing or duplicate peer summary URLs');
  for(const summary of p.summary) {
    need(keys(summary,['url',...peerMetrics]),'Invalid peer summary fields');
    for(const key of peerMetrics)need(equal(summary[key],stats(rows.filter(r=>r.url===summary.url).map(r=>r[key]))),'Peer median/range summary is stale');
  }
}

function renderPeers(peer,ref) {
  const date=new Date(peer.startedAt).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  const cell=s=>`${s.median.toLocaleString('en-US')} (${s.minimum.toLocaleString('en-US')}–${s.maximum.toLocaleString('en-US')})`;
  const sorted=[...peer.summary].sort((a,b)=>a.tlsThroughBodyCompleteMinusBody.median-b.tlsThroughBodyCompleteMinusBody.median||a.url.localeCompare(b.url));
  return `\n\n${markers('fresh-gallery')[0]}
### Six-site sample — ${date}

Three cold first-document exchanges per site count both directions and subtract each complete encoded body. Values are median (range), in bytes.

| Website | TLS through first document, minus body | Estimated TCP/IP + DNS through close, minus body |
| --- | ---: | ---: |
${sorted.map(r=>`| [${peerLabels[peerUrls.indexOf(r.url)]}](${r.url}) | ${cell(r.tlsThroughBodyCompleteMinusBody)} | ${cell(r.estimatedTcpPlusDnsMinusBody)} |`).join('\n')}

[Peer evidence](${ref.path}). All 18 requests passed normal certificate validation, complete SYN visibility and zero capture-drop checks. The frozen Python/OpenSSL client measured document exchanges. This dated sample remains separate from later own-site updates; three samples do not establish a timing or universal ranking claim.
${markers('fresh-gallery')[1]}`;
}

export function renderCurrent({overhead,deployment,page,refs,quic,statusEncoding,peerComparison,streamOffsets,finCoalescing,streamLengths,adjacentStreams}) {
  const rows=[['Complete TLS through first document',stats(overhead.runs.map(r=>r.tlsThroughBodyComplete.sent+r.tlsThroughBodyComplete.received))],
    ['TLS minus complete body',overhead.summary[metrics[0]]],
    ['Estimated TCP/IP + DNS through close',stats(overhead.runs.map(r=>r.estimatedTcpPlusDnsBytes))],
    ['TCP/IP + DNS minus complete body',overhead.summary[metrics[1]]],
    ['HTTP/2 plaintext minus complete body',overhead.summary[metrics[2]]]];
  const day=overhead.runs.at(-1).measuredAt.slice(0,10);
  const parameters=quic?`\n\n${streamOffsets?'Earlier verified ':''}HTTP/3 transport-parameter component: **${bytes(quic.before.parameters.encoded_transport_parameters_bytes)} → ${bytes(quic.after.parameters.encoded_transport_parameters_bytes)} (${bytes(quic.before.parameters.encoded_transport_parameters_bytes-quic.after.parameters.encoded_transport_parameters_bytes)} less)** with unchanged effective ${quic.before.parameters.limit_fields?'parameters':'ACK parameters'} ([verified component evidence](${deployment.quicTransportParameters.path})); this does not establish a fixed complete-exchange or HTTP/2 saving.`:'';
  const peers=peerComparison?renderPeers(peerComparison,deployment.peerComparison):'';
  const streams=streamOffsets?renderStreamOffsets(streamOffsets,deployment.quicStreamOffsets):'';
  const fin=finCoalescing?(streamLengths?renderFinCoalescing(finCoalescing,deployment.quicFinCoalescing).replace('HTTP/3 response STREAM framing:','Earlier verified HTTP/3 response STREAM framing:'):renderFinCoalescing(finCoalescing,deployment.quicFinCoalescing)):'';
  const lengths=streamLengths?(adjacentStreams?renderLen(streamLengths,deployment.quicStreamLengthEncoding).replace('HTTP/3 response STREAM headers:','Earlier verified HTTP/3 response STREAM headers:'):renderLen(streamLengths,deployment.quicStreamLengthEncoding)):'';
  const adjacent=adjacentStreams?renderAdjacent(adjacentStreams,deployment.quicAdjacentStreams):'';
  const peerScope=peerComparison?'The own-site result above and the dated peer sample have separate evidence.':'Only this website was remeasured; this creates no new peer ranking.';
  const status=statusEncoding?`\n\n${streamOffsets?'Earlier verified status-field':'Status-field'} components: **301: HTTP/2 5 → 4 B; HTTP/3 6 → 5 B. HTTP/3 404: 6 → 1 B; main 200 unchanged.** [Verified component evidence](${deployment.statusEncoding.path}); no fixed whole-exchange saving is established.`:'';
  return `${markers('current')[0]}
## Latest verified own-site result

Measured ${day}: **${bytes(page.html)} HTML; ${bytes(page.brotli)} Brotli; ${bytes(page.gzip)} gzip; ${bytes(page.deflate)} deflate.** Three cold first-document exchanges count both directions. Delivery overhead subtracts the entire encoded body from each exchange.

Verified certificate components: **${componentHosts.map(host=>`${host} ${bytes(deployment.certificateCache.trustedLiveCompleteCompressedCertificateBytes.find(row=>row.hostname===host).compressedCertificateMessageBytes[0])}`).join('; ')}** (complete compressed Certificate handshake messages). These are component bytes; aliases have no complete-exchange measurement here.

| Measurement | Median | Range |
| --- | ---: | ---: |
${rows.map(([label,s])=>`| ${label} | ${bytes(s.median)} | ${interval(s)} |`).join('\n')}${parameters}${status}${streams}${fin}${lengths}${adjacent}${peers}

[Overhead evidence](${refs.overhead.path}), [verified deployment](${refs.deployment.path}) and [page measurements](${refs.page.path}). ${peerScope} TLS and packet totals stop at different points, so their difference does not isolate TCP overhead. Three samples do not establish a timing or universal saving.

Refresh this section after every verified body or transport byte reduction. Complete totals show body savings even when body-subtracted overhead stays unchanged.
${markers('current')[1]}`;
}

// Split-state output must attribute all byte totals and components to the
// page on which they were actually measured, never to the later page.
export function renderSplitPage({page,deployment,refs}) {
  const day=(deployment.verifiedThrough??deployment.verifiedAt).slice(0,10);
  return `${markers('current')[0]}
## Latest verified page

Verified ${day}: **${bytes(page.html)} HTML; ${bytes(page.brotli)} Brotli; ${bytes(page.gzip)} gzip; ${bytes(page.deflate)} deflate.** [Page evidence](${refs.page.path}) and [deployment evidence](${refs.deployment.path}) bind the verified representations. This page verification does not measure delivery overhead.
${markers('current')[1]}`;
}

function checkDeliveryRuntime(reference, record) {
  const runtime = record(reference);
  const {imageSwitch, certificates, http2} = runtime;
  const oldRelease = record(runtime.deployment.before), newRelease = record(runtime.deployment.after);
  need(runtime.kind === 'public-delivery-runtime' && runtime.url === target
    && oldRelease.runtime.imageId === imageSwitch.originalImage && newRelease.runtime.imageId === imageSwitch.candidateImage
    && imageSwitch.originalImage !== imageSwitch.candidateImage && compareStamps(imageSwitch.startedAt, imageSwitch.verifiedAt) < 0,
    'Runtime comparison does not match its public deployments');
  need(equal(certificates.map(x => x.host), componentHosts), 'Runtime certificate host coverage differs');
  for (const cert of certificates) {
    need(digest(cert.certificateBodySha256) && integer(cert.certificateBodyBytes) && cert.chainDerSha256.length > 0
      && cert.chainDerSha256.every(digest), 'Missing public certificate chain');
    for (const alg of ['zlib','brotli','zstd']) {
      const before = cert.before[alg], after = cert.after[alg];
      need(digest(before.payloadSha256) && digest(after.payloadSha256) && integer(before.messageBytes) && integer(after.messageBytes)
        && before.messageBytes > 12 && after.messageBytes > 12 && compareStamps(before.time, after.time) < 0,
        'Invalid negotiated certificate sample');
      if (alg !== 'zstd') need(before.payloadSha256 === after.payloadSha256 && before.messageBytes === after.messageBytes,
        'Unchanged certificate codec differs across runtime comparison');
    }
  }
  for (const [name, release] of [['before',oldRelease],['after',newRelease]]) {
    const sample = http2[name], reps = new Map(release.representations.map(r => [r.encoding,r]));
    need(sample.url === target && sample.tlsVersion === 'TLSv1.3' && sample.trust === 'system CA store'
      && sample.sameDateRepeatObserved && sample.laterDateRepeatObserved && sample.rows.length === 14, 'Missing reused HTTP/2 observations');
    const first = sample.rows.slice(0,4);
    need(equal(first.map(r => r.phase), ['first request','immediate repeat','delayed repeat','immediate repeat after delay'])
      && equal(first.map(r => r.dateComparedWithPrevious), ['first','same','later','same']), 'Repeat date or request order differs');
    for (const [i,row] of sample.rows.entries()) {
      const rep = reps.get(row.encoding);
      need(rep && sample.verifiedBodySha256[row.encoding] === rep.sha256 && row.bodyBytes === rep.bytes && row.streamId === 2*i+1
        && integer(row.headerBlockBytes) && row.headerBlockBytes > 0, 'Reused HTTP/2 response differs from its release');
    }
  }
  need(compareStamps(http2.before.measuredAt,imageSwitch.startedAt)<0 && compareStamps(newRelease.verifiedAt,http2.after.measuredAt)<0,
    'HTTP/2 samples must bracket the release');
  return runtime;
}

const coldPhases = [
  ['baseline','Baseline'], ['pageTables','New page codes'], ['certificateTables','New certificate codes'],
  ['pageParse','New page encoding'], ['pageHtml','Shorter HTML'], ['nativeDelivery','Static page delivery'],
  ['memoryDelivery','In-memory response buffering'], ['certificateContexts','New certificate literal tables']
];
const oldColdCommit = '43f617e51e1f000e0fe22bcc189570a45f01a868';
const contextCommit = 'da7a2f7ab06921abe0bc08b3b5f55160f0bff865';

function checkColdMemoryRuntime(reference,record,certificates,pageReference) {
  need(reference.path === 'measurements/delivery-memory-20261201-live.json','Missing public memory runtime reference');
  const runtime=record(reference), page=record(pageReference), change=runtime.imageSwitch;
  need(runtime.kind==='public-delivery-runtime' && runtime.url===target
    && runtime.runtimeSource==='6206b8229d7c4104a7b13b58856a56096af8ba01'
    && change.candidateImage==='sha256:8d6a579c86b7e705f1e5f1e5967ea4569f8a8c39bb516e4fcef821c3d079f856'
    && change.originalImage==='sha256:2f55378861c1f480a4e1b766ac95b39ba6c98a3a29d1a069ad7eae32d598218b'
    && compareStamps(change.startedAt,change.verifiedAt)<0, 'Cold memory phase differs from its public runtime');
  need(equal(runtime.certificates.map(row=>row.host),componentHosts),'Missing certificate hosts on the memory runtime');
  for(const row of runtime.certificates) {
    const old=certificates[row.host];
    need(row.certificateBodyBytes===old.inputBytes && row.certificateBodySha256===old.inputSha256
      && [row.before.brotli,row.after.brotli].every(r=>r.messageBytes===old.after.messageBytes && r.payloadSha256===old.after.payloadSha256),
      'Brotli certificate changed on the memory runtime');
  }
  const responseBytes=(sample)=>sample.tlsRecordBytes.reduce((a,b)=>a+b,0)-sample.otherStreamBytes;
  const codings={identity:'html',br:'brotli',gzip:'gzip',deflate:'deflate'};
  for(const side of ['before','after']) {
    const samples=runtime.http2[side].samples, checks=runtime.verification[side];
    need(checks.freshCertificateHandshakes===12 && checks.liveHttp1AndHttp2Checks===120 && checks.aliasChecks===12
      && checks.http3Checks===36 && digest(checks.certificateLogSha256) && digest(checks.tlsRecordLogSha256)
      && samples.length===3, 'Missing public memory runtime checks');
    for(const [i, sample] of samples.entries()) {
      for(const [coding,key] of Object.entries(codings)) {
        for(const header of [coding,coding+';q=1']) {
          const result=sample[header], records=result?.tlsRecordBytes;
          const count=coding==='identity' && (side==='before'||header==='identity') ? 2 : 1;
          need(result?.bodySha256===page[key+'Sha256'] && integer(result.otherStreamBytes)
            && Array.isArray(records) && records.length===count && records.every(n=>integer(n)&&n>22)
            && responseBytes(result)>page[key], 'Incorrect public HTTP/2 record or page bytes');
          if(side==='after') {
            const before=runtime.http2.before.samples[i][header];
            need(responseBytes(before)-responseBytes(result)===(header==='identity;q=1'?22:0),
              'Incorrect change in public HTTP/2 record bytes');
          }
        }
      }
    }
  }
  need(compareStamps(runtime.http2.before.utc,change.startedAt)<0 && compareStamps(change.verifiedAt,runtime.http2.after.utc)<0,
    'Public HTTP/2 record samples do not bracket the memory runtime');
  return runtime.http2.after.utc;
}

function checkCertificateContexts(snapshot, immutableSource) {
  const context = snapshot.certificateContexts;
  need(context.sourceCommit === contextCommit && keys(context.hosts, componentHosts)
    && digest(context.logSha256?.before) && digest(context.logSha256?.after)
    && context.logSha256.before !== context.logSha256.after, 'Missing public certificate context evidence');
  let verifiedThrough;
  for (const host of componentHosts) {
    const old = snapshot.certificates[host], row = context.hosts[host];
    const prefix = 'compression/certificates/' + old.inputSha256;
    const blob = immutableSource(contextCommit, prefix + '.br');
    const sidecarBytes = immutableSource(contextCommit, prefix + '.json');
    const plan = JSON.parse(sidecarBytes);
    const decoded = brotliDecompressSync(blob, {info:true,maxOutputLength:65536});
    need(hash(sidecarBytes) === row.sidecarSha256 && plan.inputFormat === 'TLS 1.3 Certificate body'
      && plan.inputSha256 === old.inputSha256 && plan.inputBytes === old.inputBytes
      && decoded.engine.bytesWritten === blob.length && decoded.buffer.length === old.inputBytes
      && hash(decoded.buffer) === old.inputSha256 && plan.brotliBytes === blob.length && plan.brotliSha256 === hash(blob)
      && plan.previous.commit === snapshot.certificateSourceCommit && plan.previous.brotliBytes === old.after.payloadBytes
      && plan.previous.brotliSha256 === old.after.payloadSha256, 'Certificate context sidecar or stream differs from its immutable sources');
    for (const [side, bytes, fingerprint] of [
      ['before',old.after.payloadBytes,old.after.payloadSha256], ['after',blob.length,plan.brotliSha256]
    ]) {
      const pub = row[side];
      need(pub?.host === host && pub.algorithm === 2 && equal(pub.offered,[2]) && pub.fresh === true
        && pub.certificateVerified === true && pub.tls === '1.3' && pub.alpn === 'h2'
        && pub.rawBytes === old.inputBytes && pub.rawSha256 === old.inputSha256
        && pub.messageBytes === bytes + 12 && pub.payloadSha256 === fingerprint
        && pub.utc.slice(0,10) === snapshot.date && stamp(pub.utc)>0, 'Public certificate context observation differs');
    }
    need(compareStamps(row.before.utc,row.after.utc)<0,'Certificate context observations out of order');
    if (!verifiedThrough || compareStamps(row.after.utc,verifiedThrough)>0) verifiedThrough=row.after.utc;
  }
  return verifiedThrough;
}

// Keep the December origin-host captures separate from the archived peer study.
export function checkColdSnapshot(snapshot,{record,immutableSource}) {
  need(snapshot.kind==='cold-http2-snapshot'&&snapshot.date==='2026-12-01'&&snapshot.url===target,'Invalid December HTTP/2 snapshot');
  const {certificates,phases}=snapshot;
  need(keys(certificates,componentHosts)&&['before','after'].every(key=>digest(snapshot.certificateLogSha256?.[key])),'Missing certificate observations');
  for(const host of componentHosts) {
    const cert=certificates[host];
    need(digest(cert.inputSha256)&&integer(cert.inputBytes)&&cert.inputBytes>0,'Invalid certificate input');
    for(const row of [cert.before,cert.after]) {
      need(row?.at?.slice(0,10)===snapshot.date&&stamp(row.at)>0&&digest(row.payloadSha256)
        &&integer(row.payloadBytes)&&row.payloadBytes>0&&row.messageBytes===row.payloadBytes+12,'Invalid CompressedCertificate observation');
    }
    need(compareStamps(cert.before.at,cert.after.at)<0,'Certificate measurements out of order');
    const body=immutableSource(snapshot.certificateSourceCommit,'compression/certificates/'+cert.inputSha256+'.br');
    const decoded=brotliDecompressSync(body,{info:true,maxOutputLength:65536});
    need(body.length===cert.after.payloadBytes&&hash(body)===cert.after.payloadSha256&&decoded.engine.bytesWritten===body.length
      &&decoded.buffer.length===cert.inputBytes&&hash(decoded.buffer)===cert.inputSha256,'Served certificate differs from committed encoding');
  }
  const memory = phases?.[6]?.runtimeComponents, context = snapshot.certificateContexts;
  const count = context ? 8 : memory ? 7 : 6;
  need(Array.isArray(phases) && equal(phases.map(p=>p.id),coldPhases.slice(0,count).map(([id])=>id))
    && (!context || memory),'Missing December capture phase');
  const contextVerified = context ? checkCertificateContexts(snapshot,immutableSource) : null;
  const memoryVerified = memory ? checkColdMemoryRuntime(memory,record,certificates,phases[5].page) : null;
  const seen=new Set();
  let last;
  for(const [index,phase] of phases.entries()) {
    const page=record(phase.page);
    need(page.url===target&&digest(phase.bodySha256)&&phase.bodySha256===page.brotliSha256&&phase.bodyBytes===page.brotli
      &&phase.decodedBytes===page.html,'Cold sample differs from its measured page');
    need(Array.isArray(phase.runs)&&phase.runs.length===3,'Expected three cold runs');
    for(const row of phase.runs) {
      need(row.at?.slice(0,10)===snapshot.date&&stamp(row.at)>0&&(!last||compareStamps(row.at,last)>0)
        &&compareStamps(row.at,page.measuredAt)>=0&&digest(row.rawSha256)&&!seen.has(row.rawSha256),'Missing, repeated or unordered cold run');
      last=row.at;seen.add(row.rawSha256);
      for(const field of ['tlsSent','tlsReceived','responseHttpPlain','ipv4TcpAt1500Mtu','dnsIpv4Udp','packets','kernelPackets']) {
        need(integer(row[field])&&row[field]>0,'Invalid cold counter '+field);
      }
      need(row.kernelPackets>=row.packets&&row.responseHttpPlain>=phase.bodyBytes&&row.tlsReceived>=row.responseHttpPlain
        &&row.ipv4TcpAt1500Mtu>=row.tlsSent+row.tlsReceived,'Invalid cold capture accounting');
      const cert=index===7 ? context.hosts['tomkimberlin.com'].after : certificates['tomkimberlin.com'][index<2?'before':'after'];
      const certTime=index===7 ? contextVerified : cert.at;
      need(row.certificateMessage===cert.messageBytes&&(index<2?compareStamps(row.at,certTime)<0:compareStamps(row.at,certTime)>0),'Cold phase uses a different certificate');
      if(index>=6) {
        need(equal(phase.page,phases[5].page) && compareStamps(row.at,memoryVerified)>0,'Cold sample differs from its native page or runtime');
        if(index===6 && context) need(compareStamps(row.at,context.hosts['tomkimberlin.com'].after.utc)<0,'Memory phase overlaps the new certificate');
      }
    }
  }
  if (memory) {
    const original=JSON.parse(immutableSource(oldColdCommit,'measurements/cold-http2-20261201.json'));
    need(equal(phases.slice(0,6),original.phases) && ['method','certificateSourceCommit','certificateLogSha256','certificates','runtimeComponents'].every(
      key=>equal(snapshot[key],original[key])),'The six original December cold phases and observations must be retained');
  }
  checkDeliveryRuntime(snapshot.runtimeComponents,record);
  return phases.map(phase=>{
    const runs=phase.runs,body=phase.bodyBytes;
    const tls=runs.map(r=>r.tlsSent+r.tlsReceived),packet=runs.map(r=>r.ipv4TcpAt1500Mtu+r.dnsIpv4Udp);
    return {body,tls:stats(tls),tlsOverhead:stats(tls.map(n=>n-body)),packet:stats(packet),packetOverhead:stats(packet.map(n=>n-body)),
      httpOverhead:stats(runs.map(r=>r.responseHttpPlain-body))};
  });
}

export function renderColdSnapshot(snapshot,summaries,reference) {
  const number=n=>n.toLocaleString('en-US');
  const range=s=>number(s.median)+' ('+number(s.minimum)+'–'+number(s.maximum)+')';
  const rows=summaries.map((s,i)=>'| '+[coldPhases[i][1],number(s.body),range(s.tls),range(s.tlsOverhead),range(s.packet),range(s.packetOverhead)].join(' | ')+' |');
  const certificates=componentHosts.map(host=>{
    const {before,after}=snapshot.certificates[host];
    const context=snapshot.certificateContexts?.hosts[host].after;
    const messages=context ? [before.messageBytes,after.messageBytes,context.messageBytes,before.messageBytes-context.messageBytes]
      : [before.messageBytes,after.messageBytes,before.messageBytes-after.messageBytes];
    return '| '+[host,...messages.map(number)].join(' | ')+' |';
  });
  const http=summaries.at(-1).httpOverhead;
  const plaintext=http.minimum===http.maximum?bytes(http.median)+' in each final run':range(http)+' B across the final runs';
  return [markers('cold-http2')[0],'## Cold HTTP/2 measurements on December 1, 2026','',
    'Three fresh connections to the main site per row. Values are median (minimum–maximum), in bytes. TLS counts both directions through receipt of the first document. The IPv4 TCP and DNS estimate includes packets through connection close. Each overhead column subtracts the complete Brotli body.','',
    '| Stage | Body | TLS total | TLS overhead | TCP/IP + DNS total | TCP/IP + DNS overhead |','| --- | ---: | ---: | ---: | ---: | ---: |',...rows,'',
    'HTTP/2 response headers and frame overhead added '+plaintext+'. Packet counts varied across connections.'
      +(snapshot.phases.length>6?' The memory change affects uncompressed responses. These connections requested Brotli.':'')
      +' [Runs and probe details]('+reference.path+').','',
    'Fresh TLS handshakes also measured the complete compressed certificate message for each host, including its 12-byte envelope.','',
    ...(snapshot.certificateContexts
      ? ['| Certificate | Baseline (B) | First codes (B) | Literal tables (B) | Saved overall (B) |','| --- | ---: | ---: | ---: | ---: |']
      : ['| Certificate | Before (B) | After (B) | Saved (B) |','| --- | ---: | ---: | ---: |']),
    ...certificates,markers('cold-http2')[1]].join('\n');
}

export function renderMeasuredHistory(args,archived=false) {
  return renderCurrent(args)
    .replace(markers('current')[0],markers('measured')[0])
    .replace(markers('current')[1],markers('measured')[1])
    .replace('## Latest verified own-site result',archived?'## October 25 transport and earlier components':'## Latest measured transport and dated components')
    .replace('Verified certificate components:', 'Certificate components at this measurement:')
    .replace('Refresh this section after every verified body or transport byte reduction. Complete totals show body savings even when body-subtracted overhead stays unchanged.',
      archived?'These October figures belong to the page and deployment measured then.':'These figures remain tied to the measured page and deployment above. They do not describe the later verified page; a fresh measurement is required to update transport totals.');
}

export function renderSplitCandidate(page,ref) {
  if(page.aliasRedirectEvidence) return `${markers('candidate')[0]}
## HTTPS redirects awaiting deployment

Both aliases finish their redirects in nginx. The main page uses its existing body reader for framed requests. [Redirect CPU measurements](${page.aliasRedirectEvidence.path}) · [Build and browser checks](${ref.path}).
${markers('candidate')[1]}`;
  return `${markers('candidate')[0]}
## Local page build awaiting verification

The current local page build is **${bytes(page.html)} HTML; ${bytes(page.brotli)} Brotli; ${bytes(page.gzip)} gzip; ${bytes(page.deflate)} deflate.** [Local build evidence](${ref.path}) binds these exact representations. This is not a verified deployment or transport measurement.
${markers('candidate')[1]}`;
}

export function renderCandidate(page,ref) {
  return `${markers('candidate')[0]}
## Page build awaiting transport measurement

The current page build is **${bytes(page.html)} HTML; ${bytes(page.brotli)} Brotli; ${bytes(page.gzip)} gzip; ${bytes(page.deflate)} deflate.** [Local build evidence](${ref.path}) binds these exact representations. These bodies differ from the dated transport snapshot above. No new transfer, overhead or peer-ranking result is claimed. After transport measurement, advance the verified-live pointers and remove this section.
${markers('candidate')[1]}`;
}

export function checkComparison({root=process.cwd(),pointer='measurements/comparison-current.json'}={}) {
  root=resolve(root);
  const read=name=>JSON.parse(readFileSync(resolve(root,name),'utf8'));
  const doc=readFileSync(resolve(root,'COMPARISON.md'),'utf8');
  const config=read(pointer);
  const split=config.schemaVersion===2;
  const cold=split&&Object.hasOwn(config,'coldHttp2');
  need(keys(config,['schemaVersion','targetUrl','current','historicalGallery',...(split?['measured']:[]),...(cold?['coldHttp2']:[]),...(Object.hasOwn(config,'candidate')?['candidate']:[])])
    &&[1,2].includes(config.schemaVersion)&&config.targetUrl===target,'Invalid comparison pointer schema');
  need(keys(config.current,split?['deployment','page']:['overhead','deployment','page']),'Invalid current comparison pointers');
  const historicalRefs=split?config.measured:config.current;
  if(split)need(equal(historicalRefs,{
    deployment:{path:'measurements/deployment-20261025-adjacent.json',sha256:'4f5925c07ee3d2bc6736a279f8ee00e95a42959825c86ef29502199c1ce3bf7f'},
    overhead:{path:'measurements/overhead-20261025-adjacent.json',sha256:'d5852fcd34888c57416c195a3d43f4d151983f562933d30efc35a331710819cf'},
    page:{path:'measurements/page-20261025-font-validation-local.json',sha256:'24b80e662bb09fcc5eb3df2842b52af3a709c53a6eafcd2f6612924570dd8e60'}
  })&&equal(config.historicalGallery,{path:'measurements/gallery-20260922.json',sha256:'e211526fc18cd92e2d52d147cba2d23770fe140f037e57e7f47e26ed9f5e71ef'}),'Historical measured evidence anchor differs');
  function record(ref) {
    need(keys(ref,['path','sha256'])&&/^measurements\/[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(ref.path)&&digest(ref.sha256),'Invalid comparison evidence reference');
    const path=realpathSync(resolve(root,ref.path));
    need(path.startsWith(realpathSync(resolve(root,'measurements'))+sep),'Evidence reference escapes measurements');
    const contents=readFileSync(path);need(hash(contents)===ref.sha256,'Comparison evidence hash is stale');
    return JSON.parse(contents);
  }
  const overhead=record(historicalRefs.overhead),deployment=record(historicalRefs.deployment),page=record(historicalRefs.page),gallery=record(config.historicalGallery);
  const latestDeployment=split?record(config.current.deployment):deployment,latestPage=split?record(config.current.page):page;
  const peerComparison=deployment.peerComparison===undefined?null:record(deployment.peerComparison);
  if(deployment.peerComparison!==undefined)checkPeers(peerComparison,{root,historical:config.historicalGallery});
  const streamOffsets=deployment.quicStreamOffsets===undefined?null:record(deployment.quicStreamOffsets);
  need(!Object.hasOwn(deployment.server?.sourceFileHashes??{},'server/quic-stream-offset.patch')||streamOffsets!==null,'Current STREAM-offset runtime requires component evidence');
  if(streamOffsets!==null)checkStreamOffsets(streamOffsets,{deployment,page,readCommitted:(commit,path)=>readCommitted(root,commit,path)});
  const finCoalescing=deployment.quicFinCoalescing===undefined?null:record(deployment.quicFinCoalescing);
  const immutableSource=(commit,path,options)=>readCommitted(root,commit,path,options);
  requireFinEvidence(deployment,finCoalescing,immutableSource);
  const streamLengths=deployment.quicStreamLengthEncoding===undefined?null:record(deployment.quicStreamLengthEncoding);
  const adjacentStreams=deployment.quicAdjacentStreams===undefined?null:record(deployment.quicAdjacentStreams);
  need(deployment.quicAdjacentStreams===undefined||adjacentStreams!==null,'Invalid adjacent component evidence');
  requireAdjacentEvidence(deployment,adjacentStreams,immutableSource);
  const lenChain=adjacentStreams===null?checkLenAdoption(streamLengths,{deployment,page,streamOffsets,readCommitted:immutableSource,
    readRecord:path=>readFileSync(resolve(root,path))}):null;
  if(finCoalescing!==null&&lenChain===null&&adjacentStreams===null)checkFinCoalescing(finCoalescing,{deployment,page,streamOffsets,
    baselineDeployment:record(finCoalescing.baselineDeployment),readCommitted:immutableSource});
  const statusEncoding=deployment.statusEncoding===undefined?null:record(deployment.statusEncoding);
  need(!Object.hasOwn(deployment.server?.sourceFileHashes??{},'server/status-encoding.patch')||deployment.statusEncoding!==undefined,'Current status-encoding runtime requires component evidence');
  if(deployment.statusEncoding!==undefined) {
    const s=statusEncoding,source=s?.source,hashes=deployment.server?.sourceFileHashes;
    need(s?.schemaVersion===1&&s.targetUrl===target,'Invalid status component evidence');
    need(/^sha256:[0-9a-f]{64}$/.test(s.before?.runtimeImageId??'')&&s.after?.runtimeImageId===deployment.server?.imageId,'Status component runtime image differs from current deployment');
    need(/^[0-9a-f]{40}$/.test(deployment.runtimeSourceCommit??'')&&source?.runtimeSourceCommit===deployment.runtimeSourceCommit
      &&s.after.runtimeSourceCommit===deployment.runtimeSourceCommit,'Status component runtime source commit differs');
    for(const [path,key] of [['server/status-encoding.patch','statusEncodingPatchSha256'],['server/Dockerfile','dockerfileSha256']]) {
      need(digest(source[key])&&source[key]===hashes?.[path],'Status component source hash differs from deployment');
      const committed=readCommitted(root,deployment.runtimeSourceCommit,path);
      need(hash(committed)===source[key],'Status component source differs from immutable runtime commit');
    }
    const cases={main:{hostname:'tomkimberlin.com',method:'GET',path:'/',statusCode:200},
      missing:{hostname:'tomkimberlin.com',method:'GET',path:'/missing',statusCode:404},
      method:{hostname:'tomkimberlin.com',method:'BREW',path:'/',statusCode:405},
      wwwAlias:{hostname:'www.tomkimberlin.com',method:'GET',path:'/legacy?onekb=status',statusCode:301},
      alternateAlias:{hostname:'tom.kimberlin.net',method:'GET',path:'/legacy?onekb=status',statusCode:301}};
    need(equal(s.requestCases,cases),'Status component request cases differ');
    const names=Object.keys(cases),protocols=['h2','h3'];
    const sizes={before:{h2:[1,1,5,5,5],h3:[1,6,6,6,6]},after:{h2:[1,1,5,4,4],h3:[1,1,6,5,5]}};
    const rowKeys=['statusCode','statusFieldBytes','blockBytes','nonFieldPrefixBytes','statusRepresentation','bodyBytes','bodySha256',
      'normalCertificateValidation','exactStatus','exactBody','destinationVerified','allowVerified'];
    const clientKeys=['h2','hpack','pylsqpack','aioquic'],reusedKeys=['tools/verify-http3.py','tools/probe_response.py'];
    const verified=stamp(s.verifiedThrough);
    for(const phase of ['before','after']) {
      const side=s[phase];
      need(side.passed===true&&side.normalCertificateValidation===true&&side.trust==='Default CA and owned hostname verification'
        &&side.fixtureCAUsed===false&&side.freshConnections===10,'Status component requires trusted fresh connections');
      need(digest(side.sourceSha256)&&keys(side.clientVersions,clientKeys)&&clientKeys.every(k=>typeof side.clientVersions[k]==='string'&&side.clientVersions[k].length>0)
        &&keys(side.reusedSources,reusedKeys)&&reusedKeys.every(k=>digest(side.reusedSources[k])),'Invalid status component client identity');
      need(/^[0-9a-f]{40}$/.test(side.runtimeSourceCommit??'')&&/^[0-9a-f]{40}$/.test(side.pageCommitAtReadback??'')
        &&typeof side.pageReleaseAtReadback==='string'&&side.pageReleaseAtReadback.startsWith('releases/')
        &&side.perRequestGenerationVerified===false&&typeof side.deploymentOverlap==='boolean'
        &&!Object.hasOwn(side,'pageCommit')&&!Object.hasOwn(side,'pageRelease'),'Invalid status component readback scope');
      need(stamp(side.startedAt)<=stamp(side.completedAt)&&stamp(side.completedAt)<=stamp(side.runtimeReadbackAt)
        &&stamp(side.runtimeReadbackAt)<=verified,'Status component timestamps are unordered');
      need(keys(side.rows,protocols),'Missing status component protocol rows');
      for(const protocol of protocols) {
        need(keys(side.rows[protocol],names),'Missing or extra status component case');
        for(const [index,name] of names.entries()) {
          const row=side.rows[protocol][name],prefix=protocol==='h2'?1:2;
          const indexed=name==='main'||(name==='missing'&&(protocol==='h2'||phase==='after'));
          const representation=indexed?'indexed-static':phase==='after'&&name.endsWith('Alias')?'literal-name-huffman':'literal-name-raw';
          need(keys(row,rowKeys)&&row.statusCode===cases[name].statusCode&&row.statusFieldBytes===sizes[phase][protocol][index]
            &&row.statusRepresentation===representation&&row.nonFieldPrefixBytes===prefix,'Status component field encoding differs');
          need(integer(row.blockBytes)&&row.blockBytes>=prefix+row.statusFieldBytes&&row.blockBytes<=16384,'Status component block bounds differ');
          need(row.normalCertificateValidation===true&&row.exactStatus===true&&row.exactBody===true
            &&row.destinationVerified===true&&row.allowVerified===true,'Status component response verification failed');
          need(integer(row.bodyBytes)&&digest(row.bodySha256)&&(name==='main'?row.bodyBytes>0:row.bodyBytes===0&&row.bodySha256===hash(Buffer.alloc(0))),'Status component body verification differs');
        }
      }
      need(side.rows.h2.main.bodyBytes===side.rows.h3.main.bodyBytes&&side.rows.h2.main.bodySha256===side.rows.h3.main.bodySha256,'Status component protocol bodies differ');
    }
    need(stamp(s.before.runtimeReadbackAt)<=stamp(s.after.startedAt)&&s.before.sourceSha256===s.after.sourceSha256
      &&equal(s.before.clientVersions,s.after.clientVersions)&&equal(s.before.reusedSources,s.after.reusedSources),'Status component client changed or phases overlap');
    const main=s.after.rows.h2.main;
    need(main.bodyBytes===page.brotli&&main.bodySha256===page.brotliSha256,'Status component after body differs from current page');
    need(keys(s.deltas,protocols),'Invalid status component deltas');
    for(const protocol of protocols) {
      need(keys(s.deltas[protocol],names),'Missing status component delta case');
      for(const name of names) {
        const a=s.before.rows[protocol][name],b=s.after.rows[protocol][name],d=s.deltas[protocol][name];
        need(keys(d,['statusFieldBytesSaved','blockBytesSaved','bodyBytesSaved'])&&['statusField','block','body'].every(k=>Number.isSafeInteger(d[k+'BytesSaved'])
          &&d[k+'BytesSaved']===a[k+'Bytes']-b[k+'Bytes']),'Status component delta arithmetic differs');
      }
    }
  }
  const quic=deployment.quicTransportParameters===undefined?null:record(deployment.quicTransportParameters);
  if(streamOffsets!==null)checkFreshQuicAfter(quic,{deployment,streamOffsets,readCommitted:(commit,path)=>readCommitted(root,commit,path)});
  if(deployment.quicTransportParameters!==undefined) {
    need(quic&&quic.schemaVersion===1&&quic.targetUrl===target,'Invalid QUIC component evidence');
    need(digest(quic.before?.runtimeImageId?.replace(/^sha256:/,''))&&quic.after?.runtimeImageId===deployment.server?.imageId,'QUIC component runtime image differs from current deployment');
    const limits=quic.before?.parameters?.limit_fields!==undefined||quic.after?.parameters?.limit_fields!==undefined;
    const contextKeys=['max_idle_timeout_ms','max_udp_payload_size','initial_max_data','initial_max_stream_data_bidi_local','initial_max_stream_data_bidi_remote','initial_max_stream_data_uni','initial_max_streams_bidi','initial_max_streams_uni','active_connection_id_limit','disable_active_migration'];
    const parameterKeys=['schema','host','protocol','certificate_verification','trust_store','fresh_handshake_completed','session_resumed','aioquic_version','probe_source_sha256','scope','encoded_transport_parameters_bytes','ack_fields','saved_context_relevant_effective_values',...(limits?['limit_fields']:[])];
    for(const [name,side] of [['before',quic.before],['after',quic.after]]) {
      const p=side.parameters,c=p?.saved_context_relevant_effective_values;
      need(keys(p,parameterKeys)&&p.schema===1&&p.host==='tomkimberlin.com'&&p.protocol==='h3'
        &&p.certificate_verification===true&&p.trust_store==='default'&&p.fresh_handshake_completed===true&&p.session_resumed===false
        &&typeof p.aioquic_version==='string'&&p.aioquic_version.length>0&&digest(p.probe_source_sha256)&&typeof p.scope==='string'
        &&integer(p.encoded_transport_parameters_bytes)&&p.encoded_transport_parameters_bytes>0,'Invalid trusted QUIC parameter readback');
      need(keys(c,contextKeys)&&contextKeys.slice(0,-1).every(key=>integer(c[key]))&&typeof c.disable_active_migration==='boolean','Invalid QUIC parameter context values');
      need(keys(p.ack_fields,['ack_delay_exponent','max_ack_delay_ms']),'Invalid QUIC ACK fields');
      for(const [key,value] of [['ack_delay_exponent',3],['max_ack_delay_ms',25]]) {
        const ack=p.ack_fields[key];
        need(keys(ack,['present','effective_value'])&&ack.present===(!limits&&name==='before')&&ack.effective_value===value,'QUIC ACK defaults or omission changed');
      }
      if(limits) {
        need(keys(p.limit_fields,['max_udp_payload_size','active_connection_id_limit']),'Invalid QUIC limit fields');
        for(const [key,value] of [['max_udp_payload_size',65527],['active_connection_id_limit',2]]) {
          const limit=p.limit_fields[key];
          need(keys(limit,['present','effective_value'])&&limit.present===(name==='before')&&limit.effective_value===value
            &&c[key]===value,'QUIC limit defaults or omission changed');
        }
      }
    }
    const before=quic.before.parameters,after=quic.after.parameters;
    // ACK fields cost 3+3 B; the two optional limits cost 6+3 B.
    need(before.encoded_transport_parameters_bytes-after.encoded_transport_parameters_bytes===(limits?9:6),'QUIC omitted-default component byte difference differs');
    need(equal(before.saved_context_relevant_effective_values,after.saved_context_relevant_effective_values)
      &&before.aioquic_version===after.aioquic_version&&before.probe_source_sha256===after.probe_source_sha256,'QUIC context or measurement client changed');
  }
  need(overhead.targetUrl===target&&deployment.url===target&&page.url===target,'Comparison evidence targets differ');
  need(overhead.phase==='live'&&overhead.runs?.length===3,'Current overhead must contain three live samples');
  need(overhead.pageCommit===deployment.pageCommit&&/^[0-9a-f]{40}$/.test(deployment.pageCommit),'Current page commits differ');
  need(overhead.serverRuntime?.imageId===deployment.server?.imageId&&digest(deployment.server.imageId?.replace(/^sha256:/,'')),'Current runtime image binding differs');
  need(overhead.serverRuntime.pageRelease===deployment.pageRelease,'Current deployed page release differs');
  need(deployment.server.running===true,'Current deployment did not verify a running server');
  need(Array.isArray(deployment.pageRepresentations)&&deployment.pageRepresentations.length===4,'Deployment must verify exactly four representations');
  const historicalLive={};
  for(const [encoding,[key]] of Object.entries(representations)) {
    const matches=deployment.pageRepresentations.filter(r=>r.encoding===encoding);
    need(matches.length===1,'Duplicate or missing deployed representation');
    const row=matches[0];
    need(integer(page[key])&&page[key]>0&&digest(page[key+'Sha256'])&&row.bytes===page[key]&&row.sha256===page[key+'Sha256']&&row.exactLocalOriginAndPublicResponse===true,'Page and verified deployment representations differ');
    historicalLive[key]={bytes:page[key],sha256:page[key+'Sha256']};
  }
  const committed=readCommitted(root,deployment.pageCommit,'index.html');
  need(committed.length===page.html&&hash(committed)===page.htmlSha256,'Verified deployment source differs from its immutable commit');
  need(overhead.bodyBytes===page.brotli&&overhead.bodySha256===page.brotliSha256&&overhead.decodedBodyBytes===page.html&&overhead.sourceSha256===page.htmlSha256,'Overhead body/source differs from the verified page');
  const rawHashes=new Set(),times=[];
  const certificates=deployment.certificateCache?.trustedLiveCompleteCompressedCertificateBytes;
  need(Array.isArray(certificates)&&certificates.length===3
    &&equal(certificates.map(row=>row.hostname).sort(),[...componentHosts].sort()),'Missing or duplicate verified certificate component hosts');
  for(const row of certificates) {
    need(row.verified===true&&row.protocol==='TLSv1.3'&&row.alpn==='h2'&&row.cipher==='TLS_AES_128_GCM_SHA256'
      &&row.compressedCertificateMessageCount===1&&row.compressedCertificateMessageBytes?.length===1
      &&integer(row.compressedCertificateMessageBytes[0])&&row.compressedCertificateMessageBytes[0]>=12,'Invalid verified certificate component');
    const caches=deployment.certificateCache.actualOwnedCacheFiles;
    if(caches!==undefined) {
      const sidecar=Array.isArray(caches)?caches.filter(cache=>cache.hostname===row.hostname):[];
      need(sidecar.length===1&&integer(sidecar[0].brotliBytes)&&sidecar[0].brotliBytes>0
        &&sidecar[0].brotliBytes+12===row.compressedCertificateMessageBytes[0],'Verified certificate component and sidecar payload sizes differ');
    }
  }
  const certificateBytes=certificates.find(row=>row.hostname==='tomkimberlin.com').compressedCertificateMessageBytes[0];
  for(const [i,row] of overhead.runs.entries()) {
    need(row.run===i+1&&row.statusCode===200&&row.certificateVerified===true&&row.httpProtocol==='h2'&&row.tlsProtocol==='TLSv1.3','Invalid current overhead sample');
    need(row.bodyBytes===page.brotli&&row.bodySha256===page.brotliSha256&&row.decodedBodyBytes===page.html&&row.sourceSha256===page.htmlSha256,'Stale overhead sample body/source');
    need(digest(row.privateRawSnapshotSha256),'Missing raw snapshot hash');rawHashes.add(row.privateRawSnapshotSha256);times.push(stamp(row.measuredAt));
    const sent=row.tlsThroughBodyComplete?.sent,received=row.tlsThroughBodyComplete?.received;
    need([sent,received,row.estimatedIpv4TcpBytesAt1500Mtu,row.dnsIpv4UdpBytes,row.estimatedTcpPlusDnsBytes,row.responseHttpPlainBytes,...metrics.map(k=>row[k])].every(integer),'Invalid sample byte count');
    need(row.estimatedTcpPlusDnsBytes===row.estimatedIpv4TcpBytesAt1500Mtu+row.dnsIpv4UdpBytes,'Current packet/DNS sum differs');
    need(row[metrics[0]]===sent+received-row.bodyBytes&&row[metrics[1]]===row.estimatedTcpPlusDnsBytes-row.bodyBytes&&row[metrics[2]]===row.responseHttpPlainBytes-row.bodyBytes,'Current overhead does not subtract the whole encoded body');
    const component=row.tlsComponents?.compressedCertificate?.read;
    need(component?.count===1&&component.bytes===certificateBytes&&equal(component.messageBytes,[certificateBytes]),'Current measured certificate component differs from the verified deployment');
  }
  if(overhead.certificateComponents) {
    const hosts=overhead.certificateComponents.hosts;
    need(Array.isArray(hosts)&&hosts.length===3&&new Set(hosts.map(row=>row.hostname)).size===3,'Invalid normalized certificate component hosts');
    for(const host of hosts) {
      const matches=certificates.filter(row=>row.hostname===host.hostname);
      need(matches.length===1&&matches[0].verified===true&&matches[0].compressedCertificateMessageCount===1
        &&equal(matches[0].compressedCertificateMessageBytes,[host.compressedCertificateMessageBytes])
        &&host.encodedCertificatePayloadBytes===host.compressedCertificateMessageBytes-12&&host.certificateVerified===true,'Normalized alias certificate component differs from the verified deployment');
    }
  }
  need(rawHashes.size===3&&equal(times,[...times].sort((a,b)=>a-b)),'Duplicate samples or unordered timestamps');
  for(const key of metrics)need(equal(overhead.summary?.[key],stats(overhead.runs.map(r=>r[key]))),'Current overhead summary is stale');
  // New published verification must advance the pointer even when bytes match.
  const historicalDeploymentTime=stamp(deployment.verifiedThrough??deployment.verifiedAt),overheadTime=Math.max(...times);
  // The separate maintenance record is an already verified later page, even
  // though the legacy v1 pointer names only the earlier transport snapshot.
  const legacyMaintenance=split?record({path:'measurements/maintenance-20261025-intune-name.json',sha256:'7ce8a78a736e87e8c0dfcb7a58f6e11ca0f825ab266f5be6a04805bade2bcb0d'}):null;
  const pageState=split?checkPageState({root,page:latestPage,deployment:latestDeployment,refs:config.current,record,immutableSource,
    earliest:Math.max(historicalDeploymentTime,overheadTime,stamp(legacyMaintenance.verifiedAt))}):null;
  const deploymentStamp=split?latestDeployment.verifiedAt:(deployment.verifiedThrough??deployment.verifiedAt);
  const overheadStamp=overhead.runs.map(row=>row.measuredAt).reduce((a,b)=>compareStamps(a,b)>=0?a:b);
  const live=split?pageState.live:historicalLive;
  for(const name of readdirSync(resolve(root,'measurements'))) {
    if(!(split?/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/:/^(?:deployment|maintenance|overhead|gallery)-[A-Za-z0-9._-]+\.json$/).test(name))continue;
    const measurements=realpathSync(resolve(root,'measurements')),path=realpathSync(resolve(measurements,name));
    need(path.startsWith(measurements+sep),'Scanned evidence reference escapes measurements');
    const contents=readFileSync(path,'utf8');let other;
    try {other=JSON.parse(contents);} catch {throw Error('Malformed scanned evidence JSON');}
    if(split&&(name==='cold-http2-20261201.json'||other?.kind==='cold-http2-snapshot'))
      need(cold&&config.coldHttp2.path==='measurements/'+name&&other?.kind==='cold-http2-snapshot','Published cold HTTP/2 snapshot requires its comparison pointer');
    if(other?.kind==='page-only-deployment')need(/^deployment-[A-Za-z0-9._-]+\.json$/.test(name),'Misplaced page-only deployment evidence');
    if(split&&other?.kind==='content-update-deployment')need(/^(?:deployment|maintenance)-[A-Za-z0-9._-]+\.json$/.test(name),'Misplaced content deployment evidence');
    const pageDeployment=['content-update-deployment','page-only-deployment'].includes(other?.kind);
    const url=pageUrl(other?.url);
    let pageDeploymentIsTarget=false,pageDeploymentStamp;
    if(name.startsWith('maintenance-')) {
      need(other&&typeof other==='object'&&!Array.isArray(other),'Malformed maintenance evidence kind');
      const validKind=typeof other.kind==='string'&&other.kind.trim()===other.kind&&other.kind.length>0;
      // A missing kind is ambiguous unless its valid URL identifies a different
      // page from the canonical URL and its known redirects.
      need(validKind||url&&!targetPage(url),'Malformed maintenance evidence kind');
    }
    if(pageDeployment) {
      need(url!==null,'Malformed page deployment target');
      // Query strings and fragments do not select a different root document.
      pageDeploymentIsTarget=targetPage(url);
      if(pageDeploymentIsTarget) {
        const timestamps=['verifiedAt','verifiedThrough'].filter(key=>Object.hasOwn(other,key)).map(key=>other[key]);
        need(timestamps.length>0,'Invalid evidence timestamp');
        timestamps.forEach(stamp);
        pageDeploymentStamp=timestamps.reduce((a,b)=>compareStamps(a,b)>=0?a:b);
      }
    }
    if(name.startsWith('gallery-')&&other.schemaVersion===1) {
      need(peerComparison!==null,'Published normalized peer comparison requires a current reference');
      need(compareStamps(other.completedAt,peerComparison.completedAt)<=0,'A newer peer comparison is missing from the comparison');
    }
    if(pageDeploymentIsTarget||(name.startsWith('deployment-')&&!pageDeployment&&targetPage(url)))
      need(compareStamps(pageDeploymentStamp??(other.verifiedThrough??other.verifiedAt),deploymentStamp)<=0,'A newer verified deployment is missing from the comparison');
    if(name.startsWith('overhead-')&&other.targetUrl===target&&other.phase!=='baseline') {
      need(Array.isArray(other.runs)&&other.runs.length===3,'Malformed published overhead record');
      need(other.runs.every(row=>compareStamps(row.measuredAt,overheadStamp)<=0),'A newer own-site overhead result is missing from the comparison');
    }
  }
  if(adjacentStreams!==null)checkAdjacentAdoption(adjacentStreams,{deployment,page,streamOffsets,overhead,statusEncoding,quic,readCommitted:immutableSource,
    readRecord:path=>readFileSync(resolve(root,path))});
  const snapshot=cold?record(config.coldHttp2):null;
  if(cold)need(config.coldHttp2.path==='measurements/cold-http2-20261201.json','Unknown December cold HTTP/2 record');
  const coldSummary=cold?checkColdSnapshot(snapshot,{record,immutableSource}):null;
  need(block(doc,'cold-http2',cold)===(cold?renderColdSnapshot(snapshot,coldSummary,config.coldHttp2):null),'December cold HTTP/2 comparison is stale');
  const measuredArgs={overhead,deployment,page,refs:historicalRefs,quic,statusEncoding,peerComparison,streamOffsets,finCoalescing,streamLengths,adjacentStreams};
  if(split) {
    need(block(doc,'current')===renderSplitPage({page:latestPage,deployment:latestDeployment,refs:config.current}),'Current page comparison section is stale');
    need(block(doc,'measured')===renderMeasuredHistory(measuredArgs,cold),'Historical measured comparison section is stale');
  } else need(block(doc,'current')===renderCurrent(measuredArgs),'Current comparison section is stale');
  need(block(doc,'fresh-gallery',peerComparison!==null)===(peerComparison?renderPeers(peerComparison,deployment.peerComparison).trim():null),'Fresh peer section is stale');
  const readmePrefix=cold?'**Estimated delivery overhead was ':split?'**Latest measured transport result: ':'**Latest verified result: ';
  const summaryDoc=cold?'docs/delivery-overhead/README.md':'README.md';
  const latest=readFileSync(resolve(root,summaryDoc),'utf8').split('\n').filter(line=>line.startsWith(readmePrefix));
  const current=cold?coldSummary.at(-1).packetOverhead:overhead.summary.estimatedTcpPlusDnsMinusBody;
  const measuredDate=cold?snapshot.date:overhead.runs.at(-1).measuredAt.slice(0,10);
  const date=new Date(measuredDate).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  const headline=cold?`${readmePrefix}${bytes(current.median)} on ${date}.**`:`${readmePrefix}${bytes(current.median)} estimated overhead, ${date}.**`;
  need(latest.length===1&&latest[0].startsWith(headline)
    &&latest[0].includes(`(${interval(current)})`)&&latest[0].includes(cold?'](../../COMPARISON.md#cold-http2-measurements-on-december-1-2026)':`](${historicalRefs.overhead.path})`),cold?'Stale chart method result, range or evidence link':'Stale README latest result, range or evidence link');
  const historical=block(doc,'gallery');
  need(historical.includes('September 22, 2026')&&historical.includes(`](${config.historicalGallery.path})`),'Historical gallery date/evidence link is missing');
  need(Array.isArray(gallery.summary)&&gallery.summary.length===6,'Historical gallery must retain six sites');
  for(const row of gallery.summary) {
    const lines=historical.split('\n').filter(line=>line.startsWith('| ')&&line.includes(`](${row.url})`));
    need(lines.length===1,'Historical comparison row is missing or duplicated');
    const cells=lines[0].split('|').slice(1,-1).map(c=>c.trim());
    const number=cell=>Number(cell.replace(/[*, B]/g,''));
    need(number(cells[1])===row.tls_median&&number(cells[2])===row.total_median,'Historical gallery values changed');
  }
  const build=read('build-report.json'),working={};
  for(const [,[key,file]] of Object.entries(representations)) {
    const contents=readFileSync(resolve(root,'public',file));
    need(contents.length===build[key],'Working build byte count is stale');
    working[key]={bytes:contents.length,sha256:hash(contents)};
  }
  need(hash(readFileSync(resolve(root,'index.html')))===working.html.sha256,'Working source and build differ');
  const handler=split?hash(readFileSync(resolve(root,'server/site.js'))):null;
  const changed=Object.keys(live).some(k=>!equal(working[k],live[k]))
    || split&&handler!==latestPage.verification.handlerSha256;
  if(changed) {
    need(keys(config.candidate,['page']),'A changed working build needs an explicit local candidate');
    const candidate=record(config.candidate.page);
    need(candidate.scope==='local build'||candidate.verification?.browserCandidateSha256===candidate.htmlSha256,'Candidate must carry explicitly local build or browser evidence');
    if(split&&handler!==latestPage.verification.handlerSha256) {
      need(candidate.verification?.handlerSha256===handler,'Local candidate handler differs from working source');
      const browser=record(candidate.browserEvidence);
      need(browser.handlerSha256===handler&&browser.verifierSha256===hash(readFileSync(resolve(root,'tools/verify-page.mjs')))
        &&browser.candidate?.htmlSha256===working.html.sha256,'Local candidate browser evidence differs from working sources');
    }
    if(candidate.serverSources) {
      need(keys(candidate.serverSources,['server/nginx.conf','server/site.js','server/bodyless-request.patch'])
        &&/^[0-9a-f]{40}$/.test(candidate.sourceCommit),'Invalid local server source pins');
      for(const [file,sha256] of Object.entries(candidate.serverSources))
        need(hash(immutableSource(candidate.sourceCommit,file))===sha256&&hash(readFileSync(resolve(root,file)))===sha256,
          'Local server source differs from the recorded commit: '+file);
    }
    for(const key of Object.keys(working))need(candidate[key]===working[key].bytes&&candidate[key+'Sha256']===working[key].sha256,'Local candidate evidence is stale');
    need(block(doc,'candidate')===(split?renderSplitCandidate(candidate,config.candidate.page):renderCandidate(candidate,config.candidate.page)),'Local candidate comparison section is stale');
  } else need(!Object.hasOwn(config,'candidate')&&block(doc,'candidate',false)===null,'Remove the local candidate after live publication');
  return split?{liveDate:new Date(pageState.at).toISOString().slice(0,10),measuredDate,localCandidate:changed}
    :{liveDate:overhead.runs.at(-1).measuredAt.slice(0,10),localCandidate:changed};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    need(process.argv.length<=3,'Usage: check-comparison.mjs [POINTER]');
    const result=checkComparison({pointer:process.argv[2]});
    console.log(result.measuredDate?`Verified page is current (${result.liveDate}); transport remains measured ${result.measuredDate}. ${result.localCandidate?'Local candidate is separately labeled.':'Working build matches page evidence.'} Historical gallery remains dated.`
      :`Verified-live comparison is current (${result.liveDate}); ${result.localCandidate?'local candidate is separately labeled':'working build matches live evidence'}. Historical gallery remains dated.`);
  } catch(error) {console.error('Comparison check failed: '+error.message);process.exitCode=1;}
}
