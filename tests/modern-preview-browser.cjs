'use strict';
// All provider/RPC routes are intercepted; no production credentials, data or external requests.
const {chromium}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const shotdir=process.env.SCREENSHOT_DIR;if(shotdir)fs.mkdirSync(shotdir,{recursive:true});
async function shot(p,name){if(shotdir)await p.screenshot({path:path.join(shotdir,name+'.png'),fullPage:false});}
const ROOT=path.resolve(__dirname,'..'),ORIGIN='https://abdulfet.github.io',PREFIX='/kora-stock-warehouse/',HOME=ORIGIN+PREFIX,PREVIEW=HOME+'workspace-preview.html',PROJECT='https://synthetic.supabase.co';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const users=[1,2,3,4].map(n=>({id:uid(n),aud:'authenticated',role:'authenticated',email:'user'+n+'@example.test',phone:'+25191122334'+n,user_metadata:{full_name:'Synthetic User '+n},app_metadata:{provider:'email'},created_at:'2026-01-01T00:00:00Z'}));
const jwt=u=>[Buffer.from(JSON.stringify({typ:'JWT',alg:'HS256'})).toString('base64url'),Buffer.from(JSON.stringify({sub:u.id,role:'authenticated',aud:'authenticated',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'c3ludGhldGlj'].join('.');
const tokens=new Map(users.map(u=>[jwt(u),u]));const tokenById=new Map([...tokens].map(([t,u])=>[u.id,t]));const session=u=>({access_token:tokenById.get(u.id),token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'SYNTHETIC_REFRESH_'+u.id,user:u});
const member=(n,label,role='OWNER')=>{let oid=uid(n+20),wh=uid(n+40);return {organization_id:oid,staff_id:uid(n+60),role,organization:{id:oid,code:'ORG'+n,name:label,brand_title:label},warehouses:[{id:wh,organization_id:oid,code:'WH'+n,name:label+' warehouse',brand_title:label}]}};
const A=member(1,'Alpha Private'),B=member(2,'Beta Private','STAFF'),C=member(3,'Gamma Private'),D=member(4,'New Business'),INV='ksi1_'+'a'.repeat(64);
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const fill=(p,label,value)=>p.getByLabel(label,{exact:true}).fill(value);
const visible=(p,name)=>p.getByText(name,{exact:true}).first().waitFor({state:'visible'});
async function fixture(browser,{enabled=false,providers={email:true,phone:true,google:true},serverOff=false,seed=true,retryCreate=false,loseCreateAck=false}={}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',isMobile:true,hasTouch:true});
 if(seed)await ctx.addInitScript(({origin})=>{if(location.origin===origin){localStorage.setItem('erp_basket_draft_v22_synthetic_wh','{"OUT":[{"qty":4}]}');localStorage.setItem('erp_offline_queue_v4','[]');}}, {origin:ORIGIN});
 const calls=[],errors=[],outs=[],bridge=new Map();let createCount=0,createMutations=0,gotPkce=false,oauthSeen=false;const createRequests=new Map();
 const memberships=new Map([[users[0].id,[A,B]],[users[1].id,[C]],[users[2].id,[]],[users[3].id,[]]]),profiles=new Map();
 const cors={'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept-profile, content-profile','vary':'Origin'};
 const json=(r,data,status=200)=>r.fulfill({status,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(data)});
 await ctx.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.origin===ORIGIN&&u.pathname.startsWith(PREFIX)){
   const rel=decodeURIComponent(u.pathname.slice(PREFIX.length))||'index.html';const file=path.resolve(ROOT,rel);
   if(rel==='modern-preview-config.js'&&enabled)return r.fulfill({status:200,contentType:'application/javascript',body:'Object.defineProperty(window,"COCA_MODERN_PREVIEW",{value:Object.freeze({enabled:true,url:'+JSON.stringify(PROJECT)+',publishableKey:"sb_publishable_synthetic_fixture",providers:'+JSON.stringify(providers)+'})});'});
   if(file.startsWith(ROOT+'/')&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({status:200,path:file,contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'})[path.extname(file)]||'application/octet-stream'});
   return r.fulfill({status:404,body:'Not found'});
  }
  if(u.origin!==PROJECT){outs.push(u.origin);return r.abort();}
  if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:cors,body:''});
  let body={};try{body=req.postDataJSON()||{}}catch{}
  const user=tokens.get((req.headers().authorization||'').replace(/^Bearer /,''));
  if(u.pathname==='/auth/v1/token'){
   const grant=u.searchParams.get('grant_type');calls.push({rpc:'auth_token',grant,email:body.email});
   if(grant==='pkce'){gotPkce=typeof body.code_verifier==='string'&&body.auth_code==='SYNTHETIC_PKCE_CODE';return json(r,session(users[3]));}
   const x=users.find(x=>x.email===body.email)||users.find(x=>('SYNTHETIC_REFRESH_'+x.id)===body.refresh_token);return x?json(r,session(x)):json(r,{code:'invalid_grant'},400);
  }
  if(u.pathname==='/auth/v1/user')return user?json(r,user):json(r,{code:'session_not_found'},401);
  if(u.pathname==='/auth/v1/signup'){calls.push({rpc:'signup',email:body.email});return json(r,users[3]);}
  if(u.pathname==='/auth/v1/otp'){calls.push({rpc:'otp',phone:body.phone,createUser:body.create_user});return json(r,{message_id:null});}
  if(u.pathname==='/auth/v1/verify'){calls.push({rpc:'verify'});return json(r,session(users[2]));}
  if(u.pathname==='/auth/v1/logout'){calls.push({rpc:'auth_logout',uid:user?.id});return r.fulfill({status:204,headers:cors});}
  if(u.pathname==='/auth/v1/authorize'){oauthSeen=true;assert.equal(u.searchParams.get('provider'),'google');assert.ok(u.searchParams.get('code_challenge'));const redirect=new URL(u.searchParams.get('redirect_to'));assert.equal(redirect.origin,ORIGIN);assert.equal(redirect.pathname,PREFIX+'workspace-preview.html');redirect.searchParams.set('code','SYNTHETIC_PKCE_CODE');return r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><meta http-equiv="refresh" content="0;url='+redirect.href.replace(/&/g,'&amp;')+'">'});}
  if(!u.pathname.startsWith('/rest/v1/rpc/')||!user){errors.push('unexpected API or unauthenticated RPC');return r.abort()}
  const rpc=u.pathname.split('/').pop();calls.push({rpc,uid:user.id,body});
  if(serverOff)return json(r,{code:'42501',message:'AUTH_DISABLED'},403);
  if(rpc==='rpc_erp_auth_context')return json(r,{success:true,profile:profiles.get(user.id)||null,memberships:memberships.get(user.id)});
  if(rpc==='rpc_erp_auth_end_session'){for(const [t,b] of bridge)if(b.uid===user.id)bridge.delete(t);return json(r,{success:true});}
  if(rpc==='rpc_erp_auth_switch'){const m=memberships.get(user.id).find(m=>m.organization_id===body.p_organization_id),w=m?.warehouses.find(w=>w.id===body.p_warehouse_id);if(!m||!w)return json(r,{success:false,error:'NO_ACCESS'});for(const [t,b] of bridge)if(b.uid===user.id)bridge.delete(t);const t='SYNTHETIC_BRIDGE_'+m.organization_id;bridge.set(t,{uid:user.id,m,w});return json(r,{success:true,token:t,user:{id:m.staff_id,full_name:'Synthetic',role:m.role,organization_id:m.organization_id},organization:m.organization,warehouses:m.warehouses,warehouse_id:w.id,expires_at:new Date(Date.now()+20*60*1000).toISOString()});}
  if(rpc==='rpc_erp_auth_get_initial_data'){const b=bridge.get(body.p_token);if(!b||b.uid!==user.id||b.w.id!==body.p_warehouse_id)return json(r,{success:false,error:'NO_ACCESS'});return json(r,{success:true,preview_only:true,organization:b.m.organization,organization_id:b.m.organization_id,warehouse:b.w});}
  if(rpc==='rpc_erp_auth_upsert_profile'){const profile={id:user.id,display_name:body.p_display_name};profiles.set(user.id,profile);return json(r,{success:true,profile});}
  if(rpc==='rpc_erp_auth_create_organization'){createCount++;if(retryCreate&&createCount===1)return json(r,{success:false,error:'FAILED'});const key=user.id+'/'+body.p_request_id;let receipt=createRequests.get(key);if(!receipt){createMutations++;memberships.set(user.id,[{...D,organization:{...D.organization,code:body.p_code}}]);receipt={success:true,organization_id:D.organization_id,warehouse_id:D.warehouses[0].id};createRequests.set(key,receipt);if(loseCreateAck&&createCount===1)return json(r,{success:false,error:'FAILED'});}return json(r,receipt);}
  if(rpc==='rpc_erp_auth_accept_invite'){if(body.p_invite_token!==INV)return json(r,{success:false,error:'INVITE_INVALID'});memberships.set(user.id,[B]);return json(r,{success:true,organization_id:B.organization_id,warehouse_id:B.warehouses[0].id});}
  if(rpc==='rpc_erp_auth_create_invite')return json(r,{success:true,invite_id:uid(99),invite_token:INV,expires_at:new Date(Date.now()+86400000).toISOString()});
  if(rpc==='rpc_erp_auth_revoke_invite')return json(r,{success:true});
  errors.push('Non-allowlisted RPC '+rpc);return r.abort();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(15000);ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));page.on('pageerror',e=>errors.push(e.message));
 async function english(p=page){await p.locator('#modern-root .mp-topbar').waitFor({state:'visible'});const b=p.getByRole('button',{name:'Switch to English'});if(await b.isVisible())await b.click();}
 function verify(){assert.deepEqual(errors,[]);assert.ok(outs.every(x=>!x.includes('supabase.co')&&!x.includes('vercel.app')));}
 return {ctx,page,calls,errors,outs,english,verify,get createMutations(){return createMutations},get gotPkce(){return gotPkce},get oauthSeen(){return oauthSeen}};
}
async function signIn(p,email){await fill(p,'Email',email);await fill(p,'Password','Synthetic-passphrase');await p.locator('form button[type=submit]').click();}
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true});
 try{
  if(process.env.KORA_AUTH_INTENT_ONLY==='1'){
   const f=await fixture(browser,{enabled:true,loseCreateAck:true}),p=f.page;
   const fields=async(code)=>{await fill(p,'Full name','Synthetic User 4');await fill(p,'Organization name','New Business');await fill(p,'Organization code',code);await fill(p,'Main warehouse','Main');};
   try{
    await p.goto(PREVIEW);await f.english();await signIn(p,users[3].email);await p.getByRole('button',{name:/Create a business/}).click();await fields('NEW1');await click(p,'Get started');await visible(p,'Could not complete the request. Please try again.');
    assert.equal(f.createMutations,1);let creates=f.calls.filter(x=>x.rpc==='rpc_erp_auth_create_organization');assert.equal(creates.length,1);let original=creates[0].body.p_request_id;
    const raw=await p.evaluate(()=>Object.entries(localStorage).find(([k])=>k.startsWith('coca-modern-create-v1:'))?.[1]);assert.ok(raw);assert.ok(!raw.includes('New Business')&&!raw.includes('SYNTHETIC_REFRESH'));assert.equal(JSON.parse(raw).id,original);
    await p.reload();await f.english();await signIn(p,users[3].email);await p.getByRole('button',{name:/Create a business/}).click();await fields('NEW2');await click(p,'Get started');await visible(p,'An earlier creation is unresolved. Check your organizations or retry with the same details.');assert.equal(f.calls.filter(x=>x.rpc==='rpc_erp_auth_create_organization').length,1);
    await fields('NEW1');await click(p,'Get started');await p.getByRole('button',{name:/New Business warehouse/}).click();await visible(p,'Read-only · preview');
    creates=f.calls.filter(x=>x.rpc==='rpc_erp_auth_create_organization');assert.equal(creates.length,2);assert.equal(creates[1].body.p_request_id,original);assert.equal(f.createMutations,1);
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('coca-modern-create-v1:'))),false);assert.equal(await p.evaluate(()=>localStorage.getItem('erp_basket_draft_v22_synthetic_wh')),'{"OUT":[{"qty":4}]}');f.verify();console.log('PASS targeted Warehouse browser: committed creation with unknown reply, reload, mismatched draft blocked, exact replay, one business, no lost ERP draft.');
   }finally{await f.ctx.close();}
   return;
  }
  let f=await fixture(browser),p=f.page;await p.goto(HOME);await p.locator('#btnLoginSubmit').waitFor({state:'visible'});assert.equal(await p.locator('#modernPreviewLink').count(),0);assert.equal(await p.evaluate(()=>localStorage.getItem('erp_basket_draft_v22_synthetic_wh')),'{"OUT":[{"qty":4}]}');
  assert.equal(await p.locator('#modernSignupLink').count(),0);await p.locator('#modernAvailabilityLink').waitFor({state:'visible'});
  const release=await p.locator('.gate-release').innerText();
  assert.match(release,/^Warehouse · [0-9]+[.][0-9]+[.][0-9]+$/);
  assert.equal(await p.locator('.ver-pill').first().textContent(),release);
  assert.equal(await p.locator('#gateModernStatus').isVisible(),true);
  assert.ok(await p.locator('#loginGate button:visible,#loginGate a:visible').evaluateAll(xs=>xs.every(x=>x.getBoundingClientRect().height>=44)));
  await p.locator('#btnGateLang').click();await p.getByText('Welcome to KoraStock',{exact:true}).waitFor();
  await shot(p,'warehouse-existing-account');
  await p.goto(PREVIEW);await f.english();await visible(p,'Modern sign-in is not enabled');assert.equal(f.calls.length,0);f.verify();await f.ctx.close();
  console.log('PASS prior browser scenario');
  f=await fixture(browser,{enabled:true});p=f.page;await p.goto(HOME);
  await p.locator('#modernSignupLink').waitFor({state:'visible'});await p.locator('#btnGateLang').click();
  await shot(p,'warehouse-unified-entry');
  const signupPopup=f.ctx.waitForEvent('page');await p.locator('#modernSignupLink').click();const signupPage=await signupPopup;await signupPage.waitForURL(PREVIEW);await f.english(signupPage);await signupPage.getByLabel('Full name',{exact:true}).waitFor();await shot(signupPage,'warehouse-register-identity');await signupPage.close();
  const phonePopup=f.ctx.waitForEvent('page');await p.locator('#modernPhoneLink').click();const phonePage=await phonePopup;await phonePage.waitForURL(PREVIEW);await f.english(phonePage);await phonePage.getByLabel('Phone number',{exact:true}).waitFor();await phonePage.close();
  assert.equal(f.calls.length,0,'opening new entry routes must not submit credentials');
  const popup=f.ctx.waitForEvent('page');await p.locator('#modernPreviewLink').click();const w=await popup;await w.waitForURL(PREVIEW);await w.locator('#modern-root .mp-topbar').waitFor({state:'visible'});await f.english(w);assert.equal(await w.locator('#appShell').count(),0);await signIn(w,users[0].email);await w.getByRole('button',{name:/Alpha Private warehouse/}).click();await visible(w,'Read-only · preview');await visible(w,'Alpha Private warehouse');
  assert.ok(await w.locator('button').evaluateAll(xs=>xs.every(x=>x.getBoundingClientRect().height>=44)));
  await w.getByRole('button',{name:'Switch workspace / account',exact:true}).first().click();await w.getByRole('button',{name:/Beta Private warehouse/}).click();await visible(w,'Beta Private warehouse');assert.equal(await w.getByText('Alpha Private warehouse',{exact:true}).count(),0);
  await w.getByRole('button',{name:'Switch workspace / account',exact:true}).first().click();await click(w,'+ Add account');await signIn(w,users[1].email);await w.getByRole('button',{name:/Gamma Private warehouse/}).click();await visible(w,'Gamma Private warehouse');assert.equal(await w.getByText('Beta Private warehouse',{exact:true}).count(),0);
  await w.getByRole('button',{name:'Switch workspace / account',exact:true}).first().click();await w.getByRole('button',{name:/user1@example\.test/}).click();await w.getByRole('button',{name:/Alpha Private warehouse/}).click();await visible(w,'Alpha Private warehouse');
  assert.ok(f.calls.some(x=>x.rpc==='rpc_erp_auth_end_session'));assert.equal(await p.evaluate(()=>localStorage.getItem('erp_basket_draft_v22_synthetic_wh')),'{"OUT":[{"qty":4}]}');assert.equal(await w.evaluate(()=>JSON.stringify(localStorage).includes('SYNTHETIC_REFRESH')||JSON.stringify(sessionStorage).includes('SYNTHETIC_REFRESH')),false);await w.getByRole('button',{name:'Switch workspace / account',exact:true}).first().click();await click(w,'Sign out all page accounts');await visible(w,'KoraStock account');assert.equal(f.calls.filter(x=>x.rpc==='auth_logout').length,2);assert.equal(await w.getByRole('button',{name:/user[12]@example\.test/}).count(),0);f.verify();await f.ctx.close();
  console.log('PASS prior browser scenario');
  f=await fixture(browser,{enabled:true});p=f.page;await p.goto(PREVIEW+'?invite='+INV);await f.english();await click(p,'Phone number');await fill(p,'Phone number','0911223344');await click(p,'Send code');await fill(p,'6-digit verification code','123456');await click(p,'Verify');await visible(p,'Join a team');await fill(p,'Full name','Synthetic User 3');await fill(p,'Invitation link or secure token','123456');await click(p,'Join');await visible(p,'Invitation unavailable. Ask for a new link.');await fill(p,'Invitation link or secure token',INV);await click(p,'Join');await p.getByRole('button',{name:/Beta Private warehouse/}).click();await visible(p,'Read-only · preview');assert.equal(new URL(p.url()).search,'');assert.equal(f.calls.find(x=>x.rpc==='otp').phone,'+251911223344');assert.equal(f.calls.filter(x=>x.rpc==='rpc_erp_auth_accept_invite').length,1);f.verify();await f.ctx.close();
  console.log('PASS phone/invite scenario');
  f=await fixture(browser,{enabled:true});p=f.page;await p.setViewportSize({width:320,height:640});
  await p.goto(PREVIEW+'#invite='+INV);await f.english();assert.equal(p.url(),PREVIEW);
  await p.clock.install();await click(p,'Phone number');await fill(p,'Phone number','0911223344');await click(p,'Send code');
  const otp=p.getByLabel('6-digit verification code',{exact:true});await otp.fill('123');await p.clock.fastForward(62000);
  assert.equal(await otp.inputValue(),'123');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await otp.fill('123456');await click(p,'Verify');await p.locator('#mp-token').waitFor();assert.equal(await p.locator('#mp-token').inputValue(),INV);
  f.verify();await f.ctx.close();console.log('PASS invite fragment and OTP retention at 320px');
  f=await fixture(browser,{enabled:true,retryCreate:true});p=f.page;await p.goto(PREVIEW);await f.english();await click(p,'Create account');await fill(p,'Full name','Synthetic User 4');await fill(p,'Email',users[3].email);await fill(p,'Password','Synthetic-long-passphrase!');await p.locator('form button[type=submit]').click();await visible(p,'Check your email');assert.equal(f.calls.some(x=>x.rpc==='rpc_erp_auth_context'),false);await click(p,'Sign in');await signIn(p,users[3].email);await p.getByRole('button',{name:/Create a business/}).click();await fill(p,'Full name','Synthetic User 4');await fill(p,'Organization name','New Business');await fill(p,'Organization code','NEW1');await fill(p,'Main warehouse','Main');await click(p,'Get started');await visible(p,'Could not complete the request. Please try again.');await click(p,'Get started');await p.getByRole('button',{name:/New Business warehouse/}).click();await visible(p,'Read-only · preview');const creates=f.calls.filter(x=>x.rpc==='rpc_erp_auth_create_organization');assert.equal(creates.length,2);assert.equal(creates[0].body.p_request_id,creates[1].body.p_request_id);
  await click(p,'Create invitation');await click(p,'Create invitation');await p.locator('.mp-token').waitFor();
  const link=new URL(await p.locator('.mp-token').textContent());assert.equal(link.search,'');assert.equal(link.hash,'#invite='+INV);
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}}));
  await click(p,'Copy link');await visible(p,'Copied');await click(p,'Revoke invitation');await p.locator('.mp-token').waitFor({state:'detached'});assert.equal(f.calls.filter(x=>x.rpc==='rpc_erp_auth_revoke_invite').length,1);f.verify();await f.ctx.close();
  console.log('PASS prior browser scenario');
  f=await fixture(browser,{enabled:true});p=f.page;await p.goto(PREVIEW);await f.english();await click(p,'Continue with Google');await visible(p,'How will you use KoraStock?');assert.equal(f.oauthSeen,true);assert.equal(f.gotPkce,true);assert.equal(new URL(p.url()).search,'');await p.getByRole('button',{name:/Personal profile/}).click();await fill(p,'Full name','Synthetic User 4');await click(p,'Get started');await visible(p,'Your personal profile is ready');assert.equal(f.calls.some(x=>x.rpc==='rpc_erp_auth_switch'),false);f.verify();await f.ctx.close();
  f=await fixture(browser,{enabled:true,providers:{google:false,email:false,phone:false}});p=f.page;await p.goto(PREVIEW);await f.english();assert.equal(await p.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);assert.equal(await p.locator('form button[type=submit]').isDisabled(),true);await click(p,'Phone number');assert.equal(await p.locator('form button[type=submit]').isDisabled(),true);assert.equal(f.calls.length,0);f.verify();await f.ctx.close();
  f=await fixture(browser,{enabled:true,serverOff:true});p=f.page;await p.goto(PREVIEW);await f.english();await signIn(p,users[0].email);await visible(p,'The modern backend is not available. Use the existing sign-in.');assert.equal(f.calls.some(x=>x.rpc==='rpc_erp_auth_switch'),false);f.verify();await f.ctx.close();
  console.log('PASS active public Pages default-off legacy and preview, no abandoned destination, actual SDK email/phone/OAuth PKCE, org/invite/profile onboarding, idempotency, warehouse and account switching, server gate refusal, scoped session end, no durable tokens or legacy-storage writes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
