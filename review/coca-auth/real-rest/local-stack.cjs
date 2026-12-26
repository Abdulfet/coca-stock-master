'use strict';
// Standalone, reusable CI harness. Enforces loopback API, local container and no remote credentials.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
function createLocalStack(statusPath,dbContainer){
 assert(/^supabase_db_coca-auth-ci-[A-Za-z0-9]+$/.test(dbContainer),'NOT_DISPOSABLE_COCA_CONTAINER');
 const env=Object.fromEntries(fs.readFileSync(statusPath,'utf8').split(/\r?\n/).flatMap(line=>{
   const m=line.match(/^([A-Z][A-Z0-9_]*)=(?:"([^"]*)"|'([^']*)'|([^\s]*))$/);
   return m?[[m[1],m[2]??m[3]??m[4]]]:[];
 }));
 const origin=new URL(env.API_URL),dbUrl=new URL(env.DB_URL);
 assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'LOCAL_API_ONLY');
 assert(['127.0.0.1','localhost'].includes(dbUrl.hostname)&&dbUrl.protocol==='postgresql:','LOCAL_DB_ONLY');
 const anon=env.ANON_KEY||env.PUBLISHABLE_KEY,admin=env.SERVICE_ROLE_KEY||env.SECRET_KEY;
 assert(anon&&admin&&anon!==admin,'LOCAL_STACK_KEYS_MISSING');
 const uuid=v=>{assert(typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v),'INVALID_UUID');return v;};
 const q=v=>"'"+uuid(v)+"'::uuid";
 function sql(statement){
   const r=spawnSync('docker',['exec','-i',dbContainer,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:statement,encoding:'utf8',maxBuffer:4*1024*1024});
   if(r.status!==0)throw Error('DISPOSABLE_SQL_FAILED: '+String(r.stderr||r.error||'unknown').replace(/eyJ[A-Za-z0-9_.-]+/g,'[JWT]').slice(-2000));
   return r.stdout;
 }
 async function request(path,{token,key=anon,method='POST',body}={}){
   assert(typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//'),'LOCAL_PATH_ONLY');
   const url=new URL(path,origin);assert.equal(url.origin,origin.origin,'LOCAL_PATH_ONLY');
   const headers={apikey:key,'Content-Type':'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   const r=await fetch(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
   let data=null;try{const t=await r.text();data=t?JSON.parse(t):null;}catch{}
   return {ok:r.ok,status:r.status,data,label:method+' '+path.split('?')[0]};
 }
 function assertOk(result){assert(result.ok,result.label+' failed ['+result.status+', '+String(result.data?.code||result.data?.error_code||'unknown').slice(0,60)+']');return result.data;}
 const rawRpc=(name,body,token)=>{assert(/^rpc_[a-z0-9_]+$/.test(name),'RPC_NAME');return request('/rest/v1/rpc/'+name,{body:body??{},token});};
 const rpc=async(name,body,token)=>assertOk(await rawRpc(name,body,token));
 async function succeed(name,body,token){const r=await rpc(name,body,token);assert.equal(r?.success,true,name+' returned unsuccessful status');return r;}
 async function deny(name,body,token,{error=null,httpOnly=false}={}){
   const r=await rawRpc(name,body,token);
   assert(!r.ok||(!httpOnly&&r.data?.success===false),name+' unexpectedly authorized');
   if(error)assert.equal(r.data?.error||r.data?.code,error);
   return r.data;
 }
 function claims(token){
   const p=token.split('.');assert.equal(p.length,3,'JWT_MISSING');
   return JSON.parse(Buffer.from(p[1],'base64url').toString('utf8'));
 }
 async function signIn(email,password){return assertOk(await request('/auth/v1/token?grant_type=password',{body:{email,password}}));}
 async function identity(label){
   const email=label+'@example.test',password=randomBytes(18).toString('hex')+'!Aa9';
   const user=assertOk(await request('/auth/v1/admin/users',{key:admin,token:admin.split('.').length===3?admin:undefined,body:{email,password,email_confirm:true}}));
   const s=await signIn(email,password);
   assert.equal(s.user.id,uuid(user.id));assert(s.access_token&&s.refresh_token,'REAL_AUTH_MISSING_TOKEN');
   const c=claims(s.access_token);assert.equal(c.sub,user.id);uuid(c.session_id);
   return {email,password,id:user.id,token:s.access_token,refresh:s.refresh_token,session:c.session_id};
 }
 async function refresh(u){
   const s=assertOk(await request('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:u.refresh}}));
   assert.equal(s.user.id,u.id);assert.equal(claims(s.access_token).session_id,u.session,'REFRESH_CHANGED_SESSION');
   return {...u,token:s.access_token,refresh:s.refresh_token};
 }
 async function logout(u){assertOk(await request('/auth/v1/logout?scope=local',{token:u.token}));}
 function forge(token){const p=token.split('.');p[2]=(p[2][0]==='A'?'B':'A')+p[2].slice(1);return p.join('.');}
 const pass=name=>console.log('PASS '+name);
 return Object.freeze({sql,request,assertOk,rawRpc,rpc,succeed,deny,identity,signIn,refresh,logout,forge,claims,uuid,q,pass});
}
module.exports={createLocalStack};
