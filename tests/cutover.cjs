// No external services or stored user credentials. Exercise the actual Pages router.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const source=fs.readFileSync('index.html','utf8')
const program=source.slice(source.indexOf('const ksCutover='),source.indexOf('(async function boot()'))
assert.ok(program.length>1000)
const legacy='https://abdulfet.github.io/coca-stock-master/'
const home='https://korastock-v24.vercel.app/'
const receipt={edition:'operations-1',sha256:'a'.repeat(64),handover:{protocol:'rc8-pages-1',canonical:home}}
const keys=['LANG_KEY','BASKET_DRAFT_PREFIX','TALLY_STATE_PREFIX','WEIGHT_DRAFT_PREFIX','SESSION_KEY','QUEUE_KEY','ITEM_WEIGHTS_KEY']
const constants=Object.fromEntries(keys.map(key=>[key,source.match(new RegExp("const "+key+" = '([^']+)'"))[1]]))
const read=source.match(/    function readOfflineQueueStrict\(\) \{[\s\S]*?\n    \}/)[0]
function fixture(){
 const store=new Map(),routes=[],requests=[]
 const location=new URL(legacy+'?org=EXAMPLE&unexpected=discard')
 location.replace=url=>routes.push(url)
 const localStorage={key:i=>[...store.keys()][i],get length(){return store.size},getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
 const ui={textContent:'Login'}
 const ctx={...constants,location,localStorage,navigator:{onLine:true},window:{},document:{hidden:false,getElementById:()=>ui},lang:'am',AbortController,setTimeout,clearTimeout,
  rc8MoveText:(a,b)=>a,rc8ReadPreference:k=>localStorage.getItem(k),rc8WritePreference:(k,v)=>store.set(k,v),
  session:null,currentWhId:'A',isBusyAction:false,isSyncingQueue:false,baskets:{IN:[],OUT:[]},weightDraft:{items:[]},freeCounts:[],tickets:[],auditTally:{},freeTally:{},formCfg:{laborRatePerQtl:50},
  fetch:async(url,opts)=>{requests.push([url,opts]);return {ok:true,headers:{get:()=>'application/json; charset=utf-8'},json:async()=>receipt}}}
 vm.runInNewContext(read+'\n'+program+'\nthis.route=ksCutover',ctx)
 return {ctx,route:ctx.route,store,requests,routes,ui}
}
let checked=0
async function blocked(key,value){
 const f=fixture()
 if(key)f.store.set(key,value)
 assert.equal(await f.route.start(),false,key)
 assert.equal(f.routes.length,0)
 if(key)assert.equal(f.store.get(key),value)
 checked++
}
;(async()=>{
 const {ctx,route,requests,routes,ui}=fixture()
 assert.equal(await route.start(),true)
 assert.deepEqual(routes,[home+'#pages-am'])
 assert.equal(requests.length,1)
 assert.equal(requests[0][0],home+'release.json')
 for(const [key,v] of Object.entries({credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}))assert.equal(requests[0][1][key],v)
 assert.equal(ui.inert,false)
 for(const [key,data] of [
   [ctx.QUEUE_KEY,[{id:'1',user_id:'other',params:{p_warehouse_id:'B'}}]],
   [ctx.BASKET_DRAFT_PREFIX+'other_B',{OUT:[{qty:3}]}],
   [ctx.WEIGHT_DRAFT_PREFIX+'user_A',{items:[{qty:1}]}],
   [ctx.WEIGHT_DRAFT_PREFIX+'user_B',{items:[],party:'saved'}],
   [ctx.TALLY_STATE_PREFIX+'user_B',{tickets:[{id:'test'}]}],
   [ctx.TALLY_STATE_PREFIX+'user_C',{freeCounts:[{strokes:[1]}]}],
   [ctx.TALLY_STATE_PREFIX+'user_B',{auditTally:{strokes:[1]}}],
   [ctx.TALLY_STATE_PREFIX+'user_B',{freeTally:{strokes:[1]}}],
   [ctx.TALLY_STATE_PREFIX+'user_B_journal1',[{id:'count1'}]],
   [ctx.ITEM_WEIGHTS_KEY,{metal:7}],
   [ctx.TALLY_STATE_PREFIX+'user_B',{}],
   [ctx.BASKET_DRAFT_PREFIX+'user_B',{IN:'invalid'}],
   [ctx.WEIGHT_DRAFT_PREFIX+'user_B',null],
   [ctx.QUEUE_KEY,{}],[ctx.SESSION_KEY,{token:'stale'}],
   ['erp_offline_queue_v2',[]]
 ])await blocked(key,JSON.stringify(data))
 await blocked(ctx.QUEUE_KEY,'bad json')
 for(const mutate of [
   c=>c.navigator.onLine=false,c=>c.document.hidden=true,c=>c.isBusyAction=true,c=>c.isSyncingQueue=true,
   c=>c.formCfg.laborRatePerQtl=75,c=>c.baskets.IN.push({}),c=>c.weightDraft.items.push({}),
   c=>c.tickets.push({}),c=>c.freeTally.strokes=[1],c=>c.auditTally.strokes=[1],
   c=>c.location.pathname='/other/',c=>c.localStorage.getItem=()=>{throw Error('unavailable')},
   c=>c.fetch=async()=>{throw Error('network')},c=>c.fetch=async()=>({ok:false}),
   c=>c.fetch=async()=>({ok:true,headers:{get:()=>'text/html'}}),
   c=>c.fetch=async()=>({ok:true,headers:{get:()=>'application/json'},json:async()=>({...receipt,handover:{...receipt.handover,canonical:'https://example.org/'}})}),
   c=>{let fetch=c.fetch;c.fetch=async(...a)=>{c.localStorage.setItem(c.BASKET_DRAFT_PREFIX+'other_B','{"IN":[{}]}');return fetch(...a)}}
 ]){
   const f=fixture();mutate(f.ctx)
   assert.equal(await f.route.start(),false,String(mutate));assert.equal(f.routes.length,0);checked++
 }
 const f=fixture()
 f.ctx.lang='en';f.ctx.session={user:{id:'staff'},token:'synthetic'}
 f.store.set(f.ctx.SESSION_KEY,JSON.stringify(f.ctx.session))
 f.store.set(f.ctx.TALLY_STATE_PREFIX+'staff_A',JSON.stringify({freeCounts:[{strokes:[]}],tickets:[]}))
 f.store.set(f.ctx.BASKET_DRAFT_PREFIX+'staff_B',JSON.stringify({IN:[],OUT:[]}))
 assert.equal(await f.route.start(),true)
 assert.deepEqual(f.routes,[home+'#pages-en'])
 const manual=fixture()
 await manual.route.choose()
 manual.ctx.tickets.push({})
 assert.throws(()=>manual.route.confirmed(),/WORK_PENDING/)
 assert.equal(manual.routes.length,0)
 console.log('PASS Pages handover, both languages, '+checked+' blocked scenarios, empty saved drafts, no credential forwarding and final recheck')
})().catch(e=>{console.error(e);process.exitCode=1})
