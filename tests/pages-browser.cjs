// Run exact proposed public Pages shell in isolated Chromium. Every external
// request is intercepted/aborted; no real login, provider or backend traffic.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {chromium}=require('playwright-core')
const origin=process.env.KORASTOCK_PAGE_ORIGIN||'https://abdulfet.github.io',path=process.env.KORASTOCK_PAGE_PATH||'/coca-stock-master/',home=origin+path
assert.ok((origin==='https://abdulfet.github.io'&&['/coca-stock-master/','/kora-stock-warehouse/'].includes(path))||(origin==='https://warehouse.korastock.et'&&path==='/'),'review path only')
const html=readFileSync('index.html','utf8')
;(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true})
 try{
  for(const mode of ['am','en','pending','recovery','history','corrupt','transfer']){
   const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:360,height:800}})
   const p=await ctx.newPage();p.setDefaultTimeout(12000)
   const errors=[],calls=[]
   p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
   await ctx.addInitScript(({mode,origin})=>{
    if(location.origin!==origin)return
    if(mode==='en')localStorage.setItem('erp_lang_v4','en')
    if(mode==='pending')localStorage.setItem('erp_basket_draft_v22_user_elsewhere','{"OUT":[{"qty":3}]}')
    if(mode==='history')localStorage.setItem('erp_tally_state_v14_user_A_journal1','[{"id":"sample"}]')
    if(mode==='corrupt')localStorage.setItem('erp_offline_queue_v4','BAD')
   },{mode,origin})
   await ctx.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()!=='GET'||url.hostname.endsWith('.supabase.co')||url.pathname.endsWith('release.json'))calls.push('unexpected request')
    if(url.origin===origin&&(url.pathname===path||url.pathname===path+'index.html')&&req.isNavigationRequest())return route.fulfill({body:html,contentType:'text/html'})
    return route.abort()
   })
   await p.goto(home+(mode==='recovery'?'#recovery':'?unused=private'),{waitUntil:'commit'})
   await p.waitForFunction(()=>window.rc8BootDone===true)
   await p.locator('#btnLoginSubmit').waitFor({state:'visible'})
   assert.equal(new URL(p.url()).origin,origin)
   assert.equal(new URL(p.url()).pathname,path)
   assert.equal(await p.evaluate(()=>localStorage.getItem('erp_session_v4')),null)
   if(mode==='am'||mode==='en')assert.equal(await p.evaluate(()=>lang),mode)
   if(mode==='pending')assert.equal(await p.evaluate(()=>localStorage.getItem('erp_basket_draft_v22_user_elsewhere')),'{"OUT":[{"qty":3}]}')
   if(mode==='history')assert.equal(await p.evaluate(()=>localStorage.getItem('erp_tally_state_v14_user_A_journal1')),'[{"id":"sample"}]')
   if(mode==='corrupt'){assert.equal(await p.evaluate(()=>localStorage.getItem('erp_offline_queue_v4')),'BAD');await p.locator('#ksRouteInfo').waitFor({state:'visible'})}
   if(mode==='recovery'){await p.locator('#ksRouteInfo').waitFor({state:'visible'});await (await import('./entry-browser.mjs')).checkEntry(p,360)}
   if(mode==='transfer'){
    await p.evaluate(()=>{
      session={token:'synthetic-device-qa',user:{id:'fixture',full_name:'QA'},organization:{id:'fixtureOrg',name:'Fixture'},warehouses:[{id:'fixtureWh',name:'Warehouse'}]};
      localStorage.setItem(SESSION_KEY,JSON.stringify(session));currentWhId='fixtureWh';
      whData.warehouse={id:'fixtureWh',organization_id:'fixtureOrg',name:'Warehouse'};
      whData.permissions={can_tally:true,can_view_entry:true,can_view_reports:true};
      whData.items=[{id:'synthetic-item',name:'Synthetic steel',unit_weight_kg:0,stock:7}];
      saveJson(ITEM_WEIGHTS_KEY,{'synthetic-item':7.25});
      callRpc=async name=>{if(name!=='rpc_get_initial_data')throw Error('Unexpected synthetic RPC');return {...whData,success:true}};
      document.getElementById('loginGate').style.display='none';document.getElementById('appShell').style.display='flex';window.fixtureStock=JSON.stringify(whData.items)
    })
    await p.evaluate(()=>ksMove.open())
    await p.locator('#ksMoveExport').waitFor({state:'visible'})
    assert.equal(await p.locator('#ksMoveFile').isVisible(),true)
    const download=await Promise.all([p.waitForEvent('download'),p.locator('#ksMoveExport').click()]).then(x=>x[0])
    const code=await p.locator('#ksMoveExportKey').inputValue()
    assert.match(code,/^[\w-]{22}$/)
    await p.locator('#ksMoveFile').setInputFiles(await download.path())
    await p.locator('#ksMoveKey').fill(code)
    await p.locator('#ksMovePreview').click()
    await p.waitForFunction(()=>document.querySelector('#ksMoveConfirm')===null&&/Nothing new to import|የሚጨመር መረጃ የለም/.test(document.querySelector('#modalBody').textContent))
    assert.equal(await p.evaluate(()=>JSON.stringify(whData.items)),await p.evaluate(()=>fixtureStock))
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem(ITEM_WEIGHTS_KEY))['synthetic-item']),7.25)
    assert.equal(await p.evaluate(()=>readOfflineQueueStrict().length),0)
   }
   assert.deepEqual(calls,[]);assert.deepEqual(errors,[])
   console.log('PASS Chromium current Pages origin and preserved local data',mode)
   await ctx.close()
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
