// No external services, no stored user credentials. Exercise the actual retained
// device-work guard and verify the active Pages shell cannot initiate a cutover.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const source=fs.readFileSync('index.html','utf8')
const program=source.slice(source.indexOf('const ksCutover='),source.indexOf('(async function boot()'))
assert.ok(program.length>1000)
assert.ok(!/location\.(replace|assign)|\bfetch\s*\(/.test(program))
assert.ok(!/ksCutover\.(start|choose|confirmed)\s*\(/.test(source))
assert.ok(!/vercel\.app|ksMoveStart/.test(source))
const keys=['LANG_KEY','BASKET_DRAFT_PREFIX','TALLY_STATE_PREFIX','WEIGHT_DRAFT_PREFIX','SESSION_KEY','QUEUE_KEY','ITEM_WEIGHTS_KEY']
const constants=Object.fromEntries(keys.map(key=>[key,source.match(new RegExp("const "+key+" = '([^']+)'"))[1]]))
const read=source.match(/    function readOfflineQueueStrict\(\) \{[\s\S]*?\n    \}/)[0]
function fixture(){
 const store=new Map(),routes=[],requests=[]
 const pagePath=process.env.KORASTOCK_PAGE_PATH||'/coca-stock-master/'
 assert.ok(['/coca-stock-master/','/kora-stock-warehouse/'].includes(pagePath),'review path only')
 const location=new URL('https://abdulfet.github.io'+pagePath+'?org=EXAMPLE')
 location.replace=url=>routes.push(url)
 location.assign=url=>routes.push(url)
 const localStorage={key:i=>[...store.keys()][i],get length(){return store.size},getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
 const ctx={...constants,location,localStorage,navigator:{onLine:true},document:{hidden:false},lang:'am',
  rc8MoveText:(a,b)=>b,session:null,currentWhId:'A',isBusyAction:false,isSyncingQueue:false,baskets:{IN:[],OUT:[]},weightDraft:{items:[]},freeCounts:[],tickets:[],auditTally:{},freeTally:{},formCfg:{laborRatePerQtl:50},
  fetch:async url=>{requests.push(url);throw Error('unexpected outbound request')}}
 vm.runInNewContext(read+'\n'+program+'\nthis.route=ksCutover',ctx)
 return {ctx,route:ctx.route,store,requests,routes}
}
let checked=0
function examine(key,data,expected){
 const f=fixture(),value=typeof data==='string'?data:JSON.stringify(data)
 f.store.set(key,value)
 if(expected==='invalid')assert.throws(()=>f.route.scan(),undefined,key)
 else{const result=f.route.scan();assert.equal(result.blocked,expected==='blocked',key);assert.equal(result.local,expected==='local',key)}
 assert.equal(f.store.get(key),value);assert.deepEqual(f.requests,[]);assert.deepEqual(f.routes,[]);checked++
}
const {ctx,route,requests,routes}=fixture()
assert.equal(route.scan().blocked,false)
assert.equal(route.scan().local,false)
for(const [k,d] of [
 [ctx.QUEUE_KEY,[{id:'1',user_id:'other',params:{p_warehouse_id:'B'}}]],
 [ctx.BASKET_DRAFT_PREFIX+'other_B',{OUT:[{qty:3}]}],
 [ctx.WEIGHT_DRAFT_PREFIX+'user_A',{items:[{qty:1}]}],
 [ctx.WEIGHT_DRAFT_PREFIX+'user_B',{items:[],party:'saved'}],
 [ctx.TALLY_STATE_PREFIX+'user_B',{tickets:[{id:'test'}]}],
 [ctx.TALLY_STATE_PREFIX+'user_C',{freeCounts:[{strokes:[1]}]}],
 [ctx.TALLY_STATE_PREFIX+'user_B',{auditTally:{strokes:[1]}}],
 [ctx.TALLY_STATE_PREFIX+'user_B',{freeTally:{strokes:[1]}}]
])examine(k,d,'blocked')
for(const [k,d] of [[ctx.TALLY_STATE_PREFIX+'user_B_journal1',[{id:'count1'}]],[ctx.ITEM_WEIGHTS_KEY,{metal:7}],['erp_offline_queue_v2',[]]])examine(k,d,'local')
for(const [k,d] of [[ctx.TALLY_STATE_PREFIX+'user_B',{}],[ctx.BASKET_DRAFT_PREFIX+'user_B',{IN:'invalid'}],[ctx.WEIGHT_DRAFT_PREFIX+'user_B',null],[ctx.QUEUE_KEY,{}],[ctx.SESSION_KEY,{token:'stale'}],[ctx.QUEUE_KEY,'bad json']])examine(k,d,'invalid')
for(const mutate of [c=>c.isBusyAction=true,c=>c.isSyncingQueue=true,c=>c.baskets.IN.push({}),c=>c.weightDraft.items.push({}),c=>c.tickets.push({}),c=>c.freeTally.strokes=[1],c=>c.auditTally.strokes=[1]]){
 const f=fixture();mutate(f.ctx);assert.equal(f.route.scan().blocked,true);assert.deepEqual(f.requests,[]);assert.deepEqual(f.routes,[]);checked++
}
const rate=fixture();rate.ctx.formCfg.laborRatePerQtl=75;assert.equal(rate.route.scan().local,true)
const f=fixture()
f.ctx.session={user:{id:'staff'},token:'synthetic'}
f.store.set(f.ctx.SESSION_KEY,JSON.stringify(f.ctx.session))
f.store.set(f.ctx.TALLY_STATE_PREFIX+'staff_A',JSON.stringify({freeCounts:[{strokes:[]}],tickets:[]}))
f.store.set(f.ctx.BASKET_DRAFT_PREFIX+'staff_B',JSON.stringify({IN:[],OUT:[]}))
assert.equal(f.route.scan().blocked,false)
f.store.set(f.ctx.BASKET_DRAFT_PREFIX+'staff_B',JSON.stringify({IN:[{qty:2}],OUT:[]}))
assert.equal(f.route.scan().blocked,true);assert.deepEqual([...f.route.scan().branches],['B'])
assert.deepEqual(requests,[]);assert.deepEqual(routes,[])
console.log('PASS active Pages origin, '+checked+' preserved pending/local/invalid-storage checks, no redirect or outbound release fetch')
