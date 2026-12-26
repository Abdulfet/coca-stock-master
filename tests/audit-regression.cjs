const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync('index.html','utf8');
function extract(name){
 const m=new RegExp('^    (?:async )?function '+name+'\\(','m').exec(src);
 assert.ok(m,name);
 const line=src.slice(m.index,src.indexOf('\n',m.index));
 try {new vm.Script(line);return line;}catch{}
 const end=src.indexOf('\n    }',m.index);
 return src.slice(m.index,end+6);
}
const noop=()=>{}, t=k=>k;
function make(names,extra={}){
 const c={showToast:noop,t,vib:noop,renderSheet:noop,renderTiles:noop,renderEntryFilterChips:noop,rc8MoveText:(a,b)=>b,hasPerm:()=>true,activeRequestSession:()=>true,rc8WarehouseBlocked:()=>false,canViewStockPeriodTab:()=>true,rc8ReceiptContext:()=>({token:'test',wh:'A'}),warehouseEpoch:1,currentWhId:'A',session:{token:'test',user:{id:'u'}},navigator:{onLine:true},...extra};
 c.rc8ReceiptCurrent=extra.rc8ReceiptCurrent||((ctx)=>ctx.wh===c.currentWhId&&ctx.token===c.session?.token);
 vm.createContext(c);vm.runInContext(names.map(extract).join('\n'),c);return c;
}
let passed=0, failed=0;
async function test(name,fn){try{await fn();passed++;console.log('PASS',name)}catch(e){failed++;console.error('FAIL',name,e)}}
(async()=>{
await test('F01 strict permissions and separate local export',()=>{
 const c=make(['hasPerm','canExportLocallyDocStudio'],{whData:{warehouse:{id:'A'},permissions:{}},isBranchAdminNow:()=>false,sheetTab:'DAILY'});
 assert.equal(c.hasPerm('can_out'),false);
 c.whData.permissions={can_export_local:false,send_daily_today:true};
 assert.equal(c.canExportLocallyDocStudio({isStock:false,todayOnly:true}),false);
 c.whData.permissions.can_export_local=true;assert.equal(c.canExportLocallyDocStudio({isStock:false}),true);
 c.currentWhId='B';assert.equal(c.hasPerm('can_export_local'),false);
});
await test('F02 stale daily and stock errors cannot overwrite new warehouse',async()=>{
 for(const stock of [false,true]){
  let reject;
  const c=make([stock?'loadStock':'loadDaily'],{dailyLoadSeq:0,stockLoadSeq:0,dailyRows:[],stockRows:[],dailyLoadAll:false,dailyHistoryComplete:false,dailyRowsVerified:false,stockRowsVerified:false,sheetTab:stock?'WEEK':'DAILY',serverClockOffsetMs:0,setSheetLoading:noop,callRpc:()=>new Promise((r,j)=>reject=j),getPeriodBounds:()=>({}),loadSheetCache:w=>[{warehouse_id:w}],isNetworkError:()=>true});
  const a=stock?c.loadStock():c.loadDaily();c.currentWhId='B';c.warehouseEpoch++;c.dailyRows=c.stockRows=[{warehouse_id:'B'}];reject(Error('Failed to fetch'));await a;
  assert.equal((stock?c.stockRows:c.dailyRows)[0].warehouse_id,'B');
 }
});
await test('F03 delayed picker cannot replace new warehouse data or open modal',async()=>{
 let resolve,opened=false;
 const c=make(['openPullDailyDocToWeightModal'],{currentView:'weight',weightDialogSerial:1,dailyRows:[],serverClockOffsetMs:0,callRpc:()=>new Promise(r=>resolve=r),openMainModal:()=>opened=true});
 const a=c.openPullDailyDocToWeightModal();c.currentWhId='B';c.warehouseEpoch++;resolve({success:true,rows:[{document_id:'dA'}]});await a;
 assert.equal(c.dailyRows.length,0);assert.equal(opened,false);
 opened=false; const d=make(['openPullDailyDocToWeightModal'],{currentView:'weight',weightDialogSerial:1,dailyRows:[],serverClockOffsetMs:0,callRpc:()=>new Promise(r=>resolve=r),openMainModal:()=>opened=true}); const late=d.openPullDailyDocToWeightModal();d.weightDialogSerial++;resolve({success:true,rows:[{document_id:'late'}]});await late;assert.equal(opened,false);
});
await test('F04 duplicate source and mixed-customer voucher protection',()=>{
 const rows=[{document_id:'1',doc_type:'IN',party_name:'A',doc_no:'1',qty_in:5,item_name:'Metal A'},{document_id:'2',doc_type:'OUT',party_name:'B',doc_no:'2',qty_out:6,item_name:'Metal B'}];let opts;
 const c=make(['pullDailyDocIntoWeight','openWeightDraftVoucherModal'],{currentView:'weight',weightDialogSerial:1,document:{activeElement:null},weightDailyPicker:{ctx:{token:'test',wh:'A'},epoch:1,dialog:1,rows},weightDraft:{party:'',docNo:'',ref:'',items:[]},itemByIdMap:new Map(),whData:{items:[]},displayRef:()=>'-',getItemUnitWeightKg:()=>10,laborOrigin:()=> 'formula',saveWeightDraft:noop,closeMainModal:noop,renderWeightView:noop,t:()=>()=>'',getAddisDateStr:()=>'',openLaborPayModal:o=>opts=o});
 c.pullDailyDocIntoWeight('1');c.weightDialogSerial++;c.pullDailyDocIntoWeight('2');assert.equal(c.weightDraft.items.length,1);c.weightDailyPicker.dialog=c.weightDialogSerial;c.pullDailyDocIntoWeight('2');c.pullDailyDocIntoWeight('2');
 assert.equal(c.weightDraft.items.length,2);assert.equal(c.weightDraft.workType,'MIXED');c.openWeightDraftVoucherModal();assert.equal(opts.multiParty,true);assert.equal(opts.kg,110);
});
await test('F05 basket rejects zero, blank, negative, fractional and overflow',()=>{
 for(const qty of [0,'',-1,1.5,Number.MAX_SAFE_INTEGER+1]){
  const c=make(['pullBasketToWeight'],{getBasket:()=>[{item_id:'a',qty,name:'Metal'}],weightDraft:{items:[]}});
  c.pullBasketToWeight();assert.equal(c.weightDraft.items.length,0);
 }
});
await test('F06 incomplete structured paste rejected',()=>{
 const c=make(['parsePastedWeightLines'],{rc8ItemInputName:x=>x,resolveFreeItemUnitWeightKg:()=>10,laborLine:x=>x});
 const text='▫️ 01. Metal A\nየገባ ብዛት፦ [+10]';
 assert.equal(c.parsePastedWeightLines(text).length,1);
 assert.equal(c.parsePastedWeightLines(text+'\n▫️ 02. Metal B\nየአሁኑ ቀሪ፦ 40').length,0);
});
await test('F07 immutable overlay exposes negative balance and reverses correctly',()=>{
 let jobs=[{post_unconfirmed:false,params:{p_warehouse_id:'A',p_doc_type:'OUT',p_items:[{item_id:'x',qty:8}]}}];
 const c=make(['applyPendingOfflineOverlays','queuePostingUnconfirmed','applyOfflineStockDelta'],{getMyOfflineQueue:()=>jobs,docNumInt:()=>0,whData:{items:[{id:'x',stock:5}]},loadWhCache:()=>null,rebuildWarehouseItemIndexes:noop});
 const base={items:[{id:'x',stock:5}]};assert.equal(c.applyPendingOfflineOverlays(base,'A').items[0].stock,-3);assert.equal(base.items[0].stock,5);
 jobs=[];assert.equal(c.applyPendingOfflineOverlays(base,'A').items[0].stock,5);c.applyOfflineStockDelta('IN',[],'A');assert.equal(c.whData.items[0].stock,null);
});
function syncContext(status,job){
 let queue=[job];const c=make(['syncOfflineQueue','queuePostingUnconfirmed','isNetworkError','offlineJobMatchesCurrentScope'],{lang:'en',currentView:'entry',session:{token:'test',user:{id:'u'},warehouses:[{id:'A'}]},whData:{warehouse:{id:'A'}},isSyncingQueue:false,getMyOfflineQueue:()=>queue,readOfflineQueueStrict:()=>queue,withQueueLock:async f=>f(),saveJson:(k,v)=>{queue=v;return true},QUEUE_KEY:'q',callRpc:async()=>{throw Object.assign(Error('HTTP_'+status),{isHttpError:true,status})},offlinePendingWarning:()=>'',mapRpcError:x=>x,updateSyncPill:noop,renderDrawerMenu:noop,loadWarehouseData:noop,loadActiveSheetTab:noop});
 return {c,queue:()=>queue};
}
const baseJob=()=>({id:'j',user_id:'u',params:{p_warehouse_id:'A',p_idempotency_key:'key',p_doc_type:'IN',p_items:[]},post_unconfirmed:false});
await test('F08 429/503 remain retryable, 400 does not',async()=>{
 for(const status of [429,503,400]){const {c,queue}=syncContext(status,baseJob());await c.syncOfflineQueue();assert.equal(queue()[0].permanent_err,status===400);assert.equal(queue()[0].params.p_idempotency_key,'key');assert.equal(queue()[0].post_unconfirmed,true);}
});
await test('F09 storage failure returned to caller',()=>{
 const c=make(['flushWeightDraftNow'],{_wtSaveTimer:null,getWeightDraftKey:()=> 'key',weightDraft:{items:[{qty:2}]},saveJson:()=>false});
 assert.equal(c.flushWeightDraftNow(),false);c.saveJson=()=>true;assert.equal(c.flushWeightDraftNow(),true);
});
await test('F10 CSV formula neutralization including whitespace, LF and BOM',()=>{
 const c=make(['csvCell','rc8ReceiptCsvCell']);
 for(const sample of ['\n=1+1','  +1','\uFEFF@SUM(1)','\t-1+1'])assert.match(c.csvCell(sample),/^"?'/);
 assert.equal(c.csvCell(-2.5),'-2.5');assert.equal(c.csvCell('a,b'),'"a,b"');
});
await test('F11 durable before send, stable key, credentials omitted, storage rejects send',async()=>{
 for(const [status,credential,save] of [['success',false,true],['timeout',false,true],['timeout',true,true],['success',false,false],['stale',false,true]]){
  let queue=[],calls=0,accepted=0;
  const c=make(['postDocumentDurably'],{withQueueLock:async f=>f(),readOfflineQueueStrict:()=>queue,saveJson:(k,v)=>{if(!save)return false;queue=v;return true},QUEUE_KEY:'q',makeIdemKey:()=> 'queue1',updateSyncPill:noop,offlinePendingWarning:()=> 'pending',callRpc:async()=>{
   calls++;assert.equal(queue.length,1);assert.equal(queue[0].params.p_idempotency_key,'key');assert.equal('p_token' in queue[0].params,false);assert.equal('p_admin_override_pin' in queue[0].params,false);
   if(status==='stale'){c.session=null;throw Error('STALE_SESSION')}if(status==='timeout')throw Error('timeout');return {success:true};
  }});
  const result=await c.postDocumentDurably({p_token:'test',p_warehouse_id:'A',p_idempotency_key:'key',p_admin_override_pin:credential?'secret':null},()=>{accepted++;return true});
  assert.equal(calls,save?1:0);
  if(!save){assert.equal(result.kind,'blocked');assert.equal(accepted,0)}
  else if(status==='success'){assert.equal(result.kind,'posted');assert.equal(queue.length,0);assert.equal(accepted,1)}
  else {assert.equal(result.kind,'pending');assert.equal(queue.length,1);assert.equal(queue[0].review_required,credential||status==='stale');assert.equal(queue[0].credential_intent,credential)}
 }
 const {c}=syncContext(503,{...baseJob(),credential_intent:true});c.callRpc=()=>assert.fail('credential replay');await c.syncOfflineQueue();
});
await test('F12 offline partial full-history cannot be exported',async()=>{
 let warned=false;
 const c=make(['exportSheetCsv'],{whLoadSeq:1,sheetTab:'DAILY',canExportLocallyDocStudio:()=>true,navigator:{onLine:false},dailyHistoryComplete:false,dailyRowsVerified:false,resolveDailyDateRange:()=>({needsFullHistory:true,isAll:true,label:'Full history'}),docStudioState:{},showToast:()=>warned=true});
 await c.exportSheetCsv(false,false,null,false,true,false);assert.equal(warned,true);
});
await test('F13 offline queue account/organization/warehouse scope',()=>{
 const job=(user_id,org_id,p_warehouse_id)=>({user_id,org_id,params:{p_warehouse_id}});
 const jobs=[job('u','O','A'),job('u','OTHER','A'),job('another','O','A'),job('u','','A'),job('u','O','Z'),job('u','','Z')];
 const c=make(['offlineJobMatchesCurrentScope','getMyOfflineQueue'],{session:{token:'test',user:{id:'u'},organization:{id:'O'},warehouses:[{id:'A',organization_id:'O'}]},whData:{warehouse:{id:'A',organization_id:'O'}},getAllOfflineQueue:()=>jobs});
 assert.deepEqual(Array.from(c.getMyOfflineQueue()),[jobs[0],jobs[3]]);
 assert.equal(jobs.length,6,'foreign jobs retained');
 c.session.organization.id='OTHER';c.session.warehouses=[{id:'Z',organization_id:'OTHER'}];c.currentWhId='Z';c.whData={warehouse:{id:'Z',organization_id:'OTHER'}};
 assert.deepEqual(Array.from(c.getMyOfflineQueue()),[jobs[5]]);
 // A stale loaded warehouse can never rehabilitate a legacy row with no org.
 c.currentWhId='A';c.whData={warehouse:{id:'A'},org_warehouses:[{id:'A'}]};
 assert.deepEqual(Array.from(c.getMyOfflineQueue()),[jobs[5]]);
 assert.equal(jobs.length,6);
});
await test('F14 offline durable draft handoff blocks replay on storage failure',async()=>{
 for(const scenario of ['queue-fail','draft-fail','release-fail','success']){
  let queue=[],writes=0,accepted=0,overlays=0;
  const c=make(['enqueueOfflineJob','offlineJobMatchesCurrentScope','draftHandoffWarning'],{whData:{warehouse:{id:'A',organization_id:'Org'}},session:{token:'test',user:{id:'u'},organization:{id:'Org'},warehouses:[{id:'A'}]},lang:'en',withQueueLock:async f=>f(),readOfflineQueueStrict:()=>queue,QUEUE_KEY:'q',makeIdemKey:()=> 'job',saveJson:(k,v)=>{writes++;if(scenario==='queue-fail'||(scenario==='release-fail'&&writes===2))return false;queue=v;return true},applyOfflineStockDelta:()=>overlays++,updateSyncPill:noop,renderDrawerMenu:noop});
  const ok=await c.enqueueOfflineJob({p_token:'test',p_warehouse_id:'A',p_doc_type:'IN',p_idempotency_key:'original',p_items:[{item_id:'I',qty:1}]},{},false,()=>{
    accepted++;assert.equal(queue[0].draft_handoff_pending,true);assert.equal(queue[0].review_required,true);assert.equal('p_token' in queue[0].params,false);return scenario!=='draft-fail';
  });
  assert.equal(ok,scenario==='success');
  if(scenario==='queue-fail'){assert.equal(accepted,0);assert.equal(queue.length,0);}
  else{assert.equal(queue.length,1);assert.equal(queue[0].params.p_idempotency_key,'original');assert.equal(queue[0].draft_handoff_pending,scenario!=='success');assert.equal(accepted,1);}
  assert.equal(overlays,scenario==='success'?1:0);
 }
 const {c}=syncContext(503,{...baseJob(),draft_handoff_pending:true,review_required:true});c.callRpc=()=>assert.fail('incomplete draft handoff must never replay');await c.syncOfflineQueue();await c.syncOfflineQueue('j');
});
await test('F15 failed debounce saves remain dirty until durable retry',()=>{
 let canWrite=false, saved=0;
 const c=make(['flushBasketDraftNow','flushWeightDraftNow','flushTallyStateNow','flushAllPendingDraftTimers'],{
  _basketSaveTimer:null,_wtSaveTimer:null,_tallySaveTimer:null,_basketDraftDirty:true,_wtDraftDirty:true,_tallyDraftDirty:true,baskets:{OUT:[{item_id:'I',qty:2}],IN:[]},
  getBasketDraftKey:()=> 'basket',getWeightDraftKey:()=> 'weight',getTallyStorageKey:()=> 'tally',weightDraft:{items:[{qty:2}]},saveJson:()=>{saved++;return canWrite},
  syncActiveFreeRef:noop,tallyTab:'FREE',carryMult:5,tickets:[],activeTicketId:'',freeCounts:[],activeFreeId:'',auditTally:{strokes:[]}
 });
 assert.equal(c.flushAllPendingDraftTimers(),false);assert.equal(saved,3);assert.equal(c._basketDraftDirty,true);assert.equal(c._wtDraftDirty,true);assert.equal(c._tallyDraftDirty,true);
 canWrite=true;assert.equal(c.flushAllPendingDraftTimers(),true);assert.equal(saved,6);assert.equal(c._basketDraftDirty,false);assert.equal(c._wtDraftDirty,false);assert.equal(c._tallyDraftDirty,false);
 assert.equal(c.flushAllPendingDraftTimers(),true);assert.equal(saved,6,'clean drafts not rewritten');
});
await test('F16 explicit draft reconciliation refuses duplicate source and never sends',async()=>{
 const job={...baseJob(),org_id:'Org',draft_handoff_pending:true,review_required:true,params:{...baseJob().params,p_items:[{item_id:'I',qty:1}]}};
 let queue=[job],confirmed=0,flushes=0;
 const c=make(['resolveOfflineDraftHandoff','offlineJobMatchesCurrentScope'],{session:{token:'test',user:{id:'u'},organization:{id:'Org'},warehouses:[{id:'A'}]},whData:{warehouse:{id:'A',organization_id:'Org'}},baskets:{OUT:[{item_id:'I'}],IN:[]},tickets:[],withQueueLock:async f=>f(),readOfflineQueueStrict:()=>queue,QUEUE_KEY:'q',saveJson:(k,v)=>{queue=v;return true},confirm:()=>{confirmed++;return true},flushBasketDraftNow:()=>{flushes++;return true},flushTallyStateNow:()=>{flushes++;return true},updateSyncPill:noop,renderDrawerMenu:noop,openOfflineQueueModal:noop});
 await c.resolveOfflineDraftHandoff('j');assert.equal(confirmed,0);assert.equal(queue[0].draft_handoff_pending,true);
 c.baskets.OUT=[];await c.resolveOfflineDraftHandoff('j');assert.equal(confirmed,1);assert.equal(flushes,2);assert.equal(queue[0].draft_handoff_pending,false);assert.equal(queue[0].review_required,true);assert.equal(queue[0].params.p_idempotency_key,'key');
});
await test('F17 report validation keeps stable IDs distinct and refuses foreign/duplicate/malformed rows',()=>{
 const c=make(['validReportRows','reportExplicitlyIncomplete']);
 const a={item_id:'A1',item_name:'Same name',warehouse_id:'A',opening_qty:'5',closing_qty:4,in_qty:1,out_qty:2,adj_net_qty:0};
 const b={...a,item_id:'A2'};
 assert.equal(c.validReportRows([a,b],'A','stock'),true);
 assert.equal(c.validReportRows([a,{...b,item_id:'A1'}],'A','stock'),false);
 assert.equal(c.validReportRows([a,{...b,warehouse_id:'B'}],'A','stock'),false);
 assert.equal(c.validReportRows([a,{...b,closing_qty:'NaN'}],'A','stock'),false);
 assert.equal(c.validReportRows([{ledger_id:'1',qty_in:2},{ledger_id:1,qty_in:2}],'A','daily'),false);
 assert.equal(c.validReportRows([{ledger_id:'1',qty_in:2},{ledger_id:'2',qty_out:3}],'A','daily'),true);
 assert.equal(c.reportExplicitlyIncomplete({success:true,rows:[],has_more:true}),true);
 assert.equal(c.reportExplicitlyIncomplete({success:true,rows:[],complete:false}),true);
 assert.equal(c.reportExplicitlyIncomplete({success:true,rows:[]}),false,'legacy response shape supported');
});
await test('F18 explicitly incomplete daily history never verifies or replaces report cache',async()=>{
 let cached=0,warned=0;
 const c=make(['loadDaily','validReportRows','reportExplicitlyIncomplete'],{dailyLoadSeq:0,dailyLoadAll:true,dailyRowsVerified:true,dailyHistoryComplete:true,dailyRows:[],sheetTab:'WEEK',serverClockOffsetMs:0,setSheetLoading:noop,callRpc:async()=>({success:true,rows:[{ledger_id:'1',qty_in:1}],has_more:true}),saveSheetCache:()=>cached++,showToast:()=>warned++});
 await c.loadDaily(false);assert.equal(c.dailyRows.length,1);assert.equal(c.dailyRowsVerified,false);assert.equal(c.dailyHistoryComplete,false);assert.equal(cached,0);assert.equal(warned,1);
});
await test('F19 stale cross-tenant jobs remain intact and are never replayed',async()=>{
 const legacy={...baseJob(),id:'legacy',org_id:'',params:{...baseJob().params,p_warehouse_id:'OLD'}};
 const foreign={...baseJob(),id:'foreign',org_id:'OTHER',params:{...baseJob().params,p_warehouse_id:'NEW'}};
 let queue=[legacy,foreign],calls=0;
 const c=make(['syncOfflineQueue','offlineJobMatchesCurrentScope','getMyOfflineQueue','queuePostingUnconfirmed','isNetworkError'],{
  session:{token:'test',user:{id:'u'},organization:{id:'CURRENT'},warehouses:[{id:'NEW',organization_id:'CURRENT'}]},
  currentWhId:'OLD',whData:{warehouse:{id:'OLD'},org_warehouses:[{id:'OLD'}]},isSyncingQueue:false,lang:'en',
  getAllOfflineQueue:()=>queue,readOfflineQueueStrict:()=>queue,withQueueLock:async f=>f(),saveJson:(k,v)=>{queue=v;return true},QUEUE_KEY:'q',
  callRpc:async()=>{calls++;throw Error('cross-scope replay')},updateSyncPill:noop,renderDrawerMenu:noop,loadWarehouseData:noop,loadActiveSheetTab:noop
 });
 await c.syncOfflineQueue();await c.syncOfflineQueue('legacy');await c.syncOfflineQueue('foreign');
 assert.equal(calls,0);assert.equal(queue.length,2);assert.equal(queue[0],legacy);assert.equal(queue[1],foreign);
});
console.log(passed+' passed, '+failed+' failed');if(failed)process.exitCode=1;
})();
