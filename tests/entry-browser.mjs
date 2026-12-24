import assert from 'node:assert/strict'

// A separate browser context uses the intercepted HTML of each actual build.
// The recovery browser test intercepts the page and blocks external data and logins.
export async function checkEntry(page,width){
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  const start=await page.evaluate(async()=>{
    callRpc=async()=>{throw Error('Unexpected data request')}
    session={token:'test',user:{id:'tester',full_name:'QA'},organization:{id:'org',name:'Sample Metals'},warehouses:[{id:'qa',name:'Warehouse A'}]}
    localStorage.setItem(SESSION_KEY,JSON.stringify(session))
    currentWhId='qa'
    whData.warehouse={id:'qa',name:'Warehouse A',organization_id:'org',low_limit:5}
    whData.permissions={can_view_entry:true,can_tally:true,can_in:true,can_out:true,can_view_map:true,can_view_daily:true,can_view_reports:true}
    whData.items=Array.from({length:74},(_,i)=>({
      id:'row'+i, name:(i+1)+'×10', category_name:i<60?'Angle':'Flat Bar',
      stock:i===0?25030:i===1?5:i===72?null:i===73?-3:i>=56?0:2500+i
    }))
    document.getElementById('loginGate').style.display='none'
    document.getElementById('appShell').style.display='flex'
    document.getElementById('selWarehouse').replaceChildren(new Option('Warehouse A','qa'))
    document.getElementById('inpDocNo').value='1555'
    appTheme='light'
    lang='en'
    freeCounts[0].strokes=[{qty:5,mult:5,ts:1}]
    rebuildWarehouseItemIndexes()
    toggleLang()
    await document.fonts.load('800 12px "Noto Sans Ethiopic"', 'ብዛት')
    await document.fonts.ready
    return [document.documentElement.lang,document.querySelectorAll('#tilesGrid .tile').length,
      document.querySelector('#badgeNavTally').textContent,Array.from(document.querySelectorAll('#entryFilterBar b'),el=>Number(el.textContent))]
  })
  assert.deepEqual(start,['am',74,'1',[74,56,1,16,2]])
  const read=()=>page.evaluate(()=>{
    const grid=document.querySelector('#tilesGrid')
    const nav=document.querySelector('#bottomNav').getBoundingClientRect()
    const last=grid.lastElementChild.getBoundingClientRect()
    const first=[...grid.children].find(t=>t.getBoundingClientRect().bottom>grid.getBoundingClientRect().top)
    return {name:first.querySelector('.tile-name').textContent,doc:document.getElementById('inpDocNo').value,
      badge:document.querySelector('#badgeNavTally').textContent,visible:nav.height>0&&last.bottom<=nav.top&&last.bottom<=grid.getBoundingClientRect().bottom+1,
      overflow:grid.scrollWidth>grid.clientWidth+1,lang:document.documentElement.lang,top:grid.scrollTop}
  })
  const style=await page.evaluate(()=>{
    const family=getComputedStyle(document.querySelector('#inpQuickQty'),'::placeholder').fontFamily
    const color=getComputedStyle(document.querySelector('.tile-name')).color
    const note=document.querySelector('#localCountNote')
    return [family.includes('Noto Sans Ethiopic'),color===getComputedStyle(document.body).color,!note.hidden,note.textContent.endsWith('1')]
  })
  assert.deepEqual(style,[true,true,true,true])
  await page.locator('#tilesGrid').evaluate(grid=>{grid.scrollTop=340})
  const middle=await read()
  await page.evaluate(()=>toggleLang())
  assert.equal((await read()).name,middle.name)
  await page.evaluate(()=>toggleLang())
  await page.locator('#tilesGrid').evaluate(grid=>{grid.scrollTop=grid.scrollHeight})
  const am=await read()
  assert(am.visible&&!am.overflow&&am.top>0,JSON.stringify(am))
  await page.evaluate(()=>toggleLang())
  const en=await read()
  assert.equal(en.lang,'en')
  assert.equal(en.doc,'1555')
  assert.equal(en.badge,'1')
  assert.equal(en.name,am.name)
  assert(en.visible&&!en.overflow,JSON.stringify(en))
  await page.locator('#tilesGrid').evaluate(grid=>{grid.scrollTop=0})
  const posts=await page.evaluate(async()=>{
    let sends=0,accepted=0
    const before=[]
    const submit=key=>postDocumentDurably({p_token:session.token,p_warehouse_id:currentWhId,p_doc_type:'OUT',p_doc_no:'1555',
      p_items:[{item_id:'row0',qty:5}],p_idempotency_key:key},()=>{accepted++;return true})
    callRpc=async(name,params)=>{
      if(name!=='rpc_post_document')throw Error('Unexpected mock RPC')
      sends++
      const jobs=readOfflineQueueStrict()
      before.push(jobs.length===1 && jobs[0].params.p_idempotency_key===params.p_idempotency_key && !('p_token' in jobs[0].params))
      if(sends===3)throw Error('Failed to fetch')
      return sends===1?{success:true,document_id:'sample'}:{success:false,error:'REJECTED'}
    }
    const success=await submit('first'), reject=await submit('second'), pending=await submit('third'), blocked=await submit('fourth')
    const jobs=readOfflineQueueStrict()
    return [success.kind,reject.kind,pending.kind,blocked.kind,sends,accepted,before,jobs.length,jobs[0]?.params.p_idempotency_key]
  })
  assert.deepEqual(posts,['posted','rejected','pending','blocked',3,2,[true,true,true],1,'third'])
  const result=await page.evaluate(()=>{
    const search=document.getElementById('inpSearch')
    const grid=document.getElementById('tilesGrid')
    const count=()=>grid.querySelectorAll('.tile').length
    setEntryFilter('ZERO')
    const zero=[count(),grid.scrollTop,grid.querySelectorAll('.tile-bal.zero').length]
    search.value='1×10'
    document.querySelector('#inpQuickQty').value='1'
    quickAdd()
    if(getBasket().length)throw Error('Filtered-out stock added')
    document.querySelector('#inpQuickQty').value=''
    search.value='Angle'
    renderTiles()
    const matches=count()
    toggleLang()
    const same=entryFilter==='ZERO'&&search.value==='Angle'&&count()===matches
    search.value=''
    setEntryFilter('CHECK')
    const check=Array.from(grid.querySelectorAll('.tile-bal.check'),t=>t.lastChild.textContent).sort()
    setEntryFilter('IN_STOCK')
    const positive=count()
    setEntryFilter('LOW')
    const low=count()
    whData.warehouse.low_limit=0
    renderEntryFilterChips()
    renderTiles()
    const none=count()
    setEntryFilter('ALL')
    setEntryMode('IN')
    const received=count()
    whData.permissions.can_tally=false
    renderTiles()
    const hidden=grid.querySelectorAll('.tile-cnt-btn').length
    whData.permissions.can_view_entry=false
    renderEntryFilterChips()
    renderTiles()
    return [zero,matches,same,check,positive,low,none,received,hidden,count(),document.getElementById('entryFilterBar').childElementCount]
  })
  assert.deepEqual(result,[[16,0,16],4,true,['-3','—'],56,1,0,74,0,0,0])
  assert.deepEqual(errors,[])
  console.log('PASS Entry',width,'language, scroll, last row, tally, stock states, filters, search, permissions, durable posting and ambiguous outcome')
}
