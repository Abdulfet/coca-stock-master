-- GENERIC SYNTHETIC REFERENCE ONLY. Fictional demo_adapter tables. Never apply to a hosted or production database.
-- Existing historical tables/IDs/credentials and legacy RPCs are unchanged.
-- Before any real use: restore rehearsal, operator-verified mapping, staging, approval.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
do $$ begin
 if coalesce(current_setting('ks_demo.review_only',true),'')<>'1' then raise exception 'SYNTHETIC_REVIEW_ONLY'; end if;
 if to_regclass('demo_adapter.businesses') is null or to_regclass('demo_adapter.locations') is null
 or to_regclass('demo_adapter.actors') is null or to_regclass('demo_adapter.location_roles') is null
 or to_regclass('auth.users') is null or to_regclass('auth.sessions') is null
 or not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto' and n.nspname='extensions')
 or exists(select 1 from demo_adapter.businesses group by upper(trim(code)) having count(*)>1)
 or exists(select 1 from demo_adapter.location_roles b join demo_adapter.actors s on s.id=b.user_id join demo_adapter.locations w on w.id=b.warehouse_id where s.role<>'SUPER_ADMIN' and s.organization_id is distinct from w.organization_id)
 then raise exception 'PRECHECK_FAILED'; end if;
end $$;
-- Hard race protection across both the new RPC and old organization writers.
create unique index if not exists demo_workspace_code_norm on demo_adapter.businesses(upper(trim(code)));
create schema if not exists ks_workspace;
revoke all on schema ks_workspace from public,anon,authenticated,service_role;
create table if not exists ks_workspace.control (
 id integer primary key check(id=1), enabled boolean not null default false
);
insert into ks_workspace.control(id) values(1) on conflict do nothing;
create table if not exists ks_workspace.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(length(trim(display_name)) between 1 and 100)
);
create table if not exists ks_workspace.actors (
 actor_id uuid primary key references demo_adapter.actors(id) on delete restrict,
 org_id uuid not null references demo_adapter.businesses(id) on delete restrict,
 modern_only boolean not null,
 unique(actor_id,org_id)
);
create table if not exists ks_workspace.members (
 id uuid primary key default gen_random_uuid(), person_id uuid not null references ks_workspace.profiles(id) on delete cascade,
 org_id uuid not null references demo_adapter.businesses(id) on delete restrict,
 actor_id uuid not null unique, role text not null check(role in ('OWNER','ADMIN','BRANCH_ADMIN','STAFF','VIEWER')),
 active boolean not null default true, unique(person_id,org_id),unique(id,person_id,org_id),
 foreign key(actor_id,org_id) references ks_workspace.actors(actor_id,org_id)
);
create unique index if not exists ks_workspace_owner_one on ks_workspace.members(org_id) where role='OWNER' and active;
create table if not exists ks_workspace.invites (
 id uuid primary key default gen_random_uuid(), hash bytea not null unique check(octet_length(hash)=32),
 org_id uuid not null references demo_adapter.businesses(id) on delete restrict,
 warehouse_id uuid not null references demo_adapter.locations(id) on delete restrict,
 role text not null check(role in ('ADMIN','BRANCH_ADMIN','STAFF','VIEWER')),
 issuer uuid references ks_workspace.members(id) on delete set null,
 expires_at timestamptz not null, consumed_at timestamptz, revoked_at timestamptz,
 accepted_by uuid references ks_workspace.profiles(id) on delete set null,
 accepted_member uuid references ks_workspace.members(id) on delete set null
);
create table if not exists ks_workspace.rate_limits (
 person_id uuid not null references auth.users(id) on delete cascade, operation text not null,
 window_started timestamptz not null, attempts integer not null, primary key(person_id,operation)
);
create table if not exists ks_workspace.create_requests (
 person_id uuid not null references ks_workspace.profiles(id) on delete cascade, request_id uuid not null,
 digest bytea not null, org_id uuid not null references demo_adapter.businesses(id) on delete restrict,
 warehouse_id uuid not null references demo_adapter.locations(id) on delete restrict,primary key(person_id,request_id)
);
create table if not exists ks_workspace.scopes (
 person_id uuid not null references ks_workspace.profiles(id) on delete cascade, auth_session uuid not null,
 bridge_hash bytea not null unique check(octet_length(bridge_hash)=32), member_id uuid not null,
 org_id uuid not null, warehouse_id uuid not null references demo_adapter.locations(id) on delete restrict,
 expires_at timestamptz not null,primary key(person_id,auth_session),
 foreign key(member_id,person_id,org_id) references ks_workspace.members(id,person_id,org_id) on delete cascade
);
do $$ declare t text; begin
 foreach t in array array['control','profiles','actors','members','invites','rate_limits','create_requests','scopes'] loop
 execute format('alter table ks_workspace.%I enable row level security',t);
 end loop;
end $$;
-- SQL operator only: disable invalidates only modern scopes. No automatic rollout.
create or replace function ks_workspace.set_enabled(p_enabled boolean) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if p_enabled is null then raise exception 'INVALID_INPUT'; end if;
 update ks_workspace.control set enabled=p_enabled where id=1;
 if not found then raise exception 'CONTROL_MISSING'; end if;
 if not p_enabled then delete from ks_workspace.scopes; end if;
end $$;
create or replace function ks_workspace.identity() returns table(person uuid, session_id uuid)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare u uuid; s uuid;
begin
 perform 1 from ks_workspace.control where id=1 and enabled for share;
 if not found then raise exception 'AUTH_REQUIRED'; end if;
 u:=auth.uid();
 begin s:=(auth.jwt()->>'session_id')::uuid; exception when others then raise exception 'AUTH_REQUIRED'; end;
 if u is null or s is null or auth.jwt()->>'is_anonymous'='true' then raise exception 'AUTH_REQUIRED'; end if;
 perform 1 from auth.users a where a.id=u and not a.is_anonymous and a.deleted_at is null
 and (a.banned_until is null or a.banned_until<=clock_timestamp())
 and (a.email_confirmed_at is not null or a.phone_confirmed_at is not null) for share;
 if not found then raise exception 'AUTH_REQUIRED'; end if;
 perform 1 from auth.sessions x where x.id=s and x.user_id=u and (x.not_after is null or x.not_after>clock_timestamp()) for share;
 if not found then raise exception 'AUTH_REQUIRED'; end if;
 return query select u,s;
end $$;
create or replace function ks_workspace.member(p_person uuid,p_org uuid) returns ks_workspace.members
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare m ks_workspace.members;
begin
 select x.* into m from ks_workspace.members x join demo_adapter.actors a on a.id=x.actor_id
 join demo_adapter.businesses o on o.id=x.org_id
 where x.person_id=p_person and x.org_id=p_org and x.active and o.is_active and a.is_active and a.organization_id=x.org_id
 and ((x.role in ('OWNER','ADMIN') and a.role='ORG_ADMIN') or (x.role in ('BRANCH_ADMIN','STAFF','VIEWER') and a.role='STAFF')) for share of x,a,o;
 if not found then raise exception 'MEMBERSHIP_REQUIRED'; end if;
 return m;
end $$;
create or replace function ks_workspace.warehouse(m ks_workspace.members,p_wh uuid) returns demo_adapter.locations
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare w demo_adapter.locations;
begin
 select x.* into w from demo_adapter.locations x where x.id=p_wh and x.organization_id=m.org_id and x.is_active for share;
 if not found then raise exception 'WAREHOUSE_ACCESS_DENIED'; end if;
 if m.role not in ('OWNER','ADMIN') then
 perform 1 from demo_adapter.location_roles a where a.user_id=m.actor_id and a.warehouse_id=w.id and a.branch_role=m.role for share;
 if not found then raise exception 'WAREHOUSE_ACCESS_DENIED'; end if;
 end if;
 return w;
end $$;
create or replace function ks_workspace.org_json(p_org uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('id',o.id,'code',o.code,'name',o.name,'brand_title',o.brand_title)
 from demo_adapter.businesses o where o.id=p_org and o.is_active
$$;
create or replace function ks_workspace.warehouse_json(w demo_adapter.locations) returns jsonb
language sql immutable set search_path=pg_catalog as $$
 select jsonb_build_object('id',w.id,'organization_id',w.organization_id,'code',w.code,'name',w.name,'brand_title',w.brand_title)
$$;
create or replace function ks_workspace.warehouses(m ks_workspace.members) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(jsonb_agg(ks_workspace.warehouse_json(w) order by w.code,w.id),'[]'::jsonb)
 from demo_adapter.locations w where w.organization_id=m.org_id and w.is_active
 and (m.role in ('OWNER','ADMIN') or exists(select 1 from demo_adapter.location_roles b where b.user_id=m.actor_id and b.warehouse_id=w.id and b.branch_role=m.role))
$$;
create or replace function ks_workspace.profile(p_person uuid,p_name text) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if length(trim(coalesce(p_name,''))) not between 1 and 100 then raise exception 'INVALID_DISPLAY_NAME'; end if;
 insert into ks_workspace.profiles(id,display_name) values(p_person,trim(p_name)) on conflict(id) do update set display_name=excluded.display_name;
end $$;
create or replace function ks_workspace.allow_attempt(p_person uuid,p_op text,p_limit int,p_period interval) returns boolean
language sql security definer set search_path=pg_catalog,pg_temp as $$
 insert into ks_workspace.rate_limits as r(person_id,operation,window_started,attempts) values(p_person,p_op,clock_timestamp(),1)
 on conflict(person_id,operation) do update set attempts=case when r.window_started<clock_timestamp()-p_period then 1 else least(r.attempts+1,p_limit+1) end,
 window_started=case when r.window_started<clock_timestamp()-p_period then clock_timestamp() else r.window_started end
 returning attempts<=p_limit
$$;
-- Keep new Auth-only actors from being assigned legacy credentials by a
-- later legacy admin operation. Their actor ID persists after Auth deletion.
create or replace function ks_workspace.protect_actor() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if exists(select 1 from ks_workspace.actors a where a.actor_id=old.id and a.modern_only)
 and (new.legacy_secret_digest is distinct from old.legacy_secret_digest or new.email is distinct from old.email or new.legacy_password_digest is distinct from old.legacy_password_digest or new.organization_id is distinct from old.organization_id)
 then raise exception 'MODERN_ACTOR_PROTECTED'; end if;
 return new;
end $$;
do $$ begin
 if not exists(select 1 from pg_trigger where tgrelid='demo_adapter.actors'::regclass and tgname='ks_workspace_auth_actor_guard') then
 create trigger ks_workspace_auth_actor_guard before update on demo_adapter.actors for each row execute function ks_workspace.protect_actor();
 end if;
end $$;
-- Operator verifies exact real identities OUTSIDE SQL. No name/email matching,
-- no PIN-linking API, no super-admin mapping, no changing historical actor IDs.
create or replace function ks_workspace.link_verified_actor(p_person uuid,p_org uuid,p_actor uuid,p_role text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a demo_adapter.actors; mid uuid;
begin
 if p_role is null or p_role not in ('OWNER','ADMIN','BRANCH_ADMIN','STAFF','VIEWER') then raise exception 'INVALID_ROLE'; end if;
 perform 1 from auth.users u where u.id=p_person and not u.is_anonymous and u.deleted_at is null and
 (u.email_confirmed_at is not null or u.phone_confirmed_at is not null) and (u.banned_until is null or u.banned_until<=clock_timestamp());
 if not found then raise exception 'AUTH_REQUIRED'; end if;
 select s.* into a from demo_adapter.actors s join demo_adapter.businesses o on o.id=s.organization_id
 where s.id=p_actor and s.organization_id=p_org and s.is_active and o.is_active for share of s,o;
 if not found or not ((p_role in ('OWNER','ADMIN') and a.role='ORG_ADMIN') or (p_role in ('BRANCH_ADMIN','STAFF','VIEWER') and a.role='STAFF')) then raise exception 'IDENTITY_MISMATCH'; end if;
 if p_role not in ('OWNER','ADMIN') and not exists(select 1 from demo_adapter.location_roles b join demo_adapter.locations w on w.id=b.warehouse_id where b.user_id=p_actor and b.branch_role=p_role and w.organization_id=p_org and w.is_active) then raise exception 'IDENTITY_MISMATCH'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_person::text||'/'||p_org::text,0));
 select id into mid from ks_workspace.members where person_id=p_person and org_id=p_org and actor_id=p_actor and role=p_role and active;
 if found then return mid; end if;
 if exists(select 1 from ks_workspace.actors where actor_id=p_actor and modern_only) then raise exception 'IDENTITY_MISMATCH'; end if;
 insert into ks_workspace.profiles(id,display_name) values(p_person,left(coalesce(nullif(trim(a.full_name),''),'Workspace member'),100)) on conflict do nothing;
 insert into ks_workspace.actors(actor_id,org_id,modern_only) values(p_actor,p_org,false) on conflict do nothing;
 insert into ks_workspace.members(person_id,org_id,actor_id,role) values(p_person,p_org,p_actor,p_role) returning id into mid;
 return mid;
end $$;
create or replace function ks_workspace.new_actor(p_person uuid,p_org uuid,p_wh uuid,p_name text,p_role text,p_assigner uuid) returns ks_workspace.members
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a uuid; m ks_workspace.members; b_role text;
begin
 perform 1 from demo_adapter.locations w where w.id=p_wh and w.organization_id=p_org and w.is_active for share;
 if not found then raise exception 'WAREHOUSE_ACCESS_DENIED'; end if;
 perform ks_workspace.profile(p_person,p_name);
 -- Random unknown credential cannot serve as a legacy login. Never returned.
 insert into demo_adapter.actors(full_name,legacy_secret_digest,role,organization_id,legacy_location_ids)
 values(trim(p_name),extensions.crypt(encode(extensions.gen_random_bytes(32),'hex'),extensions.gen_salt('bf')),
 case when p_role in ('OWNER','ADMIN') then 'ORG_ADMIN' else 'STAFF' end,p_org,array[p_wh]) returning id into a;
 insert into ks_workspace.actors(actor_id,org_id,modern_only) values(a,p_org,true);
 b_role:=case when p_role in ('OWNER','ADMIN') then 'BRANCH_ADMIN' else p_role end;
 insert into demo_adapter.location_roles(user_id,warehouse_id,branch_role,permissions,granted_by)
 values(a,p_wh,b_role,'{"can_view_stock":true,"can_view_reports":true,"can_in":false,"can_out":false,"can_map":false,"can_adjust_request":false}',coalesce(p_assigner,a));
 insert into ks_workspace.members(person_id,org_id,actor_id,role) values(p_person,p_org,a,p_role) returning * into m;
 return m;
end $$;
-- Error details remain inside trusted DB operator logs, not API responses.
create or replace function ks_workspace.failure(p_error text) returns jsonb
language sql immutable set search_path=pg_catalog as $$
 select jsonb_build_object('success',false,'error',case when p_error in ('AUTH_REQUIRED','MEMBERSHIP_REQUIRED','WAREHOUSE_ACCESS_DENIED','UNAUTHORIZED_SESSION','INVALID_DISPLAY_NAME','PERMISSION_DENIED') then p_error else 'AUTH_OPERATION_FAILED' end)
$$;
create or replace function public.rpc_erp_auth_context() returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; m ks_workspace.members; v ks_workspace.members; p jsonb; ms jsonb:='[]'::jsonb;
begin
 select * into x from ks_workspace.identity();
 select jsonb_build_object('id',id,'display_name',display_name) into p from ks_workspace.profiles where id=x.person;
 for m in select * from ks_workspace.members where person_id=x.person and active order by id loop
 begin
 v:=ks_workspace.member(x.person,m.org_id);
 ms:=ms||jsonb_build_array(jsonb_build_object('organization_id',v.org_id,'staff_id',v.actor_id,'role',v.role,'organization',ks_workspace.org_json(v.org_id),'warehouses',ks_workspace.warehouses(v)));
 exception when others then if sqlerrm<>'MEMBERSHIP_REQUIRED' then raise; end if; end;
 end loop;
 return jsonb_build_object('success',true,'profile',p,'memberships',ms);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_upsert_profile(p_display_name text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record;
begin
 select * into x from ks_workspace.identity();perform ks_workspace.profile(x.person,p_display_name);
 return jsonb_build_object('success',true,'profile',jsonb_build_object('id',x.person,'display_name',trim(p_display_name)));
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_create_organization(p_request_id uuid,p_name text,p_code text,p_default_warehouse_name text,p_display_name text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; code_norm text:=upper(trim(coalesce(p_code,''))); h bytea; o uuid; w uuid; prior ks_workspace.create_requests; existing_member ks_workspace.members;
begin
 select * into x from ks_workspace.identity();
 if p_request_id is null or code_norm !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' or code_norm='SYSTEM' 
 or length(trim(coalesce(p_name,''))) not between 1 and 100 or length(trim(coalesce(p_default_warehouse_name,''))) not between 1 and 100 or length(trim(coalesce(p_display_name,''))) not between 1 and 100
 then return jsonb_build_object('success',false,'error','INVALID_ORGANIZATION_INPUT'); end if;
 h:=extensions.digest(convert_to(jsonb_build_array(trim(p_name),code_norm,trim(p_default_warehouse_name),trim(p_display_name))::text,'UTF8'),'sha256');
 perform pg_advisory_xact_lock(hashtextextended(x.person::text||'/'||p_request_id::text,0));
 select * into prior from ks_workspace.create_requests r where r.person_id=x.person and r.request_id=p_request_id;
 if found then
 if prior.digest<>h then return jsonb_build_object('success',false,'error','REQUEST_CONFLICT'); end if;
 existing_member:=ks_workspace.member(x.person,prior.org_id);perform ks_workspace.warehouse(existing_member,prior.warehouse_id);
 return jsonb_build_object('success',true,'organization_id',prior.org_id,'warehouse_id',prior.warehouse_id);
 end if;
 if not ks_workspace.allow_attempt(x.person,'create',3,interval '1 hour') then return jsonb_build_object('success',false,'error','RATE_LIMITED'); end if;
 -- Normalize code in advisory namespace; normalized unique index covers legacy concurrent writes too.
 perform pg_advisory_xact_lock(hashtextextended('ks-org:'||code_norm,0));
 if exists(select 1 from demo_adapter.businesses q where upper(trim(q.code))=code_norm) then return jsonb_build_object('success',false,'error','ORGANIZATION_CODE_UNAVAILABLE'); end if;
 insert into demo_adapter.businesses(code,name,brand_title) values(code_norm,trim(p_name),trim(p_name)) returning id into o;
 insert into demo_adapter.locations(organization_id,code,name,brand_title,demo_report_daily,demo_report_weekly)
 values(o,'MAIN',trim(p_default_warehouse_name),trim(p_name),false,false) returning id into w;
 perform ks_workspace.new_actor(x.person,o,w,p_display_name,'OWNER',null);
 insert into ks_workspace.create_requests values(x.person,p_request_id,h,o,w);
 return jsonb_build_object('success',true,'organization_id',o,'warehouse_id',w);
exception when unique_violation then return jsonb_build_object('success',false,'error','ORGANIZATION_CODE_UNAVAILABLE');
when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_create_invite(p_organization_id uuid,p_warehouse_id uuid,p_role text,p_expires_in_hours integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; m ks_workspace.members; token text; i uuid; until_at timestamptz;
begin
 select * into x from ks_workspace.identity();m:=ks_workspace.member(x.person,p_organization_id);
 if m.role not in ('OWNER','ADMIN') or (p_role='ADMIN' and m.role<>'OWNER') then raise exception 'PERMISSION_DENIED'; end if;
 if p_role is null or p_role not in ('ADMIN','BRANCH_ADMIN','STAFF','VIEWER') or p_expires_in_hours is null or p_expires_in_hours not between 1 and 168 then return jsonb_build_object('success',false,'error','INVALID_INVITE_INPUT'); end if;
 perform ks_workspace.warehouse(m,p_warehouse_id);
 if not ks_workspace.allow_attempt(x.person,'issue',20,interval '1 hour') then return jsonb_build_object('success',false,'error','RATE_LIMITED'); end if;
 token:='ksi1_'||encode(extensions.gen_random_bytes(32),'hex');until_at:=clock_timestamp()+make_interval(hours=>p_expires_in_hours);
 insert into ks_workspace.invites(hash,org_id,warehouse_id,role,issuer,expires_at)
 values(extensions.digest(convert_to(token,'UTF8'),'sha256'),m.org_id,p_warehouse_id,p_role,m.id,until_at) returning id into i;
 return jsonb_build_object('success',true,'invite_id',i,'invite_token',token,'expires_at',until_at);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_accept_invite(p_invite_token text,p_display_name text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; i ks_workspace.invites; issuer ks_workspace.members; m ks_workspace.members; author uuid;
begin
 select * into x from ks_workspace.identity();
 if not ks_workspace.allow_attempt(x.person,'accept',5,interval '10 minutes') then return jsonb_build_object('success',false,'error','RATE_LIMITED'); end if;
 if p_invite_token is null or p_invite_token !~ '^ksi1_[0-9a-f]{64}$' or length(trim(coalesce(p_display_name,''))) not between 1 and 100 then return jsonb_build_object('success',false,'error','INVALID_INVITE'); end if;
 select * into i from ks_workspace.invites where hash=extensions.digest(convert_to(p_invite_token,'UTF8'),'sha256') for update;
 if not found then return jsonb_build_object('success',false,'error','INVALID_INVITE'); end if;
 if i.consumed_at is not null then
 if i.accepted_by=x.person and i.accepted_member is not null then
 begin m:=ks_workspace.member(x.person,i.org_id);perform ks_workspace.warehouse(m,i.warehouse_id);if m.id=i.accepted_member then return jsonb_build_object('success',true,'organization_id',i.org_id,'warehouse_id',i.warehouse_id); end if; exception when others then null; end;
 end if;
 return jsonb_build_object('success',false,'error','INVALID_INVITE');
 end if;
 if i.revoked_at is not null or i.expires_at<=clock_timestamp() or i.issuer is null then return jsonb_build_object('success',false,'error','INVALID_INVITE'); end if;
 begin
 select person_id into author from ks_workspace.members where id=i.issuer;
 issuer:=ks_workspace.member(author,i.org_id);
 if issuer.id<>i.issuer or issuer.role not in ('OWNER','ADMIN') or (i.role='ADMIN' and issuer.role<>'OWNER') then raise exception 'INVALID'; end if;
 perform ks_workspace.warehouse(issuer,i.warehouse_id);
 exception when others then return jsonb_build_object('success',false,'error','INVALID_INVITE'); end;
 perform pg_advisory_xact_lock(hashtextextended(x.person::text||'/'||i.org_id::text,0));
 if exists(select 1 from ks_workspace.members where person_id=x.person and org_id=i.org_id) then return jsonb_build_object('success',false,'error','INVALID_INVITE'); end if;
 m:=ks_workspace.new_actor(x.person,i.org_id,i.warehouse_id,p_display_name,i.role,issuer.actor_id);
 update ks_workspace.invites set consumed_at=clock_timestamp(),accepted_by=x.person,accepted_member=m.id where id=i.id;
 return jsonb_build_object('success',true,'organization_id',i.org_id,'warehouse_id',i.warehouse_id);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_revoke_invite(p_invite_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; i ks_workspace.invites; m ks_workspace.members;
begin
 select * into x from ks_workspace.identity();
 select * into i from ks_workspace.invites where id=p_invite_id for update;
 if not found then raise exception 'PERMISSION_DENIED'; end if;
 m:=ks_workspace.member(x.person,i.org_id);
 if m.role not in ('OWNER','ADMIN') or (i.role='ADMIN' and m.role<>'OWNER') then raise exception 'PERMISSION_DENIED'; end if;
 update ks_workspace.invites set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=i.id and consumed_at is null;
 return jsonb_build_object('success',true);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_switch(p_organization_id uuid,p_warehouse_id uuid default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; m ks_workspace.members; w demo_adapter.locations; ws jsonb; chosen uuid; t text; exp timestamptz; a demo_adapter.actors;
begin
 select * into x from ks_workspace.identity();m:=ks_workspace.member(x.person,p_organization_id);ws:=ks_workspace.warehouses(m);
 chosen:=coalesce(p_warehouse_id,(ws->0->>'id')::uuid);
 w:=ks_workspace.warehouse(m,chosen);
 select * into a from demo_adapter.actors where id=m.actor_id;
 perform pg_advisory_xact_lock(hashtextextended(x.person::text||'/'||x.session_id::text||'/scope',0));
 t:='ksm1_'||encode(extensions.gen_random_bytes(32),'hex');exp:=clock_timestamp()+interval '20 minutes';
 insert into ks_workspace.scopes values(x.person,x.session_id,extensions.digest(convert_to(t,'UTF8'),'sha256'),m.id,m.org_id,w.id,exp)
 on conflict(person_id,auth_session) do update set bridge_hash=excluded.bridge_hash,member_id=excluded.member_id,org_id=excluded.org_id,warehouse_id=excluded.warehouse_id,expires_at=excluded.expires_at;
 return jsonb_build_object('success',true,'token',t,'user',jsonb_build_object('id',a.id,'full_name',a.full_name,'role',a.role,'organization_id',m.org_id),
 'organization',ks_workspace.org_json(m.org_id),'warehouses',ws,'warehouse_id',w.id,'expires_at',exp);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
-- Restricted summary only. Not a substitute for the existing full data RPC.
-- No customer, document, stock quantity, sensitive cost, or operational writer.
create or replace function public.rpc_erp_auth_get_initial_data(p_token text,p_warehouse_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record; s ks_workspace.scopes; m ks_workspace.members; w demo_adapter.locations;
begin
 select * into x from ks_workspace.identity();
 if p_token is null or p_token !~ '^ksm1_[0-9a-f]{64}$' then raise exception 'UNAUTHORIZED_SESSION'; end if;
 select * into s from ks_workspace.scopes where person_id=x.person and auth_session=x.session_id and bridge_hash=extensions.digest(convert_to(p_token,'UTF8'),'sha256') and expires_at>clock_timestamp() for share;
 if not found then raise exception 'UNAUTHORIZED_SESSION'; end if;
 if s.warehouse_id is distinct from p_warehouse_id then raise exception 'WAREHOUSE_ACCESS_DENIED'; end if;
 m:=ks_workspace.member(x.person,s.org_id);
 if m.id<>s.member_id then raise exception 'UNAUTHORIZED_SESSION'; end if;
 w:=ks_workspace.warehouse(m,p_warehouse_id);
 return jsonb_build_object('success',true,'warehouse',ks_workspace.warehouse_json(w),'organization',ks_workspace.org_json(m.org_id),'organization_id',m.org_id,'preview_only',true);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
create or replace function public.rpc_erp_auth_end_session() returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x record;
begin
 select * into x from ks_workspace.identity();
 perform pg_advisory_xact_lock(hashtextextended(x.person::text||'/'||x.session_id::text||'/scope',0));
 delete from ks_workspace.scopes where person_id=x.person and auth_session=x.session_id;
 return jsonb_build_object('success',true);
exception when others then return ks_workspace.failure(sqlerrm);
end $$;
revoke all on all tables in schema ks_workspace from public,anon,authenticated,service_role;
revoke all on all functions in schema ks_workspace from public,anon,authenticated,service_role;
revoke all on schema ks_workspace from public,anon,authenticated,service_role;
do $$ declare f regprocedure; begin
 foreach f in array array[
 'public.rpc_erp_auth_context()'::regprocedure,'public.rpc_erp_auth_upsert_profile(text)'::regprocedure,
 'public.rpc_erp_auth_create_organization(uuid,text,text,text,text)'::regprocedure,'public.rpc_erp_auth_create_invite(uuid,uuid,text,integer)'::regprocedure,
 'public.rpc_erp_auth_accept_invite(text,text)'::regprocedure,'public.rpc_erp_auth_revoke_invite(uuid)'::regprocedure,'public.rpc_erp_auth_switch(uuid,uuid)'::regprocedure,
 'public.rpc_erp_auth_get_initial_data(text,uuid)'::regprocedure,'public.rpc_erp_auth_end_session()'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
commit;
