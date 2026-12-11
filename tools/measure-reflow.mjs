// Run with node tools/measure-reflow.mjs FILE [FILE ...] to compare local pages.
// Test-only styles simulate text enlargement and WCAG text spacing separately.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export async function reflowMatrix(sources) {
 const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
 const rows=[];
 for(const engine of [chromium,webkit]) {
  const browser=await engine.launch({headless:true});
  try {
   for(const source of sources) for(const width of [320,402,768,1440]) {
    const context=await browser.newContext({viewport:{width,height:840},isMobile:width<=402,
     hasTouch:width<=402,javaScriptEnabled:false,serviceWorkers:'block'});
    try {
     const page=await context.newPage();
     const requests=[];
     await context.route('**/*',route=>{requests.push(route.request().resourceType());return route.abort();});
     await page.setContent(source.toString('utf8'));
     for(const [px,spacing] of [[18,false],[24,false],[27,false],[32,false],[36,false],[18,true],[24,true],[36,true]]) {
      const dimensions=await page.evaluate(async ({px,spacing})=>{
       const style=document.querySelector('#reflow')||document.createElement('style');
       style.id='reflow';
       style.textContent='html{font-size:'+px+'px!important}'+(spacing?
        '*{letter-spacing:.12em!important;word-spacing:.16em!important;line-height:1.5!important}p{margin-bottom:2em!important}':'');
       document.head.append(style);
       await document.fonts.ready;
       const root=document.documentElement;
       const range=document.createRange();
       const boxes=[...document.querySelectorAll('p,h1')].flatMap(node=>{
        range.selectNodeContents(node);
        return [...range.getClientRects()];
       });
       const links=[...document.links];
       return {client:root.clientWidth,scroll:root.scrollWidth,
        textFits:boxes.every(r=>r.left>=0&&r.right<=root.clientWidth),
        readableLinks:links.filter(link=>link.getClientRects().length&&parseFloat(getComputedStyle(link).fontSize)>=px).length};
      },{px,spacing});
      rows.push({sha256:createHash('sha256').update(source).digest('hex'),engine:engine.name(),
       browserVersion:browser.version(),width,px,spacing,...dimensions});
     }
     assert.deepEqual(requests,[],'Unexpected page request');
    } finally {await context.close();}
   }
  } finally {await browser.close();}
 }
 return rows;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const files=process.argv.slice(2);
 assert(files.length,'Pass at least one HTML file');
 const rows=await reflowMatrix(files.map(path=>readFileSync(path)));
 console.log(JSON.stringify({measuredAt:new Date().toISOString(),rows},null,2));
}
