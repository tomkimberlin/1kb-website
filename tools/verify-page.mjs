// Compare equivalent HTML in real browsers. Requires Playwright and its browsers.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdirSync, statSync, lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {resolve, join} from 'node:path';
import {parseArgs} from 'node:util';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';

const {values} = parseArgs({options: {
  baseline: {type: 'string'}, candidate: {type: 'string', default: 'index.html'},
  out: {type: 'string', default: 'optimization/browser'},
  'playwright-module': {type: 'string', default: 'playwright'},
  // A single existing matrix case keeps adversarial regression fixtures focused.
  case: {type: 'string'},
  // Compare the original page directly with the intentional accessibility update.
  'input-rate': {type: 'boolean', default: false},
  'octopus': {type: 'boolean', default: false},
  'compact-counter': {type: 'boolean', default: false},
  'regular-button': {type: 'boolean', default: false},
  'even-lines': {type: 'boolean', default: false},
  'add-hi': {type: 'boolean', default: false},
  'add-counter': {type: 'boolean', default: false},
  'list-projects': {type: 'boolean', default: false},
  'add-garden': {type: 'boolean', default: false},
  'update-projects': {type: 'boolean', default: false},
  'add-reflow': {type: 'boolean', default: false},
}});
assert(values.baseline, 'Usage: node tools/verify-page.mjs --baseline ORIGINAL.html [--candidate index.html]');
const matrix=['chromium','webkit'].flatMap(engine=>[320,402,768,1440].flatMap(width=>['light','dark'].map(theme=>({engine,width,theme,name:`${engine}-${width}-${theme}`}))));
assert(!values.case || matrix.some(entry=>entry.name===values.case),'Unknown browser matrix case: '+values.case);
const selected=values.case ? matrix.filter(entry=>entry.name===values.case) : matrix;
const upgrade=values['add-reflow'];
const sources=Object.fromEntries(['baseline','candidate'].map(name=>[name,readFileSync(values[name])]));
// Render the prior document with only the approved project paragraph replaced.
const baselineInput=sources.baseline;
const updateProjects=values['update-projects'];
if(updateProjects) {
  const oldProjects='<p>My open-source projects: <a href=https://github.com/tomkimberlin/Intune-Device-Workbench>Intune Device Workbench</a> and <a href=https://github.com/tomkimberlin/Save-Image-As>Save Image As</a>.';
  const projects=[
    ['intune-device-workbench','Intune Device Workbench'],
    ['save-image-as','Save Image As'],
    ['rdr1-reticle-customization','RDR1 Reticle Customization'],
    ['stremio-enhanced','Stremio Enhanced'],
  ].map(([repo,label])=>`<a href=https://github.com/tomkimberlin/${repo}>${label}</a>`);
  const paragraph='<p>My projects: '+projects.slice(0,-1).join(', ')+', and '+projects.at(-1)+'.';
  assert(baselineInput.includes(oldProjects),'Expected the original two-project paragraph');
  sources.baseline=Buffer.from(baselineInput.toString().replace(oldProjects,paragraph));
}
if(values['add-garden']) {
  const previous=', and <a href=https://github.com/tomkimberlin/stremio-enhanced>Stremio Enhanced</a>.';
  assert(!updateProjects && baselineInput.includes(previous),'Expected the four-project page');
  sources.baseline=Buffer.from(baselineInput.toString().replace(previous,', <a href=https://github.com/tomkimberlin/stremio-enhanced>Stremio Enhanced</a>, and <a href=https://tomkimberlin.github.io/algorithmic-garden/>Algorithmic Garden</a>.'));
}
if(values['list-projects']) {
  assert(sources.baseline===baselineInput && !upgrade);
  const start='<p>My projects:';
  const previous=baselineInput.toString().match(/<p>My projects: .*?(?=<p>This is)/)?.[0];
  const links=previous?.match(/<a href=[^>]+>[^<]+<\/a>/g);
  assert.equal(links?.length,5,'Expected the previous five-project paragraph');
  links.push('<a href=https://dodgecrate.com/>Dodgecrate</a>');
  const label=link=>link.split('>')[1];
  links.sort((a,b)=>label(a).localeCompare(label(b),'en'));
  const list='<ul style=padding-left:1em>'+links.map(link=>'<li>'+link).join('')+'</ul>';
  sources.baseline=Buffer.from(baselineInput.toString().replace(previous,start+list));
}
const counter=`<p hidden id=e>Page views: <output id=a></output><br>Hellos: <output id=b></output> <button style=font:inherit id=s>Say hi!</button><script>for(let m of performance.getEntriesByType('navigation')[0]?.serverTiming||[])if(m.name=='v'){[a.value,b.value]=m.description.split('.');e.hidden=0;s.onclick=async()=>{s.disabled=1;try{let r=await fetch('/hi',{method:'POST'});if(!r.ok)throw 0;b.value=await r.json();s.innerText='Hi back!'}catch{s.disabled=0;s.innerText='Try again'}}}</script>`;
const views=`<p><script>for(let m of performance.getEntriesByType('navigation')[0]?.serverTiming||[])if(m.name=='views')document.currentScript.before('Page views: '+m.description)</script>`;
if(values['add-counter']) {
  assert(!upgrade&&!updateProjects&&!values['add-garden']&&!baselineInput.includes('<script'));
  sources.baseline=Buffer.from(baselineInput.toString().replace('</main>',views+'</main>'));
}
if(values['add-hi']) {
  assert(!upgrade&&!updateProjects&&!values['add-garden']&&!values['add-counter']&&baselineInput.includes(views));
  sources.baseline=Buffer.from(baselineInput.toString().replace(views,counter));
}
const styledCounter=counter.replace(' <button style=font:inherit id=s>',' &middot; <button id=s>');
const style='<style>:enabled{cursor:pointer;text-decoration:underline;color:LinkText}button{all:unset;outline:revert}h1{line-height:1.2}p,h1{margin:0}</style>';
if(values['even-lines']) {
  assert(!upgrade&&!updateProjects&&!values['add-garden']&&!values['add-counter']&&!values['add-hi']&&baselineInput.includes(counter));
  sources.baseline=Buffer.from(baselineInput.toString()
    .replace('DOCTYPE','doctype').replace('rel="icon"','rel=icon')
    .replace('href="https://euthenics.com"','href=https://euthenics.com')
    .replace('href="mailto:tomkimberlin@gmail.com"','href=mailto:tomkimberlin@gmail.com')
    .replace('<main>',style+'<main>').replace(counter,styledCounter));
}
const regularCounter=counter.replace('<p hidden id=e>','<div hidden id=e><p>').replace('<br>','<p>')
  .replace('style=font:inherit','style=height:1.5em;font:inherit;line-height:1;vertical-align:top')+'</div>';
if(values['regular-button']) {
  assert(!upgrade&&!updateProjects&&!values['add-garden']&&!values['add-counter']&&!values['add-hi']&&!values['even-lines']);
  assert(baselineInput.includes(styledCounter)&&baselineInput.includes(style));
  sources.baseline=Buffer.from(baselineInput.toString().replace(style,'')
    .replace('<!doctype','<!DOCTYPE').replace('rel=icon','rel="icon"')
    .replace('href=https://euthenics.com','href="https://euthenics.com"')
    .replace('href=mailto:tomkimberlin@gmail.com','href="mailto:tomkimberlin@gmail.com"')
    .replace(styledCounter,regularCounter));
}
// For the transfer-only update render both sources as served. Require
// the exact reviewed script on each side before comparing their pixels.
const compactCounter=`<div id=e hidden><p>Page views: <output id=a></output><p>Hellos: <output id=b></output> <button style=font:inherit;height:1.5em;vertical-align:top;line-height:1 id=s>Say hi!</button><script>performance.getEntriesByType("navigation")[0]?.serverTiming?.forEach(r=>r.name=="v"&&(s.onclick=r=>(s.disabled=1,fetch("/hi",{method:"POST"}).then(r=>r.ok?r.json():Promise.reject()).then(r=>(s.textContent="Hi back!",b.value=r)).catch(r=>(s.disabled=0,s.textContent="Try again"))),e.hidden=0,[a.value,b.value]=r.description.split(".")))</script></div>`;
const octopusCounter=`<div id=e hidden><p>Page views: <output id=a></output><p>Hellos: <output id=b></output> <button style="vertical-align:top;font:1em/1 serif;height:1.5em" id=s>Say hi!</button><script>performance.getEntries().some(o=>o.serverTiming?.some(o=>o.name=="v"&&(s.onclick=o=>(s.disabled=1,fetch("/hi",{method:"post"}).then(o=>(o.ok&&o).json()).then(o=>(b.value=o,s.textContent="Hi back!")).catch(o=>(s.disabled=0,s.textContent="Try again"))),e.hidden=0,[a.value,b.value]=o.description.split("."))))</script></div>`;
const octopusIcon="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>\ud83d\udc19</text></svg>";
const octopus=sources.baseline.includes(octopusCounter);
const compact=sources.baseline.includes(compactCounter);
if(values.octopus) {
  assert(compact && sources.baseline===baselineInput && !upgrade,'Expected the previous compact counter');
  assert(sources.candidate.includes(octopusCounter),'Expected the new counter');
}
const regular=sources.baseline.includes(regularCounter);
if(values['compact-counter']) {
  assert(regular && sources.baseline===baselineInput && !upgrade,'Expected the previous native button');
  assert(sources.candidate.includes(compactCounter),'Expected the compact counter');
}
const styled=sources.baseline.includes(styledCounter);
const inputCounter=`<div hidden id=e><p>Page views: <output id=a></output><p>Hellos: <output id=b></output> <button style="font:1em/1 serif;vertical-align:top;height:1.5em" id=s>Say hi!</button><script>performance.getEntries().some(i=>i.serverTiming?.some(i=>i.name=="v"&&(s.onclick=i=>(s.disabled=1,fetch("/hi",{method:"post"}).then(i=>(i.ok&&i).json()).then(i=>(b.value=i,s.textContent="Hi back!")).catch(i=>(s.disabled=0,s.textContent="Try again"))),e.hidden=0,[a.value,b.value]=i.description.split("."))))</script></div>`;
const inputIcon="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><text y='16'>🐙</text></svg>";
const addInput=values['input-rate'];
const hasInput=sources.baseline.includes(inputCounter);
if(addInput) {
  assert(octopus && sources.baseline===baselineInput && !upgrade,'Expected the six-project page');
  const marker='<li><a href=https://github.com/tomkimberlin/intune-device-workbench>';
  assert(baselineInput.includes(marker) && !baselineInput.includes('decky-input-rate'));
  sources.baseline=Buffer.from(baselineInput.toString()
    .replace(marker,'<li><a href=https://github.com/tomkimberlin/decky-input-rate>Input Rate for Decky</a>'+marker)
    .replace('Check out the <a href=https://github.com/tomkimberlin/1kb-website>details and source code','<a href=https://github.com/tomkimberlin/1kb-website>Source code')
    .replace('<p>Email me at <a href=mailto:','<p><a href=mailto:')
    .replace('tomkimberlin@gmail.com</a>.','tomkimberlin@gmail.com</a>'));
}
const hasHi=hasInput||octopus||compact||regular||styled||sources.baseline.includes(counter);
const hasCounter=hasHi||sources.baseline.includes(views);
const linkCount=[...sources.baseline.toString().matchAll(/<a\s+href=/gi)].length;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const output=resolve(values.out);
const verifierPath=fileURLToPath(import.meta.url);
const handlerPath=fileURLToPath(new URL('../server/site.js',import.meta.url));
const protectedPaths=new Set([values.baseline,values.candidate,verifierPath,handlerPath].map(path=>resolve(path)));
const inode=stat=>`${stat.dev}:${stat.ino}`;
const protectedInodes=new Set([...protectedPaths].map(path=>inode(statSync(path))));
const outputInodes=new Set();
const outputNames=['report.json',...selected.flatMap(({name})=>['baseline','candidate'].flatMap(version=>[
 `${name}-${version}.png`,...Array.from({length:linkCount},(_,index)=>`${name}-${version}-focus-${index+1}.png`)]))];
for(const name of outputNames) {
 const path=join(output,name);
 const stat=lstatSync(path,{throwIfNoEntry:false});
 if(stat?.isSymbolicLink())throw Error('Browser output must not be a symbolic link: '+name);
 if(stat&&!stat.isFile())throw Error('Browser output must be a regular file: '+name);
 if(protectedPaths.has(path)||stat&&protectedInodes.has(inode(stat)))
  throw Error('Browser output must not overwrite an input or source: '+name);
 if(stat) {
  const key=inode(stat);
  if(outputInodes.has(key))throw Error('Browser outputs must not alias each other: '+name);
  outputInodes.add(key);
 }
}
mkdirSync(output,{recursive:true});
const verifierSha256=sha256(readFileSync(new URL(import.meta.url)));


// Resolve aliases through the actual handler, including each Enter probe below.
const handlerSource=readFileSync(new URL('../server/site.js',import.meta.url));
const handlerSha256=sha256(handlerSource);
const code=handlerSource.toString('utf8')
 .replace(/export default (\{[^}]+\});/, '($1);');
// Short-link redirects must not require filesystem access or page data.
const handler=runInNewContext(code,{});
const directDestinations=new Set([...handlerSource.toString('utf8').matchAll(/'\/[a-z]':'([^']*)'/g)].map(match=>match[1]));
directDestinations.add('https://github.com/tomkimberlin/intune-device-workbench');
directDestinations.add('https://github.com/tomkimberlin/save-image-as');
directDestinations.add('https://github.com/tomkimberlin/rdr1-reticle-customization');
directDestinations.add('https://github.com/tomkimberlin/stremio-enhanced');
directDestinations.add('https://tomkimberlin.github.io/algorithmic-garden/');
directDestinations.add('https://dodgecrate.com/');
directDestinations.add('https://github.com/tomkimberlin/decky-input-rate');
function destination(href) {
 if(/^[a-z]$/.test(href)) {
  const request={method:'GET',uri:'/'+href,variables:{scheme:'https',host:'tomkimberlin.com'},headersOut:{},sendHeader(){},finish(){}};
  handler.serve(request);
  assert.equal(request.status,301,'Unrecognized short link: '+href);
  return request.headersOut.Location;
 }
 const url=new URL(href);
 assert(directDestinations.has(url.href),'Unrecognized direct link: '+href);
 assert(['https:','mailto:'].includes(url.protocol),'Unsupported direct link protocol');
 return url.href;
}

let serverRequests=[];
const server=createServer((request,response)=>{
 serverRequests.push(request.url);
 const url=new URL(request.url,'http://localhost');
 const source=sources[url.searchParams.get('version')];
 if(url.pathname!=='/' || !source) {response.writeHead(404).end();return;}
 // Match HTTP/1 and HTTP/2's deployed charset behavior, including entities.
 response.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Server-Timing':hasHi?'v;desc=123456.789':'views;desc=123456'}).end(source);
});
const cases=[];

async function snapshot(page) {
 return page.evaluate(()=>{
  const rect=r=>[r.x,r.y,r.width,r.height];
  const properties=['fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor',
   'paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft',
   'maxWidth','colorScheme','outlineStyle','outlineWidth'];
  // HTML collapses ASCII whitespace; NBSP and other Unicode spaces remain content.
  const clean=text=>text.replace(/[\t\n\f\r ]+/g,' ').replace(/^ +| +$/g,'');
  const comments=[];
  const walker=document.createTreeWalker(document,NodeFilter.SHOW_COMMENT);
  while(walker.nextNode()) comments.push(walker.currentNode.data);
  const inlineHandlers=[...document.querySelectorAll('*')].flatMap(element=>[...element.attributes]
   .filter(attribute=>/^on/i.test(attribute.name)).map(attribute=>({tag:element.tagName,attribute:attribute.name})));
  // Pixels and keyboard activation do not expose screen-reader labels, roles
  // or inherited language. Ignore elements without semantic attributes so
  // harmless metadata reordering and equivalent href aliases stay comparable.
  const semanticNames=new Set(['role','lang','dir','tabindex','hidden','inert',
   'title','alt','id','for','headers','scope','abbr']);
  const accessibilityAttributes=[...document.querySelectorAll('*')].flatMap(element=>{
   const attributes=[...element.attributes]
    .filter(({name})=>name.startsWith('aria-')||semanticNames.has(name))
    .map(({name,value})=>[name,value]).sort(([a],[b])=>a.localeCompare(b));
   if(!attributes.length)return [];
   // Keep labels bound to the same element; tag-relative paths are stable when
   // distinct metadata tags are reordered or optional source tags are omitted.
   const path=[];
   for(let node=element;node;node=node.parentElement) {
    let ordinal=1;
    for(let previous=node.previousElementSibling;previous;previous=previous.previousElementSibling)
     if(previous.tagName===node.tagName)ordinal++;
    path.unshift(node.tagName+':'+ordinal);
   }
   return [{path:path.join('/'),attributes:Object.fromEntries(attributes)}];
  });
  return {
   title:document.title,mode:document.compatMode,scripts:document.scripts.length,inlineHandlers,accessibilityAttributes,
   embeddedContexts:document.querySelectorAll('iframe,frame,object,embed').length,
   text:clean(document.body.innerText),comments,
   viewport:[...document.querySelectorAll('meta[name=viewport]')].map(element=>element.content),
   icons:[...document.querySelectorAll('link')].map(element=>({rel:element.rel,href:element.getAttribute('href')})),
   // On mobile Chromium, innerWidth can grow with an overflowing document.
   overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
   main:[...document.querySelectorAll('main')].map(element=>({
    inBody:element.parentElement===document.body,
    children:[...element.children].map(node=>node.tagName),
    containsAllText:element.innerText===document.body.innerText,
   })),
   overflowWrap:getComputedStyle(document.documentElement).overflowWrap,
   nodes:[...document.querySelectorAll('html,body,h1,p,a')].map(element=>{
    const css=getComputedStyle(element);
    return {tag:element.tagName,rect:rect(element.getBoundingClientRect()),fragments:[...element.getClientRects()].map(rect),style:Object.fromEntries(properties.map(key=>[key,css[key]]))};
   }),
   links:[...document.querySelectorAll('a')].map(a=>({text:a.textContent,href:a.getAttribute('href'),target:a.target,
    download:a.getAttribute('download'),ping:a.ping,rel:a.rel,referrerPolicy:a.referrerPolicy,contentEditable:a.contentEditable})),
  };
 });
}

async function focusedSnapshot(page) {
 return page.evaluate(()=>{
  const active=document.activeElement;
  const css=getComputedStyle(active);
  const rect=r=>[r.x,r.y,r.width,r.height];
  return {tag:active.tagName,href:active.getAttribute('href'),visible:active.matches(':focus-visible'),
   rect:rect(active.getBoundingClientRect()),fragments:[...active.getClientRects()].map(rect),
   style:Object.fromEntries([...css].map(property=>[property,css.getPropertyValue(property)]))};
 });
}

try {
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 const playwright=await import(values['playwright-module']);
 for(const engine of ['chromium','webkit']) {
  const entries=selected.filter(entry=>entry.engine===engine);
  if(!entries.length) continue;
  const browser=await playwright[engine].launch();
  // https://support.apple.com/guide/safari/cpsh003/mac
  const focusKey=engine==='webkit' && process.platform==='darwin' ? 'Alt+Tab' : 'Tab';
  try {
   for(const {width,theme,name} of entries) {
    const results={};
    for(const version of ['baseline','candidate']) {
     const context=await browser.newContext({viewport:{width,height:900},colorScheme:theme,isMobile:width<=402,hasTouch:width<=402});
     try {
      const page=await context.newPage();
      const errors=[],observed=[],unexpected=[],activations=[];
      let probe=null;
      const documentUrl=`${origin}/?version=${version}`;
      page.on('pageerror',error=>errors.push(error.message));
      // The browser observes every origin; a local server log alone misses remote assets.
      context.on('request',request=>observed.push({url:request.url(),method:request.method(),type:request.resourceType()}));
      await context.route('**/*',async route=>{
       const request=route.request();
       if(request.url()===documentUrl && request.method()==='GET' && request.isNavigationRequest()) {await route.continue();return;}
       if(probe && request.url()===new URL(probe.href,documentUrl).href && request.method()==='GET' && request.isNavigationRequest()) {
        const current=probe;probe=null;
        const actual=destination(current.href);
        activations.push(actual);
        // A 204 verifies native Enter activation while keeping this document open.
        // The real redirect destination is checked without contacting it.
        await route.fulfill({status:204,body:''});
        current.resolve(actual);
        return;
       }
       unexpected.push(request.url());
       if(probe) {probe.reject(new Error(name+' unexpected keyboard request: '+request.url()));probe=null;}
       await route.abort('blockedbyclient');
      });
      serverRequests=[];
      const response=await page.goto(documentUrl,{waitUntil:'networkidle'});
      assert.equal(response.status(),200);
      assert.deepEqual(unexpected,[],name+' unexpected requests (blocked before sending)');
      assert.deepEqual(observed,[{url:documentUrl,method:'GET',type:'document'}],name+' page load requests');
      const state=await snapshot(page);
      assert.equal(state.mode,'CSS1Compat',name);
      assert.equal(state.overflow,false,name+' horizontal overflow');
      assert.equal(state.links.length,linkCount,name);
      assert.equal(state.scripts,hasCounter?1:0,name+' unexpected script elements');
      if(hasCounter) {
       const useCompact=compact || (version==='candidate' && values['compact-counter']);
       const useOctopus=octopus || (version==='candidate' && values.octopus);
       const useInput=hasInput || (addInput && version==='candidate');
       const expected=useInput?inputCounter:useOctopus?octopusCounter:useCompact?compactCounter:regular?regularCounter:styled?styledCounter:hasHi?counter:views;
       assert(sources[version].includes(expected),name+' counter changed');
       assert(state.text.endsWith(styled?'Page views: 123456 Hellos: 789 · Say hi!':hasHi?'Page views: 123456 Hellos: 789 Say hi!':'Page views: 123456'),name+' missing page views');
      }
      assert.deepEqual(state.inlineHandlers,[],name+' unexpected inline event handlers');
      assert.equal(state.embeddedContexts,0,name+' unexpected embedded browsing contexts');
      const oldIcon=sources.baseline.includes('href=data:,') && !(values.octopus && version==='candidate');
      const smallIcon=sources.baseline.includes("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><text y='16'>&#x1f419;</text></svg>") || (addInput && version==='candidate');
      const expectedIcon=oldIcon?'data:,':smallIcon?inputIcon:octopusIcon;
      assert.deepEqual(state.icons,[{rel:'icon',href:expectedIcon}],name+' favicon or extra resource links');
      const links=state.links;
      state.links=links.map(({href,...link})=>({...link,destination:destination(href)}));
      const png=await page.screenshot({fullPage:true});
      writeFileSync(join(output,`${name}-${version}.png`),png);
      if(version==='candidate') {
       const before=results.baseline.state;
       // Require exactly the three intended changes. The default comparison
       // still rejects any change to language, landmarks or wrapping.
       const expected=values.octopus||addInput ? {...before,icons:[{rel:'icon',href:expectedIcon}]} : upgrade ? {...before,
        accessibilityAttributes:[{path:'HTML:1',attributes:{lang:'en'}}],
        main:[{inBody:true,children:['H1','P','P','P','P','P'],containsAllText:true}],
        overflowWrap:'anywhere'} : before;
       if(upgrade) {
        assert.deepEqual(before.accessibilityAttributes,[],name+' unexpected baseline semantics');
        assert.deepEqual(before.main,[],name+' baseline already has main');
        assert.equal(before.overflowWrap,'normal',name+' baseline wrapping changed');
       }
       assert.deepEqual(state.main,expected.main,name+' main landmark changed');
       assert.deepEqual(state.accessibilityAttributes,expected.accessibilityAttributes,name+' accessibility attributes changed');
       assert.deepEqual(state,expected,name+' content or layout changed');
       assert(png.equals(results.baseline.png),name+' pixels changed');
      }
      // Observe trusted native mailto activation without opening a mail client.
      await page.exposeFunction('onekbVerifyProtocolActivation',payload=>{
       assert(probe && /^mailto:/i.test(probe.href),name+' unexpected protocol activation');
       assert.equal(payload.href,probe.href,name+' mailto destination');
       assert.equal(payload.trusted,true,name+' trusted keyboard activation');
       const current=probe;probe=null;
       const actual=destination(payload.href);activations.push(actual);current.resolve(actual);
      });
      await page.evaluate(()=>document.addEventListener('click',event=>{
       const anchor=event.target.closest?.('a');
       const href=anchor?.getAttribute('href');
       if(href && /^mailto:/i.test(href)) {
        event.preventDefault();
        window.onekbVerifyProtocolActivation({href,trusted:event.isTrusted});
       }
      },{capture:true}));
      const focus=[];
      for(let index=0;index<links.length;index++) {
       await page.keyboard.press(focusKey);
       const active=await focusedSnapshot(page);
       assert.equal(active.tag,'A',name+' keyboard navigation');
       assert.equal(active.visible,true,name+' focus-visible state');
       const target=destination(active.href);
       assert.equal(target,state.links[index].destination,name+' keyboard order');
       const focusedPng=await page.screenshot({fullPage:true});
       writeFileSync(join(output,`${name}-${version}-focus-${index+1}.png`),focusedPng);
       const focused={...active,href:undefined,destination:target,png:focusedPng};
       focus.push(focused);
       if(version==='candidate') {
        const {png:before,...beforeState}=results.baseline.focus[index];
        const {png:after,...afterState}=focused;
        if(upgrade) {
         const locale=afterState.style['-webkit-locale'];
         assert.equal(beforeState.style['-webkit-locale'],'auto');
         assert.ok(locale==='en'||locale==='"en"',name+' unexpected focused language');
         assert.equal(beforeState.style['overflow-wrap'],'normal');
         beforeState.style={...beforeState.style,'-webkit-locale':locale,'overflow-wrap':'anywhere'};
        }
        assert.deepEqual(afterState,beforeState,name+' focused appearance changed at link '+(index+1));
        assert(after.equals(before),name+' focused pixels changed at link '+(index+1));
       }
       let timer;
       const activated=new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error(name+' keyboard Enter did not activate link '+(index+1))),3000);
        probe={href:active.href,resolve,reject};
       });
       try {
        const [,actual]=await Promise.all([page.keyboard.press('Enter'),activated]);
        assert.equal(actual,target,name+' activated redirect destination');
       } finally {clearTimeout(timer);probe=null;}
       assert.equal(page.url(),documentUrl,name+' Enter probe changed the document');
      }
      assert.deepEqual(errors,[],name+' script errors');
      assert.deepEqual(unexpected,[],name+' unexpected requests (blocked before sending)');
      assert.equal(observed.length,1+links.filter(link=>!/^mailto:/i.test(link.href)).length,name+' page load plus deliberate HTTP Enter probes');
      assert.deepEqual(serverRequests,[`/?version=${version}`],name+' unexpected local server requests');
      assert.deepEqual(activations,state.links.map(link=>link.destination),name+' keyboard activation destinations');
      results[version]={state,png,focus,activations,httpProbes:links.filter(link=>!/^mailto:/i.test(link.href)).length,protocolActivations:links.filter(link=>/^mailto:/i.test(link.href)).length};
     } finally {await context.close();}
    }
    assert.deepEqual(results.candidate.activations,results.baseline.activations,name+' activated destinations changed');
    cases.push({engine,browserVersion:browser.version(),width,theme,mobile:width<=402,identicalPixels:true,
     identicalContentAndGeometry:true,identicalAccessibilityAttributes:!upgrade,
     ...(upgrade?{addedLanguage:'en',addedMainLandmark:true,overflowWrap:'anywhere'}:{}),
     keyboardLinks:linkCount,focusKey,identicalFocusedPixels:linkCount,keyboardEnterDestinations:linkCount,
     pageLoadRequests:1,keyboardProbeRequests:results.candidate.httpProbes,nativeProtocolActivations:results.candidate.protocolActivations,unexpectedRequests:0,externalRequestsBlocked:true});
    console.log(name+': identical pixels, content, geometry, focused appearance and Enter destinations; one page-load request');
   }
  } finally {await browser.close();}
 }
 const report={measuredAt:new Date().toISOString(),verifierSha256,handlerSha256,scope:(addInput?'Added Input Rate for Decky and shortened the source and email lines in the reference. Checked the compact octopus separately. ':values.octopus?'Compared both pages as served, allowing only the inline octopus favicon to differ in the rendered state. ':values['list-projects']?'Replaced the five-project paragraph with an alphabetical list including Dodgecrate. ':values['regular-button']?'Restored original spacing and equivalent serialization. Each counter occupies one paragraph, with a native button one line high. ':values['even-lines']?'Applied the line and button styles, separator, doctype case and optional quote changes to the prior page. ':values['add-hi']?'Replaced only the view counter with both totals and the button. Fixed counts of 123456 and 789. ':values['add-counter']?'Compared to the previous page with only the counter added. Both received a fixed six-digit view count. ':values['add-garden']?'Added the garden link to the reference paragraph. ':'')+(updateProjects?'Compared against the prior HTML with the approved four-project paragraph substituted. ':'')+(upgrade?'Added English, a main landmark and emergency wrapping. All other semantic attributes matched. ':'')+'Local browser comparison; all unexpected requests are blocked. HTTP Enter probes receive intercepted local 204 responses after verifying each destination; native mailto activation is intercepted synchronously and checked as a trusted keyboard click without launching a mail client. No public deployment or network-weight measurement.',
  baseline:{htmlBytes:baselineInput.length,htmlSha256:sha256(baselineInput)},
  ...(values['compact-counter']||values['regular-button']||values['even-lines']||values['add-hi']||values['add-counter']?{counterReferenceSha256:sha256(sources.baseline)}:{}),
  ...(addInput||updateProjects||values['add-garden']||values['list-projects']?{projectReferenceSha256:sha256(sources.baseline)}:{}),
  candidate:{htmlBytes:sources.candidate.length,htmlSha256:sha256(sources.candidate)},cases};
 writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(`${cases.length} browser comparisons passed; report: ${join(output,'report.json')}`);
} finally {if(server.listening) await new Promise(resolve=>server.close(resolve));}
