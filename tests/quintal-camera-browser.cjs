// Exact public Pages UI only, synthetic local fixture, zero live network.
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright-core');
const home='https://abdulfet.github.io/kora-stock-warehouse/',html=fs.readFileSync('index.html','utf8');
fs.mkdirSync('qa-pages-ui',{recursive:true});
(async()=>{const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true});try{
for(const [language,width] of [['en',390],['am',320]]){
const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage(),errors=[],requests=[];
p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
await ctx.route('**/*',r=>{if(r.request().isNavigationRequest()&&r.request().url()===home)return r.fulfill({body:html,contentType:'text/html'});if(r.request().method()!=='GET'||r.request().url().includes('.supabase.co'))requests.push('unexpected backend');return r.abort()});
await p.goto(home);await p.waitForFunction(()=>window.rc8BootDone===true);
await p.evaluate(language=>{
 lang=language;appTheme=language==='en'?'light':'dark';applyTheme();session={token:'synthetic',user:{id:'QA',full_name:'QA',role:'ADMIN'},organization:{id:'O',name:'Synthetic'},warehouses:[{id:'W',name:'Synthetic'}]};localStorage.setItem(SESSION_KEY,JSON.stringify(session));currentWhId='W';
 whData.warehouse={id:'W',organization_id:'O',name:'Synthetic'};whData.permissions={can_tally:true,can_view_entry:true,can_view_reports:true,can_view_daily:true,can_view_stock:true,can_view_map:true,can_in:true,can_out:true};
 whData.items=[{id:'A',name:'Example steel',category_name:'A',unit_weight_kg:2,stock:1},{id:'B',name:'Example steel',category_name:'B',unit_weight_kg:3,stock:1}];
 window.fixtureStock=JSON.stringify(whData.items);document.getElementById('loginGate').style.display='none';document.getElementById('appShell').style.display='flex';
 currentView='entry';weightDraft=createEmptyWeightDraft();uiCfg.showWeightTab=true;renderStaticLabels();applyLivePermissionUi();
 },language);
 assert.equal(await p.locator('#bottomNav button.nav-item:visible').count(),5);await p.evaluate(()=>{uiCfg.showWeightTab=false;applyLivePermissionUi()});assert.equal(await p.locator('#bottomNav button.nav-item:visible').count(),4);await p.evaluate(()=>{uiCfg.showWeightTab=true;applyLivePermissionUi();switchView('weight')});
 await p.locator('#ksWtPickButton').click();await p.evaluate(()=>{const s=document.getElementById('ksWtCatalog');s.value='B';s.dispatchEvent(new Event('change'))});await p.locator('#ksWtUseItem').click();await p.locator('#inpWtQty').fill('2');await p.locator('#btnWtAdd').click();
 assert.equal(await p.evaluate(()=>weightDraft.items[0].catalogItemId),'B');assert.equal(await p.evaluate(()=>weightDraft.items[0].kg),6);
 await p.screenshot({path:'qa-pages-ui/quintal-'+language+'.png'});
 await p.locator('#wtDockTot').click();await p.locator('.labor-mode-tabs').waitFor({state:'visible'});
 assert.equal(await p.evaluate(()=>laborBill(laborPayState).kg),6);
 await p.locator('[data-labor-mode="INTERNAL"]').click();await p.locator('#inpLaborRate').fill('50');assert.equal(await p.evaluate(()=>laborBill(laborPayState).totalBirr),3);
 await p.screenshot({path:'qa-pages-ui/calculator-'+language+'.png'});await p.evaluate(()=>closeMainModal());await p.waitForTimeout(700);
 await p.evaluate(()=>openMetalCalcModal());await p.locator('.pages-profile-guide').waitFor({state:'visible'});
 for(const id of ['SQ_TUBE','RD_TUBE','RD_BAR','SQ_BAR','HEX_BAR','ANGLE','FLAT','T_BAR','CHANNEL','BEAM','SHEET']){
  await p.evaluate(id=>selectMcShape(id),id);assert.equal(await p.evaluate(()=>document.querySelectorAll('.pages-profile-keys button').length),await p.evaluate(()=>MC_SHAPES.find(s=>s.id===mcState.shape).fields.length));
 }
 await p.evaluate(()=>selectMcShape('SQ_TUBE'));await p.locator('.pages-profile-keys button').first().click();assert.equal(await p.evaluate(()=>document.activeElement.id),'mcDim-a');await p.screenshot({path:'qa-pages-ui/profile-'+language+'.png'});
 await p.evaluate(()=>closeMainModal());await p.waitForTimeout(700);
 await p.evaluate(()=>{tallyTab='FREE';tallyPaused=false;freeTally.strokes=[];switchView('tally');openTallyCapsuleModal()});
 await p.locator('#pagesFreeItem').selectOption('B');await p.evaluate(()=>saveFreeModal());assert.equal(await p.evaluate(()=>freeTally.catalogBinding.itemId),'B');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem(getTallyStorageKey())).freeCounts.find(f=>f.id===activeFreeId).catalogBinding.itemId),'B');await p.waitForTimeout(700);
 await p.evaluate(()=>{window.camCalls=0;Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async opts=>{window.camCalls++;if(opts.audio!==false)throw Error('audio');if(window.camCalls===1)throw new DOMException('Denied','NotAllowedError');const c=document.createElement('canvas');c.width=160;c.height=120;const x=c.getContext('2d');window.paintMarker=v=>{x.fillStyle='#101010';x.fillRect(0,0,160,120);if(v!==null){x.fillStyle='rgb(240,100,15)';x.fillRect(v-10,48,20,20)}};window.paintMarker(null);window.qaCamStream=c.captureStream(30);window.qaCamTimer=setInterval(()=>{x.fillStyle='#101010';x.fillRect(0,0,1,1)},30);return window.qaCamStream}});openPagesCameraPilot()});
 await p.locator('#pcPreview').waitFor();assert.equal(await p.evaluate(()=>camCalls),0);await p.locator('#pcPreview').click();await p.waitForFunction(()=>camCalls===1&&pagesCameraSession.phase==='setup');await p.locator('#pcPreview').click();await p.locator('#pcStart').waitFor();await p.waitForFunction(()=>!document.getElementById('pcStart').disabled);
 await p.locator('#pcStart').click();await p.waitForTimeout(350);for(const x of [32,55,80,105,128]){await p.evaluate(x=>paintMarker(x),x);await p.waitForTimeout(300)}await p.waitForFunction(()=>document.getElementById('pcAB').textContent==='1');await p.screenshot({path:'qa-pages-ui/camera-'+language+'.png'});await p.locator('#pcReview').click();
 assert(await p.evaluate(()=>qaCamStream.getTracks().every(t=>t.readyState==='ended')));await p.locator('#pcPieces').fill('2');await p.locator('#pcVerified').check();await p.locator('#pcApply').click();assert.equal(await p.evaluate(()=>sumStrokes(freeTally.strokes)),2);await p.waitForTimeout(700);await p.evaluate(()=>openTallyCapsuleModal());assert.equal(await p.locator('#pagesFreeItem').isDisabled(),true);await p.evaluate(()=>closeMainModal());
 assert.equal(await p.evaluate(()=>JSON.stringify(whData.items)),await p.evaluate(()=>fixtureStock));assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);console.log('PASS active UI '+language+' '+width+'px, calculator, catalog identity, profiles, camera deny/grant simulation and no stock write');await ctx.close();
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
