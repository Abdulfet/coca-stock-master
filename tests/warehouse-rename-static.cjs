// Synthetic, no network. Tests the actual release manifest, SW and origin scoping
// against both Pages project paths. Does not rename or deploy anything.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const base='https://abdulfet.github.io'
const oldPath='/coca-stock-master/',newPath='/kora-stock-warehouse/'
const manifest=JSON.parse(fs.readFileSync('manifest.json','utf8'))
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8')
assert.equal(manifest.start_url,'./index.html')
assert.equal(manifest.scope,'./')
assert.equal(manifest.id,oldPath+'index.html')
assert.equal(new URL(manifest.start_url,base+oldPath).href,base+oldPath+'index.html')
assert.equal(new URL(manifest.start_url,base+newPath).href,base+newPath+'index.html')
assert.equal(new URL(manifest.scope,base+oldPath).href,base+oldPath)
assert.equal(new URL(manifest.scope,base+newPath).href,base+newPath)
assert.match(html,/const RC8_RELEASE_ORIGIN = 'https:\/\/abdulfet\.github\.io'/)
assert.match(html,/const QUEUE_KEY = 'erp_offline_queue_v4'/)
assert.match(html,/const SESSION_KEY = 'erp_session_v4'/)
assert.match(html,/const QUEUE_LOCK_NAME = 'korastock_offline_queue_v4_writer'/)
assert.match(html,/worker\.register\('\.\/sw\.js'/)
const cachesSeen=new Set()
function instantiate(path){
 const events={},deleted=[]
 const c={URL,Map,Promise,console,caches:{keys:async()=>Array.from(cachesSeen),delete:async name=>{deleted.push(name);return cachesSeen.delete(name)}},
  self:{registration:{scope:base+path},addEventListener:(type,fn)=>events[type]=fn,clients:{claim:async()=>{}},skipWaiting:async()=>{}}}
 vm.createContext(c);vm.runInContext(sw+'\nthis.inspect={ROOT,INDEX,CACHE_PREFIX,CACHE,staticRoute};',c)
 return {events,deleted,...c.inspect}
}
const old=instantiate(oldPath),next=instantiate(newPath)
const request=url=>({url,method:'GET',mode:'navigate',headers:{has:()=>false}})
assert.notEqual(old.CACHE_PREFIX,next.CACHE_PREFIX)
assert.notEqual(old.CACHE,next.CACHE)
for(const [a,b] of [[old,next],[next,old]]){
 assert.equal(a.staticRoute(request(a.ROOT)).url,a.INDEX)
 assert.equal(a.staticRoute(request(a.INDEX)).url,a.INDEX)
 assert.equal(a.staticRoute(request(b.ROOT)),null,'other path must bypass worker')
 assert.equal(a.staticRoute(request(b.INDEX)),null,'other shell must bypass worker')
 assert.equal(a.staticRoute(request(a.INDEX+'?private=secret')),null,'query is not cached')
}
;(async()=>{
 const oldStale=old.CACHE_PREFIX+'old-version',nextStale=next.CACHE_PREFIX+'old-version',legacy='legacy-unscoped-cache'
 for(const x of [old.CACHE,next.CACHE,oldStale,nextStale,legacy])cachesSeen.add(x)
 let p
 next.events.activate({waitUntil:x=>p=x});await p
 assert.deepEqual(next.deleted,[nextStale])
 assert(cachesSeen.has(old.CACHE)&&cachesSeen.has(oldStale)&&cachesSeen.has(legacy))
 old.events.activate({waitUntil:x=>p=x});await p
 assert.deepEqual(old.deleted,[oldStale])
 assert(cachesSeen.has(next.CACHE)&&cachesSeen.has(old.CACHE)&&cachesSeen.has(legacy))
 console.log('PASS Warehouse rename: old/new relative manifests, same origin/keys/lock, isolated SW cache activation and navigation scopes')
})().catch(e=>{console.error(e);process.exitCode=1})
