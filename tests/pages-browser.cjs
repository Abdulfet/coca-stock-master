// Only the anonymous public shell and release metadata can leave this isolated
// Chrome profile. Never authenticate, read user records or submit a document.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const {chromium}=require('playwright-core')
const old='https://abdulfet.github.io/coca-stock-master/'
const target='https://korastock-v24.vercel.app/'
const html=readFileSync('index.html','utf8')
const digest=b=>createHash('sha256').update(b).digest('hex')
const fetchStatic=async name=>{
 const r=await fetch(target+name,{redirect:'error',signal:AbortSignal.timeout(20000)})
 assert.equal(r.status,200)
 return Buffer.from(await r.arrayBuffer())
}
;(async()=>{
 const [bytes,sw,release]=await Promise.all(['index.html','sw.js','release.json'].map(fetchStatic))
 const info=JSON.parse(release)
 assert.equal(digest(bytes),info.sha256)
 assert(sw.includes(info.sha256))
 assert.equal(info.handover.protocol,'rc8-pages-1')
 assert.equal(info.handover.canonical,target)
 assert.equal(bytes.toString().match(/const SUPABASE_URL = '([^']+)'/)[1],html.match(/const SUPABASE_URL = '([^']+)'/)[1])
 console.log('PASS anonymous destination HTML, service worker, API and release digest',info.sha256)
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  for(const mode of ['am','en','pending','recovery','unavailable','history','corrupt','race']){
   const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:360,height:800}})
   const p=await ctx.newPage()
   p.setDefaultTimeout(12000)
   const errors=[],calls=[]
   p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
   await ctx.addInitScript(({mode,old})=>{
    if(location.origin!==new URL(old).origin)return
    if(mode==='en')localStorage.setItem('erp_lang_v4','en')
    if(mode==='pending')localStorage.setItem('erp_basket_draft_v22_user_elsewhere','{"OUT":[{"qty":3}]}')
    if(mode==='history')localStorage.setItem('erp_tally_state_v14_user_A_journal1','[{"id":"sample"}]')
    if(mode==='corrupt')localStorage.setItem('erp_offline_queue_v4','BAD')
   },{mode,old})
   await ctx.route('**/*',async route=>{
    const req=route.request()
    const url=new URL(req.url())
    url.hash=''
    if(req.method()!=='GET'){calls.push(req.method());return route.abort()}
    if(url.origin+url.pathname===old)return route.fulfill({body:html,contentType:'text/html'})
    if(url.href===target+'release.json'){
     assert.equal(req.headers().referer,undefined)
     if(mode==='unavailable')return route.abort()
     if(mode==='race')await p.evaluate(()=>localStorage.setItem('erp_weight_draft_v23_u_B','{"items":[{"qty":4}]}'))
     // Let Chrome enforce the actual response's CORS header.
     return route.continue()
    }
    if(url.href===target){
     assert.equal(req.headers().referer,undefined)
     return route.fulfill({body:bytes,contentType:'text/html'})
    }
    if(url.hostname.endsWith('.supabase.co'))calls.push('unexpected API')
    return route.abort()
   })
   await p.goto(old+(mode==='recovery'?'#recovery':'?unused=private'),{waitUntil:'commit'})
   if(mode==='am'||mode==='en'){
    await p.locator('#ksArrivalHint').waitFor({state:'visible'})
    assert.equal(p.url(),target)
    assert.equal(await p.evaluate(()=>lang),mode)
    assert.equal(await p.evaluate(()=>localStorage.getItem('erp_session_v4')),null)
   }else{
    await p.locator('#ksRouteInfo').waitFor({state:'visible'})
    assert.equal(new URL(p.url()).origin,new URL(old).origin)
    assert(await p.locator('#btnLoginSubmit').isVisible())
    if(mode==='recovery')await (await import('./entry-browser.mjs')).checkEntry(p,360)
    if(mode==='race')assert(await p.evaluate(()=>localStorage.getItem('erp_weight_draft_v23_u_B')))
    if(mode==='corrupt')assert.equal(await p.evaluate(()=>localStorage.getItem('erp_offline_queue_v4')),'BAD')
   }
   assert.deepEqual(calls,[])
   assert.deepEqual(errors,[])
   console.log('PASS Chrome',mode)
   await ctx.close()
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
