const vm=require('vm'),fs=require('fs'),assert=require('assert').strict,src=fs.readFileSync('index.html','utf8');
for(const [,s] of src.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(s);
const render=process.argv.includes('--render');
const extract=(a,b)=>{let start=src.indexOf(a),end=src.indexOf(b,start+1);assert(start>=0&&end>start,a);return src.slice(start,end)};
const f=n=>extract('    function '+n+'(','\n    }')+'\n    }\n';
const fake=fs.existsSync('longenv.js')?fs.readFileSync('longenv.js','utf8'):'';
let screen='',downloads=[],alerts=[];
let Canvas=class{constructor(){this.ops=[]}getContext(){return {scale:()=>{},fillRect:()=>{},fillText:(t)=>this.ops.push(['text','',[t]])}}toBlob(cb){cb(new Blob(['sample']))}};
let jspdf;
if(render){
 const defs=fake.slice(fake.indexOf('const cp='),fake.indexOf('class Element'));
 [Canvas,jspdf]=new Function('require',defs+'return [Canvas,pdfLib]')(require);
}
const elements=new Map();
const el=id=>{if(!elements.has(id))elements.set(id,{classList:{contains:()=>true},querySelectorAll:()=>[],scrollIntoView(){}});return elements.get(id)};
const ctx={session:{token:'sample',user:{full_name:'INTERNAL_USER'}},currentWhId:'wh1',whData:{warehouse:{name:'ኮካ መጋዘን'},items:[]},_localWeightMapCache:{},_unitWeightMemo:new Map(),formCfg:{},lang:'am',
vib(){},showToast:(t,k)=>{alerts.push([t,k]);if(k==='err')throw Error(t)},getActiveBrand:()=>'ሻርፕ ሜታል',getAddisDateStr:()=>'20/12/2026',ico:()=>'',openMainModal:(t,b)=>{screen=b;elements.clear()},activeRequestSession:v=>v===ctx.session.token,rc8WarehouseBlocked:()=>false,
withBusy:async(b,fn)=>fn(),isExportingDoc:false,navigator:{},document:{getElementById:el,createElement:n=>new Canvas()},setTimeout,clearTimeout,File,Blob,Intl,console,assert,jspdf,downloadBlobLocally:(f)=>downloads.push(f),itemByIdMap:new Map(),displayRef:()=>'',selectedPdfIds:{},escJs:String};
ctx.window=ctx;vm.createContext(ctx);const run=code=>vm.runInContext(code,ctx);
run(extract('    const I18N =','    let lang =')+'function t(k){return I18N[lang][k]};function rc8MoveText(am,en){return lang==="am"?am:en};'+
 ['esc','formatSmartDim','rc8ReceiptContext','rc8ReceiptCurrent','rc8PlaceA4','canvasToBlob'].map(f).join('\n')+
 extract('    function rc8ItemInputName','    function rc8NewItemConflict')+
 extract('    function rc8GrnTextParts','    async function rc8PhoneSend')+extract('    function rc8ReadyShareBox','    function renderDocReadyShareCardHtml')+
 extract('    function getLocalItemWeightMap','    function setLocalItemWeightKg')+extract('    const laborNum=','    function computeMetalCalc()'));
const get=()=>run('laborBill(laborPayState)');
const names=['40×3 Angle','50×5 Angle','40×4 Angle'];
ctx.items=names.map((name,i)=>({name,qty:[100,50,60][i],weightSource:'formula',unitKg:ctx.getItemUnitWeightKg({name})}));
const open=(n=3,mode='INTERNAL')=>ctx.openLaborPayModal({mode,items:ctx.items.slice(0,n),workType:'IN',kg:999});
(async()=>{
open(1);
console.log(ctx.items,get().kg,get().formula);
assert.equal(get().totalBirr,548);assert.equal(get().kg,1095.12);assert.equal(get().qText,'10.95');
assert(screen.includes('10.951'));assert(ctx.buildLaborPayText().includes('547.50 → 548'));
open();console.log(get().kg,get().formula);assert.equal(get().qText,'30.90');assert.equal(get().totalBirr,1545);assert.equal(get().count,210);
const original=ctx.buildLaborPayText();
for(const lang of ['am','en']){
 ctx.lang=lang;
 for(const mode of ['INTERNAL','CLIENT_PAY','CLIENT_WEIGHT']){
 open(3,mode);ctx.onLaborPayInput('note','PRIVATE_NOTE');ctx.onLaborPayInput('workers','4');
 const txt=ctx.buildLaborPayText(), b=get(), page=ctx.laborPage(run('laborPayState'),b,0,1), pdfText=page.ops.filter(o=>o[0]==='text').map(o=>o[2][0]).join('\n');
 for(const t of [txt,pdfText]){
  for(const x of ctx.items)assert(t.includes(String(x.unitKg)),x.name);
  assert.equal(t.includes('PRIVATE_NOTE'),mode==='INTERNAL');assert.equal(t.includes('INTERNAL_USER'),mode==='INTERNAL');assert.equal(t.includes('1,545'),mode!=='CLIENT_WEIGHT');
 }
 const pasted=ctx.parsePastedWeightLines(txt);assert.equal(pasted.length,3);assert.equal(ctx.laborBill({items:pasted,mode}).kg,b.kg);
 if(render&&lang==='am'&&mode==='CLIENT_PAY'){
 fs.writeFileSync('KoraStock-Quintal.png',page.data('image/png'));
 fs.writeFileSync('KoraStock-Quintal.txt',txt);
 await ctx.exportLaborPayReceipt('PDF');assert.equal(downloads.length,1);fs.writeFileSync('KoraStock-Quintal.pdf',Buffer.from(await downloads.pop().arrayBuffer()));
 }
 }
}
console.log('PASS 2 languages × 3 modes, unit and row weights, private fields, worker split, clipboard round-trip');
open();ctx.onLaborPayInput('workers','1.5');assert(get().error);ctx.onLaborPayInput('workers','2');
for(const r of ['-1','','1e400','0.00001','NaN']){ctx.onLaborPayInput('rate',r);assert(get().error);assert(!ctx.buildLaborPayText())}
ctx.onLaborPayInput('rate','50.5');assert(!get().error);
for(const [qty,unitKg] of [[1,0],[1,-1],[1,NaN],[0,3],[0.7,5],[Infinity,1],[100,Number.MAX_VALUE]]){
 ctx.openLaborPayModal({items:[ctx.items[0],{qty,unitKg,name:'<img onerror=oops>'}]});
 assert(!screen.includes('<img'));assert(get().error);assert.equal(ctx.buildLaborPayText(),'');await ctx.exportLaborPayReceipt('PHOTO');assert(!downloads.length);
}
ctx.openLaborPayModal({items:[{qty:1,unitKg:100.5,name:'Half'}]});assert.equal(get().qText,'1.01');
ctx.openLaborPayModal({items:[{qty:2,kg:1,unitKg:3.5,name:'Test'}]});assert.equal(get().kg,7);
ctx.openLaborPayModal({items:[{qty:2,kg:1,name:'Test'}]});assert.equal(get().kg,1);
ctx.openLaborPayModal({items:ctx.items,multiParty:true,mode:'CLIENT_PAY'});assert(get().error);
console.log('PASS missing/unsafe values, stale row kg, legacy rows, HTML escaping, exact half-up and mixed-customer rejection');
const imported=ctx.parsePastedWeightLines('▫️ 01. 40×3 Angle\n────\nየገባ ብዛት፦ [+1,000]\nየአሁኑ ቀሪ፦ 1,444\n▫️ 02. 40×4 Angle\n────\nየወጣ ብዛት፦ [−10]\n▫️ ጠቅላላ ወጪ፦ 10 ፍሬ');assert.equal(imported.length,2);assert.equal(imported[0].qty,1000);assert.equal(imported[1].qty,10);
ctx.lang='am';
ctx.openLaborPayModal({items:Array.from({length:250},(_,i)=>({...ctx.items[i%3],name:'Test line '+i}))});
let big=ctx.buildLaborPayText(), parts=ctx.rc8GrnTextParts(big);assert.equal(parts.join(''),big);assert(parts.every(p=>p.length<=3500));
let hits=[];for(let i=0;i<18;i++)hits.push(...ctx.laborPage(run('laborPayState'),get(),i,18).ops.filter(o=>o[0]==='text'&&o[2][0].startsWith('Test line ')).map(o=>o[2][0]));
assert.deepEqual(hits,Array.from({length:250},(_,i)=>'Test line '+i));
const batch=Array.from({length:15},()=>ctx.items[0]);ctx.openLaborPayModal({items:batch});await ctx.exportLaborPayReceipt('PHOTO');assert.equal(downloads.length,2);downloads=[];
if(render){await ctx.exportLaborPayReceipt('PDF');fs.writeFileSync('two.pdf',Buffer.from(await downloads.pop().arrayBuffer()))}
open();let release;ctx.document.fonts={ready:new Promise(r=>release=r)};const late=ctx.exportLaborPayReceipt('PHOTO');ctx.setLaborPayMode('CLIENT_WEIGHT');release();await late;assert(!downloads.length);
ctx.currentWhId='wh2';await ctx.exportLaborPayReceipt('PHOTO');assert(!downloads.length);assert(!ctx.laborCheck());
console.log('PASS 250 lines, 18 pages, long Unicode message, IN/OUT paste, delayed export invalidation and warehouse change');
})().catch(e=>{console.error(e);process.exitCode=1});

