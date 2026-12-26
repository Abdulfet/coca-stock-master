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
 let queue=[job];const c=make(['syncOfflineQueue','queuePostingUnconfirmed','isNetworkError'],{lang:'en',currentView:'entry',isSyncingQueue:false,getMyOfflineQueue:()=>queue,readOfflineQueueStrict:()=>queue,withQueueLock:async f=>f(),saveJson:(k,v)=>{queue=v;return true},QUEUE_KEY:'q',callRpc:async()=>{throw Object.assign(Error('HTTP_'+status),{isHttpError:true,status})},offlinePendingWarning:()=>'',mapRpcError:x=>x,updateSyncPill:noop,renderDrawerMenu:noop,loadWarehouseData:noop,loadActiveSheetTab:noop});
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
console.log(passed+' passed, '+failed+' failed');if(failed)process.exitCode=1;
})();
