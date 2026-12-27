(function(root){
'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INVITE=/^ksi1_[0-9a-f]{64}$/;
const ROLES=new Set(['OWNER','ADMIN','BRANCH_ADMIN','STAFF','VIEWER']);
const RPC=Object.freeze({context:'rpc_erp_auth_context',profile:'rpc_erp_auth_upsert_profile',create:'rpc_erp_auth_create_organization',accept:'rpc_erp_auth_accept_invite',invite:'rpc_erp_auth_create_invite',revoke:'rpc_erp_auth_revoke_invite',switch:'rpc_erp_auth_switch',preview:'rpc_erp_auth_get_initial_data',end:'rpc_erp_auth_end_session'});
const fail=(code)=>{throw new Error(code);};
const id=x=>{if(!UUID.test(String(x||'')))fail('INVALID_CONTEXT');return x;};
const text=(x,max=100)=>{const v=String(x||'').trim().normalize('NFC');if(!v||v.length>max||/[\u0000-\u001f\u007f]/.test(v))fail('INVALID_INPUT');return v;};
function orgCode(v){v=String(v||'').trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(v)||v==='SYSTEM')fail('INVALID_ORG_CODE');return v;}
function email(v){v=String(v||'').trim().toLowerCase();if(v.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))fail('INVALID_EMAIL');return v;}
function phone(v){v=String(v||'').trim().replace(/[\s()-]/g,'');if(/^09\d{8}$/.test(v)||/^07\d{8}$/.test(v))v='+251'+v.slice(1);if(!/^\+[1-9]\d{7,14}$/.test(v))fail('INVALID_PHONE');return v;}
function invite(v,origin,path='/kora-stock-warehouse/workspace-preview.html'){
 const value=String(v||'').trim();
 if(INVITE.test(value))return value;
 try{
  const u=new URL(value);
  if(u.origin===origin&&u.protocol==='https:'&&u.pathname===path&&!u.username&&!u.password){
   // Accept issued legacy query links. New links keep the secret off HTTP requests.
   const candidates=[...u.searchParams.getAll('invite'),...new URLSearchParams(u.hash.slice(1)).getAll('invite')];
   if(candidates.length===1&&INVITE.test(candidates[0]))return candidates[0];
  }
 }catch{}
 fail('INVITE_INVALID');
}
function score(v){v=String(v||'');if(!v)return 0;if(v.length<8)return 1;if(v.length<12)return 2;let classes=[/[a-z]/,/[A-Z]/,/\d/,/[^\p{L}\p{N}]/u].filter(r=>r.test(v)).length;return classes<2?2:v.length>=16&&classes>=3?4:3;}
function normalizeError(e){const code=String(e?.code||e?.message||'').toUpperCase();if(/RATE.?LIMIT|OVER_REQUEST|OVER_EMAIL|OVER_SMS|429/.test(code))return 'RATE_LIMIT';if(/EMAIL_NOT_CONFIRMED|EMAIL_NOT_VERIFIED/.test(code))return 'VERIFY_EMAIL';if(/INVALID_OTP|OTP_EXPIRED|INVALID_GRANT/.test(code))return 'OTP_FAILED';if(/PROVIDER_DISABLED|SIGNUP_DISABLED|SMS_PROVIDER/.test(code))return 'PROVIDER_DISABLED';if(/NETWORK|FETCH|ABORT|OFFLINE/.test(code))return 'NETWORK';if(/PGRST202|42883|42501|AUTH_DISABLED|PREVIEW_DISABLED|REVIEW_DISABLED|FEATURE_DISABLED|NOT_ENABLED/.test(code))return 'BACKEND_REQUIRED';if(/INVITE/.test(code))return 'INVITE_INVALID';if(['INVALID_INPUT','INVALID_EMAIL','INVALID_PHONE','INVALID_ORG_CODE','INVALID_CONTEXT','WEAK_PASSWORD','AUTH_REQUIRED','ACCOUNT_MISMATCH','SESSION_EXPIRED','PROVIDER_DISABLED','BACKEND_REQUIRED','RATE_LIMIT','OTP_FAILED','VERIFY_EMAIL','NETWORK','INVITE_INVALID','ORG_REQUEST_HOLD','ORG_STORAGE_UNAVAILABLE','ORGANIZATION_CODE_UNAVAILABLE','INVALID_ORGANIZATION_INPUT','REQUEST_CONFLICT','NO_ACCESS','STALE_CONTEXT'].includes(code))return code;return 'AUTH_FAILED';}
const must=async promise=>{const v=await promise;if(!v||v.error)fail(normalizeError(v?.error));return v.data;};
const pkceRoot='coca-modern-pkce-v1:';
const handoffKey='coca-modern-oauth-handoff-v1';
function storage(tab,key){
 const mem=new Map(),pkce=k=>k===key+'-code-verifier'||k===key+'-flows-code-verifier'||(k.startsWith(key+'-flow-')&&/^[A-Za-z0-9_-]{8,64}-code-verifier$/.test(k.slice(key.length+6)));
 return Object.freeze({getItem(k){if(pkce(k)&&tab)try{return tab.getItem(pkceRoot+k);}catch{}return mem.get(k)||null;},
 setItem(k,v){if(pkce(k)&&tab)try{tab.setItem(pkceRoot+k,String(v));return;}catch{}mem.set(k,String(v));},
 removeItem(k){if(pkce(k)&&tab)try{tab.removeItem(pkceRoot+k);}catch{}mem.delete(k);},
 wipe(preservePkce=false){mem.clear();if(tab&&!preservePkce)try{for(let n=tab.length-1;n>=0;n--){const k=tab.key(n);if(k&&k.startsWith(pkceRoot+key+'-'))tab.removeItem(k);}}catch{}}});
}
function contextData(data){
 if(data?.success!==true||!Array.isArray(data.memberships))fail('INVALID_CONTEXT');
 const seen=new Set(),memberships=data.memberships.map(m=>{
   id(m.organization_id);id(m.staff_id);if(!ROLES.has(m.role)||m.organization?.id!==m.organization_id||!Array.isArray(m.warehouses)||seen.has(m.organization_id))fail('INVALID_CONTEXT');seen.add(m.organization_id);
   const warehouses=m.warehouses.map(w=>{id(w.id);if(w.organization_id!==m.organization_id)fail('INVALID_CONTEXT');return {id:w.id,organization_id:w.organization_id,name:String(w.name||w.code||''),code:String(w.code||''),brand_title:String(w.brand_title||'')};});
   if(new Set(warehouses.map(w=>w.id)).size!==warehouses.length)fail('INVALID_CONTEXT');
   return {organization_id:m.organization_id,staff_id:m.staff_id,role:m.role,organization:{id:m.organization_id,name:String(m.organization.name||''),code:String(m.organization.code||''),brand_title:String(m.organization.brand_title||'')},warehouses};
 });
 const profile=data.profile==null?null:{id:id(data.profile.id),display_name:String(data.profile.display_name||'')};
 return {profile,memberships};
}
function createEngine({createClient,url,key,redirectTo,providers,tabStorage,durableStorage,lockManager,secure,now=Date.now,onInvalid=()=>{}}){
 if(typeof createClient!=='function'||!secure)fail('BACKEND_REQUIRED');
 const api=new URL(url),callback=new URL(redirectTo);
 if(api.username||api.password||api.port||callback.username||callback.password||api.protocol!=='https:'||!/^([a-z0-9-]+\.)supabase\.co$/.test(api.hostname)||api.pathname!=='/'||api.search||api.hash||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||callback.protocol!=='https:'||callback.search||callback.hash||callback.pathname!=='/kora-stock-warehouse/workspace-preview.html'||callback.origin!=='https://abdulfet.github.io')fail('BACKEND_REQUIRED');
 const saved=new Map();let active=null,client=null,vault=null,storageKey=null,snapshot=null,epoch=0,controller=null,watch=null;
 const enabled=p=>{if(providers?.[p]!==true)fail('PROVIDER_DISABLED');};
 function forgetHandoff(){try{tabStorage?.removeItem(handoffKey);}catch{}}
 function putHandoff(){if(!tabStorage)fail('BACKEND_REQUIRED');try{tabStorage.setItem(handoffKey,JSON.stringify({key:storageKey,at:now()}));}catch{fail('BACKEND_REQUIRED');}}
 function pendingHandoff(){try{const h=JSON.parse(tabStorage?.getItem(handoffKey)||'null');if(h&&/^coca-modern-v1-[a-f0-9-]{36}$/.test(h.key)&&Number.isFinite(h.at)&&now()-h.at>=0&&now()-h.at<=15*60*1000)return h.key;}catch{}return null;}
 function takeHandoff(){const key=pendingHandoff();forgetHandoff();return key;}
 function invalidate(){epoch++;controller?.abort();controller=null;snapshot=null;}
 async function stopClient(){const old=client,sub=watch;watch=null;sub?.unsubscribe?.();try{await old?.removeAllChannels?.();}catch{}try{await old?.auth.stopAutoRefresh?.();}catch{}}
 async function fresh(existing){const at=epoch;await stopClient();if(at!==epoch)fail('STALE_CONTEXT');vault?.wipe();storageKey=existing||'coca-modern-v1-'+root.crypto.randomUUID();vault=storage(tabStorage,storageKey);client=createClient(api.origin,key,{auth:{storageKey,storage:vault,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:'pkce'}});return client;}
 async function verified(expected,which=client){if(!which)fail('AUTH_REQUIRED');const s=(await must(which.auth.getSession()))?.session;if(!s?.access_token||!s?.refresh_token)fail('AUTH_REQUIRED');const u=(await must(which.auth.getUser(s.access_token)))?.user;if(!u?.id||!UUID.test(u.id)||u.id!==s.user?.id||(expected&&u.id!==expected))fail('ACCOUNT_MISMATCH');return {u,s};}
 function watchActive(){watch?.unsubscribe?.();const watched=client;const r=client.auth.onAuthStateChange?.((event,s)=>{setTimeout(()=>{if(client!==watched||!active)return;if(event==='SIGNED_OUT'||(s?.user?.id&&s.user.id!==active.id)){invalidate();saved.delete(active.id);active=null;onInvalid('AUTH_REQUIRED');}},0);});watch=r?.data?.subscription;}
 async function activateIdentity(expected){const at=epoch,c=client;const {u,s}=await verified(expected,c);if(at!==epoch||c!==client)fail('STALE_CONTEXT');active={id:u.id,label:String(u.email||u.phone||'Account'),name:String(u.user_metadata?.full_name||u.user_metadata?.name||'')};saved.set(u.id,{...active,access_token:s.access_token,refresh_token:s.refresh_token});watchActive();return {...active};}
 async function pinnedRpc(c,name,args,session,signal){
  const call=c.rpc(name,args);
  if(typeof call?.setHeader!=='function'||typeof session?.access_token!=='string'||!session.access_token)fail('BACKEND_REQUIRED');
  const pinned=call.setHeader('Authorization','Bearer '+session.access_token);
  return must(signal&&typeof pinned.abortSignal==='function'?pinned.abortSignal(signal):pinned);
 }
 async function rpc(name,args={},signal){if(!Object.values(RPC).includes(name))fail('NO_ACCESS');if(!active)fail('AUTH_REQUIRED');const c=client,uid=active.id,e=epoch;const {s}=await verified(uid,c);if(c!==client||active?.id!==uid||epoch!==e)fail('STALE_CONTEXT');const r=await pinnedRpc(c,name,args,s,signal);if(c!==client||active?.id!==uid||epoch!==e)fail('STALE_CONTEXT');if(!r||r.success!==true){const err=normalizeError({code:r?.error});fail(name===RPC.accept&&!['RATE_LIMIT','AUTH_REQUIRED','NETWORK','BACKEND_REQUIRED'].includes(err)?'INVITE_INVALID':err);}return r;}
 async function park(){invalidate();let problem=null;if(active){const uid=active.id;try{await rpc(RPC.end);const {s}=await verified(uid);saved.set(uid,{...active,access_token:s.access_token,refresh_token:s.refresh_token});}catch(e){saved.delete(uid);problem=e;}}active=null;await stopClient();vault?.wipe();client=null;vault=null;if(problem)fail(normalizeError(problem));}
 async function identityStep(action){
  if(active)fail('STALE_CONTEXT');
  const at=epoch,c=client||await fresh();
  if(at!==epoch||c!==client)fail('STALE_CONTEXT');
  const result=await must(action(c));
  if(at!==epoch||c!==client)fail('STALE_CONTEXT');
  return result;
 }
 async function signinEmail(v,p){enabled('email');if(!p||p.length>512)fail('AUTH_FAILED');await identityStep(c=>c.auth.signInWithPassword({email:email(v),password:p}));return activateIdentity();}
 async function signup(v,p,name){enabled('email');if(typeof p!=='string'||p.length<12||p.length>512)fail('WEAK_PASSWORD');const d=await identityStep(c=>{putHandoff();return c.auth.signUp({email:email(v),password:p,options:{emailRedirectTo:callback.href,data:{full_name:text(name)}}})});if(!d?.session)return {confirmation:true};forgetHandoff();return {confirmation:false,user:await activateIdentity()};}
 async function requestOtp(v,register,name){enabled('phone');await identityStep(c=>c.auth.signInWithOtp({phone:phone(v),options:{shouldCreateUser:register===true,...(register?{data:{full_name:text(name)}}:{})}}));}
 async function verifyOtp(v,code){enabled('phone');if(!/^\d{6}$/.test(String(code||'')))fail('OTP_FAILED');await identityStep(c=>c.auth.verifyOtp({phone:phone(v),token:String(code),type:'sms'}));return activateIdentity();}
 async function google(){enabled('google');const d=await identityStep(c=>{putHandoff();return c.auth.signInWithOAuth({provider:'google',options:{redirectTo:callback.href,skipBrowserRedirect:true}})});const redirect=new URL(d?.url||'');if(redirect.origin!==api.origin||redirect.pathname!=='/auth/v1/authorize')fail('AUTH_FAILED');return redirect.href;}
 async function consumeCallback(code,flow){if(!code||typeof code!=='string'||code.length>2048||/[\s<>]/.test(code)||flow&& !/^[A-Za-z0-9_-]{8,64}$/.test(flow))fail('AUTH_FAILED');const k=takeHandoff();if(!k)fail('AUTH_REQUIRED');await fresh(k);try{await identityStep(c=>c.auth.exchangeCodeForSession(code,flow?{flowId:flow}:undefined));return activateIdentity();}finally{forgetHandoff();}}
 async function switchAccount(userId){id(userId);const record=saved.get(userId);if(!record)fail('AUTH_REQUIRED');await park();await fresh();try{await must(client.auth.setSession({access_token:record.access_token,refresh_token:record.refresh_token}));return await activateIdentity(userId);}catch(e){saved.delete(userId);await stopClient();vault?.wipe();client=null;active=null;fail(normalizeError(e));}}
 async function logout(all=false){const current=active?.id;invalidate();if(active)try{await rpc(RPC.end);}catch{}watch?.unsubscribe?.();watch=null;active=null;let uncertain=false;if(client)try{await must(client.auth.signOut({scope:'local'}));}catch{uncertain=true;}if(current)saved.delete(current);await stopClient();vault?.wipe();client=null;
  if(all){for(const [uid,s] of saved){try{await fresh();await must(client.auth.setSession({access_token:s.access_token,refresh_token:s.refresh_token}));const {s:verifiedSession}=await verified(uid);try{await pinnedRpc(client,RPC.end,{},verifiedSession);}catch{}await must(client.auth.signOut({scope:'local'}));}catch{uncertain=true;}finally{await stopClient();vault?.wipe();client=null;}}saved.clear();}if(uncertain)fail('NETWORK');
 }
 async function select(m,w){const o=id(m.organization_id),wh=id(w.id);if(w.organization_id!==o||!m.warehouses.some(x=>x.id===wh))fail('NO_ACCESS');invalidate();const at=epoch,ctrl=new AbortController();controller=ctrl;try{const c=client,uid=active?.id;await c?.removeAllChannels?.();if(epoch!==at||c!==client||uid!==active?.id)fail('STALE_CONTEXT');const b=await rpc(RPC.switch,{p_organization_id:o,p_warehouse_id:wh},ctrl.signal);if(epoch!==at)fail('STALE_CONTEXT');if(b.user?.id!==m.staff_id||b.organization?.id!==o||b.user?.organization_id!==o||b.user?.role!==m.role||!ROLES.has(b.user?.role)||b.warehouse_id!==wh||!b.token||!Array.isArray(b.warehouses)||b.warehouses.some(x=>x.organization_id!==o)||b.warehouses.filter(x=>x.id===wh).length!==1)fail('INVALID_CONTEXT');const p=await rpc(RPC.preview,{p_token:b.token,p_warehouse_id:wh},ctrl.signal);if(epoch!==at)fail('STALE_CONTEXT');if(p.preview_only!==true||p.organization_id!==o||p.organization?.id!==o||p.warehouse?.id!==wh||p.warehouse?.organization_id!==o)fail('INVALID_CONTEXT');snapshot={organization:{id:o,name:String(p.organization.name||m.organization.name),code:String(p.organization.code||m.organization.code)},warehouse:{id:wh,name:String(p.warehouse.name||w.name),code:String(p.warehouse.code||w.code)},role:m.role};return {...snapshot,organization:{...snapshot.organization},warehouse:{...snapshot.warehouse}};}catch(e){if(epoch===at)snapshot=null;throw e;}finally{if(controller===ctrl)controller=null;}}
 async function context(){const v=contextData(await rpc(RPC.context));if(!active||v.profile&&v.profile.id!==active.id)fail('ACCOUNT_MISMATCH');return v;}
 async function createOrganization({name,code,warehouse,displayName,requestId}){
  if(!active)fail('AUTH_REQUIRED');
  const uid=active.id,at=epoch,c=client;
  const payload={p_name:text(name),p_code:orgCode(code),p_default_warehouse_name:text(warehouse),p_display_name:text(displayName)};
  if(!durableStorage||typeof lockManager?.request!=='function'||!root.crypto?.subtle)fail('ORG_STORAGE_UNAVAILABLE');
  const storageId='coca-modern-create-v1:'+api.hostname+':'+uid;
  const lock='coca-modern-create-v1:'+api.hostname+':'+uid;
  const hash=[...new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(Object.values(payload)))))].map(b=>b.toString(16).padStart(2,'0')).join('');
  return lockManager.request(lock,{mode:'exclusive'},async()=>{
   if(epoch!==at||client!==c||active?.id!==uid)fail('STALE_CONTEXT');
   let record;
   try{
    const raw=durableStorage.getItem(storageId);
    if(raw){try{record=JSON.parse(raw)}catch{fail('ORG_REQUEST_HOLD')}
     if(record?.v!==1||!UUID.test(String(record.id||''))||!/^([a-f0-9]{64})$/.test(String(record.hash||''))||record.hash!==hash)fail('ORG_REQUEST_HOLD');}
    else{record={v:1,id:id(requestId||root.crypto.randomUUID()),hash};durableStorage.setItem(storageId,JSON.stringify(record));}
    const savedRecord=JSON.parse(durableStorage.getItem(storageId)||'null');if(savedRecord?.v!==1||savedRecord.id!==record.id||savedRecord.hash!==hash)fail('ORG_STORAGE_UNAVAILABLE');
   }catch(e){fail(e?.message==='ORG_REQUEST_HOLD'?'ORG_REQUEST_HOLD':'ORG_STORAGE_UNAVAILABLE');}
   if(epoch!==at||client!==c||active?.id!==uid)fail('STALE_CONTEXT');
   let result;
   try{result=await rpc(RPC.create,{p_request_id:record.id,...payload});}
   catch(e){
    // Only explicit, atomic validation/code rejections are known not to create a business.
    // Network, expiry, stale state, conflict, and malformed replies retain the exact intent.
    if(['INVALID_ORGANIZATION_INPUT','ORGANIZATION_CODE_UNAVAILABLE'].includes(e?.message)&&epoch===at&&client===c&&active?.id===uid){try{durableStorage.removeItem(storageId)}catch{}}
    throw e;
   }
   const org=id(result.organization_id),wh=id(result.warehouse_id);
   const ctx=await context();
   if(epoch!==at||client!==c||active?.id!==uid)fail('STALE_CONTEXT');
   if(!ctx.memberships.some(m=>m.organization_id===org&&m.role==='OWNER'&&String(m.organization.code||'').trim().toUpperCase()===payload.p_code&&m.warehouses.some(w=>w.id===wh)))fail('ORG_REQUEST_HOLD');
   // Clear only after matching confirmed membership; if storage cleanup fails, retry replays same request.
   try{durableStorage.removeItem(storageId);if(durableStorage.getItem(storageId)!==null)fail('ORG_STORAGE_UNAVAILABLE')}catch{fail('ORG_STORAGE_UNAVAILABLE')}
   return result;
  });
 }
 const engine={signinEmail,signup,requestOtp,verifyOtp,google,consumeCallback,park,switchAccount,logout,select,context,clearView:invalidate,
  account:()=>active?{...active}:null,accounts:()=>[...saved.values()].map(({id,label,name})=>({id,label,name})),
  profile:name=>rpc(RPC.profile,{p_display_name:text(name)}),
  create:createOrganization,
  accept:(token,name)=>rpc(RPC.accept,{p_invite_token:invite(token,callback.origin),p_display_name:text(name)}),
  invite:({org,warehouse,role,hours})=>{if(!['ADMIN','BRANCH_ADMIN','STAFF','VIEWER'].includes(role)||!Number.isInteger(hours)||hours<1||hours>168)fail('INVALID_INPUT');return rpc(RPC.invite,{p_organization_id:id(org),p_warehouse_id:id(warehouse),p_role:role,p_expires_in_hours:hours});},
  revoke:inviteId=>rpc(RPC.revoke,{p_invite_id:id(inviteId)}),
  dispose:()=>{invalidate();saved.clear();active=null;stopClient().catch(()=>{});const preserve=pendingHandoff()===storageKey;vault?.wipe(preserve);if(!preserve)forgetHandoff();client=null;}
 };
 return Object.freeze(engine);
}
const api=Object.freeze({createEngine,storage,contextData,phone,email,orgCode,invite,score,normalizeError,RPC,UUID});
root.CocaModernAuth=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);
