'use strict';
const test=require('node:test'),a=require('node:assert/strict'),A=require('../modern-preview-auth.js');
const O='11111111-1111-4111-8111-111111111111',W='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333';
test('validates Ethiopian/E.164 phone, email, secure invite and organization code',()=>{
 a.equal(A.phone('0911223344'),'+251911223344');a.equal(A.phone('+12025550101'),'+12025550101');a.throws(()=>A.phone('bad'),/INVALID_PHONE/);
 a.equal(A.email(' USER@Example.Test '),'user@example.test');a.throws(()=>A.email('bad'),/INVALID_EMAIL/);
 a.equal(A.orgCode('demo-1'),'DEMO-1');a.throws(()=>A.orgCode('SYSTEM'),/INVALID_ORG_CODE/);
 const t='ksi1_'+ 'a'.repeat(64);a.equal(A.invite(t,'https://abdulfet.github.io'),t);a.equal(A.invite('https://abdulfet.github.io/kora-stock-warehouse/workspace-preview.html?invite='+t,'https://abdulfet.github.io'),t);
 a.throws(()=>A.invite('123456','https://abdulfet.github.io'),/INVITE_INVALID/);a.throws(()=>A.invite('https://abdulfet.github.io/other/workspace-preview.html?invite='+t,'https://abdulfet.github.io'),/INVITE_INVALID/);
 a.equal(A.score(''),0);a.equal(A.score('Unique-Passphrase!123'),4);
});
test('stable Warehouse callback and invite allow only exact origin/path pairs',()=>{
 const token='ksi1_'+'b'.repeat(64);
 a.equal(A.previewPath('https://warehouse.korastock.et'),'/workspace-preview.html');
 a.equal(A.invite('https://warehouse.korastock.et/workspace-preview.html?invite='+token,'https://warehouse.korastock.et'),token);
 a.throws(()=>A.invite('https://master.korastock.et/workspace-preview.html?invite='+token,'https://warehouse.korastock.et'),/INVITE_INVALID/);
 a.throws(()=>A.invite('https://warehouse.korastock.et/other/workspace-preview.html?invite='+token,'https://warehouse.korastock.et'),/INVITE_INVALID/);
 a.equal(A.previewPath('https://warehouse.korastock.et.evil.test'),null);
 a.equal(A.previewPath('https://master.korastock.et'),null);
});
test('only exact PKCE verifier keys may persist in tab storage; raw sessions remain memory only',()=>{
 const raw=new Map(),tab={getItem:k=>raw.get(k)||null,setItem:(k,v)=>raw.set(k,v),removeItem:k=>raw.delete(k),key:i=>[...raw.keys()][i],get length(){return raw.size}};
 const key='coca-modern-v1-test',s=A.storage(tab,key);s.setItem(key,'DO_NOT_PERSIST_SESSION');s.setItem(key+'-code-verifier','SHORT_PKCE');s.setItem('arbitrary','SECRET');
 a.equal(s.getItem(key),'DO_NOT_PERSIST_SESSION');a.equal(raw.size,1);a.equal([...raw.values()][0],'SHORT_PKCE');s.wipe();a.equal(raw.size,0);a.equal(s.getItem(key),null);
});
test('rejects duplicate, cross-organization or invalid membership/warehouse scope',()=>{
 const m={organization_id:O,staff_id:U,role:'OWNER',organization:{id:O,name:'Test'},warehouses:[{id:W,organization_id:O,name:'Warehouse'}]};a.equal(A.contextData({success:true,profile:null,memberships:[m]}).memberships[0].warehouses[0].id,W);
 a.throws(()=>A.contextData({success:true,profile:null,memberships:[{...m,warehouses:[{id:W,organization_id:U}]}]}),/INVALID_CONTEXT/);
 a.throws(()=>A.contextData({success:true,profile:null,memberships:[m,m]}),/INVALID_CONTEXT/);
 a.throws(()=>A.contextData({success:true,profile:null,memberships:[{...m,role:'SUPER_ADMIN'}]}),/INVALID_CONTEXT/);
});
test('no operational RPC names permitted; exact contract only',()=>{a.deepEqual(Object.values(A.RPC).sort(),['rpc_erp_auth_accept_invite','rpc_erp_auth_context','rpc_erp_auth_create_invite','rpc_erp_auth_create_organization','rpc_erp_auth_end_session','rpc_erp_auth_get_initial_data','rpc_erp_auth_revoke_invite','rpc_erp_auth_switch','rpc_erp_auth_upsert_profile']);});
function mockEngine(){
 const X='44444444-4444-4444-8444-444444444444',Y='55555555-5555-4555-8555-555555555555',user={id:U,email:'fixture@example.test'},session={user,access_token:'MEMORY_ACCESS',refresh_token:'MEMORY_REFRESH'};
 const m=(org,wh,name)=>({organization_id:org,staff_id:U,role:'OWNER',organization:{id:org,name,code:name},warehouses:[{id:wh,organization_id:org,name:name+' warehouse',code:'WH'}]});
 const first=m(O,W,'First'),second=m(X,Y,'Second');let release,started,denyEnd=false;const inFlight=new Promise(r=>started=r);const ok=data=>Promise.resolve({data,error:null});
 const client={auth:{getSession:()=>ok({session}),getUser:()=>ok({user}),signInWithPassword:()=>ok({session,user}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),stopAutoRefresh:async()=>{}},removeAllChannels:async()=>[],rpc(name,p){
  if(name===A.RPC.switch){const x=p.p_organization_id===O?first:second;return ok({success:true,token:'ephemeral',organization:x.organization,user:{id:U,organization_id:x.organization_id,role:'OWNER'},warehouse_id:x.warehouses[0].id,warehouses:x.warehouses});}
  if(name===A.RPC.preview){const x=p.p_warehouse_id===W?first:second;const d={success:true,preview_only:true,organization_id:x.organization_id,organization:x.organization,warehouse:x.warehouses[0]};if(p.p_warehouse_id===W){started();return new Promise(r=>release=()=>r({data:d,error:null}));}return ok(d);}
  if(name===A.RPC.end)return ok(denyEnd?{success:false,error:'AUTH_DISABLED'}:{success:true});
  throw Error('unexpected RPC');
 }};
 const engine=A.createEngine({createClient:()=>client,url:'https://synthetic.supabase.co',key:'sb_publishable_synthetic',redirectTo:'https://abdulfet.github.io/kora-stock-warehouse/workspace-preview.html',providers:{email:true},secure:true});
 return {engine,first,second,inFlight,release:()=>release(),deny:()=>denyEnd=true};
}
test('late previous-warehouse response cannot replace a newly verified context',async()=>{
 const f=mockEngine();await f.engine.signinEmail('fixture@example.test','test');
 const old=f.engine.select(f.first,f.first.warehouses[0]);await f.inFlight;
 const fresh=await f.engine.select(f.second,f.second.warehouses[0]);a.equal(fresh.organization.name,'Second');
 f.release();await a.rejects(old,/STALE_CONTEXT/);f.engine.dispose();
});
test('failed bridge-ending verification clears active account and cannot restore stale saved token',async()=>{
 const f=mockEngine();await f.engine.signinEmail('fixture@example.test','test');f.deny();await a.rejects(f.engine.park(),/BACKEND_REQUIRED/);
 a.equal(f.engine.account(),null);a.deepEqual(f.engine.accounts(),[]);f.engine.dispose();
});
