-- Minimal fabricated schema contract for local tests only. No live records or
-- private production function definitions, settings, credentials or dumps.
select set_config('ks_demo.review_only','1',false);
create schema demo_adapter;
create schema extensions;
create extension pgcrypto with schema extensions;
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key, is_anonymous boolean not null default false,deleted_at timestamptz,banned_until timestamptz,email_confirmed_at timestamptz,phone_confirmed_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
grant usage on schema auth to authenticated,anon;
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
insert into auth.users(id,email_confirmed_at) select ('90000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,now() from generate_series(1,8)n;
insert into auth.sessions(id,user_id) select ('91000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,('90000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,8)n;
insert into demo_adapter.businesses(id,code,name,brand_title) values ('92000000-0000-0000-0000-000000000001','TEST_A','Synthetic A','Test A'),('92000000-0000-0000-0000-000000000002','TEST_B','Synthetic B','Test B');
insert into demo_adapter.locations(id,organization_id,code,name) values ('93000000-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001','A','Warehouse A'),('93000000-0000-0000-0000-000000000002','92000000-0000-0000-0000-000000000001','A2','Warehouse A2'),('93000000-0000-0000-0000-000000000003','92000000-0000-0000-0000-000000000002','B','Warehouse B');
insert into demo_adapter.actors(id,organization_id,full_name,legacy_secret_digest,role) values ('94000000-0000-0000-0000-000000000001','92000000-0000-0000-0000-000000000001','Invented Owner','fixture-only','ORG_ADMIN'),('94000000-0000-0000-0000-000000000002','92000000-0000-0000-0000-000000000002','Invented Admin','fixture-only','ORG_ADMIN');
insert into demo_adapter.legacy_sessions values('fictional-old-session','94000000-0000-0000-0000-000000000001',now()+interval '1 day');
insert into demo_adapter.history_entries(warehouse_id,recorded_by,description) values('93000000-0000-0000-0000-000000000001','94000000-0000-0000-0000-000000000001','Synthetic history');
