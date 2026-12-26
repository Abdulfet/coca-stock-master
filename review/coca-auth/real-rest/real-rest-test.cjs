'use strict';
// Real local GoTrue + PostgREST + PostgreSQL review, fictional interface fixture only.
// This is NOT a restore of the production database; old RPCs are fixture-only stubs.
const assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto');
const {createLocalStack}=require('./local-stack.cjs');
const [statusPath,container,fixturePath,migrationPath]=process.argv.slice(2);
assert(statusPath&&container&&fixturePath&&migrationPath,'TEST_ARGS');
const S=createLocalStack(statusPath,container);
const {sql,request,assertOk,rpc,rawRpc,succeed,deny,identity,signIn,refresh,logout,forge,claims,uuid,q,pass}=S;
const legacyOrg='92000000-0000-0000-0000-000000000001',legacyB='92000000-0000-0000-0000-000000000002';
const legacyWh='93000000-0000-0000-0000-000000000001',legacyWhB='93000000-0000-0000-0000-000000000003';
const legacyActor='94000000-0000-0000-0000-000000000001';
const legacyToken='fictional-old-session';
const denyHttp=(name,body,token)=>deny(name,body,token,{httpOnly:true});
const scoped=(u,o,w)=>succeed('rpc_erp_auth_switch',{p_organization_id:o,p_warehouse_id:w},u.token);
const preview=(u,bridge,w)=>succeed('rpc_erp_auth_get_initial_data',{p_token:bridge,p_warehouse_id:w},u.token);
const failPreview=(u,bridge,w,error)=>deny('rpc_erp_auth_get_initial_data',{p_token:bridge,p_warehouse_id:w},u.token,{error});
function checkPreview(v,org,wh){
 assert.equal(v.preview_only,true);
 assert.equal(v.organization_id,org);
 assert.equal(v.organization.id,org);
 assert.equal(v.warehouse.id,wh);
 assert.equal(v.warehouse.organization_id,org);
 assert.deepEqual(Object.keys(v).sort(),['organization','organization_id','preview_only','success','warehouse']);
 assert.deepEqual(Object.keys(v.organization).sort(),['brand_title','code','id','name']);
 assert.deepEqual(Object.keys(v.warehouse).sort(),['brand_title','code','id','name','organization_id']);
 assert(!JSON.stringify(v).includes('Synthetic history'),'Fictional history leaked via preview');
}
async function main(){
 sql("DO $$ BEGIN IF EXISTS(SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'Expected empty disposable Auth DB'; END IF; END $$;");
 sql(fs.readFileSync(fixturePath,'utf8'));
 const migration=fs.readFileSync(migrationPath,'utf8');
 // Fictional SQL itself MUST refuse application without its explicit review GUC.
 assert.throws(()=>sql(migration),/SYNTHETIC_REVIEW_ONLY/);
 const applyReview=()=>sql("select set_config('ks_demo.review_only','1',false);\n"+migration);
 // Collision and invalid historical branch association must stop migration before DDL.
 sql("INSERT INTO demo_adapter.businesses(code,name,brand_title) VALUES(' test_a ','Fixture collision','Fixture collision');");
 assert.throws(applyReview,/PRECHECK_FAILED/);
 sql("DO $$ BEGIN IF to_regnamespace('ks_workspace') IS NOT NULL OR (SELECT count(*) FROM demo_adapter.businesses)<>3 OR (SELECT count(*) FROM demo_adapter.history_entries WHERE description='Synthetic history')<>1 THEN RAISE EXCEPTION 'Collision rollback failed'; END IF; END $$; DELETE FROM demo_adapter.businesses WHERE code=' test_a ';");
 sql("INSERT INTO demo_adapter.location_roles(user_id,warehouse_id,branch_role) VALUES("+q(legacyActor)+","+q(legacyWhB)+",'STAFF');");
 assert.throws(applyReview,/PRECHECK_FAILED/);
 sql("DO $$ BEGIN IF to_regnamespace('ks_workspace') IS NOT NULL OR NOT EXISTS(SELECT 1 FROM demo_adapter.location_roles WHERE user_id="+q(legacyActor)+" AND warehouse_id="+q(legacyWhB)+") THEN RAISE EXCEPTION 'Cross-org branch rollback failed'; END IF; END $$; DELETE FROM demo_adapter.location_roles WHERE user_id="+q(legacyActor)+" AND warehouse_id="+q(legacyWhB)+";");
 pass('Independent fixture preflight rejected normalized code collision and cross-tenant branch drift without losing rows');
 const A=await identity('coca-alpha'),B=await identity('coca-beta'),C=await identity('coca-gamma');
 applyReview();applyReview();
 sql("DO $$ BEGIN IF (SELECT enabled FROM ks_workspace.control WHERE id=1) IS DISTINCT FROM false OR (SELECT count(*) FROM demo_adapter.businesses)<>2 OR (SELECT count(*) FROM demo_adapter.locations)<>3 OR (SELECT count(*) FROM demo_adapter.actors)<>2 OR (SELECT count(*) FROM demo_adapter.legacy_sessions)<>1 OR (SELECT count(*) FROM demo_adapter.history_entries WHERE description='Synthetic history')<>1 OR (SELECT count(*) FROM ks_workspace.members)<>0 OR (SELECT count(*) FROM ks_workspace.actors)<>0 OR has_schema_privilege('authenticated','ks_workspace','USAGE') OR has_function_privilege('authenticated','ks_workspace.set_enabled(boolean)','EXECUTE') OR has_function_privilege('service_role','ks_workspace.link_verified_actor(uuid,uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Default-off, data preservation or private operator ACL failed'; END IF; END $$; NOTIFY pgrst, 'reload schema';");
 let ready=false;
 for(let i=0;i<20&&!ready;i++){
   try{const r=await deny('rpc_erp_auth_context',{},A.token);ready=r?.error==='AUTH_REQUIRED';}catch{}
   if(!ready)await new Promise(r=>setTimeout(r,500));
 }
 assert(ready,'DEFAULT_OFF_GATE_OR_SCHEMA_RELOAD_FAILED');
 await denyHttp('rpc_erp_auth_context',{},undefined);await denyHttp('rpc_erp_auth_context',{},forge(A.token));
 const blocked=await request('/rest/v1/businesses?select=id',{method:'GET',token:A.token});assert(!blocked.ok,'RAW_TABLE_EXPOSED');
 const legacy=await succeed('rpc_get_initial_data',{p_token:legacyToken,p_warehouse_id:legacyWh},undefined);
 assert.equal(legacy.warehouse_id,legacyWh);
 await deny('rpc_get_initial_data',{p_token:legacyToken,p_warehouse_id:legacyWhB},undefined,{error:'UNAUTHORIZED_SESSION'});
 pass('Actual signed JWTs, migration twice, OFF gate, no automatic historical identity linking, legacy token interface and fictional history preserved');
 sql('SELECT ks_workspace.set_enabled(true);');
 for(const u of [A,B,C]){
   const ctx=await succeed('rpc_erp_auth_context',{},u.token);assert.deepEqual(ctx.memberships,[]);
   const p=await succeed('rpc_erp_auth_upsert_profile',{p_display_name:u.email.split('@')[0]},u.token);assert.equal(p.profile.id,u.id);
 }
 function make(u,name,code){
   const params={p_request_id:randomUUID(),p_name:name,p_code:code,p_default_warehouse_name:name+' main',p_display_name:u.email.split('@')[0]};
   return Promise.all([succeed('rpc_erp_auth_create_organization',params,u.token),succeed('rpc_erp_auth_create_organization',params,u.token)]);
 }
 const [a,ar]=await make(A,'Preview Alpha','PREVIEW_ALPHA'),[b,br]=await make(B,'Preview Beta','PREVIEW_BETA');
 const oa=uuid(a.organization_id),ob=uuid(b.organization_id),wa=uuid(a.warehouse_id),wb=uuid(b.warehouse_id);
 assert.equal(ar.organization_id,oa);assert.equal(ar.warehouse_id,wa);assert.equal(br.organization_id,ob);assert.equal(br.warehouse_id,wb);assert.notEqual(oa,ob);
 const aa=await scoped(A,oa,wa),bb=await scoped(B,ob,wb);assert(/^ksm1_[a-f0-9]{64}$/.test(aa.token));
 checkPreview(await preview(A,aa.token,wa),oa,wa);checkPreview(await preview(B,bb.token,wb),ob,wb);
 await deny('rpc_erp_auth_switch',{p_organization_id:oa,p_warehouse_id:wa},B.token,{error:'MEMBERSHIP_REQUIRED'});
 await failPreview(B,aa.token,wa,'UNAUTHORIZED_SESSION');await failPreview(A,aa.token,wb,'WAREHOUSE_ACCESS_DENIED');
 await denyHttp('rpc_erp_auth_get_initial_data',{p_token:aa.token,p_warehouse_id:wa},undefined);
 const A2=await signIn(A.email,A.password);
 assert.notEqual(claims(A2.access_token).session_id,A.session);await failPreview({token:A2.access_token},aa.token,wa,'UNAUTHORIZED_SESSION');
 const Aref=await refresh(A);checkPreview(await preview(Aref,aa.token,wa),oa,wa);
 pass('Atomic idempotent org creation, metadata-only preview, cross-user/warehouse/same-user-different-session replay denied; actual refresh retains matching scope');
 const revoked=await succeed('rpc_erp_auth_create_invite',{p_organization_id:ob,p_warehouse_id:wb,p_role:'VIEWER',p_expires_in_hours:1},B.token);
 await succeed('rpc_erp_auth_revoke_invite',{p_invite_id:revoked.invite_id},B.token);
 await deny('rpc_erp_auth_accept_invite',{p_invite_token:revoked.invite_token,p_display_name:'Fixture Gamma'},C.token,{error:'INVALID_INVITE'});
 const inv=await succeed('rpc_erp_auth_create_invite',{p_organization_id:ob,p_warehouse_id:wb,p_role:'VIEWER',p_expires_in_hours:1},B.token);
 assert(/^ksi1_[a-f0-9]{64}$/.test(inv.invite_token));
 const accepted=await succeed('rpc_erp_auth_accept_invite',{p_invite_token:inv.invite_token,p_display_name:'Fixture Alpha'},Aref.token);
 assert.equal(accepted.organization_id,ob);assert.equal(accepted.warehouse_id,wb);
 await succeed('rpc_erp_auth_accept_invite',{p_invite_token:inv.invite_token,p_display_name:'Fixture Alpha'},Aref.token);
 await deny('rpc_erp_auth_accept_invite',{p_invite_token:inv.invite_token,p_display_name:'Fixture Gamma'},C.token,{error:'INVALID_INVITE'});
 const ctx=await succeed('rpc_erp_auth_context',{},Aref.token);assert.deepEqual(new Set(ctx.memberships.map(m=>m.organization_id)),new Set([oa,ob]));
 assert.equal(ctx.memberships.find(m=>m.organization_id===ob).role,'VIEWER');
 const ab=await scoped(Aref,ob,wb);checkPreview(await preview(Aref,ab.token,wb),ob,wb);
 await failPreview(Aref,aa.token,wa,'UNAUTHORIZED_SESSION');
 await deny('rpc_erp_auth_create_invite',{p_organization_id:ob,p_warehouse_id:wb,p_role:'ADMIN',p_expires_in_hours:1},Aref.token,{error:'PERMISSION_DENIED'});
 pass('Revoked/single-use invite, idempotent acceptance, viewer scope, old bridge invalidated on switch');
 // The old RPC contract in THIS synthetic fixture sees only the legacy token table.
 // Its deliberately unreachable writer stub catches any accidental modern bridge reuse.
 await deny('rpc_get_initial_data',{p_token:ab.token,p_warehouse_id:wb},undefined,{error:'UNAUTHORIZED_SESSION'});
 await deny('rpc_post_document',{p_token:ab.token,p_warehouse_id:wb,p_doc_type:'OUT',p_doc_no:'FIXTURE',p_party_name:'Fixture',p_ref_no:'',p_items:[]},Aref.token,{error:'UNAUTHORIZED_SESSION'});
 sql("DO $$ BEGIN IF (SELECT reached FROM demo_adapter.writer_tripwire WHERE id=1)<>0 OR (SELECT count(*) FROM demo_adapter.legacy_sessions)<>1 OR (SELECT count(*) FROM demo_adapter.history_entries WHERE description='Synthetic history')<>1 THEN RAISE EXCEPTION 'Modern path polluted fictional legacy session/write/history'; END IF; END $$;");
 // Exact fixture operator linkage only; no implicit mapping based on email, name or PIN.
 sql("SELECT ks_workspace.link_verified_actor("+q(C.id)+","+q(legacyOrg)+","+q(legacyActor)+",'OWNER');");
 const old=await scoped(C,legacyOrg,legacyWh);checkPreview(await preview(C,old.token,legacyWh),legacyOrg,legacyWh);
 const legacyAfter=await succeed('rpc_get_initial_data',{p_token:legacyToken,p_warehouse_id:legacyWh},undefined);
 assert.deepEqual(legacyAfter,legacy);
 sql("DO $$ BEGIN IF EXISTS(SELECT 1 FROM ks_workspace.actors x JOIN demo_adapter.legacy_sessions s ON s.user_id=x.actor_id WHERE x.modern_only) THEN RAISE EXCEPTION 'Modern actor joined legacy session table'; END IF; END $$;");
 pass('Modern token denied by both independent fixture legacy paths, writer never reached, explicit old actor linkage retains original token and fictional history');
 // Reauthentication has a different session id and must obtain a new bridge.
 const fresh=await scoped({token:A2.access_token},oa,wa);checkPreview(await preview({token:A2.access_token},fresh.token,wa),oa,wa);
 await succeed('rpc_erp_auth_end_session',{},Aref.token);await failPreview(Aref,ab.token,wb,'UNAUTHORIZED_SESSION');
 checkPreview(await preview({token:A2.access_token},fresh.token,wa),oa,wa);
 await logout(B);await failPreview(B,bb.token,wb,'AUTH_REQUIRED');
 sql("UPDATE ks_workspace.members SET active=false WHERE person_id="+q(C.id)+" AND org_id="+q(legacyOrg)+";");
 await failPreview(C,old.token,legacyWh,'MEMBERSHIP_REQUIRED');
 // Verify live account ban also fails closed with an otherwise live signed JWT.
 const active=await identity('coca-banned-fixture');await succeed('rpc_erp_auth_upsert_profile',{p_display_name:'Fixture banned'},active.token);
 const row=await succeed('rpc_erp_auth_create_organization',{p_request_id:randomUUID(),p_name:'Fixture banned workspace',p_code:'FIXTURE_BANNED',p_default_warehouse_name:'Main',p_display_name:'Fixture banned'},active.token);
 const bannedBridge=await scoped(active,row.organization_id,row.warehouse_id);
 sql("UPDATE auth.users SET banned_until=clock_timestamp()+interval '1 hour' WHERE id="+q(active.id)+";");
 await failPreview(active,bannedBridge.token,row.warehouse_id,'AUTH_REQUIRED');
 sql("SELECT ks_workspace.set_enabled(false); DO $$ BEGIN IF EXISTS(SELECT 1 FROM ks_workspace.scopes) OR (SELECT enabled FROM ks_workspace.control WHERE id=1) THEN RAISE EXCEPTION 'Kill switch failed'; END IF; END $$;");
 await deny('rpc_erp_auth_context',{},A2.access_token,{error:'AUTH_REQUIRED'});
 pass('New Auth session obtains its own scope; logout, membership suspension, live ban, kill switch fail closed');
 const finalOld=await succeed('rpc_get_initial_data',{p_token:legacyToken,p_warehouse_id:legacyWh},undefined);assert.deepEqual(finalOld,legacy);
 console.log('COCASTOCK REAL LOCAL AUTH/REST REFERENCE PASSED (fictional adapter only; no production schema, data or writer tested)');
}
main().catch(e=>{console.error(String(e.message||e));process.exitCode=1;});
