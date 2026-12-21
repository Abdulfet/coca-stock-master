// RC8 local handover. Shared by the reviewed Pages shell and the web build.
// A transfer has no sessions, credentials, posting data or server-side writes.
const ksMove=(()=>{
  const primary='https://korastock-v24.vercel.app/'
  const legacy='https://abdulfet.github.io/coca-stock-master/'
  const old=location.origin===new URL(legacy).origin
  const title=()=>old?rc8MoveText('ወደ አዲሱ KoraStock ቀይር','Move to the new KoraStock'):rc8MoveText('ወደ KoraStock መዛወሪያ','Move to KoraStock')
  const max=4*1024*1024,magic='KSM1'
  function ok(test){if(!test)throw Error('MOVE_INVALID')}
  function read(key,empty){
    const raw=localStorage.getItem(key)
    return raw===null?empty:JSON.parse(raw)
  }
  function object(v){ok(v&&typeof v==='object'&&!Array.isArray(v));return v}
  function str(s,n=250){ok(typeof s==='string'&&s.length<=n&&!/[\u0000-\u001f\u007f]/.test(s));return s}
  function positive(n){ok(Number.isSafeInteger(n)&&n>0);return n}
  function historyRows(rows){
    ok(Array.isArray(rows)&&rows.length<=300)
    const ids=new Set()
    return rows.map(r=>{
      const id=str(r.id,512)
      ok(id&&!ids.has(id)&&['IN','OUT','FREE','AUDIT'].includes(r.mode))
      ids.add(id)
      ok(['saved','entry','ticket','audit','cleared'].includes(r.reason))
      ok(Array.isArray(r.runs)&&r.runs.length>0)
      let qty=0
      const runs=r.runs.map(a=>{
        ok(Array.isArray(a)&&(a.length===3||a.length===4)&&Number.isSafeInteger(a[2]))
        qty+=positive(a[0])*positive(a[1]);positive(qty)
        if(a.length===4)positive(a[3])
        return a.slice()
      })
      return {id,at:positive(r.at),mode:r.mode,name:str(r.name,1024),doc:str(r.doc,512),
        reason:r.reason,target:r.target===0?0:positive(r.target),runs}
    })
  }
  function ctx(){
    const auth=rc8ReceiptContext(),who=session?.user?.id
    const org=whData.warehouse?.organization_id||session?.organization?.id
    ok(auth.token&&auth.wh&&who&&org&&whData.warehouse?.id===auth.wh&&rc8ReceiptCurrent(auth))
    const scope=JSON.stringify([org,auth.wh,who])
    return {auth,who,scope}
  }
  function same(c){const now=ctx();ok(now.auth.token===c.auth.token&&now.scope===c.scope&&navigator.onLine)}
  async function live(c){
    same(c)
    const r=await callRpc('rpc_get_initial_data',{p_token:c.auth.token,p_warehouse_id:c.auth.wh},15000)
    same(c)
    ok(r?.success===true&&r.warehouse?.id===c.auth.wh&&Array.isArray(r.items))
    ok(JSON.stringify([r.warehouse.organization_id||session?.organization?.id,c.auth.wh,c.who])===c.scope)
    ok(rc8PermissionFingerprint(r)===rc8PermissionFingerprint(whData))
    return r
  }
  function status(c){
    same(c)
    const pending=readOfflineQueueStrict().filter(x=>x.user_id===c.who).length
    const draft=object(read(getBasketDraftKey(),{}))
    const wt=object(read(getWeightDraftKey(),{}))
    const st=object(read(getTallyStorageKey(),{}))
    const length=v=>{if(v==null)return 0;ok(Array.isArray(v));return v.length}
    const basket=x=>length(x.IN)+length(x.OUT)
    const taps=x=>length(x?.strokes)
    const counts=x=>length(x.tickets)+taps(x.auditTally)+taps(x.freeTally)+
      (length(x.freeCounts)?x.freeCounts.reduce((a,row)=>a+taps(row),0):0)
    const active=Math.max(basket(baskets),basket(draft))+Math.max(length(wt.items),length(weightDraft?.items))+
      Math.max(counts(st),counts({tickets,freeCounts,auditTally}))
    return {pending,active,clear:!pending&&!active&&!isBusyAction&&!isSyncingQueue}
  }
  function sourceData(c,r){
    const journal=hasPerm('can_tally')?historyRows(read(tallyJournalKey(),[])):[]
    const local=object(read(ITEM_WEIGHTS_KEY,{})),weights=[]
    for(const it of r.items){
      if(!it.id||Number(it.unit_weight_kg)>0||!Object.prototype.hasOwnProperty.call(local,it.id))continue
      const kg=local[it.id]
      if(Number.isFinite(kg)&&kg>0)weights.push([it.id,kg])
    }
    return {version:1,scope:c.scope,journal,weights}
  }
  async function pack(data){
    const raw=new TextEncoder().encode(JSON.stringify(data))
    ok(raw.length+32<=max)
    const keyBytes=crypto.getRandomValues(new Uint8Array(16))
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt'])
    const buffer=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(magic)},key,raw)
    return {code:btoa(String.fromCharCode(...keyBytes)).slice(0,22).replace(/\+/g,'-').replace(/\//g,'_'),
      blob:new Blob([magic,iv,buffer],{type:'application/octet-stream'})}
  }
  async function unpack(file,code){
    ok(file&&file.size>32&&file.size<=max&&/^[\w-]{22}$/.test(code))
    const keyBytes=Uint8Array.from(atob(code.replace(/-/g,'+').replace(/_/g,'/')+'=='),x=>x.charCodeAt(0))
    const key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['decrypt'])
    const bytes=new Uint8Array(await file.arrayBuffer())
    ok(new TextDecoder().decode(bytes.slice(0,4))===magic)
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(4,16),additionalData:new TextEncoder().encode(magic)},key,bytes.slice(16))
    return JSON.parse(new TextDecoder().decode(raw))
  }
  // Never overwrite a destination value or invoke a posting RPC. Refuse an
  // oversized merge instead of dropping the oldest local count.
  function plan(c,r,data){
    same(c)
    ok(data.version===1&&data.scope===c.scope&&Array.isArray(data.weights))
    const history=historyRows(data.journal)
    ok(!history.length||hasPerm('can_tally'))
    const k=tallyJournalKey(),prior=read(k,[]),ids=new Set(historyRows(prior).map(a=>a.id))
    const added=history.filter(a=>!ids.has(a.id))
    ok(added.length+prior.length<=300)
    const catalog=new Map(r.items.map(i=>[i.id,i]))
    const local=object(read(ITEM_WEIGHTS_KEY,{})),extra=[]
    let skipped=history.length-added.length
    for(const pair of data.weights){
      ok(Array.isArray(pair)&&pair.length===2)
      const [id,kg]=pair
      ok(typeof id==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(id)&&Number.isFinite(kg)&&kg>0&&kg<=1000000)
      const it=catalog.get(id)
      if(!it||Number(it.unit_weight_kg)>0||Object.prototype.hasOwnProperty.call(local,id)){skipped++;continue}
      local[id]=kg;extra.push([it.name,kg])
    }
    const changes=[]
    if(added.length)changes.push([k,JSON.stringify(prior.concat(added).sort((a,b)=>b.at-a.at))])
    if(extra.length)changes.push([ITEM_WEIGHTS_KEY,JSON.stringify(local)])
    return {changes,extra,added:added.length,skipped}
  }
  function commit(c,p){
    same(c);ok(status(c).clear)
    const undo=[]
    try{
      for(const [key,value] of p.changes){
        const prev=localStorage.getItem(key)
        localStorage.setItem(key,value);undo.push([key,prev,value])
        ok(localStorage.getItem(key)===value)
      }
    }catch(e){
      for(const [key,prev,now] of undo.reverse()){
        if(localStorage.getItem(key)===now){
          if(prev===null)localStorage.removeItem(key)
          else localStorage.setItem(key,prev)
        }
      }
      throw e
    }
    _localWeightMapCache=null;_unitWeightMemo.clear()
  }
  async function open(){
    const L=rc8MoveText
    openMainModal(title(),'<section id="ksMove" style="display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:10px;font-size:14px;line-height:1.55;overflow-wrap:anywhere"></section>',
      '<button type="button" class="btn muted" style="grid-column:1/-1" onclick="closeMainModal()">'+esc(t('close'))+'</button>')
    const host=document.getElementById('ksMove')
    const active=()=>host.isConnected&&document.getElementById('mainModal')?.classList.contains('open')
    function el(tag,text,parent=host){
      const n=document.createElement(tag)
      n.textContent=text;parent.append(n)
      return n
    }
    const msg=el('div',L('መጋዘኑን በማረጋገጥ ላይ…','Verifying warehouse…'))
    msg.setAttribute('role','status')
    msg.style.cssText='padding:12px;background:var(--surface);border:1px solid var(--border-strong);border-radius:12px;font-weight:bold'
    const warn=el('div','')
    warn.setAttribute('role','alert')
    warn.hidden=true
    const error=()=>{if(active()){
      warn.hidden=false;warn.textContent=L('አልተጠናቀቀም። ግንኙነት፣ መለያ፣ መጋዘን፣ ፋይልና ኮድ ያረጋግጡ። የድሮውን ዳታ አያጥፉ።','Could not complete. Check connection, account, warehouse, file and code. Keep the original data.')
    }}
    function button(id,label,fn,parent=host){
      const b=el('button',label,parent);b.id=id;b.className='btn teal';b.type='button'
      b.style.cssText='min-width:0;height:auto;min-height:42px;white-space:normal'
      b.onclick=async()=>{
        if(b.disabled)return
        b.disabled=true;warn.hidden=true
        try{await fn(b)}catch{error()}finally{b.disabled=false}
      }
      return b
    }
    try{
      const c=ctx(),r=await live(c)
      if(!active())return
      const state=status(c)
      const label=r.warehouse.name||whData.warehouse.name
      msg.textContent='✓ '+label+' · '+L('የሚጠብቁ','Pending')+' '+state.pending+' · '+L('ተመን','Rate')+' '+(formCfg.laborRatePerQtl??50)+' '+L('ብር','ETB')
      if(!state.clear){
        el('strong',L('የሚጠብቅ ሥራ አለ። ያልተላኩ ሰነዶችን፣ ቅርጫት፣ ትኬት፣ ቆጠራና የክብደት ዝርዝር ይፈትሹ። ዳግም አይመዝግቡ።','Finish or review queued work, baskets, tickets, counts and weight drafts first. Do not post twice.'))
        if(state.pending)button('ksMoveQueue',L('የሚጠብቁ ሰነዶች','Review queue'),()=>openOfflineQueueModal())
        button('ksMoveRetry',L('እንደገና ፈትሽ','Check again'),open)
        return
      }
      el('div',L('ክምችትና ሰነዶች በተመሳሳይ መለያ ይታያሉ። ዳግም አይመዝግቡ። በእያንዳንዱ መጋዘን የክፍያ ተመኑንና የመጨረሻውን ሰነድ ያመሳክሩ።','Use the same account and warehouse. Posted stock and documents are shared. Check the rate and last document in each warehouse. Never enter them again.'))
      const link=(id,href,text)=>{
        const a=el('a',text);a.className='btn muted';a.id=id;a.target='_blank';a.rel='noopener noreferrer';a.href=href
        a.onclick=e=>{try{same(c);ok(status(c).clear)}catch{e.preventDefault();error()}}
      }
      if(old){
        const data=sourceData(c,r)
        el('strong',L('የቆጠራ ታሪክ','Count history')+' '+data.journal.length+' · '+L('የስልክ ክብደቶች','Local weights')+' '+data.weights.length)
        if(data.journal.length||data.weights.length){
          el('small',L('እነዚህን ለማዛወር ፋይሉን ያውርዱ፣ ኮዱን ይቅዱ። በአዲሱ ምናሌ “ወደ KoraStock መዛወሪያ” ይምረጡ። ኮዱን በሚስጥር ይጠብቁ።','Optional. Download the encrypted file and copy its code. In the new app choose Move to KoraStock. Keep the code private.'))
          button('ksMoveExport',L('የመዛወሪያ ፋይል አውርድ','Download transfer file'),async b=>{
            same(c);ok(status(c).clear)
            const packed=await pack(sourceData(c,await live(c)))
            if(!active())return
            same(c);ok(status(c).clear)
            const download=()=>{same(c);downloadBlobLocally(packed.blob,'KoraStock-'+Date.now()+'.ksmove')}
            download()
            const box=document.createElement('div');b.replaceWith(box)
            const code=el('input','',box);code.value=packed.code;code.readOnly=true;code.className='inp mono';code.id='ksMoveKey'
            code.setAttribute('aria-label',L('የፋይል ኮድ','Transfer code'))
            button('ksMoveCopy',L('ኮድ ቅዳ','Copy code'),async btn=>{
              same(c);code.select();if(await copyTextSilent(code.value))btn.textContent=L('ተቀድቷል ✓','Copied ✓')
            },box)
            button('ksMoveAgain',L('ያንኑ ፋይል እንደገና አውርድ','Download same file again'),download,box).className='btn muted'
          })
        }
        link('ksMoveStart',primary,L('አዲሱን KoraStock ክፈት','Open new KoraStock'))
        el('small',L('በአዲሱ ላይ ከጀመሩ በኋላ በዚህ ላይ ምዝገባ አይቀጥሉ። የድሮውን ዳታ አያጥፉ።','Once you switch, use only the new site for new entries. Retain old site data.'))
        return
      }
      if(deferredInstallPrompt)button('ksMoveInstall',L('KoraStock ጫን','Install KoraStock'),triggerPwaInstall)
      else if(!matchMedia('(display-mode: standalone)').matches&&!navigator.standalone)
        el('small',L('ለመጫን በአሳሹ ምናሌ “Install app” ወይም “Add to Home Screen” ይምረጡ።','Use Install app or Add to Home Screen in your browser menu.'))
      const pane=el('div','');pane.style.cssText='min-width:0;display:grid;gap:8px'
      el('strong',L('የስልክ መረጃ አስገባ (አማራጭ)','Import local history and weights (optional)'),pane)
      const file=el('input','',pane);file.type='file';file.id='ksMoveFile';file.style.cssText='width:100%;min-width:0;max-width:100%'
      file.setAttribute('aria-label',L('የመዛወሪያ ፋይል','Transfer file'))
      const pin=el('input','',pane)
      pin.type='password';pin.autocomplete='off';pin.className='inp';pin.id='ksMoveKey'
      pin.placeholder=L('የፋይሉን ኮድ ይለጥፉ','Paste transfer code')
      pin.setAttribute('aria-label',pin.placeholder)
      const preview=el('div','')
      file.onchange=pin.oninput=()=>preview.replaceChildren()
      button('ksMovePreview',L('ፋይሉን ፈትሽ','Check file'),async()=>{
        preview.replaceChildren()
        const f=file.files?.[0],code=pin.value.trim()
        const data=await unpack(f,code)
        const first=plan(c,await live(c),data)
        if(!active()||f!==file.files?.[0]||code!==pin.value.trim())return
        el('strong',L('የቆጠራ ታሪክ','History')+' '+first.added+' · '+L('ክብደት','Weights')+' '+first.extra.length+' · '+L('የተዘለለ','Skipped')+' '+first.skipped,preview)
        if(first.extra.length){
          const list=el('div','',preview);list.style.cssText='max-height:25vh;overflow:auto'
          for(const [name,kg] of first.extra)el('div',name+' · '+kg+' '+L('ኪ.ግ/ፍሬ','kg/pc'),list)
        }
        if(!first.changes.length){el('p',L('የሚጨመር መረጃ የለም።','Nothing new to import.'),preview);return}
        button('ksMoveConfirm',L('የታየውን ብቻ አስገባ','Import reviewed data'),async btn=>{
          const fresh=plan(c,await live(c),data)
          if(!active()||!btn.isConnected)return
          ok(JSON.stringify(first)===JSON.stringify(fresh))
          commit(c,fresh)
          pin.value='';file.value='';pane.remove();preview.replaceChildren()
          el('strong',L('✓ የስልክ መረጃ ተቀምጧል። ክምችት አልተቀየረም።','✓ Device data imported. Stock unchanged.'),preview).id='ksMoveDone'
        },preview)
      },pane)
      link('ksMoveSource',legacy,L('የድሮውን መተግበሪያ ክፈት','Open original app'))
    }catch{msg.textContent=L('ማረጋገጥ አልተቻለም','Verification unavailable');error()
      button('ksMoveRetry',L('እንደገና ፈትሽ','Check again'),open)}
  }
  return {open,title}
})();
