-- Fictional demo_adapter fixture only. Real local GoTrue supplies all Auth tables and roles.
create schema demo_adapter;
create extension if not exists pgcrypto with schema extensions;
revoke all on schema demo_adapter from public,anon,authenticated,service_role;
create table demo_adapter.businesses(id uuid primary key default gen_random_uuid(),code text unique not null,name text not null,brand_title text not null,is_active boolean not null default true);
create table demo_adapter.locations(id uuid primary key default gen_random_uuid(),organization_id uuid not null references demo_adapter.businesses(id),code text not null,name text not null,brand_title text not null default '',is_active boolean not null default true,demo_report_daily boolean not null default false,demo_report_weekly boolean not null default false,unique(organization_id,code));
create table demo_adapter.actors(id uuid primary key default gen_random_uuid(),organization_id uuid references demo_adapter.businesses(id),full_name text not null,legacy_secret_digest text not null,role text not null check(role in('ORG_ADMIN','STAFF','SUPER_ADMIN')),legacy_location_ids uuid[] not null default '{}',is_active boolean not null default true,email text,legacy_password_digest text);
create table demo_adapter.location_roles(id uuid primary key default gen_random_uuid(),user_id uuid not null references demo_adapter.actors(id),warehouse_id uuid not null references demo_adapter.locations(id),branch_role text not null check(branch_role in('BRANCH_ADMIN','STAFF','VIEWER')),permissions jsonb not null default '{}',granted_by uuid references demo_adapter.actors(id),unique(user_id,warehouse_id));
create table demo_adapter.legacy_sessions(token text primary key,user_id uuid not null references demo_adapter.actors(id),expires_at timestamptz not null);
create table demo_adapter.history_entries(id uuid primary key default gen_random_uuid(),warehouse_id uuid not null references demo_adapter.locations(id),recorded_by uuid not null references demo_adapter.actors(id),description text);
-- Minimal legacy contract tripwire; does not reproduce the production RPC.
create function public.rpc_get_initial_data(p_token text,p_warehouse_id uuid) returns jsonb language sql security definer set search_path=pg_catalog,pg_temp as $$
 select case when exists(select 1 from demo_adapter.legacy_sessions u join demo_adapter.actors s on s.id=u.user_id join demo_adapter.locations w on w.organization_id=s.organization_id where u.token=p_token and u.expires_at>clock_timestamp() and w.id=p_warehouse_id)
 then jsonb_build_object('success',true,'warehouse_id',p_warehouse_id) else jsonb_build_object('success',false,'error','UNAUTHORIZED_SESSION') end
$$;
grant execute on function public.rpc_get_initial_data(text,uuid) to anon,authenticated;
insert into demo_adapter.businesses(id,code,name,brand_title) values ('92000000-0000-0000-0000-000000000001','TEST_A','Synthetic A','Test A'),('92000000-0000-0000-0000-000000000002','TEST_B','Synthetic B','Test B');
insert into demo_adapter.locations(id,organization_id,code,name) values ('93000000-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001','A','Warehouse A'),('93000000-0000-0000-0000-000000000002','92000000-0000-0000-0000-000000000001','A2','Warehouse A2'),('93000000-0000-0000-0000-000000000003','92000000-0000-0000-0000-000000000002','B','Warehouse B');
insert into demo_adapter.actors(id,organization_id,full_name,legacy_secret_digest,role) values ('94000000-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001','Invented Owner','fixture-only','ORG_ADMIN'),('94000000-0000-0000-0000-000000000002','92000000-0000-0000-0000-000000000002','Invented Admin','fixture-only','ORG_ADMIN');
insert into demo_adapter.legacy_sessions values('fictional-old-session','94000000-0000-0000-0000-000000000001',now()+interval '1 day');
insert into demo_adapter.history_entries(warehouse_id,recorded_by,description) values('93000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000001','Synthetic history');

-- Synthetic writer tripwire. Never reimplements any real posting function.
create table demo_adapter.writer_tripwire(id integer primary key,reached integer not null);
insert into demo_adapter.writer_tripwire values(1,0);
create function public.rpc_post_document(p_token text,p_warehouse_id uuid,p_doc_type text,p_doc_no text,p_party_name text,p_ref_no text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if not exists(select 1 from demo_adapter.legacy_sessions s join demo_adapter.actors a on a.id=s.user_id join demo_adapter.locations l on l.organization_id=a.organization_id where s.token=p_token and s.expires_at>clock_timestamp() and l.id=p_warehouse_id) then return jsonb_build_object('success',false,'error','UNAUTHORIZED_SESSION');end if;
 update demo_adapter.writer_tripwire set reached=reached+1 where id=1;
 return jsonb_build_object('success',false,'error','FICTIONAL_WRITER_NOT_IMPLEMENTED');
end $$;
revoke all on function public.rpc_post_document(text,uuid,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.rpc_post_document(text,uuid,text,text,text,text,jsonb) to anon,authenticated;
revoke all on all tables in schema demo_adapter from public,anon,authenticated,service_role;
