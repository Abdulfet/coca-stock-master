// Review-only: actual Chromium service workers, manifest parser and cache API on
// isolated loopback paths. Exact reviewed static shell; no live project/network.
// The production origin guard deliberately prevents app boot on this test host.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const http=require('node:http')
const crypto=require('node:crypto')
const path=require('node:path')
const {chromium}=require('playwright-core')
const oldPath='/coca-stock-master/',newPath='/kora-stock-warehouse/'
const paths=[oldPath,newPath]
const baseManifest=JSON.parse(fs.readFileSync('manifest.json','utf8'))
const index=fs.readFileSync('index.html')
const worker=fs.readFileSync('sw.js')
const hash=crypto.createHash('sha256').update(index).digest('hex')
assert.match(worker.toString(),new RegExp("INDEX_SHA256 = '"+hash+"'"))
assert.equal(baseManifest.id,oldPath+'index.html','Production manifest pins the old identity')
// This specific discontinuity regression uses a historical unpinned fixture.
delete baseManifest.id
const assets=new Map([['index.html',[index,'text/html; charset=utf-8']],['sw.js',[worker,'application/javascript; charset=utf-8']]])
for(const file of ['icon.svg','icon-192.png','icon-512.png','icon-maskable-512.png']){
 if(fs.existsSync(file))assets.set(file,[fs.readFileSync(file),file.endsWith('.svg')?'image/svg+xml':'image/png'])
}
const probe=Buffer.from('<!doctype html><meta charset="utf-8"><link rel="manifest" href="./manifest.json"><title>Warehouse SW synthetic probe</title><script>window.registrationPromise=navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"});</script>')
let pinned=false
const requests=[],blockedProxy=[]
const server=http.createServer((req,res)=>{
 // Absolute-form proxy URLs and all non-local hosts are rejected. There is no forwarding.
 if(!req.url.startsWith('/')||!/^127\.0\.0\.1:\d+$/.test(req.headers.host||'')){blockedProxy.push('http');res.writeHead(403);res.end();return}
 requests.push({method:req.method,path:req.url})
 if(req.method!=='GET'){res.writeHead(405);res.end();return}
 // Explicit 200 seed document; Chrome variants reject navigating to a 404.
 if(req.url==='/__seed.html'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end('<!doctype html><title>Synthetic cache seed</title>');return}
 const u=new URL(req.url,'http://127.0.0.1'),scope=paths.find(x=>u.pathname.startsWith(x))
 if(!scope||u.search){res.writeHead(404);res.end();return}
 const file=u.pathname.slice(scope.length)||'index.html'
 let entry=file==='__rename_probe.html'?[probe,'text/html; charset=utf-8']:assets.get(file)
 if(file==='manifest.json'){
  const manifest=(pinned&&scope===newPath)?{...baseManifest,id:oldPath+'index.html'}:baseManifest
  entry=[Buffer.from(JSON.stringify(manifest)),'application/manifest+json']
 }
 if(!entry){res.writeHead(404);res.end();return}
 res.writeHead(200,{'content-type':entry[1],'cache-control':'public, max-age=0','x-content-type-options':'nosniff'})
 res.end(entry[0])
})
server.on('connect',(_req,socket)=>{blockedProxy.push('CONNECT');socket.destroy()})
async function start(){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})}
async function stop(){await new Promise(resolve=>server.close(resolve))}
function digest(data){return crypto.createHash('sha256').update(data).digest('hex')}
function assertPath(value,origin,expected,label){assert.equal(typeof value,'string',label+' missing');assert.equal(new URL(value,origin).pathname,expected,label)}
async function getIdentity(ctx,p,origin,scope,expectedId){
 const cdp=await ctx.newCDPSession(p)
 try{
  const manifest=await cdp.send('Page.getAppManifest')
  assert.equal(manifest.errors.filter(x=>x.critical).length,0,'critical manifest errors')
  assertPath(manifest.url,origin,scope+'manifest.json','manifest URL')
  const raw=JSON.parse(manifest.data)
  assert.equal(raw.start_url,'./index.html')
  assert.equal(raw.scope,'./')
  if(pinned&&scope===newPath)assert.equal(raw.id,oldPath+'index.html')
  else assert.equal(raw.id,undefined)
  if(manifest.manifest?.scope)assertPath(manifest.manifest.scope,origin,scope,'computed scope')
  else if(manifest.parsed?.scope)assertPath(manifest.parsed.scope,origin,scope,'computed scope')
  else throw Error('Chromium did not expose computed manifest scope')
  if(manifest.manifest?.startUrl)assertPath(manifest.manifest.startUrl,origin,scope+'index.html','computed start URL')
  const id=await cdp.send('Page.getAppId')
  // Chromium may omit Page.getAppId for a non-installed page; its parsed
  // WebAppManifest.id is still browser-computed, including the fallback.
  const computed=id.appId??manifest.manifest?.id
  assertPath(computed,origin,expectedId,'browser-parsed manifest id')
  if(id.appId&&manifest.manifest?.id)assert.equal(id.appId,manifest.manifest.id)
  console.log('Browser-parsed identity',scope,new URL(computed).pathname,'installed app ID available:',Boolean(id.appId))
  return {appId:computed,recommendedId:id.recommendedId,scope}
 }finally{await cdp.detach()}
}
async function controlledProbe(ctx,origin,scope){
 const p=await ctx.newPage();p.setDefaultTimeout(60000)
 const response=await p.goto(origin+scope+'__rename_probe.html',{waitUntil:'domcontentloaded'})
 assert.equal(response.status(),200)
 await p.evaluate(()=>window.registrationPromise)
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
 assert.equal(await p.evaluate(async()=> (await navigator.serviceWorker.ready).scope),origin+scope)
 return p
}
async function cacheState(p){
 return p.evaluate(async()=>{
  const names=await caches.keys(),entries={}
  for(const key of names){const cache=await caches.open(key);entries[key]=(await cache.keys()).map(r=>r.url)}
  return {names,entries,scopes:(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope).sort()}
 })
}
async function assertOfflineShell(ctx,p,origin,scope){
 const count=requests.filter(r=>r.path===scope||r.path===scope+'index.html').length
 const offline=await p.goto(origin+scope,{waitUntil:'commit'})
 assert.equal(offline.status(),200,'offline root status')
 assert.equal(offline.fromServiceWorker(),true,'offline navigation not controlled by worker')
 assert.equal(digest(await offline.body()),hash,'offline shell differs from exact release')
 const indexed=await p.goto(origin+scope+'index.html',{waitUntil:'commit'})
 assert.equal(indexed.status(),200,'offline index status')
 assert.equal(indexed.fromServiceWorker(),true)
 assert.equal(digest(await indexed.body()),hash)
 assert.equal(requests.filter(r=>r.path===scope||r.path===scope+'index.html').length,count,'offline navigation hit HTTP server')
 // The real app is intentionally unauthorized on loopback; no account/session or backend.
}
;(async()=>{
 await start()
 const port=server.address().port,origin='http://127.0.0.1:'+port
 // Browser requests to external hosts are routed to our rejecting loopback proxy;
 // host resolver forbids external DNS and context routing additionally aborts.
 // The service worker's CDN prefetches may fail safely as designed.
 const launch={headless:true,args:['--proxy-server=http://127.0.0.1:'+port,'--proxy-bypass-list=127.0.0.1','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']}
 if(process.env.KORASTOCK_CHROME_EXECUTABLE)launch.executablePath=process.env.KORASTOCK_CHROME_EXECUTABLE
 else launch.channel='chrome'
 let browser
 try{
  browser=await chromium.launch(launch)
  async function context(){
   const ctx=await browser.newContext({serviceWorkers:'allow',viewport:{width:393,height:851}})
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   return ctx
  }
  const ctx=await context()
  // Seed stale cache names before any worker activates.
  const plain=await ctx.newPage()
  const seeded=await plain.goto(origin+'/__seed.html',{waitUntil:'domcontentloaded'});assert.equal(seeded.status(),200)
  const prefixes=paths.map(p=>'erp-shell-scoped:'+encodeURIComponent(origin+p)+':')
  const oldStale=prefixes[0]+'synthetic-old',newStale=prefixes[1]+'synthetic-old',legacy='synthetic-unscoped'
  await plain.evaluate(async names=>{for(const n of names)await caches.open(n)},[oldStale,newStale,legacy])
  const old=await controlledProbe(ctx,origin,oldPath)
  const oldId=await getIdentity(ctx,old,origin,oldPath,oldPath+'index.html')
  const afterOld=await cacheState(old)
  assert(!afterOld.names.includes(oldStale),'old worker did not purge stale own cache')
  assert(afterOld.names.includes(newStale)&&afterOld.names.includes(legacy),'old worker deleted foreign cache')
  const next=await controlledProbe(ctx,origin,newPath)
  const nextId=await getIdentity(ctx,next,origin,newPath,newPath+'index.html')
  assert.notEqual(oldId.appId,nextId.appId,'unpinned paths unexpectedly share manifest identity')
  const both=await cacheState(next)
  assert.deepEqual(both.scopes,[origin+oldPath,origin+newPath].sort())
  assert(!both.names.includes(newStale),'new worker did not purge stale own cache')
  assert(both.names.includes(legacy),'legacy unscoped cache must remain untouched')
  for(let i=0;i<paths.length;i++){
   const own=both.names.filter(k=>k.startsWith(prefixes[i]))
   assert.equal(own.length,1)
   assert(both.entries[own[0]].includes(origin+paths[i]+'index.html'),'own pinned shell absent')
   assert(!both.entries[own[0]].includes(origin+paths[1-i]+'index.html'),'cross-scope shell cached')
  }
  await ctx.setOffline(true)
  await assertOfflineShell(ctx,old,origin,oldPath)
  await assertOfflineShell(ctx,next,origin,newPath)
  await ctx.close()
  // Independent test-only manifest variant. Never write the real manifest.
  pinned=true
  const pinCtx=await context()
  const pinNew=await controlledProbe(pinCtx,origin,newPath)
  const pinnedId=await getIdentity(pinCtx,pinNew,origin,newPath,oldPath+'index.html')
  assert.equal(pinnedId.appId,oldId.appId,'pinning old manifest id did not retain identity')
  assert.equal(await pinNew.evaluate(async()=> (await navigator.serviceWorker.ready).scope),origin+newPath,'pinning should not expand SW scope')
  await pinCtx.close()
  assert(requests.every(r=>r.method==='GET'),'non-read-only HTTP request observed')
  console.log('PASS actual Chromium old/new independent SW scope, own-cache-only activation, offline exact shell, computed distinct default identities, and in-memory old-ID pin preserves identity with new SW scope')
  console.log('Manifest identity experiment only; not a real installed PWA migration. External proxy requests blocked:',blockedProxy.length)
 }finally{if(browser)await browser.close();await stop()}
})().catch(e=>{console.error(e);process.exitCode=1})
