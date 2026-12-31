import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync,existsSync,symlinkSync,linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {gzipSync,brotliCompressSync} from 'node:zlib';

const optimizer=readFileSync(new URL('../optimize.mjs',import.meta.url));
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
// Exercise multiple serializations even when the source already beats the
// stock gzip encoder's search. The build checks the actual encoded files.
const searchLimit=['--gzip-limit',String(gzipSync(page,{level:9}).length+32)];
const anchorPattern=/<a href=(?:"([^"]*)"|'([^']*)'|([^\s>]+))>/g;
function withHrefs(hrefs,html=page) {
 let index=0;
 const changed=html.replace(anchorPattern,()=>'<a href='+hrefs[index++] +'>');
 assert.equal(index,14,'fixture must replace every real site anchor');
 assert.equal(hrefs.length,14);
 return changed;
}
const fullHrefs=[
 'https://example.test/work', 'https://example.test/paste/', 'https://example.test/node/',
 'https://example.test/project-one', 'https://example.test/project-two',
 'https://example.test/project-three', 'https://example.test/project-four',
 'https://example.test/project-five', 'https://example.test/project-six', 'https://example.test/project-seven', 'https://1kb.club/',
 'https://example.test/source', 'https://example.test/profile', 'mailto:person@example.test'
];
const logicalHrefs=html=>[...html.matchAll(anchorPattern)].map(([,a,b,d])=>(a??b??d)
 .replace(/&(?:amp|quot|apos|gt|lt|rsquo|CloseCurlyQuote);|&#(?:[0-9]+|x[0-9a-f]+);/gi,reference=>{
  const named={'&amp;':'&','&quot;':'"','&apos;':"'",'&gt;':'>','&lt;':'<','&rsquo;':'\u2019','&CloseCurlyQuote;':'\u2019'};
  if(Object.hasOwn(named,reference)) return named[reference];
  return String.fromCodePoint(Number(reference[2].toLowerCase() === 'x' ? '0'+reference.slice(2,-1) : reference.slice(2,-1)));
 }));
function fixture(t,html=page) {
 const directory=mkdtempSync(join(tmpdir(),'onekb-serialization-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeFileSync(join(directory,'optimize.mjs'),optimizer);
 writeFileSync(join(directory,'index.html'),html);
 // This is the actual build report shape when a saved Brotli candidate wins.
 writeFileSync(join(directory,'build-report.json'),JSON.stringify({brotliParams:null}));
 return directory;
}
function run(directory,...args) {
 return spawnSync(process.execPath,['optimize.mjs',...args],{cwd:directory,encoding:'utf8'});
}
const report=(directory,output='optimization')=>JSON.parse(readFileSync(join(directory,output,'search.json')));

test('zero attempts handles precompressed build parameters and preserves the source',t=>{
 const directory=fixture(t);
 const result=run(directory,'--attempts','0');
 assert.equal(result.status,0,result.stderr);
 assert.equal(readFileSync(join(directory,'optimization/candidate.html'),'utf8'),page);
 assert.equal(readFileSync(join(directory,'index.html'),'utf8'),page);
 assert.equal(report(directory).measured,0);
 assert.equal(report(directory).sourceSeeded,true);
 assert.equal(report(directory).best.gzip,gzipSync(Buffer.from(page),{level:9}).length);
});

test('the same seed and attempt count reproduce the candidate and measurements',t=>{
 const directory=fixture(t);
 for(const output of ['a','b']) {
  const result=run(directory,'--seed','42','--attempts','100','--output',output);
  assert.equal(result.status,0,result.stderr);
 }
 assert.deepEqual(readFileSync(join(directory,'a/candidate.html')),readFileSync(join(directory,'b/candidate.html')));
 assert.deepEqual(report(directory,'a'),report(directory,'b'));
 assert(report(directory,'a').measured>0);
 assert(report(directory,'a').best.gzip<=report(directory,'a').gzipLimit);
});

test('search candidates preserve fixed dimensions and parent-relative heading under font enlargement',t=>{
 const list=source=>source.match(/<p>My projects:.*?<\/ul>/)[0].replace(anchorPattern,'<a>');
 for(const seed of ['42','129811']) {
  const directory=fixture(t);
  const result=run(directory,'--seed',seed,'--attempts','1000',...searchLimit);
  assert.equal(result.status,0,result.stderr);
  const candidates=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
  assert(candidates.length>1,'exercise generated serializations');
  for(const {html} of candidates) {
   const css=html.match(/<html style=(?:"([^"]*)"|'([^']*)') lang="en">/)?.slice(1).find(Boolean);
   assert(css,'English must stay declared on the root');
   assert(css.split(';').some(value=>['word-wrap:anywhere','overflow-wrap:anywhere'].includes(value)));
   assert.equal(html.split('<main>').length,2);
   assert(html.indexOf('<main>')<html.indexOf('<h1 '));
   assert(html.endsWith('</main>'));
   assert.equal(list(html),list(page));
   assert.doesNotMatch(html,/<\/ul>\s*<\/p>/);
   assert(css.split(';').includes('padding:18px'),'padding must not scale with a font override');
   assert(css.split(';').includes('max-width:540px'),'column width must not scale with a font override');
   const heading=html.match(/<h1 style=(?:"font-size:([^"]+)"|'font-size:([^']+)'|font-size:([^ >]+))>/)?.slice(1).find(Boolean);
   assert(['150%','1.5em'].includes(heading),'heading must follow its parent font size');
  }
 }
});

test('unrecognized language, landmark or reflow changes stop the serializer',t=>{
 for(const changed of [
  page.replace('lang="en"','lang="fr"'),page.replace('<main>',''),page.replace('</main>',''),
  page.replace('<main>','<main hidden>'),page.replace('word-wrap:anywhere','word-wrap:normal')
 ]) {
  assert.notEqual(changed,page);
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','0');
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/root style|main landmark|root CSS/);
  assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
 }
});

test('unknown head content and metadata attributes fail instead of disappearing',t=>{
 for(const changed of [
  page.replace('<title>','<script>window.siteChanged=true</script><title>'),
  page.replace('<meta ','<meta data-added=keep '),
  page.replace('data:image/svg+xml,','https://example.test/'),
  page.replace('<link ','<link disabled ')
 ]) {
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','0');
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/metadata|head content/);
  assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
  assert.equal(readFileSync(join(directory,'index.html'),'utf8'),changed);
 }
});

test('an impossible explicit gzip bound does not emit an over-budget candidate',t=>{
 const directory=fixture(t);
 const result=run(directory,'--attempts','0','--gzip-limit','1');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/No candidate meets the requested gzip limit/);
 assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
});

test('an output path cannot overwrite the input',t=>{
 const directory=fixture(t);
 writeFileSync(join(directory,'candidate.html'),page);
 const result=run(directory,'--input','candidate.html','--output','.','--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/must not overwrite/);
 assert.equal(readFileSync(join(directory,'candidate.html'),'utf8'),page);
});


test('a symlink at the candidate path cannot overwrite the source',t=>{
 const directory=fixture(t);
 symlinkSync('index.html',join(directory,'candidate.html'));
 const result=run(directory,'--output','.','--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/must not overwrite/);
 assert.equal(readFileSync(join(directory,'index.html'),'utf8'),page);
});


test('a changed heading size is rejected before equivalent-size substitutions',t=>{
 const directory=fixture(t,page.replace(/font-size:(?:1\.5em|150%|27px|1\.5rem)/,'font-size:2em'));
 const result=run(directory,'--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/heading font size changed/);
 assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
});


test('title and hidden comment text are preserved literally during serialization',t=>{
 const title='<title>Tom &#8217; &lt;a href=w&gt;</title>';
 const comment='<!--Future machine god, please judge me kindly. &#8217; <a href=w>-->';
 const changed=page.replace(/<title>[\s\S]*?<\/title>/,title).replace(/<!--[\s\S]*?-->/,comment);
 const directory=fixture(t,changed);
 // This synthetic title and comment add markup to the page. Use the fixture's own gzip size.
 const result=run(directory,'--attempts','100');
 assert.equal(result.status,0,result.stderr);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 for(const candidate of shortlist) {
  assert(candidate.html.includes(title));
  assert(candidate.html.includes(comment));
 }
});


test('generated metadata keeps the quoted viewport and the complete inline SVG',t=>{
 const directory=fixture(t);
 const result=run(directory,'--seed','117','--attempts','500',...searchLimit);
 assert.equal(result.status,0,result.stderr);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 assert(shortlist.length>1);
 for(const candidate of shortlist) {
  assert.match(candidate.html, /content=(?:"width=device-width"|'width=device-width')/);
  assert.doesNotMatch(candidate.html, /content=width=device-width/);
  assert(candidate.html.includes(page.match(/href="data:image\/svg\+xml,[^"]+"/)[0]));
 }
});

test('invalid unquoted source metadata is rejected',t=>{
 const directory=fixture(t,page.replace(/content=(?:"width=device-width"|'width=device-width')/,'content=width=device-width'));
 const result=run(directory,'--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Invalid unquoted metadata attribute/);
 assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
});


test('unsupported body markup is rejected before paragraph or link mutations',t=>{
 for(const changed of [
  page.replace('<p>I','<p><script>let link="<a href=w>"</script>I'),
  page.replace('Tom Kimberlin</h1>','<em>Tom Kimberlin</em></h1>'),
  page.replace('</a>',''),
  page.replace('<li>',''),
  page.replace('<li>','<li hidden>'),
  page.replace('</ul>','</ul></p>'),
  page.replace('Dodgecrate</a>','<em>Dodgecrate</em></a>'),
  page.replace(anchorPattern,tag=>tag+'<a href=b>')
 ]) {
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','0');
  assert.notEqual(result.status,0);
  assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
  assert.equal(readFileSync(join(directory,'index.html'),'utf8'),changed);
 }
});

test('continuation seeds the source quote, declaration, tag and whitespace choices',t=>{
 const varied=page
  .replace('margin:auto;color-scheme:light dark','color-scheme:light dark;margin:auto')
  .replace('name="viewport"','name=viewport')
  .replace('rel=icon','rel="icon"')
  .replace(/<h1 style="font-size:(?:27px|1.5em)">/,'<h1 style=font-size:1.5em>')
  .replace('</h1><p>','</h1>\n<p>')
  .replace('. <p>','.</p>\n<p>');
 const directory=fixture(t,varied);
 const result=run(directory,'--attempts','0');
 assert.equal(result.status,0,result.stderr);
 assert.equal(report(directory).sourceSeeded,true);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 assert.equal(shortlist[0].html,varied);
});


test('invalid UTF-8 cannot be silently changed into replacement characters',t=>{
 const changed=Buffer.concat([Buffer.from(page.replace('<p>I','<p>')),Buffer.from([0xff])]);
 const directory=fixture(t,changed);
 const result=run(directory,'--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Source must be valid UTF-8/);
 assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
 assert.deepEqual(readFileSync(join(directory,'index.html')),changed);
});


test('a missing doctype is rejected before a standards-mode serialization is generated',t=>{
 const directory=fixture(t,page.replace(/<!doctype html>/i,''));
 const result=run(directory,'--attempts','0');
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Expected an HTML5 doctype/);
 assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
});

test('a saved Brotli stream with trailing data is not credited as an exact candidate',t=>{
 const directory=fixture(t);
 mkdirSync(join(directory,'compression'));
 const compressed=brotliCompressSync(Buffer.from(page));
 writeFileSync(join(directory,'compression/index.html.br'),compressed);
 let result=run(directory,'--attempts','0');
 assert.equal(result.status,0,result.stderr);
 assert.equal(report(directory).baseline.installedBrotli,compressed.length);
 writeFileSync(join(directory,'compression/index.html.br'),Buffer.concat([compressed,Buffer.from([0])]));
 result=run(directory,'--attempts','0');
 assert.equal(result.status,0,result.stderr);
 assert.equal(report(directory).baseline.installedBrotli,null);
 assert.equal(report(directory).best.brotliSource,'node:zlib');
});


test('report paths cannot alias the source through symlinks or hardlinks',t=>{
 for(const name of ['search.json','shortlist.json']) for(const link of [symlinkSync,linkSync]) {
  const directory=fixture(t);
  link(join(directory,'index.html'),join(directory,name));
  const result=run(directory,'--output','.','--attempts','0');
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/must not overwrite the input/);
  assert.equal(readFileSync(join(directory,'index.html'),'utf8'),page);
  assert.equal(existsSync(join(directory,'candidate.html')),false);
 }
});

test('serializer outputs cannot overwrite its script, handler, report or saved encoding',t=>{
 for(const input of ['optimize.mjs','server/site.js','build-report.json','compression/index.html.br'])
 for(const link of [symlinkSync,linkSync]) {
  const directory=fixture(t);
  mkdirSync(join(directory,'server'));
  mkdirSync(join(directory,'compression'));
  writeFileSync(join(directory,'server/site.js'),"const redirects={'/w':'same','/e':'same'};");
  writeFileSync(join(directory,'compression/index.html.br'),brotliCompressSync(Buffer.from(page)));
  const before=readFileSync(join(directory,input));
  link(join(directory,input),join(directory,'candidate.html'));
  const result=run(directory,'--output','.','--attempts','0');
  assert.notEqual(result.status,0,input);
  assert.match(result.stderr,/must not overwrite/);
  assert.deepEqual(readFileSync(join(directory,input)),before);
  assert.equal(existsSync(join(directory,'search.json')),false);
 }
});

test('serializer output files must not alias each other, including dangling symlinks',t=>{
 for(const link of [symlinkSync,linkSync]) {
  const directory=fixture(t);
  const candidate=join(directory,'candidate.html');
  if(link===linkSync)writeFileSync(candidate,'previous candidate');
  link(candidate,join(directory,'search.json'));
  const result=run(directory,'--output','.','--attempts','0');
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/must not overwrite/);
  assert.equal(existsSync(join(directory,'shortlist.json')),false);
  if(link===linkSync)assert.equal(readFileSync(candidate,'utf8'),'previous candidate');
  else assert.equal(existsSync(candidate),false);
 }
});


test('literal Unicode cannot enter a serialization served without an HTTP/1–2 charset',t=>{
 for(const added of ['Café','I’m','nonbreaking\u00a0space','\ufeffBOM']) {
  const changed=page.replace('IT Manager',added);
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','0');
  assert.notEqual(result.status,0,added);
  assert.match(result.stderr,/source must be ASCII; use character references/);
  assert.equal(existsSync(join(directory,'optimization')),false);
  assert.equal(readFileSync(join(directory,'index.html'),'utf8'),changed);
 }
});

test('non-HTML controls cannot be mistaken for removable paragraph whitespace',t=>{
 for(const byte of [0,11,27,127]) {
  const changed=page.replace(/<\/a>\.[\t\n\f\r ]*(?=<p>)/,boundary=>boundary+String.fromCharCode(byte));
  assert.notEqual(changed,page,'control fixture must alter a real paragraph boundary');
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','100');
  assert.notEqual(result.status,0,String(byte));
  assert.match(result.stderr,/non-HTML control characters/);
  assert.equal(existsSync(join(directory,'optimization')),false);
 }
});

test('Unicode character references remain intact across all retained serializations',t=>{
 const added='Caf&#233; &nbsp; &#160; &#x1f600; Manager';
 const directory=fixture(t,page.replace('IT Manager',added));
 const result=run(directory,'--attempts','100');
 assert.equal(result.status,0,result.stderr);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 assert(shortlist.length>0);
 for(const candidate of shortlist) assert(candidate.html.includes(added));
});


test('full HTTPS and mailto hrefs seed a zero-attempt search without source changes',t=>{
 const fullPage=withHrefs(fullHrefs.map((href,i)=>i%3===0 ? '"'+href+'"' : i%3===1 ? "'"+href+"'" : href));
 const directory=fixture(t,fullPage);
 const result=run(directory,'--attempts','0');
 assert.equal(result.status,0,result.stderr);
 assert.equal(report(directory).sourceSeeded,true);
 assert.equal(readFileSync(join(directory,'optimization/candidate.html'),'utf8'),fullPage);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 assert.equal(shortlist[0].html,fullPage);
 assert.deepEqual(logicalHrefs(shortlist[0].html),fullHrefs);
});

test('deterministic full-URL searches retain destinations and quote query equals',t=>{
 const destinations=[...fullHrefs];
 destinations[0]='https://example.test/?one=1&two=2';
 const fullPage=withHrefs(destinations.map((href,i)=>i===0 ? '"'+href+'"' : href));
 const directory=fixture(t,fullPage);
 mkdirSync(join(directory,'server'));
 // A coincidental path suffix or URL fragment never becomes a one-letter alias.
 writeFileSync(join(directory,'server/site.js'),"const redirects={'/w':'same','/e':'same','/k':'club','/o':'club'};");
 for(const output of ['full-a','full-b']) {
  const result=run(directory,'--seed','117','--attempts','300',...searchLimit,'--output',output);
  assert.equal(result.status,0,result.stderr);
 }
 assert.deepEqual(readFileSync(join(directory,'full-a/candidate.html')),readFileSync(join(directory,'full-b/candidate.html')));
 assert.deepEqual(report(directory,'full-a'),report(directory,'full-b'));
 const shortlist=JSON.parse(readFileSync(join(directory,'full-a/shortlist.json')));
 assert(shortlist.length>1);
 for(const candidate of shortlist) {
  assert.deepEqual(logicalHrefs(candidate.html),destinations);
  assert.match(candidate.html,/<a href=(?:"https:\/\/example\.test\/\?one=1&two=2"|'https:\/\/example\.test\/\?one=1&two=2')>/);
  assert(candidate.html.includes('>1 KB website</a>'));
 }
});

test('requotes preserve raw URL entities and both literal quote characters',t=>{
 const hrefs=[...fullHrefs];
 hrefs[0]=`'https://example.test/?a="b"&amp;literal=&amp;quot;&rsquo;'`;
 hrefs[1]=`"https://example.test/?a='b'&amp;c=&#39;"`;
 hrefs[2]=`'https://example.test/?tag=<p>&gt;&amp;e=&#x2019;'`;
 const expected=[...fullHrefs];
 expected[0]='https://example.test/?a="b"&literal=&quot;\u2019';
 expected[1]="https://example.test/?a='b'&c='";
 expected[2]='https://example.test/?tag=<p>>&e=\u2019';
 const fullPage=withHrefs(hrefs);
 const directory=fixture(t,fullPage);
 let result=run(directory,'--attempts','0','--output','zero');
 assert.equal(result.status,0,result.stderr);
 assert.equal(report(directory,'zero').sourceSeeded,true);
 assert.equal(readFileSync(join(directory,'zero/candidate.html'),'utf8'),fullPage);
 // Measure the longer synthetic URLs against the fixture's own gzip size.
 result=run(directory,'--seed','42','--attempts','500');
 assert.equal(result.status,0,result.stderr);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 assert(shortlist.length>1);
 const forms=new Set();
 for(const candidate of shortlist) {
  assert.deepEqual(logicalHrefs(candidate.html),expected);
  assert(candidate.html.includes('&amp;literal=&amp;quot;&rsquo;'));
  assert(candidate.html.includes('&amp;e=&#x2019;'));
  forms.add([...candidate.html.matchAll(anchorPattern)][0][0]);
 }
 assert(forms.size>1,'the retained candidates must exercise URL requoting');
});

test('invalid unquoted hrefs and unsupported or repeated anchor attributes fail closed',t=>{
 const fullPage=withHrefs(fullHrefs);
 for(const opening of [
  '<a href=https://example.test/?q=1>',
  '<a href=https://example.test/`bad>',
  '<a href="https://example.test/" href="https://other.test/">',
  '<a href="https://example.test/" rel=noreferrer>',
  '<a href="https://example.test/" download>'
 ]) {
  const changed=fullPage.replace(anchorPattern,()=>opening);
  assert.notEqual(changed,fullPage);
  const directory=fixture(t,changed);
  const result=run(directory,'--attempts','0');
  assert.notEqual(result.status,0,opening);
  assert.match(result.stderr,/anchor attribute|fourteen links/);
  assert.equal(existsSync(join(directory,'optimization/candidate.html')),false);
  assert.equal(readFileSync(join(directory,'index.html'),'utf8'),changed);
 }
});

test('only actual one-letter hrefs may use verified equivalent aliases',t=>{
 const hrefs=[...fullHrefs];
 hrefs[0]='w';
 hrefs[1]='https://example.test/w';
 hrefs[2]='constructor';
 hrefs[3]='toString';
 hrefs[4]='__proto__';
 const fullPage=withHrefs(hrefs);
 const directory=fixture(t,fullPage);
 mkdirSync(join(directory,'server'));
 writeFileSync(join(directory,'server/site.js'),"const redirects={'/w':'same','/e':'same'};");
 const result=run(directory,'--seed','117','--attempts','300',...searchLimit);
 assert.equal(result.status,0,result.stderr);
 const shortlist=JSON.parse(readFileSync(join(directory,'optimization/shortlist.json')));
 const used=new Set();
 for(const candidate of shortlist) {
  const destinations=logicalHrefs(candidate.html);
  assert(['w','e'].includes(destinations[0]));
  used.add(destinations[0]);
  assert.deepEqual(destinations.slice(1),hrefs.slice(1));
 }
 assert.deepEqual([...used].sort(),['e','w']);
});
