// Synthetic same-origin old/new Pages path check. No login, network, real data,
// repository rename or deployment. Every browser request is intercepted.
const assert=require('node:assert/strict'),fs=require('node:fs')
const {chromium}=require('playwright-core')
const origin='https://abdulfet.github.io'
const oldPath='/coca-stock-master/',newPath='/kora-stock-warehouse/'
const html=fs.readFileSync('index.html','utf8')
const fakeSession={token:'synthetic-rename-session',user:{id:'rename-user',full_name:'Rename QA',role:'STAFF'},
 organization:{id:'rename-org',name:'Synthetic Warehouse'},warehouses:[{id:'rename-wh',name:'QA warehouse',organization_id:'rename-org',is_active:true}]}
const params={p_warehouse_id:'rename-wh',p_doc_type:'OUT',p_doc_no:'900001',p_party_name:'Synthetic',p_ref_no:'-',p_items:[{item_id:'rename-item',qty:1}],p_idempotency_key:'rename-original-request-id'}
const baseJob={id:'ready',user_id:'rename-user',org_id:'rename-org',params,post_unconfirmed:false,review_required:false,grn_sent:false,ts:1}
const jobs=[baseJob,
 {...baseJob,id:'handoff',params:{...params,p_idempotency_key:'handoff-original-id',p_doc_no:'900002'},draft_handoff_pending:true,review_required:true},
 {...baseJob,id:'foreign-org',org_id:'elsewhere',params:{...params,p_idempotency_key:'foreign-id'}},
 {...baseJob,id:'legacy-unassigned',org_id:'',params:{...params,p_warehouse_id:'unassigned-wh',p_idempotency_key:'legacy-id'}},
 {...baseJob,id:'other-user',user_id:'other-account',params:{...params,p_idempotency_key:'other-id'}}]
const launch=(process.env.KORASTOCK_CHROME_EXECUTABLE||process.env.CHROMIUM_PATH)?{headless:true,executablePath:process.env.KORASTOCK_CHROME_EXECUTABLE||process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true}
;(async()=>{
 const browser=await chromium.launch(launch)
 try{
  const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:393,height:851}})
  const outbound=[],errors=[]
  await ctx.addInitScript(()=>{
   window.__renameOnline=false
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.__renameOnline})
  })
  await ctx.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   if(req.method()!=='GET'||u.hostname.endsWith('.supabase.co')||u.pathname.endsWith('release.json'))outbound.push(req.method()+' '+u.hostname)
   if(u.origin===origin&&[oldPath,newPath,oldPath+'index.html',newPath+'index.html'].includes(u.pathname)&&req.isNavigationRequest())return route.fulfill({body:html,contentType:'text/html'})
   return route.abort()
  })
  async function pageAt(path){
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message.slice(0,180)));p.setDefaultTimeout(15000)
   await p.goto(origin+path+'#recovery',{waitUntil:'commit'})
   await p.waitForFunction(()=>window.rc8BootDone===true)
   return p
  }
  const old=await pageAt(oldPath)
  const seed=await old.evaluate(({fakeSession,jobs})=>{
   session=fakeSession;currentWhId='rename-wh'
   if(!saveJson(SESSION_KEY,session))throw Error('Synthetic session not saved')
   const payload={success:true,warehouse:{id:'rename-wh',name:'QA warehouse',organization_id:'rename-org',low_limit:5},items:[{id:'rename-item',name:'Synthetic item',category_name:'Metal',stock:20,unit_weight_kg:3}],categories:[],racks:[],slot_map:{},org_warehouses:session.warehouses,assigned_warehouses:session.warehouses,permissions:{can_view_entry:true,can_tally:true,can_in:true,can_out:true,can_view_reports:true,can_view_daily:true},last_doc_num:900000,next_doc_num:900001}
   if(!saveJson(scopedCacheKey(WH_CACHE_PREFIX,currentWhId),payload))throw Error('Cache fixture save failed')
   if(!saveJson(getBasketDraftKey(),{OUT:[{item_id:'rename-item',name:'Synthetic item',qty:2}],IN:[]}))throw Error('Basket fixture save failed')
   if(!saveJson(getWeightDraftKey(),{workType:'OUT',party:'Synthetic',docNo:'900003',ref:'-',items:[{id:'weight-id',name:'Synthetic item',item_id:'rename-item',qty:2,unitKg:3,kg:6,weightSource:'manual'}]}))throw Error('Weight fixture save failed')
   if(!saveJson(getTallyStorageKey(),{tallyTab:'FREE',carryMult:5,tickets:[],activeTicketId:'',freeCounts:[{id:'free-rename',label:'Synthetic',target:0,mult:5,strokes:[{qty:5,mult:5,ts:1}]}],activeFreeId:'free-rename',auditTally:{itemId:'rename-item',strokes:[]}}))throw Error('Tally fixture save failed')
   if(!saveJson(QUEUE_KEY,jobs))throw Error('Queue fixture save failed')
   enterApp()
   if(!flushAllPendingDraftTimers())throw Error('Synthetic fixture draft save failed')
   return [getBasketDraftKey(),getWeightDraftKey(),getTallyStorageKey(),QUEUE_KEY].map(k=>[k,localStorage.getItem(k)])
  },{fakeSession,jobs})
  // New Pages path is a different document and potential installed app, but same origin/profile.
  const next=await pageAt(newPath)
  await next.waitForFunction(()=>currentWhId==='rename-wh'&&session?.user?.id==='rename-user')
  const restored=await next.evaluate(keys=>({
   values:keys.map(k=>[k,localStorage.getItem(k)]),
   basket:getBasket().map(x=>[x.item_id,x.qty]),
   weights:(weightDraft.items||[]).map(x=>x.id),
   tally:(freeCounts||[]).map(x=>[x.id,x.strokes?.length]),
   queue:getMyOfflineQueue().map(x=>x.id),
   blocked:ksCutover.scan().blocked,
   scope:location.origin
  }),seed.map(x=>x[0]))
  assert.deepEqual(restored.values,seed)
  assert.equal(restored.scope,origin)
  assert.deepEqual(restored.basket,[['rename-item',2]])
  assert.deepEqual(restored.weights,['weight-id'])
  assert.deepEqual(restored.tally,[['free-rename',1]])
  assert.deepEqual(restored.queue,['ready','handoff'])
  assert.equal(restored.blocked,true)
  // Force an overlap: both tabs try the original exact request simultaneously.
  // Real Web Locks and actual queue code must permit one simulated RPC only.
  for(const p of [old,next])await p.evaluate(()=>{
   window.__renameOnline=true
   loadWarehouseData=async()=>{}
   loadActiveSheetTab=async()=>{}
   callRpc=async(name,args)=>{
    if(name!=='rpc_post_document')throw Error('Unexpected synthetic RPC '+name)
    const audit=JSON.parse(localStorage.getItem('rename-test-calls')||'[]')
    audit.push({key:args.p_idempotency_key,wh:args.p_warehouse_id,path:location.pathname})
    localStorage.setItem('rename-test-calls',JSON.stringify(audit))
    await new Promise(r=>setTimeout(r,250))
    return {success:true,document_id:'synthetic-post'}
   }
  })
  await Promise.all([old.evaluate(()=>syncOfflineQueue('ready')),next.evaluate(()=>syncOfflineQueue('ready'))])
  await Promise.all([old.evaluate(()=>syncOfflineQueue()),next.evaluate(()=>syncOfflineQueue('handoff'))])
  const state=await next.evaluate(()=>({calls:JSON.parse(localStorage.getItem('rename-test-calls')||'[]'),rows:readOfflineQueueStrict(),local:getMyOfflineQueue().map(x=>x.id)}))
  assert.equal(state.calls.length,1)
  assert.equal(state.calls[0].key,'rename-original-request-id')
  assert.equal(state.calls[0].wh,'rename-wh')
  assert([oldPath,newPath].includes(state.calls[0].path))
  assert.deepEqual(state.rows,jobs.slice(1),'unmatched and review-needed jobs must remain byte-equivalent in data')
  assert.deepEqual(state.local,['handoff'])
  assert.deepEqual(outbound,[],'no real backend requests')
  assert.deepEqual(errors,[],'no browser page errors')
  console.log('PASS Warehouse path migration: same-origin draft/queue retained, one simulated original request across both tabs, all other jobs retained, no external backend calls')
  await ctx.close()
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
