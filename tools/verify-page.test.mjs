// Optional browser regressions: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs
// node --test tools/verify-page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync,symlinkSync,linkSync,copyFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {reflowMatrix} from './measure-reflow.mjs';

const module=process.env.PLAYWRIGHT_MODULE || 'playwright';
let available=true;
try {await import(module);} catch(error) {
 if(process.env.PLAYWRIGHT_MODULE) throw error;
 available=false;
}
const optional={skip:available ? false : 'Install Playwright or set PLAYWRIGHT_MODULE to run browser regressions'};
const verifier=fileURLToPath(new URL('./verify-page.mjs',import.meta.url));
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const anchorOpen=/<a href=("[^"]*"|'[^']*'|[^\s>]+)>/;
const root=fileURLToPath(new URL('../',import.meta.url));
async function compare(t,candidate=page,prepare) {
 const directory=mkdtempSync(join(tmpdir(),'onekb-browser-test-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeFileSync(join(directory,'baseline.html'),page);
 writeFileSync(join(directory,'candidate.html'),candidate);
 const options=prepare?.(directory)||{};
 const result=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[options.verifier||verifier,'--baseline',join(directory,'baseline.html'),'--candidate',join(directory,'candidate.html'),
   '--out',join(directory,'report'),'--case','chromium-1440-light','--playwright-module',options.module||module,...(options.flags||[])],{cwd:root});
  let stdout='',stderr='';
  child.stdout.on('data',data=>stdout+=data);
  child.stderr.on('data',data=>stderr+=data);
  const timeout=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('Browser regression timed out'));},45000);
  child.on('error',error=>{clearTimeout(timeout);reject(error);});
  child.on('close',code=>{clearTimeout(timeout);resolve({code,stdout,stderr,directory});});
 });
 return result;
}

test('the one inline favicon decodes as an octopus at tab sizes',optional,async ()=>{
 const {chromium,webkit}=await import(module);
 for(const engine of [chromium,webkit]) {
  const browser=await engine.launch({headless:true});
  try {
   const tab=await browser.newPage();
   await tab.setContent(page);
   assert.equal(await tab.locator('link').count(),1);
   const icon=tab.locator('link[rel=icon]');
   assert.match(await icon.getAttribute('href'),/^data:image\/svg\+xml,<svg .*<text [^>]+>🐙<\/text><\/svg>$/);
   const marks=await icon.evaluate(async link=>{
    const image=new Image();
    image.src=link.href;
    await image.decode();
    return [16,32].map(size=>{
     const canvas=document.createElement('canvas');
     canvas.width=canvas.height=size;
     const ctx=canvas.getContext('2d');
     ctx.drawImage(image,0,0,size,size);
     return ctx.getImageData(0,0,size,size).data.some((v,i)=>i%4===3 && v>0);
    });
   });
   assert.deepEqual(marks,[true,true],engine.name());
  } finally {await browser.close();}
 }
});

test('all fourteen links remain readable with enlarged text and user spacing',optional,async ()=>{
 const rows=await reflowMatrix([Buffer.from(page)]);
 assert.equal(rows.length,64);
 for(const row of rows) {
  const detail=JSON.stringify(row);
  assert.equal(row.client,row.width,detail);
  assert.equal(row.scroll,row.client,detail);
  assert.equal(row.textFits,true,detail);
  assert.equal(row.readableLinks,14,detail);
 }
});

test('equivalent aliases preserve focused pixels and all fourteen native Enter destinations',optional,async t=>{
 const candidate=page.replace(anchorOpen,'<a href=w>');
 const result=await compare(t,candidate);
 assert.equal(result.code,0,result.stderr);
 const report=JSON.parse(readFileSync(join(result.directory,'report/report.json')));
 assert.equal(report.cases.length,1);
 assert.equal(report.cases[0].identicalAccessibilityAttributes,true);
 assert.equal(report.cases[0].identicalFocusedPixels,14);
 assert.equal(report.cases[0].keyboardEnterDestinations,14);
 assert.equal(report.cases[0].pageLoadRequests,1);
 assert.equal(report.cases[0].keyboardProbeRequests,13);
 assert.equal(report.cases[0].nativeProtocolActivations,1);
 assert.equal(report.cases[0].unexpectedRequests,0);
});

test('canonical host-root URL spellings preserve destinations and native Enter activation',optional,async t=>{
 const candidate=page.replace(anchorOpen,'<a href=https://EUTHENICS.com>').replace(/(href=["']?)mailto:/,'$1MAILTO:');
 assert.notEqual(candidate,page);
 const result=await compare(t,candidate);
 assert.equal(result.code,0,result.stderr);
});

test('unknown direct destinations are rejected before any Enter activation',optional,async t=>{
 const candidate=page.replace(anchorOpen,'<a href=https://example.invalid/>');
 assert.notEqual(candidate,page);
 const result=await compare(t,candidate);
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/Unrecognized direct link/);
});

test('a hidden cross-origin image is rejected without sending its request',optional,async t=>{
 let hits=0;
 const external=createServer((request,response)=>{hits++;response.writeHead(204).end();});
 await new Promise(resolve=>external.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>external.close(resolve)));
 const url=`http://127.0.0.1:${external.address().port}/hidden.gif`;
 const result=await compare(t,page+`<img hidden src="${url}">`);
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/unexpected requests \(blocked before sending\)/);
 assert.equal(hits,0,'An unexpected origin must never be contacted');
});

test('removing keyboard outlines fails even while :focus-visible remains true',optional,async t=>{
 const candidate=page.replace('<main>','<style>a:focus-visible{outline:none}</style><main>');
 const result=await compare(t,candidate);
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/focused appearance changed|focused pixels changed/);
});

test('an inline click blocker is rejected even with the counter present',optional,async t=>{
 const candidate=page.replace(anchorOpen,'<a href=$1 onclick="return false">');
 const result=await compare(t,candidate);
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/unexpected inline event handlers/);
});

test('nonbreaking spaces remain distinct from serialization whitespace',optional,async t=>{
 const result=await compare(t,page.replace('IT Manager','IT&nbsp;Manager'));
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/content or layout changed/);
});

test('changing a link target is rejected before opening a new tab',optional,async t=>{
 const result=await compare(t,page.replace(anchorOpen,'<a href=$1 target=_blank>'));
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/content or layout changed/);
});


test('focused pixel checks catch changes outside the focused anchor styles',optional,async t=>{
 const candidate=page.replace('<main>','<style>body:has(a:focus-visible){opacity:0}</style><main>');
 const result=await compare(t,candidate);
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/focused pixels changed/);
});

test('reports and focused screenshots cannot overwrite either input through aliases',async t=>{
 for(const [name,input,link] of [
  ['report.json','baseline.html',symlinkSync],
  ['chromium-1440-light-baseline.png','candidate.html',linkSync],
  ['chromium-1440-light-candidate-focus-14.png','baseline.html',linkSync],
 ]) {
  const result=await compare(t,page,directory=>{
   mkdirSync(join(directory,'report'));
   link(join(directory,input),join(directory,'report',name));
  });
  assert.notEqual(result.code,0);
  assert.match(result.stderr,/Browser output must not (overwrite an input|be a symbolic link)/);
  assert.equal(readFileSync(join(result.directory,'baseline.html'),'utf8'),page);
  assert.equal(readFileSync(join(result.directory,'candidate.html'),'utf8'),page);
 }
});

test('reports cannot overwrite the verifier or redirect handler through hard links',async t=>{
 for(const input of ['tools/verify-page.mjs','server/site.js']) {
  const result=await compare(t,page,directory=>{
   for(const folder of ['tools','server','report'])mkdirSync(join(directory,folder));
   for(const file of ['tools/verify-page.mjs','server/site.js'])copyFileSync(join(root,file),join(directory,file));
   linkSync(join(directory,input),join(directory,'report/report.json'));
   return {verifier:join(directory,'tools/verify-page.mjs'),module:'missing-browser-module'};
  });
  assert.notEqual(result.code,0);
  assert.match(result.stderr,/Browser output must not overwrite an input or source/);
  assert.deepEqual(readFileSync(join(result.directory,input)),readFileSync(join(root,input)));
  assert.doesNotMatch(result.stderr,/ERR_MODULE_NOT_FOUND/,'Output checks must run before loading browser tools');
 }
});

test('output symlinks, nonfiles, and collisions fail before writing any browser artifact',async t=>{
 for(const kind of ['dangling symlink','regular symlink','directory','hardlink collision']) {
  const result=await compare(t,page,directory=>{
   const output=join(directory,'report');mkdirSync(output);
   const first=join(output,'report.json'),last=join(output,'chromium-1440-light-candidate-focus-14.png');
   if(kind==='dangling symlink')symlinkSync(join(directory,'missing'),last);
   if(kind==='regular symlink') {writeFileSync(join(directory,'sentinel'),'untouched');symlinkSync(join(directory,'sentinel'),last);}
   if(kind==='directory')mkdirSync(last);
   if(kind==='hardlink collision') {writeFileSync(first,'untouched');linkSync(first,last);}
   return {module:'missing-browser-module'};
  });
  assert.notEqual(result.code,0,kind);
  assert.match(result.stderr,/Browser output(?:s)? (?:must not be a symbolic link|must be a regular file|must not alias each other)/);
  assert.doesNotMatch(result.stderr,/ERR_MODULE_NOT_FOUND/);
  assert(!existsSync(join(result.directory,'report/chromium-1440-light-baseline.png')));
  if(kind==='hardlink collision')assert.equal(readFileSync(join(result.directory,'report/report.json'),'utf8'),'untouched');
  if(kind==='regular symlink')assert.equal(readFileSync(join(result.directory,'sentinel'),'utf8'),'untouched');
  if(kind==='dangling symlink')assert(!existsSync(join(result.directory,'missing')));
 }
});


test('semantic attributes reject invisible accessibility regressions',optional,async t=>{
 const cases=[
  ['hidden heading',page.replace('<h1 ','<h1 aria-hidden=true ')],
  ['relabelled link',page.replace(anchorOpen,'<a href=$1 aria-label="Unrelated label">')],
  ['different document language',page.replace(/ lang="en"/,' lang=fr')],
  ['automatic text direction',page.replace('<html ','<html dir=auto ')],
  ['inert heading',page.replace('<h1 ','<h1 inert ')],
 ];
 for(const [name,candidate] of cases) {
  assert.notEqual(candidate,page,name);
  const result=await compare(t,candidate);
  assert.notEqual(result.code,0,name);
  assert.match(result.stderr,/accessibility attributes changed/,name);
 }
});

test('the reflow comparison accepts only the intended accessibility changes',optional,async t=>{
 // Exercise the earlier five-paragraph layout without the later counter.
 const original=page.replace(/<div (?:hidden id=e|id=e hidden)>.*?<\/div>/,'')
  .replace(/<ul [^>]+><li>/,' ').replaceAll('<li>',', ').replace('</ul>','.');
 const old=original.replace(' lang="en"','').replace('word-wrap:anywhere;','').replace('<main>','').replace('</main>','');
 const prepare=directory=>{
  writeFileSync(join(directory,'baseline.html'),old);
  return {flags:['--add-reflow']};
 };
 const approved=await compare(t,original,prepare);
 assert.equal(approved.code,0,approved.stderr);
 for(const [candidate,error] of [
  [original.replace('<main>','<main aria-hidden=true>'),/accessibility attributes changed/],
  [original.replace('word-wrap:anywhere;',''),/content or layout changed/],
  [original.replace('<main>','').replace('</main>',''),/main landmark changed/],
 ]) {
  const rejected=await compare(t,candidate,prepare);
  assert.notEqual(rejected.code,0);
  assert.match(rejected.stderr,error);
 }
});

test('removing a native main landmark cannot pass a pixel comparison',optional,async t=>{
 const candidate=page.replace('<main>','').replace('</main>','');
 assert.notEqual(candidate,page);
 const result=await compare(t,candidate);
 assert.notEqual(result.code,0,result.stderr);
 assert.match(result.stderr,/main landmark changed/);
});

test('harmless metadata reordering preserves accessibility attributes',optional,async t=>{
 const metadata=page.match(/<meta[^>]*>/)?.[0];
 const title=page.match(/<title>[\s\S]*?<\/title>/)?.[0];
 assert(metadata&&title);
 const candidate=page.replace(metadata,'').replace(title,title+metadata);
 assert.notEqual(candidate,page);
 const result=await compare(t,candidate);
 assert.equal(result.code,0,result.stderr);
 const report=JSON.parse(readFileSync(join(result.directory,'report/report.json')));
 assert.equal(report.cases[0].identicalAccessibilityAttributes,true);
});

test('semantic attribute ordering is compared independently of serialization order',optional,async t=>{
 const result=await compare(t,page,directory=>{
  writeFileSync(join(directory,'baseline.html'),page.replace('<h1 ','<h1 role=heading aria-label="Tom Kimberlin" '));
  writeFileSync(join(directory,'candidate.html'),page.replace('<h1 ','<h1 aria-label="Tom Kimberlin" role=heading '));
 });
 assert.equal(result.code,0,result.stderr);
 const report=JSON.parse(readFileSync(join(result.directory,'report/report.json')));
 assert.equal(report.cases[0].identicalAccessibilityAttributes,true);
});


test('accessibility labels remain bound to the same paragraph',optional,async t=>{
 const label=' aria-label="Paragraph label"';
 const paragraphs=[...page.matchAll(/<p>/g)];assert(paragraphs.length>=2);
 const first=paragraphs[0].index,second=paragraphs[1].index;
 const labelled=index=>page.slice(0,index)+'<p'+label+'>'+page.slice(index+3);
 const result=await compare(t,page,directory=>{
  writeFileSync(join(directory,'baseline.html'),labelled(first));
  writeFileSync(join(directory,'candidate.html'),labelled(second));
 });
 assert.notEqual(result.code,0);
 assert.match(result.stderr,/accessibility attributes changed/);
});

async function checkRows(tab){
 const metrics=await tab.evaluate(()=>{
  const rows=[...document.querySelectorAll('main p,main ul')].map(p=>p.getBoundingClientRect());
  const step=parseFloat(getComputedStyle(document.querySelector('p')).lineHeight);
  const button=document.querySelector('button'),box=button.getBoundingClientRect();
  return {step,margins:rows.slice(1).map((r,i)=>r.top-rows[i].bottom),
    heights:rows.map(r=>r.height),height:box.height,offset:box.top-rows.at(-1).top,
    underline:getComputedStyle(button).textDecorationLine};
 });
 assert.equal(metrics.step,27);
 assert.deepEqual(metrics.margins,[18,18,18,18,18,18,18]);
 assert(metrics.heights.every(h=>h%metrics.step===0));
 assert.deepEqual(metrics.heights.slice(-2),[27,27]);
 assert.equal(metrics.height,metrics.step);
 assert.equal(metrics.offset,0);
 assert.equal(metrics.underline,'none');
}

test('counters require navigation data and only a deliberate hello sends a POST',optional,async()=>{
 const {chromium,webkit}=await import(module);
 for(const engine of [chromium,webkit]) {
  const browser=await engine.launch();
  try {
   for(const enabled of [true,false]) {
    const tab=await browser.newPage({javaScriptEnabled:enabled,viewport:{width:320,height:840}});
    let metric,requests=0,posts=0;
    await tab.route('**/*',route=>{
     requests++;
     if(route.request().url()==='https://example.test/hi'){
      assert.equal(route.request().method(),'POST');
      posts++;
      if(posts===3)return route.abort('failed');
      const body=posts===2?'invalid':posts===4?'{"toString":null}':'8';
      return route.fulfill({status:posts===1?503:200,body});
     }
     return route.fulfill({contentType:'text/html',headers:metric?{'Server-Timing':metric}:{},body:page});
    });
    const button=tab.locator('button'),outputs=tab.locator('output');
    for(const [header,values] of [['',null],['other;desc=1',null],['v;desc="<b>1</b>.2"',['<b>1</b>','2']],['other;desc=2, v;desc=123456789.7',['123456789','7']]]) {
     metric=header;
     const before=requests;
     await tab.goto('https://example.test/');
     assert.equal(await button.isVisible(),enabled&&!!values);
     if(enabled&&values)assert((await button.boundingBox()).height>=24);
     if(enabled&&values)assert.deepEqual(await outputs.allTextContents(),values);
     assert.equal(await tab.locator('b').count(),0);
     assert.equal(await tab.locator('a').count(),14);
     assert.equal(requests-before,1);
    }
    assert.deepEqual(await tab.locator('main > ul > li > a:only-child').allTextContents(),[
     'Algorithmic Garden','Dodgecrate','Input Rate for Decky','Intune Device Workbench',
     'RDR1 Reticle Customization','Save Image As','Stremio Enhanced'
    ]);
    assert.equal(posts,0);
    if(enabled){
     for(const width of [768,320]){
      await tab.setViewportSize({width,height:840});
      await checkRows(tab);
     }
     await tab.keyboard.press('Tab');
     await button.focus();
     assert(await button.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'));
     for(let i=1;i<=4;i++){
      await button.press('Enter');
      await tab.waitForFunction(()=>s.textContent==='Try again'&&!s.disabled);
      await checkRows(tab);
      assert.equal(posts,i);
      assert.equal(await outputs.last().textContent(),'7');
     }
     await button.evaluate(b=>{b.click();b.click();});
     await tab.waitForFunction(()=>s.textContent==='Hi back!'&&s.disabled);
     assert.deepEqual(await outputs.allTextContents(),['123456789','8']);
     await checkRows(tab);
     assert.equal(posts,5);
    }
    await tab.close();
   }
  } finally {await browser.close();}
 }
});
