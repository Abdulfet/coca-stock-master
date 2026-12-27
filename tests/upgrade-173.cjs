// Exercise the actual released worker and its successor on one disposable origin.
// The probe carries no live credentials and never boots the application backend.
'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const prior='c9b18e7d426a4106a52e649a295b9abdef2cd5bb';
const old=file=>execFileSync('git',['show',prior+':'+file],{maxBuffer:4000000});
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const path='/kora-stock-warehouse/';
const manifest=fs.readFileSync('manifest.json');
assert.deepEqual(manifest,old('manifest.json'));
const previous={html:old('index.html'),sw:old('sw.js')};
const release={html:fs.readFileSync('index.html'),sw:fs.readFileSync('sw.js')};
assert(previous.sw.includes('warehouse-1.7.2-'));
assert(release.sw.includes('warehouse-1.7.3-'));
assert(release.html.includes('Warehouse · 1.7.3'));
for(const build of [previous,release])assert(build.sw.includes(digest(build.html)));
let selected=previous;
const server=http.createServer((req,res)=>{
 if(req.method!=='GET'||!req.url.startsWith(path)||!/^127\.0\.0\.1:\d+$/.test(req.headers.host||'')){
  res.writeHead(403);return res.end();
 }
 const file=req.url.slice(path.length);
 const asset=new Map([
  ['probe',['text/html','<!doctype html><title>Temporary update test</title>']],
  ['manifest.json',['application/manifest+json',manifest]],
  ['sw.js',['text/javascript',selected.sw]],
  ['index.html',['text/html',selected.html]]
 ]).get(file);
 if(!asset){res.writeHead(404);return res.end()}
 res.writeHead(200,{'Content-Type':asset[0],'Cache-Control':'public, max-age=0'});res.end(asset[1]);
});
server.on('connect',(_,socket)=>socket.destroy());
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  const base=origin+path;
  const prefix='erp-shell-scoped:'+encodeURIComponent(base)+':';
  browser=await chromium.launch({channel:'chrome',headless:true,args:[
   '--proxy-server='+origin,'--proxy-bypass-list=127.0.0.1',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking'
  ]});
  const ctx=await browser.newContext({serviceWorkers:'allow',viewport:{width:360,height:800}});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(60000);
  await p.goto(base+'probe');
  const data={erp_basket_draft_v22_synthetic_wh:'{"OUT":[{"qty":4}]}',erp_offline_queue_v4:'[{"id":"pending-test"}]',other_app:'kept'};
  await p.evaluate(async data=>{
   for(const [k,v] of Object.entries(data))localStorage.setItem(k,v);
   await caches.open('other-app-test-cache');
   await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
   await navigator.serviceWorker.ready;
  },data);
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  assert((await p.evaluate(()=>caches.keys())).some(k=>k.startsWith(prefix+'warehouse-1.7.2-')));
  selected=release;
  await p.evaluate(async()=>{
   const reg=await navigator.serviceWorker.ready;
   const activated=new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(true),{once:true}));
   await reg.update();return activated;
  });
  // controllerchange may fire while the new worker is still activating. Its
  // activate.waitUntil includes cleanup and claim. Check only once that settles.
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  const keys=await p.evaluate(()=>caches.keys());
  assert.equal(keys.filter(k=>k.startsWith(prefix)).length,1);
  assert(keys.some(k=>k.startsWith(prefix+'warehouse-1.7.3-')));
  assert(keys.includes('other-app-test-cache'));
  assert.deepEqual(await p.evaluate(()=>({...localStorage})),data);
  await ctx.setOffline(true);
  const response=await p.goto(base,{waitUntil:'commit'});
  assert(response.fromServiceWorker());assert.equal(response.status(),200);
  assert.equal(digest(await response.body()),digest(release.html));
  await p.waitForLoadState('domcontentloaded');
  const preserved=await p.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(data));
  assert.deepEqual(preserved,data);
  console.log('PASS 1.7.2 to 1.7.3 same-origin worker upgrade, manifest identity, offline shell, queued entry, draft and unrelated cache');
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
